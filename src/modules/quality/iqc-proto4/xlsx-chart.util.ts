import * as path from 'path';
import JSZip from 'jszip';
import { child, childrenOf, descendants, parseXml, val, XmlNode } from './xlsx-xml.util';
import { Proto4Axis, Proto4Chart, Proto4Series, Proto4SeriesType } from './iqc-proto4.types';

/** 시트의 앵커 위치. col/row는 0부터, 오프셋과 크기는 EMU */
export interface ChartAnchor {
  from: { col: number; colOff: number; row: number; rowOff: number };
  to?: { col: number; colOff: number; row: number; rowOff: number };
  ext?: { cx: number; cy: number };
}

export interface ParsedChart {
  anchor: ChartAnchor;
  chart: Omit<Proto4Chart, 'x' | 'y' | 'w' | 'h'>;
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

const SCHEME_INDEX: Record<string, number> = {
  lt1: 0,
  bg1: 0,
  dk1: 1,
  tx1: 1,
  lt2: 2,
  bg2: 2,
  dk2: 3,
  tx2: 3,
  accent1: 4,
  accent2: 5,
  accent3: 6,
  accent4: 7,
  accent5: 8,
  accent6: 9,
};

async function readXml(zip: JSZip, file: string): Promise<XmlNode | undefined> {
  const entry = zip.file(file);
  return entry ? parseXml(await entry.async('string')) : undefined;
}

async function readRels(zip: JSZip, file: string): Promise<Map<string, { type: string; target: string }>> {
  const dir = path.posix.dirname(file);
  const xml = await readXml(zip, `${dir}/_rels/${path.posix.basename(file)}.rels`);
  return new Map(
    descendants(xml, 'Relationship').map((r) => {
      const target = r.attrs.Target.startsWith('/') ? r.attrs.Target.slice(1) : path.posix.join(dir, r.attrs.Target);
      return [r.attrs.Id, { type: r.attrs.Type, target }];
    }),
  );
}

function adjustLuminance(hex: string, mod: number, off: number): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const s = max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max !== min) {
    if (max === r) h = ((g - b) / (max - min) + 6) % 6;
    else if (max === g) h = (b - r) / (max - min) + 2;
    else h = (r - g) / (max - min) + 4;
  }
  const nl = Math.min(1, Math.max(0, l * mod + off));
  const c = (1 - Math.abs(2 * nl - 1)) * s;
  const x = c * (1 - Math.abs((h % 2) - 1));
  const rgb = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][Math.floor(h) % 6];
  return rgb
    .map((v) =>
      Math.round((v + nl - c / 2) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
}

function fillColor(fill: XmlNode | undefined, themeColors: string[]): string | null {
  const node = fill?.children[0];
  if (!node) return null;
  let base: string | undefined;
  if (node.name === 'srgbClr') base = node.attrs.val;
  else if (node.name === 'sysClr') base = node.attrs.lastClr;
  else if (node.name === 'schemeClr') base = themeColors[SCHEME_INDEX[node.attrs.val]];
  if (!base) return null;
  const mod = val(node, 'lumMod');
  const off = val(node, 'lumOff');
  if (mod || off) base = adjustLuminance(base, mod ? Number(mod) / 100000 : 1, off ? Number(off) / 100000 : 0);
  return `#${base}`;
}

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
    decimals: formatDecimals(numFmt),
    percent: !!numFmt?.includes('%'),
    reverse: val(axis, 'scaling/orientation') === 'maxMin',
    log: !!child(axis, 'scaling/logBase'),
    hidden: !axis || val(axis, 'delete') === '1',
    gridlines: !!child(axis, 'majorGridlines'),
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
  if (type === 'pie' || type === 'doughnut') {
    const points = childrenOf(ser, 'dPt');
    out.pointColors = y.nums.map((_, i) => {
      const point = points.find((p) => Number(val(p, 'idx')) === i);
      return fillColor(child(point, 'spPr/solidFill'), ctx.themeColors) ?? accent(i);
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
    series,
    xAxis: parseAxis(xAxis),
    yAxis: parseAxis(yAxis),
    y2Axis: y2Axis ? parseAxis(y2Axis) : null,
  };
}

function parseAnchor(node: XmlNode): ChartAnchor | null {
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

/** ExcelJS는 차트를 버리므로 zip을 직접 열어 시트 이름별 차트 목록을 만든다. */
export async function parseXlsxCharts(buffer: Buffer, ctx: ChartContext): Promise<Map<string, ParsedChart[]>> {
  const zip = await JSZip.loadAsync(buffer);
  const result = new Map<string, ParsedChart[]>();
  const workbook = await readXml(zip, 'xl/workbook.xml');
  const workbookRels = await readRels(zip, 'xl/workbook.xml');

  for (const sheet of descendants(workbook, 'sheet')) {
    const sheetPath = workbookRels.get(sheet.attrs.id)?.target;
    if (!sheetPath) continue;
    const charts: ParsedChart[] = [];
    for (const drawing of (await readRels(zip, sheetPath)).values()) {
      if (!drawing.type.endsWith('/drawing')) continue;
      const drawingXml = await readXml(zip, drawing.target);
      const drawingRels = await readRels(zip, drawing.target);
      for (const node of child(drawingXml, 'wsDr')?.children ?? []) {
        const anchor = parseAnchor(node);
        if (!anchor) continue;
        for (const ref of descendants(node, 'chart')) {
          const target = drawingRels.get(ref.attrs.id)?.target;
          const chartXml = target ? await readXml(zip, target) : undefined;
          if (chartXml) charts.push({ anchor, chart: parseChart(chartXml, ctx) });
        }
      }
    }
    result.set(sheet.attrs.name, charts);
  }
  return result;
}
