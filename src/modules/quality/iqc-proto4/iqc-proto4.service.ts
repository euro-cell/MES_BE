import { BadRequestException, Injectable } from '@nestjs/common';
import * as path from 'path';
import * as ExcelJS from 'exceljs';
import { formatCellNumber } from './xlsx-number-format.util';
import JSZip from 'jszip';
import { ChartContext, ParsedChartSheet, parseXlsxChartSheets, parseXlsxDrawings } from './xlsx-chart.util';
import { parseXlsxOles } from './xlsx-ole.util';
import { emfToPng } from './xlsx-emf.util';
import { emfToSvg } from './xlsx-emf-svg.util';
import { conditionalStyles } from './xlsx-conditional.util';
import { RelativeRect } from './xlsx-group.util';
import { extendSheet } from './xlsx-extent.util';
import { DrawingAnchor, openXlsxZip } from './xlsx-zip.util';
import {
  Proto4Border,
  Proto4Cell,
  Proto4CellKind,
  Proto4CellStyle,
  Proto4Image,
  Proto4Merge,
  Proto4Run,
  Proto4Sheet,
  Proto4Workbook,
} from './iqc-proto4.types';

interface ThemeFonts {
  latin: string;
  hangul: string;
}

interface ThemeInfo {
  colors: string[];
  minor: ThemeFonts;
  major: ThemeFonts;
}

