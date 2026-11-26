type Token = { type: 'lit'; text: string } | { type: 'sym'; ch: string };

function tokenize(section: string): Token[] {
  const tokens: Token[] = [];
  for (let i = 0; i < section.length; i++) {
    const ch = section[i];
    if (ch === '"') {
      const end = section.indexOf('"', i + 1);
      const stop = end === -1 ? section.length : end;
      tokens.push({ type: 'lit', text: section.slice(i + 1, stop) });
      i = stop;
    } else if (ch === '\\') {
      if (i + 1 < section.length) tokens.push({ type: 'lit', text: section[i + 1] });
      i++;
    } else if (ch === '_') {
      tokens.push({ type: 'lit', text: ' ' });
      i++;
    } else if (ch === '*') {
      i++;
    } else if (ch === '[') {
      const end = section.indexOf(']', i);
      const stop = end === -1 ? section.length : end;
      const inner = section.slice(i + 1, stop);
      const currency = inner.match(/^\$([^-]*)/);
      if (currency && currency[1]) tokens.push({ type: 'lit', text: currency[1] });
      i = stop;
    } else {
      tokens.push({ type: 'sym', ch });
    }
  }
  return tokens;
}

function pickSection(fmt: string, value: number): { section: string; useAbs: boolean } {
  const sections = fmt.split(';');
  if (sections.length >= 3 && value === 0) return { section: sections[2], useAbs: true };
  if (sections.length >= 2 && value < 0) return { section: sections[1], useAbs: true };
  return { section: sections[0], useAbs: false };
}

/** Excel처럼 유효숫자 15자리 기준으로 반올림한다. toFixed만 쓰면 194.54999999999998이 194.5가 된다. */
function roundFixed(v: number, decimals: number): string {
  const [mant, exp = '0'] = String(Number(Math.abs(v).toPrecision(15))).split('e');
  const shifted = Math.round(Number(`${mant}e${Number(exp) + decimals}`));
  const rounded = Number(`${shifted}e${-decimals}`);
  return (v < 0 ? -rounded : rounded).toFixed(decimals);
}

function scientific(v: number, digits: number): string {
  const [mant, exp] = v.toExponential(digits).split('e');
  const trimmed = mant.includes('.') ? mant.replace(/\.?0+$/, '') : mant;
  return `${trimmed}E${exp[0]}${exp.slice(1).padStart(2, '0')}`;
}

// maxChars를 주면 Excel의 General 서식처럼 열 너비에 맞춰 자릿수를 줄인다.
function generalNumber(v: number, maxChars = Infinity): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  const inFixedRange = abs >= 1e-9 && abs < 1e11;
  const full = inFixedRange ? String(Number(v.toPrecision(10))) : scientific(v, 4);
  if (full.length <= maxChars) return full;

  if (abs >= 1e-4 && abs < 1e11) {
    for (let d = 9; d >= 0; d--) {
      const text = String(Number(roundFixed(v, d)));
      if (text.length <= maxChars && text !== '0') return text;
    }
  }
  for (let d = 4; d >= 0; d--) {
    const text = scientific(v, d);
    if (text.length <= maxChars) return text;
  }
  return '#'.repeat(Math.max(maxChars, 1));
}

