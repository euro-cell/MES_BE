import * as path from 'path';
import JSZip from 'jszip';
import { child, descendants, parseXml, XmlNode } from './xlsx-xml.util';

/** 시트의 앵커 위치. col/row는 0부터, 오프셋과 크기는 EMU */
export interface DrawingAnchor {
  from: { col: number; colOff: number; row: number; rowOff: number };
  to?: { col: number; colOff: number; row: number; rowOff: number };
  ext?: { cx: number; cy: number };
}

/**
 * xlsx를 zip으로 연다. 일부 도구가 만든 파일은 zip 안의 경로 구분자가 역슬래시(xl\media\image1.png)라
 * ExcelJS와 JSZip이 부품을 찾지 못한다. 이 경우 슬래시로 바꿔 다시 묶는다.
 */
export async function openXlsxZip(buffer: Buffer): Promise<{ zip: JSZip; buffer: Buffer }> {
  const zip = await JSZip.loadAsync(buffer);
  if (!Object.keys(zip.files).some((name) => name.includes('\\'))) return { zip, buffer };

  const fixed = new JSZip();
  for (const [name, entry] of Object.entries(zip.files)) {
    if (!entry.dir) fixed.file(name.replace(/\\/g, '/'), await entry.async('nodebuffer'));
  }
  const fixedBuffer = await fixed.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return { zip: fixed, buffer: fixedBuffer };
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
