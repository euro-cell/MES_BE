export interface Proto4Border {
  style: string;
  color: string;
}

export interface Proto4CellStyle {
  fontFamily: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color: string;
  fill: string | null;
  borderTop: Proto4Border | null;
  borderRight: Proto4Border | null;
  borderBottom: Proto4Border | null;
  borderLeft: Proto4Border | null;
  align: string | null;
  vAlign: string | null;
  wrap: boolean;
}

export interface Proto4Run {
  t: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  st?: boolean;
  color?: string;
  size?: number;
}

/** n: 숫자/날짜, s: 문자, c: 불리언/오류(Excel 기본 가운데 정렬) */
export type Proto4CellKind = 'n' | 's' | 'c';

export interface Proto4Cell {
  r: number;
  c: number;
  v: string;
  s: number;
  k: Proto4CellKind;
  runs?: Proto4Run[];
}

export interface Proto4Merge {
  r: number;
  c: number;
  rowSpan: number;
  colSpan: number;
}

export interface Proto4Sheet {
  name: string;
  hidden: boolean;
  rowCount: number;
  colCount: number;
  colWidths: number[];
  rowHeights: number[];
  merges: Proto4Merge[];
  cells: Proto4Cell[];
}

export interface Proto4Workbook {
  styles: Proto4CellStyle[];
  sheets: Proto4Sheet[];
}