const FALLBACK_KOREAN_FONT = '맑은 고딕';
const THEME_COLOR_ORDER = [
  'lt1',
  'dk1',
  'lt2',
  'dk2',
  'accent1',
  'accent2',
  'accent3',
  'accent4',
  'accent5',
  'accent6',
  'hlink',
  'folHlink',
];
const INDEXED_COLORS = [
  '000000',
  'FFFFFF',
  'FF0000',
  '00FF00',
  '0000FF',
  'FFFF00',
  'FF00FF',
  '00FFFF',
  '000000',
  'FFFFFF',
  'FF0000',
  '00FF00',
  '0000FF',
  'FFFF00',
  'FF00FF',
  '00FFFF',
];
const DEFAULT_COL_WIDTH_CHARS = 8.43;
const DEFAULT_ROW_HEIGHT_PT = 15;
const EMU_PER_PX = 9525;
// General 서식 숫자를 열에 맞출 때 쓰는 어림값. 숫자 한 글자 폭(11pt)과 셀 안쪽 여백.
const DIGIT_PX_AT_11PT = 7.5;
const CELL_INSET_PX = 6;
const IMAGE_MIME: Record<string, string> = { png: 'image/png', jpeg: 'image/jpeg', jpg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp' };

/** 브라우저가 그릴 수 있는 data URI. EMF는 PNG로 바꿀 수 있는 것만 돌려준다. */
function imageDataUri(extension: string, buffer: Buffer): string | null {
  if (extension.toLowerCase() === 'emf') {
    const png = emfToPng(buffer);
    if (png) return `data:image/png;base64,${png.toString('base64')}`;
    const svg = emfToSvg(buffer);
    return svg ? `data:image/svg+xml;base64,${svg.toString('base64')}` : null;
  }
  const mime = IMAGE_MIME[extension];
  return mime ? `data:${mime};base64,${buffer.toString('base64')}` : null;
}

/** px 상자 안의 상대 위치를 px 상자로 바꾼다. */
function within(box: { x: number; y: number; w: number; h: number }, rect: RelativeRect) {
  return {
    x: Math.round(box.x + box.w * rect.x),
    y: Math.round(box.y + box.h * rect.y),
    w: Math.round(box.w * rect.w),
    h: Math.round(box.h * rect.h),
  };
}

/** 그릴 수 없어도 자리를 알려야 하는 그림 형식이면 그 이름 */
function unsupportedFormat(extension: string | undefined): string | undefined {
  return extension && /^(emf|wmf)$/i.test(extension) ? extension.toUpperCase() : undefined;
}

/** 메모의 글자. 없으면 undefined */
function noteText(note: ExcelJS.Cell['note'] | undefined): string | undefined {
  const text = typeof note === 'string' ? note : note?.texts?.map((t) => t.text).join('');
  return text?.trim() || undefined;
}

/** 틀 고정한 행과 열 수 */
function frozenPanes(ws: ExcelJS.Worksheet): { frozenRows: number; frozenCols: number } {
  const view = ws.views?.[0];
  if (view?.state !== 'frozen') return { frozenRows: 0, frozenCols: 0 };
  return { frozenRows: view.ySplit ?? 0, frozenCols: view.xSplit ?? 0 };
}

function fixLatin1FileName(originalName: string): string {
  const fixed = Buffer.from(originalName, 'latin1').toString('utf-8');
  return fixed.includes('�') ? originalName : fixed;
}

function parseThemeFonts(xml: string, tag: 'minorFont' | 'majorFont'): ThemeFonts {
  const block = xml.match(new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`))?.[1] ?? '';
  const latin = block.match(/<a:latin[^>]*typeface="([^"]*)"/)?.[1] ?? '';
  const hangul = block.match(/<a:font[^>]*script="Hang"[^>]*typeface="([^"]*)"/)?.[1] ?? '';
  return { latin, hangul };
}

function parseTheme(xml: string | undefined): ThemeInfo {
  const empty: ThemeInfo = {
    colors: [],
    minor: { latin: 'Calibri', hangul: FALLBACK_KOREAN_FONT },
    major: { latin: 'Calibri', hangul: FALLBACK_KOREAN_FONT },
  };
  if (!xml) return empty;

  const byName: Record<string, string> = {};
  const scheme = xml.match(/<a:clrScheme[^>]*>([\s\S]*?)<\/a:clrScheme>/)?.[1] ?? '';
  for (const name of THEME_COLOR_ORDER) {
    const m = scheme.match(new RegExp(`<a:${name}>\\s*<a:(?:sysClr[^>]*lastClr|srgbClr[^>]*val)="([0-9A-Fa-f]{6})"`));
    if (m) byName[name] = m[1];
  }

  return {
    colors: THEME_COLOR_ORDER.map((n) => byName[n] ?? '000000'),
    minor: parseThemeFonts(xml, 'minorFont'),
    major: parseThemeFonts(xml, 'majorFont'),
  };
}

function applyTint(hex: string, tint: number): string {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  let l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;

  const hue = (p: number, q: number, t: number) => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  let rr = l;
  let gg = l;
  let bb = l;
  if (s !== 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    rr = hue(p, q, h + 1 / 3);
    gg = hue(p, q, h);
    bb = hue(p, q, h - 1 / 3);
  }
  const toHex = (n: number) =>
    Math.round(n * 255)
      .toString(16)
      .padStart(2, '0');
  return `${toHex(rr)}${toHex(gg)}${toHex(bb)}`;
}

interface XlsxColor {
  argb?: string;
  theme?: number;
  tint?: number;
  indexed?: number;
}

// ExcelJS 타입 정의에는 tint/indexed가 빠져 있지만 런타임 객체에는 존재한다.
function resolveColor(input: unknown, theme: ThemeInfo): string | null {
  const color = input as XlsxColor | undefined;
  if (!color) return null;
  if (color.argb) return `#${color.argb.slice(-6)}`;
  if (color.theme !== undefined) {
    const base = theme.colors[color.theme];
    if (!base) return null;
    return `#${color.tint ? applyTint(base, color.tint) : base}`;
  }
  if (color.indexed !== undefined) {
    const hex = INDEXED_COLORS[color.indexed];
    return hex ? `#${hex}` : null;
  }
  return null;
}

function buildFontFamily(font: Partial<ExcelJS.Font> | undefined, theme: ThemeInfo): string {
  const scheme = font?.scheme;
  const themeFonts = scheme === 'major' ? theme.major : scheme === 'minor' ? theme.minor : null;
  const names = themeFonts ? [themeFonts.latin, themeFonts.hangul] : [font?.name ?? theme.minor.latin];
  names.push(FALLBACK_KOREAN_FONT);
  const unique = [...new Set(names.filter(Boolean))];
  return `${unique.map((n) => `'${n.replace(/'/g, '')}'`).join(', ')}, sans-serif`;
}

