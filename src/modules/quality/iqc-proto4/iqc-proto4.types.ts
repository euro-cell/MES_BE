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

/** 시트 좌상단 기준 px 좌표. img는 workbook.images의 인덱스 */
export interface Proto4Image {
  img: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Proto4SeriesType = 'bar' | 'line' | 'area' | 'scatter' | 'pie' | 'doughnut';

export interface Proto4Series {
  type: Proto4SeriesType;
  name: string;
  color: string;
  values: (number | null)[];
  /** 분산형에서만 사용 */
  xValues?: (number | null)[];
  categories: string[];
  /** 원형 계열의 조각별 색 */
  pointColors?: string[];
  showLine: boolean;
  showMarker: boolean;
  smooth: boolean;
  secondary: boolean;
  showValues: boolean;
  decimals: number | null;
}

export interface Proto4Axis {
  title: string;
  min: number | null;
  max: number | null;
  majorUnit: number | null;
  decimals: number | null;
  percent: boolean;
  reverse: boolean;
  log: boolean;
  hidden: boolean;
  gridlines: boolean;
}

/** 위치는 이미지와 같은 시트 좌상단 기준 px */
export interface Proto4Chart {
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  legend: 'top' | 'bottom' | 'left' | 'right' | null;
  horizontal: boolean;
  stacked: boolean;
  /** 비어 있으면 지원하지 않는 차트 종류 */
  series: Proto4Series[];
  xAxis: Proto4Axis;
  yAxis: Proto4Axis;
  y2Axis: Proto4Axis | null;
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
  images: Proto4Image[];
  charts: Proto4Chart[];
}

export interface Proto4Workbook {
  styles: Proto4CellStyle[];
  /** data URI. 브라우저가 못 그리는 형식(EMF 등)은 빈 문자열 */
  images: string[];
  sheets: Proto4Sheet[];
}
