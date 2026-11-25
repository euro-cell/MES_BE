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

function generalNumber(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs < 1e-9 || abs >= 1e11) {
    const [mant, exp] = v.toExponential(4).split('e');
    return `${mant.replace(/\.?0+$/, '')}E${exp}`;
  }
  return String(Number(v.toPrecision(10)));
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
    const fixed = Math.abs(v).toFixed(decimals);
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

export function formatCellNumber(value: number | Date, numFmt: string | undefined): string {
  const fmt = numFmt && numFmt !== 'General' ? numFmt : undefined;

  if (value instanceof Date) {
    if (!fmt || !isDateFormat(fmt)) return formatDate(value, 'yyyy-mm-dd');
    return formatDate(value, fmt.split(';')[0]);
  }

  if (!fmt) return generalNumber(value);
  if (isDateFormat(fmt)) return generalNumber(value);
  const { section, useAbs } = pickSection(fmt, value);
  if (/^general$/i.test(section.trim())) return generalNumber(value);
  return formatNumeric(useAbs ? Math.abs(value) : value, section);
}
