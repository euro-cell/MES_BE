import JSZip from 'jszip';
import { child, childrenOf, descendants, val, XmlNode } from './xlsx-xml.util';
import { fillColor } from './xlsx-color.util';
import { DrawingAnchor, parseAnchor, readRels, readSheetPaths, readXml } from './xlsx-zip.util';
import { parseShape } from './xlsx-shape.util';
import { flattenGroup, FULL_RECT, RelativeRect } from './xlsx-group.util';
import { Proto4Axis, Proto4Chart, Proto4Crop, Proto4Series, Proto4SeriesType, Proto4Shape } from './iqc-proto4.types';

export interface ParsedChart {
  anchor: DrawingAnchor;
  chart: Omit<Proto4Chart, 'x' | 'y' | 'w' | 'h'>;
}

export interface ParsedShape {
  anchor: DrawingAnchor;
  rect: RelativeRect;
  shape: Omit<Proto4Shape, 'x' | 'y' | 'w' | 'h'>;
}

export interface ParsedCrop {
  anchor: DrawingAnchor;
  crop: Proto4Crop;
}

/** 그룹 도형 안의 그림. ExcelJS가 제대로 읽지 못해 직접 읽는다. */
export interface ParsedPicture {
  anchor: DrawingAnchor;
  rect: RelativeRect;
  path: string;
  data: Buffer;
  crop: Proto4Crop | null;
}

export interface ParsedDrawing {
  /** 그림이 든 그룹의 앵커. ExcelJS는 그룹의 첫 그림을 그룹 전체 크기로 읽으므로 그 결과를 버려야 한다. */
  pictureGroups: DrawingAnchor[];
  pictures: ParsedPicture[];
  crops: ParsedCrop[];
  charts: ParsedChart[];
  shapes: ParsedShape[];
}

export interface ChartContext {
  /** 테마 색(lt1,dk1,lt2,dk2,accent1~6,...) 6자리 hex */
  themeColors: string[];
  /** 시트의 셀 값. 차트 XML에 캐시가 없을 때만 사용한다. */
  readRef: (formula: string) => { text: string; num: number | null }[];
  formatNumber: (value: number, numFmt: string) => string;
}

const GROUP_TYPES: Record<string, Proto4SeriesType> = {
  barChart: 'bar',
  bar3DChart: 'bar',
  lineChart: 'line',
  line3DChart: 'line',
  areaChart: 'area',
  area3DChart: 'area',
  scatterChart: 'scatter',
  pieChart: 'pie',
  pie3DChart: 'pie',
  doughnutChart: 'doughnut',
};

function richText(title: XmlNode | undefined): string {
  return descendants(child(title, 'tx/rich'), 'p')
    .map((p) =>
      descendants(p, 't')
        .map((t) => t.text)
        .join(''),
    )
    .join('\n');
}

/** cat/val/xVal/yVal 노드의 데이터를 캐시 우선으로 읽는다. */
function readData(node: XmlNode | undefined, ctx: ChartContext) {
  if (!node) return { texts: [] as string[], nums: [] as (number | null)[], numFmt: '' };
  const cache =
    descendants(node, 'numCache')[0] ??
    descendants(node, 'strCache')[0] ??
    descendants(node, 'numLit')[0] ??
    descendants(node, 'strLit')[0] ??
    descendants(node, 'lvl')[0];
  const numFmt = child(cache, 'formatCode')?.text ?? '';
  if (cache) {
    const points = childrenOf(cache, 'pt');
    const count = Number(val(cache, 'ptCount') ?? val(descendants(node, 'multiLvlStrCache')[0], 'ptCount') ?? points.length);
    const texts = new Array<string>(count).fill('');
    const nums = new Array<number | null>(count).fill(null);
    for (const pt of points) {
      const i = Number(pt.attrs.idx);
      const raw = child(pt, 'v')?.text ?? '';
      const num = raw.trim() === '' || Number.isNaN(Number(raw)) ? null : Number(raw);
      nums[i] = num;
      texts[i] = num !== null && numFmt && numFmt !== 'General' ? ctx.formatNumber(num, numFmt) : raw;
    }
    return { texts, nums, numFmt };
  }
  const formula = descendants(node, 'f')[0]?.text;
  const cells = formula ? ctx.readRef(formula) : [];
  return { texts: cells.map((c) => c.text), nums: cells.map((c) => c.num), numFmt };
}

