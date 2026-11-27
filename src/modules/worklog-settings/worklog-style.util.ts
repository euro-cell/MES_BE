import * as ExcelJS from 'exceljs';

type Side = 'top' | 'right' | 'bottom' | 'left';

/** 미리보기 표시용 서식. 기본값(검정 11pt, 채우기 없음)은 생략한다. */
export interface PreviewStyle {
  bg?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  /** pt */
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  wrap?: boolean;
  /** CSS border 값 */
  border?: Partial<Record<Side, string>>;
}

const BORDER_CSS: Record<string, string> = {
  thin: '1px solid',
  medium: '2px solid',
  thick: '3px solid',
  double: '3px double',
  hair: '1px dotted',
  dotted: '1px dotted',
  dashed: '1px dashed',
  dashDot: '1px dashed',
  dashDotDot: '1px dashed',
  slantDashDot: '1px dashed',
  mediumDashed: '2px dashed',
  mediumDashDot: '2px dashed',
  mediumDashDotDot: '2px dashed',
};

/** 테마 색 번호 순서 (Excel은 XML의 dk1/lt1, dk2/lt2 순서를 뒤집어 번호를 매긴다) */
const THEME_ORDER = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];

export function readThemeColors(workbook: ExcelJS.Workbook): string[] {
  const themes = (workbook.model as unknown as { themes?: Record<string, string> }).themes;
  const xml = themes?.theme1 ?? '';
  return THEME_ORDER.map((name) => {
    const block = new RegExp(`<a:${name}>([\\s\\S]*?)</a:${name}>`).exec(xml)?.[1] ?? '';
    const hex = /(?:srgbClr val|lastClr)="([0-9A-Fa-f]{6})"/.exec(block)?.[1];
    return hex ? `#${hex.toUpperCase()}` : '';
  });
}

/** Excel의 tint: 색상과 채도는 두고 HSL 밝기만 어둡게(음수) 또는 밝게(양수) 조정 */
function applyTint(hex: string, tint: number): string {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(...rgb);
  const min = Math.min(...rgb);
  const lightness = (max + min) / 2;
  const next = tint < 0 ? lightness * (1 + tint) : lightness * (1 - tint) + tint;
  const range = 1 - Math.abs(2 * lightness - 1);
  const scale = range === 0 ? 0 : (1 - Math.abs(2 * next - 1)) / range;
  const channels = rgb.map((c) => Math.round(Math.min(1, Math.max(0, next + (c - lightness) * scale)) * 255));
  return `#${channels.map((c) => c.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function toColor(color: unknown, theme: string[]): string | undefined {
  if (!color) return undefined;
  const { argb, theme: index, indexed, tint } = color as { argb?: string; theme?: number; indexed?: number; tint?: number };
  let hex: string | undefined;
  if (argb) hex = `#${argb.slice(-6).toUpperCase()}`;
  else if (index !== undefined) hex = theme[index] || undefined;
  else if (indexed === 64) hex = '#000000'; // 시스템 전경색. 그 외 색상표 번호는 지원하지 않는다.
  return hex && tint ? applyTint(hex, tint) : hex;
}

/** 병합 영역의 오른쪽과 아래 테두리는 끝 칸에서 읽는다. */
export function toPreviewStyle(
  cell: ExcelJS.Cell,
  theme: string[],
  rightCell: ExcelJS.Cell = cell,
  bottomCell: ExcelJS.Cell = cell,
): PreviewStyle | undefined {
  const style: PreviewStyle = {};
  const { fill, font, alignment } = cell;

  const bg = fill?.type === 'pattern' && fill.pattern === 'solid' ? toColor(fill.fgColor, theme) : undefined;
  if (bg) style.bg = bg;

  const color = toColor(font?.color, theme);
  if (color && color !== '#000000') style.color = color;
  if (font?.bold) style.bold = true;
  if (font?.italic) style.italic = true;
  if (font?.underline && font.underline !== 'none') style.underline = true;
  if (font?.size && font.size !== 11) style.fontSize = font.size;

  const horizontal = alignment?.horizontal;
  if (horizontal === 'left' || horizontal === 'center' || horizontal === 'right') style.align = horizontal;
  if (horizontal === 'centerContinuous') style.align = 'center';
  const vertical = alignment?.vertical;
  if (vertical === 'top' || vertical === 'middle' || vertical === 'bottom') style.valign = vertical;
  if (alignment?.wrapText) style.wrap = true;

  const sources: Record<Side, ExcelJS.Cell> = { top: cell, left: cell, right: rightCell, bottom: bottomCell };
  for (const side of Object.keys(sources) as Side[]) {
    const line = sources[side].border?.[side];
    if (!line?.style) continue;
    const css = `${BORDER_CSS[line.style] ?? '1px solid'} ${toColor(line.color, theme) ?? '#000000'}`;
    style.border = { ...style.border, [side]: css };
  }

  return Object.keys(style).length > 0 ? style : undefined;
}
