import * as ExcelJS from 'exceljs';

// 조건부 서식은 IQC 파일에서 쓰는 "특정 텍스트 포함" 규칙만 지원한다.

interface TextRule {
  /** 1부터 세는 [시작 행, 시작 열, 끝 행, 끝 열] */
  ranges: number[][];
  search: string;
  priority: number;
  style: Partial<ExcelJS.Style>;
}

export interface ConditionalStyle {
  fill?: Partial<ExcelJS.Color>;
  fontColor?: Partial<ExcelJS.Color>;
  bold?: boolean;
}

function columnNumber(letters: string): number {
  return [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
}

/** "A1:B3 D5" 같은 공백으로 구분된 범위 목록 */
function parseRanges(ref: string): number[][] {
  return [...ref.matchAll(/\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?/g)].map(([, c1, r1, c2, r2]) => [
    Number(r1),
    columnNumber(c1),
    Number(r2 ?? r1),
    columnNumber(c2 ?? c1),
  ]);
}

/** 셀 위치와 표시 글자를 받아 적용할 조건부 서식을 돌려주는 함수를 만든다. row, col은 1부터 */
export function conditionalStyles(ws: ExcelJS.Worksheet): (row: number, col: number, text: string) => ConditionalStyle {
  const formats = (ws as unknown as { conditionalFormattings?: ExcelJS.ConditionalFormattingOptions[] }).conditionalFormattings ?? [];
  const rules: TextRule[] = [];
  for (const { ref, rules: list } of formats) {
    for (const rule of list) {
      const raw = rule as unknown as { type: string; operator?: string; formulae?: string[]; style?: Partial<ExcelJS.Style> };
      if (raw.type !== 'containsText' || raw.operator !== 'containsText' || !raw.style) continue;
      // ExcelJS는 text 속성을 버리므로 수식 NOT(ISERROR(SEARCH("합",A1)))에서 꺼낸다.
      const search = raw.formulae?.[0]?.match(/SEARCH\("((?:[^"]|"")*)"/)?.[1]?.replace(/""/g, '"');
      if (search) rules.push({ ranges: parseRanges(ref), search: search.toLowerCase(), priority: rule.priority, style: raw.style });
    }
  }
  // 우선순위 숫자가 작은 규칙이 먼저다.
  rules.sort((a, b) => a.priority - b.priority);

  return (row, col, text) => {
    const out: ConditionalStyle = {};
    if (!text) return out;
    const lower = text.toLowerCase();
    for (const rule of rules) {
      if (!lower.includes(rule.search)) continue;
      if (!rule.ranges.some(([r1, c1, r2, c2]) => row >= r1 && row <= r2 && col >= c1 && col <= c2)) continue;
      const fill = rule.style.fill?.type === 'pattern' ? (rule.style.fill.bgColor ?? rule.style.fill.fgColor) : undefined;
      out.fill ??= fill;
      out.fontColor ??= rule.style.font?.color;
      out.bold ??= rule.style.font?.bold;
    }
    return out;
  };
}
