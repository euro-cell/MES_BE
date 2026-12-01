import { child, childrenOf, val, XmlNode } from './xlsx-xml.util';
import { fillColor } from './xlsx-color.util';
import { Proto4Paragraph, Proto4Run, Proto4Shape } from './iqc-proto4.types';

const EMU_PER_PX = 9525;
const ALIGN: Record<string, Proto4Paragraph['align']> = { l: 'left', ctr: 'center', r: 'right' };
const VERTICAL_ALIGN: Record<string, Proto4Shape['vAlign']> = { t: 'top', ctr: 'middle', b: 'bottom' };

function parseLine(spPr: XmlNode | undefined, style: XmlNode | undefined, themeColors: string[]): Proto4Shape['line'] {
  const ln = child(spPr, 'ln');
  if (child(ln, 'noFill')) return null;
  // 선 색을 직접 지정하지 않은 도형은 도형 스타일(lnRef)의 색을 쓴다.
  const ref = child(style, 'lnRef');
  const color = fillColor(child(ln, 'solidFill'), themeColors) ?? (Number(ref?.attrs.idx) > 0 ? fillColor(ref, themeColors) : null);
  if (!color) return null;
  return { color, width: Number(ln?.attrs.w ?? EMU_PER_PX) / EMU_PER_PX, dash: val(ln, 'prstDash') ?? 'solid' };
}

function parseFill(spPr: XmlNode | undefined, style: XmlNode | undefined, themeColors: string[]): string | null {
  if (child(spPr, 'noFill')) return null;
  const ref = child(style, 'fillRef');
  return fillColor(child(spPr, 'solidFill'), themeColors) ?? (Number(ref?.attrs.idx) > 0 ? fillColor(ref, themeColors) : null);
}

function parseParagraphs(txBody: XmlNode | undefined, defaultColor: string, themeColors: string[]): Proto4Paragraph[] {
  const paragraphs = childrenOf(txBody, 'p').map((p) => {
    const runs: Proto4Run[] = [];
    for (const node of p.children) {
      if (node.name === 'br') runs.push({ t: '\n' });
      if (node.name !== 'r' && node.name !== 'fld') continue;
      const rPr = child(node, 'rPr');
      const run: Proto4Run = {
        t: child(node, 't')?.text ?? '',
        color: fillColor(child(rPr, 'solidFill'), themeColors) ?? defaultColor,
        size: Number(rPr?.attrs.sz ?? 1100) / 100,
      };
      if (rPr?.attrs.b === '1') run.b = true;
      if (rPr?.attrs.i === '1') run.i = true;
      if (rPr?.attrs.u && rPr.attrs.u !== 'none') run.u = true;
      runs.push(run);
    }
    return { align: ALIGN[child(p, 'pPr')?.attrs.algn ?? 'l'] ?? 'left', runs };
  });
  return paragraphs.some((p) => p.runs.length) ? paragraphs : [];
}

/** 앵커 안의 도형(sp)이나 연결선(cxnSp)을 읽는다. 그룹 도형은 지원하지 않는다. */
export function parseShape(anchor: XmlNode, themeColors: string[]): Omit<Proto4Shape, 'x' | 'y' | 'w' | 'h'> | null {
  const node = anchor.children.find((c) => c.name === 'sp' || c.name === 'cxnSp');
  if (!node) return null;
  const spPr = child(node, 'spPr');
  const style = child(node, 'style');
  const txBody = child(node, 'txBody');
  const geometry = child(spPr, 'prstGeom')?.attrs.prst ?? 'rect';
  const isLine = node.name === 'cxnSp' || geometry === 'line';
  const arrow = (end: 'headEnd' | 'tailEnd') => (child(spPr, `ln/${end}`)?.attrs.type ?? 'none') !== 'none';
  const textColor = fillColor(child(style, 'fontRef'), themeColors) ?? '#000000';
  const xfrm = child(spPr, 'xfrm');

  return {
    kind: isLine ? 'line' : 'box',
    ellipse: geometry === 'ellipse',
    flipH: xfrm?.attrs.flipH === '1',
    flipV: xfrm?.attrs.flipV === '1',
    line: parseLine(spPr, style, themeColors),
    fill: isLine ? null : parseFill(spPr, style, themeColors),
    headArrow: arrow('headEnd'),
    tailArrow: arrow('tailEnd'),
    vAlign: VERTICAL_ALIGN[child(txBody, 'bodyPr')?.attrs.anchor ?? 't'] ?? 'top',
    wrap: child(txBody, 'bodyPr')?.attrs.wrap !== 'none',
    paragraphs: parseParagraphs(txBody, textColor, themeColors),
  };
}
