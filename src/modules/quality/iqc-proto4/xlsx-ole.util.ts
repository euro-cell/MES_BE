import * as path from 'path';
import * as CFB from 'cfb';
import JSZip from 'jszip';
import { child, descendants } from './xlsx-xml.util';
import { DrawingAnchor, parseAnchor, readRels, readSheetPaths, readXml } from './xlsx-zip.util';

export interface ParsedOle {
  anchor: DrawingAnchor;
  progId: string;
  /** 아이콘으로 표시되는 개체인지(DVASPECT_ICON). 아니면 미리보기 그림이 내용 자체다. */
  icon: boolean;
  preview?: { ext: string; data: Buffer };
  /** "개체 포장기"로 첨부한 파일. 그 밖의 OLE 개체(삽입된 Excel 등)는 없다. */
  file?: { name: string; data: Buffer };
  /** "파일에 연결"로 삽입한 개체가 가리키는 파일 이름 */
  linkName?: string;
}

// 첨부 파일 이름은 한국어 Windows의 ANSI 코드 페이지(CP949)로 저장되어 있다.
const ansiDecoder = new TextDecoder('euc-kr');

/**
 * Ole10Native 스트림에서 첨부 파일을 꺼낸다.
 * 구조: 전체 크기(4) 플래그(2) 이름\0 원본 경로\0 알 수 없는 값(4) 임시 경로 길이(4) 임시 경로 데이터 크기(4) 데이터
 */
function readOle10Native(stream: Buffer): { name: string; data: Buffer } | null {
  let pos = 6;
  const readString = () => {
    const end = stream.indexOf(0, pos);
    if (end < 0) return null;
    const text = ansiDecoder.decode(stream.subarray(pos, end));
    pos = end + 1;
    return text;
  };
  const name = readString();
  if (name === null || readString() === null) return null;
  pos += 4;
  if (pos + 4 > stream.length) return null;
  pos += 4 + stream.readUInt32LE(pos);
  if (pos + 4 > stream.length) return null;
  const size = stream.readUInt32LE(pos);
  pos += 4;
  if (pos + size > stream.length) return null;
  return { name, data: stream.subarray(pos, pos + size) };
}

function readEmbeddedFile(bin: Buffer): ParsedOle['file'] {
  try {
    // 스트림 이름은 제어 문자 \u0001로 시작한다.
    const entry = CFB.find(CFB.read(bin, { type: 'buffer' }), '/\u0001Ole10Native');
    return entry ? (readOle10Native(Buffer.from(entry.content)) ?? undefined) : undefined;
  } catch {
    return undefined;
  }
}

/** 연결 개체의 link 속성([7]!'...')이 가리키는 외부 파일 이름. 번호는 externalReferences의 순서(1부터)다. */
async function readLinkName(zip: JSZip, link: string): Promise<string | undefined> {
  const index = Number(link.match(/^\[(\d+)\]/)?.[1]);
  if (!index) return undefined;
  const reference = descendants(await readXml(zip, 'xl/workbook.xml'), 'externalReference')[index - 1];
  const linkPath = reference && (await readRels(zip, 'xl/workbook.xml')).get(reference.attrs.id)?.target;
  if (!linkPath) return undefined;
  const target = [...(await readRels(zip, linkPath)).values()].find((r) => r.type.endsWith('/oleObject'))?.target;
  // 원본 경로에는 작성자의 폴더 구조가 들어 있으므로 파일 이름만 남긴다.
  const name = target?.split(/[\\/]/).pop();
  if (!name) return undefined;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** 시트 XML의 oleObjects를 읽는다. 위치(anchor)가 있는 개체만 대상이다. */
export async function parseXlsxOles(zip: JSZip): Promise<Map<string, ParsedOle[]>> {
  const result = new Map<string, ParsedOle[]>();
  for (const [name, sheetPath] of await readSheetPaths(zip)) {
    const sheetXml = await readXml(zip, sheetPath);
    const rels = await readRels(zip, sheetPath);
    const oles: ParsedOle[] = [];
    // mc:AlternateContent의 Choice에만 objectPr(위치)가 있고, Fallback 사본에는 없다.
    for (const ole of descendants(sheetXml, 'oleObject')) {
      const objectPr = child(ole, 'objectPr');
      const anchor = parseAnchor(child(objectPr, 'anchor'));
      if (!objectPr || !anchor) continue;
      const previewPath = rels.get(objectPr.attrs.id)?.target;
      const preview = previewPath ? await zip.file(previewPath)?.async('nodebuffer') : undefined;
      const binPath = rels.get(ole.attrs.id)?.target;
      const bin = binPath ? await zip.file(binPath)?.async('nodebuffer') : undefined;
      oles.push({
        anchor,
        progId: ole.attrs.progId ?? '',
        icon: ole.attrs.dvAspect === 'DVASPECT_ICON',
        preview: preview && previewPath ? { ext: path.posix.extname(previewPath).slice(1).toLowerCase(), data: preview } : undefined,
        file: bin ? readEmbeddedFile(bin) : undefined,
        linkName: ole.attrs.link ? await readLinkName(zip, ole.attrs.link) : undefined,
      });
    }
    result.set(name, oles);
  }
  return result;
}