/** 숫자 서식에서 소수 자릿수만 뽑는다. General 등은 null */
function formatDecimals(numFmt: string | undefined): number | null {
  const section = (numFmt ?? '').split(';')[0].replace(/"[^"]*"|\[[^\]]*\]|[_*\\]./g, '');
  if (!/[0#]/.test(section)) return null;
  return section.match(/\.([0#]+)/)?.[1].length ?? 0;
}

function parseAxis(axis: XmlNode | undefined): Proto4Axis {
  const num = (p: string) => {
    const v = val(axis, p);
    return v === undefined ? null : Number(v);
  };
  const numFmt = child(axis, 'numFmt')?.attrs.formatCode;
  return {
    title: richText(child(axis, 'title')),
    min: num('scaling/min'),
    max: num('scaling/max'),
    majorUnit: num('majorUnit'),
    minorUnit: num('minorUnit'),
    decimals: formatDecimals(numFmt),
    percent: !!numFmt?.includes('%'),
    reverse: val(axis, 'scaling/orientation') === 'maxMin',
    log: !!child(axis, 'scaling/logBase'),
    hidden: !axis || val(axis, 'delete') === '1',
    gridlines: !!child(axis, 'majorGridlines'),
    minorGridlines: !!child(axis, 'minorGridlines'),
  };
}

function parseSeries(ser: XmlNode, type: Proto4SeriesType, group: XmlNode, ctx: ChartContext): Proto4Series {
  const spPr = child(ser, 'spPr');
  const order = Number(val(ser, 'idx') ?? 0);
  const accent = (i: number) => `#${ctx.themeColors[4 + (i % 6)] ?? '4472C4'}`;
  const filled = type === 'bar' || type === 'area' || type === 'pie' || type === 'doughnut';
  const lineColor = fillColor(child(spPr, 'ln/solidFill'), ctx.themeColors);
  const areaColor = fillColor(child(spPr, 'solidFill'), ctx.themeColors);
  const markerColor = fillColor(child(ser, 'marker/spPr/solidFill'), ctx.themeColors);
  const color = (filled ? areaColor : (lineColor ?? markerColor)) ?? accent(order);

  const isScatter = type === 'scatter';
  const x = readData(child(ser, isScatter ? 'xVal' : 'cat'), ctx);
  const y = readData(child(ser, isScatter ? 'yVal' : 'val'), ctx);
  const tx = child(ser, 'tx');
  const name = child(tx, 'v')?.text ?? readData(tx, ctx).texts.join(' ');

  const symbol = val(ser, 'marker/symbol');
  const noLine = !!child(spPr, 'ln/noFill') || (isScatter && val(group, 'scatterStyle') === 'marker');

  const out: Proto4Series = {
    type,
    name: name || `계열${order + 1}`,
    color,
    values: y.nums,
    categories: x.texts,
    showLine: !noLine,
    showMarker: symbol !== 'none',
    smooth: val(ser, 'smooth') === '1',
    secondary: false,
    showValues: (val(ser, 'dLbls/showVal') ?? val(group, 'dLbls/showVal')) === '1',
    decimals: formatDecimals(y.numFmt),
  };
  // 분산형의 X가 문자면 Excel처럼 1, 2, 3...을 X값으로 쓴다.
  if (isScatter) {
    const numericX = x.nums.some((n) => n !== null);
    out.xValues = numericX ? x.nums : y.nums.map((_, i) => i + 1);
  }
  // 원형은 조각마다 색이 다르고, 막대는 따로 지정한 막대(dPt)만 계열 색과 다르다.
  const isPie = type === 'pie' || type === 'doughnut';
  const points = childrenOf(ser, 'dPt');
  if (isPie || (type === 'bar' && points.length)) {
    out.pointColors = y.nums.map((_, i) => {
      const point = points.find((p) => Number(val(p, 'idx')) === i);
      return fillColor(child(point, 'spPr/solidFill'), ctx.themeColors) ?? (isPie ? accent(i) : color);
    });
  }
  return out;
}

function parseChart(xml: XmlNode, ctx: ChartContext): ParsedChart['chart'] {
  const chart = child(xml, 'chartSpace/chart');
  const plotArea = child(chart, 'plotArea');
  const axes = (plotArea?.children ?? []).filter((c) => /^(cat|val|date|ser)Ax$/.test(c.name));
  const axisById = new Map(axes.map((a) => [val(a, 'axId'), a]));

  const series: Proto4Series[] = [];
  let xAxis: XmlNode | undefined;
  let yAxis: XmlNode | undefined;
  let y2Axis: XmlNode | undefined;
  let horizontal = false;
  let grouping = '';

  for (const group of plotArea?.children ?? []) {
    const type = GROUP_TYPES[group.name];
    if (!type) continue;
    const [xId, yId] = childrenOf(group, 'axId').map((a) => a.attrs.val);
    const groupY = axisById.get(yId);
    xAxis ??= axisById.get(xId);
    yAxis ??= groupY;
    const secondary = !!groupY && groupY !== yAxis;
    if (secondary) y2Axis = groupY;
    if (type === 'bar') {
      horizontal = val(group, 'barDir') === 'bar';
      grouping = val(group, 'grouping') ?? '';
    }
    for (const ser of childrenOf(group, 'ser')) {
      series.push({ ...parseSeries(ser, type, group, ctx), secondary });
    }
  }

  const titleNode = child(chart, 'title');
  let title = richText(titleNode) || readData(child(titleNode, 'tx'), ctx).texts.join(' ');
  // 제목 노드는 있는데 글자가 없으면 Excel은 단일 계열의 이름을 제목으로 쓴다.
  if (!title && titleNode && series.length === 1) title = series[0].name;

  const legendPos = val(chart, 'legend/legendPos');
  const legend = child(chart, 'legend')
    ? legendPos === 'b'
      ? 'bottom'
      : legendPos === 't'
        ? 'top'
        : legendPos === 'l'
          ? 'left'
          : 'right'
    : null;

  return {
    title,
    legend,
    horizontal,
    stacked: grouping === 'stacked' || grouping === 'percentStacked',
    dataTable: !!child(plotArea, 'dTable'),
    series,
    xAxis: parseAxis(xAxis),
    yAxis: parseAxis(yAxis),
    y2Axis: y2Axis ? parseAxis(y2Axis) : null,
  };
}

/** 그림의 자르기 설정(srcRect, 1/100000 단위). 자르지 않았으면 null */
function parseCrop(picture: XmlNode | undefined): Proto4Crop | null {
  const rect = child(picture, 'blipFill/srcRect');
  if (!rect) return null;
  const [l, t, r, b] = ['l', 't', 'r', 'b'].map((side) => Number(rect.attrs[side] ?? 0) / 100000);
  if (!(l || t || r || b) || l + r >= 1 || t + b >= 1) return null;
  return { l, t, r, b };
}

export interface ParsedChartSheet {
  name: string;
  hidden: boolean;
  /** 숨김 시트를 포함한 통합문서의 시트 순서(0부터) */
  index: number;
  /** 차트 크기(EMU) */
  size: { cx: number; cy: number };
  chart: ParsedChart['chart'];
}

/** 차트만 있는 시트(chartsheet)를 읽는다. ExcelJS는 이 시트를 아예 만들지 않는다. */
export async function parseXlsxChartSheets(zip: JSZip, ctx: ChartContext): Promise<ParsedChartSheet[]> {
  const rels = await readRels(zip, 'xl/workbook.xml');
  const result: ParsedChartSheet[] = [];

  for (const [index, sheet] of descendants(await readXml(zip, 'xl/workbook.xml'), 'sheet').entries()) {
    const rel = rels.get(sheet.attrs.id);
    if (!rel?.type.endsWith('/chartsheet')) continue;
    const drawing = [...(await readRels(zip, rel.target)).values()].find((r) => r.type.endsWith('/drawing'));
    if (!drawing) continue;
    // 차트 시트의 도면은 셀 앵커 대신 절대 위치(absoluteAnchor)를 쓴다.
    const anchor = child(await readXml(zip, drawing.target), 'wsDr/absoluteAnchor');
    const id = descendants(anchor, 'chart')[0]?.attrs.id;
    const target = id ? (await readRels(zip, drawing.target)).get(id)?.target : undefined;
    const chartXml = target ? await readXml(zip, target) : undefined;
    const ext = child(anchor, 'ext');
    if (!chartXml || !ext) continue;
    result.push({
      name: sheet.attrs.name,
      hidden: !!sheet.attrs.state && sheet.attrs.state !== 'visible',
      index,
      size: { cx: Number(ext.attrs.cx), cy: Number(ext.attrs.cy) },
      chart: parseChart(chartXml, ctx),
    });
  }
  return result;
}

/** ExcelJS는 차트와 도형을 버리므로 zip을 직접 열어 시트 이름별 목록을 만든다. */
export async function parseXlsxDrawings(zip: JSZip, ctx: ChartContext): Promise<Map<string, ParsedDrawing>> {
  const result = new Map<string, ParsedDrawing>();

  for (const [sheetName, sheetPath] of await readSheetPaths(zip)) {
    const pictureGroups: DrawingAnchor[] = [];
    const pictures: ParsedPicture[] = [];
    const crops: ParsedCrop[] = [];
    const charts: ParsedChart[] = [];
    const shapes: ParsedShape[] = [];
    for (const drawing of (await readRels(zip, sheetPath)).values()) {
      if (!drawing.type.endsWith('/drawing')) continue;
      const drawingXml = await readXml(zip, drawing.target);
      const drawingRels = await readRels(zip, drawing.target);
      for (const node of child(drawingXml, 'wsDr')?.children ?? []) {
        const anchor = parseAnchor(node);
        if (!anchor) continue;
        const crop = parseCrop(child(node, 'pic'));
        if (crop) crops.push({ anchor, crop });
        const group = child(node, 'grpSp');
        const items = group ? flattenGroup(group) : node.children.map((c) => ({ node: c, rect: FULL_RECT }));
        if (group && items.some((item) => item.node.name === 'pic')) pictureGroups.push(anchor);
        for (const { node: item, rect } of items) {
          const shape = parseShape(item, ctx.themeColors);
          if (shape) shapes.push({ anchor, rect, shape });
          if (!group || item.name !== 'pic') continue;
          const path = drawingRels.get(child(item, 'blipFill/blip')?.attrs.embed ?? '')?.target;
          const data = path ? await zip.file(path)?.async('nodebuffer') : undefined;
          if (path && data) pictures.push({ anchor, rect, path, data, crop: parseCrop(item) });
        }
        for (const ref of descendants(node, 'chart')) {
          const target = drawingRels.get(ref.attrs.id)?.target;
          const chartXml = target ? await readXml(zip, target) : undefined;
          if (chartXml) charts.push({ anchor, chart: parseChart(chartXml, ctx) });
        }
      }
    }
    result.set(sheetName, { pictureGroups, pictures, crops, charts, shapes });
  }
  return result;
}