function mapBorder(border: Partial<ExcelJS.Border> | undefined, theme: ThemeInfo): Proto4Border | null {
  if (!border?.style) return null;
  return { style: border.style, color: resolveColor(border.color, theme) ?? '#000000' };
}

function columnIndexFromLetters(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function parseMergeRange(range: string): Proto4Merge | null {
  const m = range.match(/^([A-Za-z]+)(\d+):([A-Za-z]+)(\d+)$/);
  if (!m) return null;
  const c1 = columnIndexFromLetters(m[1]);
  const r1 = Number(m[2]);
  const c2 = columnIndexFromLetters(m[3]);
  const r2 = Number(m[4]);
  return { r: r1 - 1, c: c1 - 1, rowSpan: r2 - r1 + 1, colSpan: c2 - c1 + 1 };
}

// ExcelJS의 cell.value는 0, '', false인 수식 결과를 버린다. cell.result에는 남아 있다.
function cellValue(cell: ExcelJS.Cell): ExcelJS.CellValue {
  if (cell.type !== ExcelJS.ValueType.Formula) return cell.value;
  return { ...(cell.value as ExcelJS.CellFormulaValue), result: cell.result as ExcelJS.CellFormulaValue['result'] };
}

function valueToText(value: ExcelJS.CellValue, numFmt: string | undefined, maxChars?: number): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatCellNumber(value, numFmt, maxChars);
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return formatCellNumber(value, numFmt);
  if ('richText' in value) return value.richText.map((r) => r.text).join('');
  if ('error' in value) return String(value.error);
  if ('formula' in value || 'sharedFormula' in value) {
    return valueToText((value as ExcelJS.CellFormulaValue).result, numFmt, maxChars);
  }
  if ('hyperlink' in value) {
    const text: unknown = value.text;
    if (typeof text === 'string') return text;
    if (typeof text === 'object' && text !== null && 'richText' in text) {
      return (text as ExcelJS.CellRichTextValue).richText.map((r) => r.text).join('');
    }
    return '';
  }
  return '';
}

function valueKind(value: ExcelJS.CellValue): Proto4CellKind {
  if (typeof value === 'number' || value instanceof Date) return 'n';
  if (typeof value === 'boolean') return 'c';
  if (value && typeof value === 'object') {
    if ('error' in value) return 'c';
    if ('formula' in value || 'sharedFormula' in value) return valueKind(value.result);
  }
  return 's';
}

function richTextRuns(value: ExcelJS.CellValue, theme: ThemeInfo): Proto4Run[] | undefined {
  if (!value || typeof value !== 'object' || value instanceof Date || !('richText' in value)) return undefined;
  return value.richText.map((run) => {
    const font = run.font;
    const out: Proto4Run = { t: run.text };
    if (font?.bold) out.b = true;
    if (font?.italic) out.i = true;
    if (font?.underline) out.u = true;
    if (font?.strike) out.st = true;
    if (font?.size) out.size = font.size;
    if (font?.vertAlign === 'subscript') out.va = 'sub';
    if (font?.vertAlign === 'superscript') out.va = 'super';
    const color = resolveColor(font?.color, theme);
    if (color) out.color = color;
    return out;
  });
}

/** 열 너비(px). col은 1부터 */
function columnPx(ws: ExcelJS.Worksheet, col: number): number {
  const column = ws.getColumn(col);
  const width = column.width ?? ws.properties.defaultColWidth ?? DEFAULT_COL_WIDTH_CHARS;
  return column.hidden ? 0 : Math.round(width * 7 + 5);
}

