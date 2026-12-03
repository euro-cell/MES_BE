import { Proto4CellStyle, Proto4Sheet } from './iqc-proto4.types';

// Excel은 데이터가 없는 열과 행도 계속 이어지지만, 화면의 표는 데이터 범위까지만 있다.
// 그림이나 넘치는 글자가 잘리지 않도록 닿는 곳까지 빈 열과 행을 늘린다.

/** 비정상적으로 먼 개체 때문에 표가 지나치게 커지지 않도록 하는 상한 */
const MAX_EXTRA_COLS = 100;
const MAX_EXTRA_ROWS = 500;
const PT_TO_PX = 96 / 72;

/** 한글/한자 등 전각 문자는 글자 크기만큼, 그 외는 0.55배로 어림한 글자 폭(px) */
function estimateTextWidth(text: string, fontSizePt: number): number {
  const px = fontSizePt * PT_TO_PX;
  let width = 0;
  for (const ch of text) width += ch.charCodeAt(0) >= 0x2e80 ? px : px * 0.55;
  return width + 8;
}

/** 줄바꿈 없는 왼쪽 정렬 글자와 그림, 차트, 도형, OLE 개체가 닿는 오른쪽 끝과 아래 끝(px) */
function contentEdges(sheet: Proto4Sheet, styles: Proto4CellStyle[]) {
  let right = 0;
  let bottom = 0;
  for (const box of [...sheet.images, ...sheet.charts, ...sheet.oles, ...sheet.shapes]) {
    right = Math.max(right, box.x + box.w);
    bottom = Math.max(bottom, box.y + box.h);
  }

  const lefts = [0];
  for (const width of sheet.colWidths) lefts.push(lefts[lefts.length - 1] + width);
  const merged = new Set(sheet.merges.map((m) => `${m.r},${m.c}`));
  for (const cell of sheet.cells) {
    const style = styles[cell.s];
    const leftAligned = style.align ? style.align === 'left' : cell.k === 's';
    if (cell.k !== 's' || !cell.v || style.wrap || !leftAligned || merged.has(`${cell.r},${cell.c}`)) continue;
    right = Math.max(right, lefts[cell.c] + estimateTextWidth(cell.v, style.fontSize));
  }
  return { right, bottom };
}

/** colPx, rowPx는 1부터 세는 열과 행의 크기(px) */
export function extendSheet(
  sheet: Proto4Sheet,
  styles: Proto4CellStyle[],
  colPx: (col: number) => number,
  rowPx: (row: number) => number,
): void {
  const { right, bottom } = contentEdges(sheet, styles);
  const grow = (sizes: number[], edge: number, limit: number, size: (n: number) => number) => {
    let total = sizes.reduce((sum, v) => sum + v, 0);
    for (let added = 0; total < edge && added < limit; added++) {
      const next = size(sizes.length + 1);
      sizes.push(next);
      total += next;
    }
  };
  grow(sheet.colWidths, right, MAX_EXTRA_COLS, colPx);
  grow(sheet.rowHeights, bottom, MAX_EXTRA_ROWS, rowPx);
  sheet.colCount = sheet.colWidths.length;
  sheet.rowCount = sheet.rowHeights.length;
}