const PLACEHOLDER = /[0#?]/;

function formatNumeric(value: number, section: string): string {
  const tokens = tokenize(section);
  const percent = tokens.some((t) => t.type === 'sym' && t.ch === '%');
  const v = percent ? value * 100 : value;

  const sciIdx = tokens.findIndex((t) => t.type === 'sym' && (t.ch === 'E' || t.ch === 'e'));
  const firstPh = tokens.findIndex((t) => t.type === 'sym' && PLACEHOLDER.test(t.ch));
  if (firstPh === -1) {
    return tokens.map((t) => (t.type === 'lit' ? t.text : t.ch)).join('');
  }
  let lastPh = firstPh;
  tokens.forEach((t, i) => {
    if (t.type === 'sym' && PLACEHOLDER.test(t.ch) && (sciIdx === -1 || i < sciIdx)) lastPh = i;
  });

  const dotIdx = tokens.findIndex((t, i) => t.type === 'sym' && t.ch === '.' && i > firstPh && i < lastPh);
  let decimals = 0;
  let minInt = 0;
  let thousands = false;
  tokens.forEach((t, i) => {
    if (t.type !== 'sym' || i < firstPh || i > lastPh) return;
    if (t.ch === ',') thousands = true;
    else if (PLACEHOLDER.test(t.ch)) {
      if (dotIdx !== -1 && i > dotIdx) decimals++;
      else if (t.ch === '0') minInt++;
    }
  });

  const prefix = tokens
    .slice(0, firstPh)
    .map((t) => (t.type === 'lit' ? t.text : t.ch))
    .join('');
  let suffixTokens = tokens.slice(lastPh + 1);
  let numberText: string;

  if (sciIdx !== -1) {
    const expDigits = tokens.slice(sciIdx + 2).filter((t) => t.type === 'sym' && PLACEHOLDER.test(t.ch)).length;
    const [mant, exp] = v.toExponential(decimals).split('e');
    const sign = exp.startsWith('-') ? '-' : '+';
    numberText = `${mant}E${sign}${exp.replace(/^[+-]/, '').padStart(expDigits || 2, '0')}`;
    suffixTokens = [];
  } else {
    const fixed = roundFixed(Math.abs(v), decimals);
    const [rawInt, fracPart = ''] = fixed.split('.');
    let intPart = rawInt;
    if (minInt === 0 && intPart === '0' && decimals > 0) intPart = '';
    intPart = intPart.padStart(minInt, '0');
    if (thousands) intPart = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    numberText = fracPart ? `${intPart}.${fracPart}` : intPart;
    if (v < 0 && Number(fixed) !== 0) numberText = `-${numberText}`;
  }

  const suffix = suffixTokens.map((t) => (t.type === 'lit' ? t.text : t.ch)).join('');
  return `${prefix}${numberText}${suffix}`;
}

function formatDate(d: Date, section: string): string {
  const tokens = tokenize(section);
  const hasAmPm = /AM\/PM|A\/P/i.test(section);
  const text = tokens.map((t) => (t.type === 'lit' ? `\u0000${t.text}\u0000` : t.ch)).join('');
  const parts = text.split('\u0000');
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const Y = d.getUTCFullYear();
  const M = d.getUTCMonth() + 1;
  const D = d.getUTCDate();
  const H = d.getUTCHours();
  const m = d.getUTCMinutes();
  const s = d.getUTCSeconds();
  const hour12 = H % 12 === 0 ? 12 : H % 12;
  const days = ['일', '월', '화', '수', '목', '금', '토'];

  return parts
    .map((part, idx) => {
      if (idx % 2 === 1) return part;
      let out = part;
      out = out.replace(/AM\/PM|A\/P/gi, H < 12 ? 'AM' : 'PM');
      out = out.replace(/yyyy/gi, String(Y)).replace(/yy/gi, pad(Y % 100));
      out = out.replace(/(h+)(:?)(m+)/gi, (_all, hh: string, colon: string, mm: string) => {
        const hv = hasAmPm ? hour12 : H;
        return `${hh.length >= 2 ? pad(hv) : hv}${colon}${mm.length >= 2 ? pad(m) : m}`;
      });
      out = out.replace(
        /(m+)(:?)(s+)/gi,
        (_all, mm: string, colon: string, ss: string) => `${mm.length >= 2 ? pad(m) : m}${colon}${ss.length >= 2 ? pad(s) : s}`,
      );
      out = out
        .replace(/mmmm|mmm/gi, `${M}월`)
        .replace(/mm/gi, pad(M))
        .replace(/m/gi, String(M));
      out = out
        .replace(/dddd|ddd/gi, `${days[d.getUTCDay()]}`)
        .replace(/dd/gi, pad(D))
        .replace(/d/gi, String(D));
      out = out.replace(/hh/gi, pad(hasAmPm ? hour12 : H)).replace(/h/gi, String(hasAmPm ? hour12 : H));
      out = out.replace(/ss/gi, pad(s)).replace(/s/gi, String(s));
      return out;
    })
    .join('');
}

function isDateFormat(fmt: string): boolean {
  const stripped = fmt
    .replace(/"[^"]*"/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\\./g, '')
    .replace(/_./g, '');
  return /[ymdhs]/i.test(stripped) && !/^[^ymdhs]*[eE][+-]/.test(stripped);
}

// 내장 서식 14(간단한 날짜)는 로캘을 따른다. ExcelJS는 미국식 'mm-dd-yy'로 알려주므로 한국어 Excel 표시로 바꾼다.
const LOCALE_SHORT_DATE = 'mm-dd-yy';

export function formatCellNumber(value: number | Date, numFmt: string | undefined, maxChars?: number): string {
  let fmt = numFmt && numFmt !== 'General' ? numFmt : undefined;
  if (fmt === LOCALE_SHORT_DATE) fmt = 'yyyy-mm-dd';

  if (value instanceof Date) {
    if (!fmt || !isDateFormat(fmt)) return formatDate(value, 'yyyy-mm-dd');
    return formatDate(value, fmt.split(';')[0]);
  }

  if (!fmt) return generalNumber(value, maxChars);
  if (isDateFormat(fmt)) return generalNumber(value, maxChars);
  const { section, useAbs } = pickSection(fmt, value);
  if (/^general$/i.test(section.trim())) return generalNumber(value, maxChars);
  return formatNumeric(useAbs ? Math.abs(value) : value, section);
}