/** 행 높이(px). row는 1부터 */
function rowPx(ws: ExcelJS.Worksheet, rowNumber: number): number {
  const row = ws.findRow(rowNumber);
  const height = row?.height ?? ws.properties.defaultRowHeight ?? DEFAULT_ROW_HEIGHT_PT;
  return row?.hidden ? 0 : Math.round((height * 96) / 72);
}

/** 0부터 세는 열/행 번호를 시트 좌상단 기준 px로 바꾼다. 데이터 범위 밖의 열/행도 지정된 크기를 따른다. */
function sheetPositions(ws: ExcelJS.Worksheet) {
  const sum = (count: number, size: (n: number) => number) => {
    let total = 0;
    for (let n = 1; n <= count; n++) total += size(n);
    return total;
  };
  return {
    colX: (col: number) => sum(col, (n) => columnPx(ws, n)),
    rowY: (row: number) => sum(row, (n) => rowPx(ws, n)),
  };
}

/** 차트 데이터 참조(Sheet!$A$1:$A$5, 괄호로 묶인 여러 범위)의 셀 값을 읽는다. */
function readRef(wb: ExcelJS.Workbook, formula: string): ReturnType<ChartContext['readRef']> {
  const refs = formula.matchAll(/('(?:[^']|'')+'|[^'!,()]+)!\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?/g);
  const out: ReturnType<ChartContext['readRef']> = [];
  for (const [, rawName, c1, r1, c2, r2] of refs) {
    const ws = wb.getWorksheet(rawName.replace(/^'|'$/g, '').replace(/''/g, "'"));
    if (!ws) continue;
    for (let r = Number(r1); r <= Number(r2 ?? r1); r++) {
      for (let c = columnIndexFromLetters(c1); c <= columnIndexFromLetters(c2 ?? c1); c++) {
        const cell = ws.getCell(r, c);
        const raw = cellValue(cell);
        const value =
          raw && typeof raw === 'object' && ('formula' in raw || 'sharedFormula' in raw) ? (raw as ExcelJS.CellFormulaValue).result : raw;
        out.push({ text: valueToText(raw, cell.numFmt), num: typeof value === 'number' ? value : null });
      }
    }
  }
  return out;
}

/** 차트 시트는 차트 크기의 빈 셀 하나 위에 차트를 올린 시트로 만든다. */
function toChartSheet({ name, hidden, size, chart }: ParsedChartSheet): Proto4Sheet {
  const w = Math.round(size.cx / EMU_PER_PX);
  const h = Math.round(size.cy / EMU_PER_PX);
  return {
    name,
    hidden,
    rowCount: 1,
    colCount: 1,
    frozenRows: 0,
    frozenCols: 0,
    colWidths: [w],
    rowHeights: [h],
    merges: [],
    cells: [],
    images: [],
    charts: [{ ...chart, x: 0, y: 0, w, h }],
    shapes: [],
    oles: [],
  };
}

