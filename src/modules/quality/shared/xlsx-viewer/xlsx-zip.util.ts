import * as path from 'path';
import JSZip from 'jszip';
import { child, descendants, parseXml, XmlNode } from './xlsx-xml.util';

/** 시트의 앵커 위치. col/row는 0부터, 오프셋과 크기는 EMU */
export interface DrawingAnchor {
  from: { col: number; colOff: number; row: number; rowOff: number };
  to?: { col: number; colOff: number; row: number; rowOff: number };
  ext?: { cx: number; cy: number };
}

const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';

/** 기본 네임스페이스로 쓴 도면 XML에 xdr: 접두사를 붙인다. 이미 접두사가 있으면 null */
function addDrawingPrefix(xml: string): string | null {
  if (!/<wsDr[\s/>]/.test(xml)) return null;
  // 이름에 콜론이 없는 태그만 바꾼다. a:graphic 같은 다른 네임스페이스의 태그는 그대로 둔다.
  const prefixed = xml.replace(/<(\/?)([A-Za-z][\w.-]*)(?=[\s/>])/g, '<$1xdr:$2');
  return prefixed.includes('xmlns:xdr=') ? prefixed : prefixed.replace('<xdr:wsDr', `<xdr:wsDr xmlns:xdr="${DRAWING_NS}"`);
}

/**
 * xlsx를 zip으로 연다. ExcelJS가 읽지 못하는 형태는 고쳐서 다시 묶는다.
 * - zip 안의 경로 구분자가 역슬래시(xl\media\image1.png): 부품을 찾지 못한다.
 * - 도면 XML에 xdr: 접두사가 없음: 도면을 읽지 못해 통합문서 전체가 실패한다.
 */
export async function openXlsxZip(buffer: Buffer): Promise<{ zip: JSZip; buffer: Buffer }> {
  let zip = await JSZip.loadAsync(buffer);
  let changed = false;

  if (Object.keys(zip.files).some((name) => name.includes('\\'))) {
    const renamed = new JSZip();
    for (const [name, entry] of Object.entries(zip.files)) {
      if (!entry.dir) renamed.file(name.replace(/\\/g, '/'), await entry.async('nodebuffer'));
    }
    zip = renamed;
    changed = true;
  }

  for (const name of Object.keys(zip.files).filter((n) => /^xl\/drawings\/[^/]+\.xml$/.test(n))) {
    const fixed = addDrawingPrefix(await zip.files[name].async('string'));
    if (fixed === null) continue;
    zip.file(name, fixed);
    changed = true;
  }

  if (!changed) return { zip, buffer };
  return { zip, buffer: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) };
}

export async function readXml(zip: JSZip, file: string): Promise<XmlNode | undefined> {
  const entry = zip.file(file);
  return entry ? parseXml(await entry.async('string')) : undefined;
}

export async function readRels(zip: JSZip, file: string): Promise<Map<string, { type: string; target: string }>> {
  const dir = path.posix.dirname(file);
  const xml = await readXml(zip, `${dir}/_rels/${path.posix.basename(file)}.rels`);
  return new Map(
    descendants(xml, 'Relationship').map((r) => {
      const target = r.attrs.Target.startsWith('/') ? r.attrs.Target.slice(1) : path.posix.join(dir, r.attrs.Target);
      return [r.attrs.Id, { type: r.attrs.Type, target }];
    }),
  );
}

/** 시트 이름 -> 시트 XML 경로 */
export async function readSheetPaths(zip: JSZip): Promise<Map<string, string>> {
  const workbook = await readXml(zip, 'xl/workbook.xml');
  const rels = await readRels(zip, 'xl/workbook.xml');
  const out = new Map<string, string>();
  for (const sheet of descendants(workbook, 'sheet')) {
    const target = rels.get(sheet.attrs.id)?.target;
    if (target) out.set(sheet.attrs.name, target);
  }
  return out;
}

/** from/to/ext를 가진 앵커 노드(twoCellAnchor, oneCellAnchor, objectPr/anchor)를 읽는다. */
export function parseAnchor(node: XmlNode | undefined): DrawingAnchor | null {
  const point = (p: XmlNode | undefined) => {
    if (!p) return undefined;
    const n = (name: string) => Number(child(p, name)?.text ?? 0);
    return { col: n('col'), colOff: n('colOff'), row: n('row'), rowOff: n('rowOff') };
  };
  const from = point(child(node, 'from'));
  if (!from) return null;
  const ext = child(node, 'ext');
  return {
    from,
    to: point(child(node, 'to')),
    ext: ext ? { cx: Number(ext.attrs.cx), cy: Number(ext.attrs.cy) } : undefined,
  };
}
