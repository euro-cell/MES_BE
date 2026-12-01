import { val, XmlNode } from './xlsx-xml.util';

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

/** DrawingML 색 채움 노드(solidFill 등)를 #rrggbb로 바꾼다. */
export function fillColor(fill: XmlNode | undefined, themeColors: string[]): string | null {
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