@Injectable()
export class IqcProto4Service {
  async uploadAndParse(file: Express.Multer.File): Promise<{ workbook: Proto4Workbook; fileName: string }> {
    if (!file) {
      throw new BadRequestException('업로드된 파일이 없습니다.');
    }
    const fileName = fixLatin1FileName(file.originalname);
    if (path.extname(fileName).toLowerCase() !== '.xlsx') {
      throw new BadRequestException('xlsx 파일만 업로드할 수 있습니다.');
    }

    const wb = new ExcelJS.Workbook();
    let zip: JSZip;
    try {
      const opened = await openXlsxZip(file.buffer);
      zip = opened.zip;
      await wb.xlsx.load(opened.buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new BadRequestException('xlsx 파일을 읽을 수 없습니다.');
    }

    const themes = (wb as unknown as { _themes?: Record<string, string> })._themes;
    const theme = parseTheme(themes?.theme1);

    const styles: Proto4CellStyle[] = [];
    const styleIndex = new Map<string, number>();
    const internStyle = (style: Proto4CellStyle): number => {
      const key = JSON.stringify(style);
      const found = styleIndex.get(key);
      if (found !== undefined) return found;
      styles.push(style);
      styleIndex.set(key, styles.length - 1);
      return styles.length - 1;
    };

    const sheets = wb.worksheets.map((ws) => this.parseSheet(ws, theme, internStyle));

    // 통합문서 이미지는 한 번만 data URI로 담고 시트에서는 인덱스로 참조한다.
    const images: string[] = [];
    const imageIndex = new Map<string, number>();
    wb.worksheets.forEach((ws, i) => {
      sheets[i].images = this.parseImages(ws, wb, images, imageIndex);
    });

    const oles = await parseXlsxOles(zip);
    const chartContext: ChartContext = {
      themeColors: theme.colors,
      readRef: (formula) => readRef(wb, formula),
      formatNumber: formatCellNumber,
    };
    const drawings = await parseXlsxDrawings(zip, chartContext);
    const groupImageIndex = new Map<string, number>();
    wb.worksheets.forEach((ws, i) => {
      const place = sheetPositions(ws);
      const toBox = ({ from, to, ext }: DrawingAnchor) => {
        const x = place.colX(from.col) + from.colOff / EMU_PER_PX;
        const y = place.rowY(from.row) + from.rowOff / EMU_PER_PX;
        const w = to ? place.colX(to.col) + to.colOff / EMU_PER_PX - x : (ext?.cx ?? 0) / EMU_PER_PX;
        const h = to ? place.rowY(to.row) + to.rowOff / EMU_PER_PX - y : (ext?.cy ?? 0) / EMU_PER_PX;
        return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
      };
      const drawing = drawings.get(ws.name);
      // 그룹 그림은 ExcelJS가 만든 잘못된 것을 빼고 직접 읽은 것을 넣는다.
      for (const anchor of drawing?.pictureGroups ?? []) {
        const box = toBox(anchor);
        const at = sheets[i].images.findIndex((im) => im.x === box.x && im.y === box.y && im.w === box.w && im.h === box.h);
        if (at >= 0) sheets[i].images.splice(at, 1);
      }
      // ExcelJS는 자르기 설정을 버리므로, 위치와 크기가 같은 그림에 차례로 붙인다.
      for (const { anchor, crop } of drawing?.crops ?? []) {
        const box = toBox(anchor);
        const image = sheets[i].images.find((im) => !im.crop && im.x === box.x && im.y === box.y && im.w === box.w && im.h === box.h);
        if (image) image.crop = crop;
      }
      for (const { anchor, rect, path: mediaPath, data, crop } of drawing?.pictures ?? []) {
        let idx = groupImageIndex.get(mediaPath);
        if (idx === undefined) {
          const uri = imageDataUri(path.posix.extname(mediaPath).slice(1), data);
          idx = uri ? images.push(uri) - 1 : -1;
          groupImageIndex.set(mediaPath, idx);
        }
        const box = within(toBox(anchor), rect);
        const unsupported = idx < 0 ? unsupportedFormat(path.posix.extname(mediaPath).slice(1)) : undefined;
        if ((idx >= 0 || unsupported) && box.w > 0 && box.h > 0) {
          sheets[i].images.push({ img: idx, ...box, ...(crop && { crop }), ...(unsupported && { unsupported }) });
        }
      }
      sheets[i].charts = (drawing?.charts ?? []).flatMap(({ anchor, chart }) => {
        const box = toBox(anchor);
        return box.w > 0 && box.h > 0 ? [{ ...chart, ...box }] : [];
      });
      sheets[i].oles = (oles.get(ws.name) ?? []).flatMap(({ anchor, progId, icon, preview, file, linkName }) => {
        const box = toBox(anchor);
        if (box.w <= 0 || box.h <= 0) return [];
        // EMF 같은 형식은 브라우저가 그리지 못하므로 미리보기 없이 내려보낸다.
        const mime = preview ? IMAGE_MIME[preview.ext] : undefined;
        let previewIndex = -1;
        if (preview && mime) {
          images.push(`data:${mime};base64,${preview.data.toString('base64')}`);
          previewIndex = images.length - 1;
        }
        const attachment = file
          ? {
              name: file.name,
              mime: path.extname(file.name).toLowerCase() === '.pdf' ? 'application/pdf' : 'application/octet-stream',
              data: file.data.toString('base64'),
            }
          : null;
        return [{ ...box, progId, icon, preview: previewIndex, file: attachment, linkName: linkName ?? null }];
      });
      // 수직선과 수평선은 폭이나 높이가 0이므로 음수만 버린다.
      sheets[i].shapes = (drawing?.shapes ?? []).flatMap(({ anchor, rect, shape }) => {
        const box = within(toBox(anchor), rect);
        return box.w >= 0 && box.h >= 0 ? [{ ...shape, ...box }] : [];
      });
      extendSheet(
        sheets[i],
        styles,
        (col) => columnPx(ws, col),
        (row) => rowPx(ws, row),
      );
    });
    // 앞에서부터 끼워 넣어야 통합문서의 시트 순서가 유지된다.
    for (const chartSheet of await parseXlsxChartSheets(zip, chartContext)) {
      sheets.splice(chartSheet.index, 0, toChartSheet(chartSheet));
    }
    return { workbook: { styles, images, sheets }, fileName };
  }

  private parseSheet(ws: ExcelJS.Worksheet, theme: ThemeInfo, internStyle: (s: Proto4CellStyle) => number): Proto4Sheet {
    const cells: Proto4Cell[] = [];

    const mergeRanges = ((ws.model as unknown as { merges?: string[] }).merges ?? [])
      .map(parseMergeRange)
      .filter((m): m is Proto4Merge => m !== null);
    const mergeByMaster = new Map(mergeRanges.map((m) => [`${m.r},${m.c}`, m]));

    // 병합 영역의 오른쪽/아래 테두리는 마스터가 아니라 가장자리 셀에 저장되어 있다.
    const edgeBorder = (r: number, c: number, side: 'top' | 'right' | 'bottom' | 'left') =>
      mapBorder(ws.getCell(r + 1, c + 1).style.border?.[side], theme);

    const conditionalStyle = conditionalStyles(ws);

    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        if (cell.master !== cell) return;

        const merge = mergeByMaster.get(`${rowNumber - 1},${colNumber - 1}`);
        let widthPx = 0;
        for (let c = colNumber; c < colNumber + (merge?.colSpan ?? 1); c++) widthPx += columnPx(ws, c);
        const digitPx = (DIGIT_PX_AT_11PT * (cell.style?.font?.size ?? 11)) / 11;
        const value = cellValue(cell);
        const text = valueToText(value, cell.numFmt, Math.floor((widthPx - CELL_INSET_PX) / digitPx));
        const style = cell.style ?? {};
        const conditional = conditionalStyle(rowNumber, colNumber, value, text);
        const baseFill = style.fill?.type === 'pattern' && style.fill.pattern === 'solid' ? resolveColor(style.fill.fgColor, theme) : null;
        const fill = resolveColor(conditional.fill, theme) ?? baseFill;
        const borderTop = mapBorder(style.border?.top, theme);
        const borderLeft = mapBorder(style.border?.left, theme);
        const borderRight = (merge && edgeBorder(merge.r, merge.c + merge.colSpan - 1, 'right')) || mapBorder(style.border?.right, theme);
        const borderBottom =
          (merge && edgeBorder(merge.r + merge.rowSpan - 1, merge.c, 'bottom')) || mapBorder(style.border?.bottom, theme);
        const hasVisualStyle = fill || borderTop || borderRight || borderBottom || borderLeft;
        const note = noteText(cell.note);
        if (text === '' && !hasVisualStyle && !note) return;

        const font = style.font;
        const s = internStyle({
          fontFamily: buildFontFamily(font, theme),
          fontSize: font?.size ?? 11,
          bold: conditional.bold ?? !!font?.bold,
          italic: conditional.italic ?? !!font?.italic,
          underline: !!font?.underline,
          strike: !!font?.strike,
          color: resolveColor(conditional.fontColor, theme) ?? resolveColor(font?.color, theme) ?? '#000000',
          fill,
          borderTop,
          borderRight,
          borderBottom,
          borderLeft,
          align: style.alignment?.horizontal ?? null,
          vAlign: style.alignment?.vertical ?? null,
          wrap: !!style.alignment?.wrapText,
        });
        const out: Proto4Cell = { r: rowNumber - 1, c: colNumber - 1, v: text, s, k: valueKind(value) };
        const runs = richTextRuns(value, theme);
        if (runs) out.runs = runs;
        if (note) out.note = note;
        const barColor = conditional.bar && resolveColor(conditional.bar.color, theme);
        if (conditional.bar && barColor) out.bar = { ratio: conditional.bar.ratio, color: barColor, gradient: conditional.bar.gradient };
        cells.push(out);
      });
    });

    let rowCount = 0;
    let colCount = 0;
    for (const c of cells) {
      rowCount = Math.max(rowCount, c.r + 1);
      colCount = Math.max(colCount, c.c + 1);
    }
    for (const m of mergeRanges) {
      rowCount = Math.max(rowCount, m.r + m.rowSpan);
      colCount = Math.max(colCount, m.c + m.colSpan);
    }

    const colWidths: number[] = [];
    for (let c = 1; c <= colCount; c++) colWidths.push(columnPx(ws, c));

    const rowHeights: number[] = [];
    for (let r = 1; r <= rowCount; r++) rowHeights.push(rowPx(ws, r));

    return {
      name: ws.name,
      hidden: ws.state !== 'visible',
      rowCount,
      colCount,
      ...frozenPanes(ws),
      colWidths,
      rowHeights,
      merges: mergeRanges,
      cells,
      images: [],
      charts: [],
      shapes: [],
      oles: [],
    };
  }

  private parseImages(ws: ExcelJS.Worksheet, wb: ExcelJS.Workbook, images: string[], imageIndex: Map<string, number>): Proto4Image[] {
    const { colX, rowY } = sheetPositions(ws);

    const out: Proto4Image[] = [];
    for (const item of ws.getImages()) {
      const media = wb.getImage(Number(item.imageId));
      let idx = imageIndex.get(item.imageId);
      if (idx === undefined) {
        const uri = media?.buffer ? imageDataUri(media.extension, Buffer.from(media.buffer)) : null;
        idx = uri ? images.push(uri) - 1 : -1;
        imageIndex.set(item.imageId, idx);
      }
      // 벡터 EMF처럼 그릴 수 없는 그림은 빈칸으로 두지 않고 자리를 알려 준다.
      const unsupported = idx < 0 ? unsupportedFormat(media?.extension) : undefined;
      if (idx < 0 && !unsupported) continue;

      const range = item.range as unknown as {
        tl: { nativeCol: number; nativeRow: number; nativeColOff: number; nativeRowOff: number };
        br?: { nativeCol: number; nativeRow: number; nativeColOff: number; nativeRowOff: number };
        ext?: { width: number; height: number };
      };
      const x = colX(range.tl.nativeCol) + range.tl.nativeColOff / EMU_PER_PX;
      const y = rowY(range.tl.nativeRow) + range.tl.nativeRowOff / EMU_PER_PX;
      let w: number;
      let h: number;
      if (range.br) {
        w = colX(range.br.nativeCol) + range.br.nativeColOff / EMU_PER_PX - x;
        h = rowY(range.br.nativeRow) + range.br.nativeRowOff / EMU_PER_PX - y;
      } else if (range.ext) {
        w = range.ext.width;
        h = range.ext.height;
      } else continue;
      if (w <= 0 || h <= 0) continue;
      out.push({ img: idx, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), ...(unsupported && { unsupported }) });
    }
    return out;
  }
}
