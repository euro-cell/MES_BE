import * as ExcelJS from 'exceljs';
import { PreviewStyle, readThemeColors, toPreviewStyle } from './worklog-style.util';

export interface PreviewCell {
  address: string;
  value: string | number | boolean | null;
  isFormula: boolean;
  style?: PreviewStyle;
}

export interface PreviewSheet {
  name: string;
  rows: number;
  cols: number;
  cells: PreviewCell[];
  merges: string[];
  colWidths: (number | null)[];
  rowHeights: (number | null)[];
}

export interface CellPosition {
  row: number;
  col: number;
}

export function parseAddress(address: string): CellPosition {
  const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(address.toUpperCase())!;
  const col = [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0);
  return { row: Number(digits), col };
}

export function toAddress({ row, col }: CellPosition): string {
  let letters = '';
  for (let n = col; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return `${letters}${row}`;
}

function toPreviewValue(value: unknown): PreviewCell['value'] {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const iso = value.toISOString();
    return iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso;
  }
  const object = value as { richText?: { text: string }[]; text?: unknown; result?: unknown; error?: string };
  if (object.richText) return object.richText.map((part) => part.text).join('');
  if (object.text !== undefined) return toPreviewValue(object.text);
  if (object.error) return object.error;
  return toPreviewValue(object.result);
}

function readSheet(sheet: ExcelJS.Worksheet, theme: string[]): PreviewSheet {
  const merges: string[] = (sheet.model as { merges?: string[] }).merges ?? [];
  const mergeEnds = merges.map((range) => parseAddress(range.split(':')[1]));
  const endByStart = new Map(merges.map((range, i) => [range.split(':')[0], mergeEnds[i]]));
  // getColumn이 시트 크기를 늘릴 수 있으므로 먼저 계산한다.
  const rows = Math.max(sheet.rowCount, ...mergeEnds.map((end) => end.row));
  const cols = Math.max(sheet.columnCount, ...mergeEnds.map((end) => end.col));

  const cells: PreviewCell[] = [];
  // 값이 없어도 서식이 있는 칸은 미리보기에 필요하다.
  sheet.eachRow({ includeEmpty: true }, (row) => {
    row.eachCell({ includeEmpty: true }, (cell) => {
      if (cell.isMerged && cell.master.address !== cell.address) return;
      const isFormula = cell.type === ExcelJS.ValueType.Formula;
      const value = toPreviewValue(isFormula ? cell.result : cell.value);

      const end = endByStart.get(cell.address);
      const { row: rowNumber, col } = parseAddress(cell.address);
      const rightCell = end ? sheet.getCell(rowNumber, end.col) : cell;
      const bottomCell = end ? sheet.getCell(end.row, col) : cell;
      const style = toPreviewStyle(cell, theme, rightCell, bottomCell);

      if (value === null && !isFormula && !style) return;
      cells.push({ address: cell.address, value, isFormula, ...(style && { style }) });
    });
  });

  return {
    name: sheet.name,
    rows,
    cols,
    cells,
    merges,
    colWidths: Array.from({ length: cols }, (_, i) => sheet.getColumn(i + 1).width ?? null),
    rowHeights: Array.from({ length: rows }, (_, i) => sheet.findRow(i + 1)?.height ?? null),
  };
}

export async function readWorkbookSheets(buffer: Buffer): Promise<PreviewSheet[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const theme = readThemeColors(workbook);
  return workbook.worksheets.map((sheet) => readSheet(sheet, theme));
}
