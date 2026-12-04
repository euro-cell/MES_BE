import * as ExcelJS from 'exceljs';

// 조건부 서식은 IQC와 워크시트 파일에서 쓰는 규칙만 지원한다.
// 특정 텍스트 포함, 셀 값 비교, 자기 셀을 상수와 비교하는 수식(AND), 데이터 막대

type Scalar = number | string | boolean | null;

export interface ConditionalStyle {
  fill?: Partial<ExcelJS.Color>;
  fontColor?: Partial<ExcelJS.Color>;
  bold?: boolean;
  italic?: boolean;
  /** 데이터 막대. ratio는 셀 너비에 대한 막대 길이(0~1) */
  bar?: { ratio: number; color: Partial<ExcelJS.Color>; gradient: boolean };
}

interface RawRule {
  type: string;
  operator?: string;
  priority: number;
  formulae?: string[];
  style?: Partial<ExcelJS.Style>;
  cfvo?: { type: string; value?: number }[];
  color?: Partial<ExcelJS.Color>;
  minLength?: number;
  maxLength?: number;
  gradient?: boolean;
}

/** 1부터 세는 [시작 행, 시작 열, 끝 행, 끝 열] */
type Range = [number, number, number, number];

interface Rule {
  ranges: Range[];
  priority: number;
  apply: (value: Scalar, text: string, out: ConditionalStyle) => void;
}

const COMPARE: Record<string, (a: number, b: number) => boolean> = {
  '>': (a, b) => a > b,
  '>=': (a, b) => a >= b,
  '<': (a, b) => a < b,
  '<=': (a, b) => a <= b,
  '=': (a, b) => a === b,
  '<>': (a, b) => a !== b,
};

const OPERATORS: Record<string, string> = {
  greaterThan: '>',
  greaterThanOrEqual: '>=',
  lessThan: '<',
  lessThanOrEqual: '<=',
  equal: '=',
  notEqual: '<>',
};

function columnNumber(letters: string): number {
  return [...letters].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
}

/** "A1:B3 D5" 같은 공백으로 구분된 범위 목록 */
function parseRanges(ref: string): Range[] {
  return [...ref.matchAll(/\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?/g)].map(([, c1, r1, c2, r2]) => [
    Number(r1),
    columnNumber(c1),
    Number(r2 ?? r1),
    columnNumber(c2 ?? c1),
  ]);
}

/** 수식의 상수(숫자, TRUE/FALSE, "문자"). 셀 참조 같은 그 밖의 식은 undefined */
function constant(formula: string | undefined): Scalar | undefined {
  const text = String(formula ?? '').trim();
  if (/^".*"$/.test(text)) return text.slice(1, -1).replace(/""/g, '"');
  if (/^(TRUE|FALSE)$/i.test(text)) return text.toUpperCase() === 'TRUE';
  return text !== '' && Number.isFinite(Number(text)) ? Number(text) : undefined;
}

/** 셀 값 비교(cellIs) 조건. 지원하지 않는 형태면 null */
function cellIsTest({ operator = '', formulae = [] }: RawRule): ((value: Scalar) => boolean) | null {
  const [a, b] = formulae.map(constant);
  if (a === undefined) return null;
  if (operator === 'between' || operator === 'notBetween') {
    if (typeof a !== 'number' || typeof b !== 'number') return null;
    return (v) => typeof v === 'number' && (v >= Math.min(a, b) && v <= Math.max(a, b)) === (operator === 'between');
  }
  const symbol = OPERATORS[operator];
  if (!symbol) return null;
  if (typeof a === 'number') return (v) => typeof v === 'number' && COMPARE[symbol](v, a);
  if (symbol !== '=' && symbol !== '<>') return null;
  const same = (v: Scalar) => (typeof a === 'string' && typeof v === 'string' ? v.toLowerCase() === a.toLowerCase() : v === a);
  return (v) => same(v) === (symbol === '=');
}

/** AND(J48>=2.54, J48<2.55)처럼 범위의 첫 셀(상대 참조)을 숫자와 비교하는 수식. 그 밖은 null */
function selfCompareTest({ formulae = [] }: RawRule, [row, col]: Range): ((value: Scalar) => boolean) | null {
  const body = formulae[0]?.match(/^AND\((.*)\)$/i)?.[1];
  if (!body) return null;
  const tests: ((v: number) => boolean)[] = [];
  for (const part of body.split(',')) {
    const m = part.trim().match(/^([A-Z]+)(\d+)\s*(>=|<=|<>|>|<|=)\s*(-?\d+(?:\.\d+)?)$/);
    if (!m || columnNumber(m[1]) !== col || Number(m[2]) !== row) return null;
    tests.push((v) => COMPARE[m[3]](v, Number(m[4])));
  }
  return (v) => typeof v === 'number' && tests.every((test) => test(v));
}

