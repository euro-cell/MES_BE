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
  /** 아래 첨자, 위 첨자 */
  va?: 'sub' | 'super';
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
  /** 셀에 달린 메모 */
  note?: string;
  /** 조건부 서식의 데이터 막대. ratio는 셀 너비에 대한 길이(0~1) */
  bar?: { ratio: number; color: string; gradient: boolean };
}

export interface Proto4Merge {
  r: number;
  c: number;
  rowSpan: number;
  colSpan: number;
}

/** 그림에서 잘라낸 비율(0~1). 음수는 바깥으로 넓힌 여백 */
export interface Proto4Crop {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** 시트 좌상단 기준 px 좌표. img는 workbook.images의 인덱스 */
export interface Proto4Image {
  img: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 자르지 않은 그림에는 없다. */
  crop?: Proto4Crop;
  /** 브라우저가 그릴 수 없는 그림의 형식(EMF 등). 이때 img는 -1이다. */
  unsupported?: string;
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
  /** 원형의 조각별 색, 또는 개별 지정된 막대 색 */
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
  /** 보조 눈금선 간격. 없으면 주 눈금 간격의 1/5 */
  minorUnit: number | null;
  decimals: number | null;
  percent: boolean;
  reverse: boolean;
  log: boolean;
  hidden: boolean;
  gridlines: boolean;
  minorGridlines: boolean;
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
  /** 차트 아래에 항목별 값을 표로 보여 주는 데이터 표 */
  dataTable: boolean;
  /** 비어 있으면 지원하지 않는 차트 종류 */
  series: Proto4Series[];
  xAxis: Proto4Axis;
  yAxis: Proto4Axis;
  y2Axis: Proto4Axis | null;
}

/** 시트에 그린 도형(직사각형, 텍스트 상자, 선). 위치는 이미지와 같은 px */
export interface Proto4Shape {
  x: number;
  y: number;
  w: number;
  h: number;
  /** line이 아닌 도형은 모두 box(직사각형 또는 타원)로 그린다. */
  kind: 'line' | 'box';
  ellipse: boolean;
  flipH: boolean;
  flipV: boolean;
  /** dash는 DrawingML prstDash 값(solid, dash, sysDash 등) */
  line: { color: string; width: number; dash: string } | null;
  fill: string | null;
  headArrow: boolean;
  tailArrow: boolean;
  vAlign: 'top' | 'middle' | 'bottom';
  wrap: boolean;
  paragraphs: Proto4Paragraph[];
}

export interface Proto4Paragraph {
  align: 'left' | 'center' | 'right';
  runs: Proto4Run[];
}

/** 시트에 삽입된 OLE 개체. 위치는 이미지와 같은 px, preview는 workbook.images의 인덱스(없으면 -1) */
export interface Proto4Ole {
  x: number;
  y: number;
  w: number;
  h: number;
  progId: string;
  icon: boolean;
  preview: number;
  /** 개체 포장기로 첨부한 파일. data는 base64 */
  file: { name: string; mime: string; data: string } | null;
  /** 파일을 담지 않고 연결만 한 개체의 파일 이름. 원본 경로는 내려보내지 않는다. */
  linkName: string | null;
}

export interface Proto4Sheet {
  name: string;
  hidden: boolean;
  rowCount: number;
  colCount: number;
  /** 틀 고정한 행과 열 수. 없으면 0 */
  frozenRows: number;
  frozenCols: number;
  colWidths: number[];
  rowHeights: number[];
  merges: Proto4Merge[];
  cells: Proto4Cell[];
  images: Proto4Image[];
  charts: Proto4Chart[];
  shapes: Proto4Shape[];
  oles: Proto4Ole[];
}

export interface Proto4Workbook {
  styles: Proto4CellStyle[];
  /** data URI. 브라우저가 못 그리는 형식(EMF 등)은 빈 문자열 */
  images: string[];
  sheets: Proto4Sheet[];
}