function styleRule(matches: (value: Scalar, text: string) => boolean, style: Partial<ExcelJS.Style>): Rule['apply'] {
  return (value, text, out) => {
    if (!matches(value, text)) return;
    out.fill ??= style.fill?.type === 'pattern' ? (style.fill.bgColor ?? style.fill.fgColor) : undefined;
    out.fontColor ??= style.font?.color;
    out.bold ??= style.font?.bold;
    out.italic ??= style.font?.italic;
  };
}

function numbersIn(ws: ExcelJS.Worksheet, ranges: Range[]): number[] {
  const out: number[] = [];
  for (const [r1, c1, r2, c2] of ranges) {
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const cell = ws.findCell(r, c);
        const value: unknown = cell?.type === ExcelJS.ValueType.Formula ? cell.result : cell?.value;
        if (typeof value === 'number') out.push(value);
      }
    }
  }
  return out;
}

/** 데이터 막대. 최솟값/최댓값 또는 지정한 숫자를 기준으로 길이를 정한다. */
function dataBarRule(ws: ExcelJS.Worksheet, ranges: Range[], rule: RawRule): Rule['apply'] | null {
  const { color } = rule;
  const values = numbersIn(ws, ranges);
  if (!color || !values.length) return null;
  const bound = (index: number, fallback: number) => {
    const cfvo = rule.cfvo?.[index];
    return cfvo?.type === 'num' ? Number(cfvo.value) : fallback;
  };
  const low = bound(
    0,
    values.reduce((a, b) => Math.min(a, b)),
  );
  const high = bound(
    1,
    values.reduce((a, b) => Math.max(a, b)),
  );
  const minLength = (rule.minLength ?? 10) / 100;
  const maxLength = (rule.maxLength ?? 90) / 100;
  return (value, _text, out) => {
    if (typeof value !== 'number') return;
    const position = high > low ? Math.min(1, Math.max(0, (value - low) / (high - low))) : 1;
    out.bar ??= { ratio: minLength + position * (maxLength - minLength), color, gradient: rule.gradient !== false };
  };
}

function toApply(ws: ExcelJS.Worksheet, ranges: Range[], rule: RawRule): Rule['apply'] | null {
  if (rule.type === 'dataBar') return dataBarRule(ws, ranges, rule);
  if (!rule.style) return null;
  if (rule.type === 'containsText' && rule.operator === 'containsText') {
    // ExcelJS는 text 속성을 버리므로 수식 NOT(ISERROR(SEARCH("합",A1)))에서 꺼낸다.
    const search = rule.formulae?.[0]
      ?.match(/SEARCH\("((?:[^"]|"")*)"/)?.[1]
      ?.replace(/""/g, '"')
      .toLowerCase();
    return search ? styleRule((_value, text) => text.toLowerCase().includes(search), rule.style) : null;
  }
  const test = rule.type === 'cellIs' ? cellIsTest(rule) : rule.type === 'expression' ? selfCompareTest(rule, ranges[0]) : null;
  return test ? styleRule((value) => test(value), rule.style) : null;
}

/** 셀 위치, 값, 표시 글자를 받아 적용할 조건부 서식을 돌려주는 함수를 만든다. row, col은 1부터 */
export function conditionalStyles(ws: ExcelJS.Worksheet): (row: number, col: number, value: unknown, text: string) => ConditionalStyle {
  const formats = (ws as unknown as { conditionalFormattings?: ExcelJS.ConditionalFormattingOptions[] }).conditionalFormattings ?? [];
  const rules: Rule[] = [];
  for (const { ref, rules: list } of formats) {
    const ranges = parseRanges(ref);
    if (!ranges.length) continue;
    for (const rule of list) {
      const raw = rule as unknown as RawRule;
      const apply = toApply(ws, ranges, raw);
      if (apply) rules.push({ ranges, priority: raw.priority, apply });
    }
  }
  // 우선순위 숫자가 작은 규칙이 먼저다.
  rules.sort((a, b) => a.priority - b.priority);

  return (row, col, value, text) => {
    const out: ConditionalStyle = {};
    if (!text) return out;
    // 수식 셀은 계산 결과로 비교한다.
    const raw = value && typeof value === 'object' && 'result' in value ? (value as { result?: unknown }).result : value;
    const scalar = typeof raw === 'number' || typeof raw === 'boolean' || typeof raw === 'string' ? raw : null;
    for (const rule of rules) {
      if (rule.ranges.some(([r1, c1, r2, c2]) => row >= r1 && row <= r2 && col >= c1 && col <= c2)) rule.apply(scalar, text, out);
    }
    return out;
  };
}
