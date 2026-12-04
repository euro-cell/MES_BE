// 표를 그림으로 붙여넣은 EMF처럼 글자, 직선, 사각형 칠, 사각형 클리핑으로 된 벡터 EMF를 SVG로 바꾼다.
// 아는 레코드만 처리하며, 그 밖의 레코드가 하나라도 있으면 잘못 그리지 않도록 변환을 포기한다.

const EMR = {
  HEADER: 1,
  SETWINDOWORGEX: 10,
  EOF: 14,
  SETTEXTALIGN: 22,
  SETTEXTCOLOR: 24,
  MOVETOEX: 27,
  INTERSECTCLIPRECT: 30,
  SAVEDC: 33,
  RESTOREDC: 34,
  SELECTOBJECT: 37,
  CREATEPEN: 38,
  CREATEBRUSHINDIRECT: 39,
  DELETEOBJECT: 40,
  LINETO: 54,
  COMMENT: 70,
  EXTSELECTCLIPRGN: 75,
  BITBLT: 76,
  EXTCREATEFONTINDIRECTW: 82,
  EXTTEXTOUTW: 84,
};
// 배경 모드, 다각형 채움 방식, ROP2, 배경색, 팔레트는 위 레코드를 그리는 결과에 영향이 없다.
const IGNORED = new Set([EMR.HEADER, 18, 19, 20, 25, 48, 49, 50, 51, 52, EMR.DELETEOBJECT]);

const PATCOPY = 0x00f00021;
const RGN_COPY = 5;
const PS_NULL = 5;
const BS_SOLID = 0;
const TA_RIGHT = 2;
const TA_CENTER = 6;
const TA_BASELINE = 24;
/** ETO_OPAQUE, ETO_CLIPPED 외의 글자 옵션(글리프 번호 등)은 지원하지 않는다. */
const SUPPORTED_TEXT_OPTIONS = 0x2 | 0x4;
/** 글자 위쪽 기준일 때 기준선까지의 거리(글꼴 크기 대비). 맑은 고딕의 어센트 값이다. */
const ASCENT = 1.08;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Font {
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  face: string;
}

type GdiObject = { pen: string | null; width: number } | { brush: string | null } | { font: Font };

interface State {
  pen: { pen: string | null; width: number };
  brush: string | null;
  font: Font;
  textColor: string;
  textAlign: number;
  clip: Rect | null;
  x: number;
  y: number;
}

const DEFAULT_FONT: Font = { size: 12, bold: false, italic: false, underline: false, face: 'sans-serif' };

/** 미리 정의된 개체(GDI stock object) */
const STOCK: Record<number, GdiObject> = {
  0: { brush: '#ffffff' },
  1: { brush: '#c0c0c0' },
  2: { brush: '#808080' },
  3: { brush: '#404040' },
  4: { brush: '#000000' },
  5: { brush: null },
  6: { pen: '#ffffff', width: 1 },
  7: { pen: '#000000', width: 1 },
  8: { pen: null, width: 0 },
};

function color(record: Buffer, at: number): string {
  return `#${record.subarray(at, at + 3).toString('hex')}`;
}

function rectAt(record: Buffer, at: number): Rect {
  const [left, top, right, bottom] = [0, 4, 8, 12].map((p) => record.readInt32LE(at + p));
  return { left, top, right, bottom };
}

function intersect(a: Rect | null, b: Rect): Rect {
  if (!a) return b;
  return {
    left: Math.max(a.left, b.left),
    top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right),
    bottom: Math.min(a.bottom, b.bottom),
  };
}

function escapeXml(text: string): string {
  // XML에 넣을 수 없는 제어 문자는 버린다.
  return Array.from(text)
    .filter((char) => char >= ' ' || char === '	')
    .join('')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readFont(record: Buffer): Font {
  return {
    size: Math.abs(record.readInt32LE(12)) || DEFAULT_FONT.size,
    bold: record.readInt32LE(28) >= 600,
    italic: record[32] !== 0,
    underline: record[33] !== 0,
    face: record.toString('utf16le', 40, 104).replace(/\0[\s\S]*$/, ''),
  };
}

function textElement(record: Buffer, state: State): string | null {
  const x = record.readInt32LE(36);
  const y = record.readInt32LE(40);
  const count = record.readUInt32LE(44);
  const offString = record.readUInt32LE(48);
  const options = record.readUInt32LE(52);
  const offDx = record.readUInt32LE(72);
  if (options & ~SUPPORTED_TEXT_OPTIONS) return null;
  if (offString + count * 2 > record.length || offDx + count * 4 > record.length) return null;
  const text = record.toString('utf16le', offString, offString + count * 2);
  if (!text.trim()) return '';

  // 글자마다의 간격(Dx)이 주어지므로 그대로 배치해 원본과 같은 폭이 되게 한다.
  const advances = Array.from({ length: count }, (_, i) => record.readInt32LE(offDx + i * 4));
  const total = advances.reduce((sum, advance) => sum + advance, 0);
  const align = state.textAlign & TA_CENTER;
  let cursor = align === TA_CENTER ? x - total / 2 : align === TA_RIGHT ? x - total : x;
  const positions = advances.map((advance) => {
    const at = cursor;
    cursor += advance;
    return at;
  });

  const { font } = state;
  const baseline = (state.textAlign & TA_BASELINE) === TA_BASELINE ? y : y + Math.round(font.size * ASCENT);
  const attributes = [
    `x="${positions.join(' ')}"`,
    `y="${baseline}"`,
    `fill="${state.textColor}"`,
    `font-family="${escapeXml(font.face)}, sans-serif"`,
    `font-size="${font.size}"`,
    font.bold ? 'font-weight="bold"' : '',
    font.italic ? 'font-style="italic"' : '',
    font.underline ? 'text-decoration="underline"' : '',
  ];
  return `<text xml:space="preserve" ${attributes.filter(Boolean).join(' ')}>${escapeXml(text)}</text>`;
}

/** 가로, 세로 선은 픽셀에 맞는 사각형으로 그려 흐려지지 않게 한다. GDI처럼 끝점은 포함하지 않는다. */
function lineElement(state: State, x: number, y: number): string {
  const { pen, width } = state.pen;
  if (!pen) return '';
  if (x === state.x || y === state.y) {
    const w = x === state.x ? width : Math.abs(x - state.x);
    const h = x === state.x ? Math.abs(y - state.y) : width;
    return `<rect x="${Math.min(x, state.x)}" y="${Math.min(y, state.y)}" width="${w}" height="${h}" fill="${pen}"/>`;
  }
  return `<line x1="${state.x}" y1="${state.y}" x2="${x}" y2="${y}" stroke="${pen}" stroke-width="${width}"/>`;
}

export function emfToSvg(emf: Buffer): Buffer | null {
  if (emf.length < 88 || emf.readUInt32LE(0) !== EMR.HEADER) return null;
  const bounds = rectAt(emf, 8);
  // 헤더의 경계는 오른쪽, 아래 픽셀을 포함한다.
  const width = bounds.right - bounds.left + 1;
  const height = bounds.bottom - bounds.top + 1;
  if (width <= 1 || height <= 1) return null;

  let state: State = {
    pen: { pen: '#000000', width: 1 },
    brush: '#ffffff',
    font: DEFAULT_FONT,
    textColor: '#000000',
    textAlign: 0,
    clip: null,
    x: 0,
    y: 0,
  };
  const saved: State[] = [];
  const objects = new Map<number, GdiObject>();
  const clips = new Map<string, number>();
  const elements: string[] = [];
  let origin = { x: 0, y: 0 };

  const draw = (element: string) => {
    if (!element) return;
    if (!state.clip) {
      elements.push(element);
      return;
    }
    const { left, top, right, bottom } = state.clip;
    const key = `x="${left}" y="${top}" width="${Math.max(0, right - left)}" height="${Math.max(0, bottom - top)}"`;
    if (!clips.has(key)) clips.set(key, clips.size);
    elements.push(`<g clip-path="url(#c${clips.get(key)})">${element}</g>`);
  };

  for (let offset = 0; offset + 8 <= emf.length;) {
    const type = emf.readUInt32LE(offset);
    const size = emf.readUInt32LE(offset + 4);
    if (size < 8 || offset + size > emf.length) return null;
    const record = emf.subarray(offset, offset + size);
    offset += size;
    if (type === EMR.EOF) break;

    switch (type) {
      case EMR.SETWINDOWORGEX:
        origin = { x: record.readInt32LE(8), y: record.readInt32LE(12) };
        // 그리는 도중에 원점이 바뀌는 파일은 지원하지 않는다.
        if (elements.length) return null;
        break;
      case EMR.SETTEXTALIGN:
        state.textAlign = record.readUInt32LE(8);
        break;
      case EMR.SETTEXTCOLOR:
        state.textColor = color(record, 8);
        break;
      case EMR.MOVETOEX:
        state.x = record.readInt32LE(8);
        state.y = record.readInt32LE(12);
        break;
      case EMR.LINETO: {
        const x = record.readInt32LE(8);
        const y = record.readInt32LE(12);
        draw(lineElement(state, x, y));
        state.x = x;
        state.y = y;
        break;
      }
      case EMR.SAVEDC:
        saved.push({ ...state });
        break;
      case EMR.RESTOREDC: {
        // 음수 값은 현재에서 몇 단계 전으로 돌아갈지를 뜻한다.
        const back = -record.readInt32LE(8);
        if (back < 1 || back > saved.length) return null;
        state = saved.splice(saved.length - back)[0];
        break;
      }
      case EMR.INTERSECTCLIPRECT:
        state.clip = intersect(state.clip, rectAt(record, 8));
        break;
      case EMR.EXTSELECTCLIPRGN: {
        const dataSize = record.readUInt32LE(8);
        if (record.readUInt32LE(12) !== RGN_COPY) return null;
        // 데이터가 없으면 클리핑 해제, 있으면 사각형 하나짜리 영역(헤더 32바이트 + 사각형)만 지원한다.
        if (dataSize === 0) state.clip = null;
        else if (dataSize === 48 && record.readUInt32LE(24) === 1) state.clip = rectAt(record, 48);
        else return null;
        break;
      }
      case EMR.CREATEPEN: {
        const style = record.readUInt32LE(12);
        objects.set(record.readUInt32LE(8), {
          pen: style === PS_NULL ? null : color(record, 24),
          width: Math.max(1, record.readInt32LE(16)),
        });
        break;
      }
      case EMR.CREATEBRUSHINDIRECT: {
        const solid = record.readUInt32LE(12) === BS_SOLID;
        objects.set(record.readUInt32LE(8), { brush: solid ? color(record, 16) : null });
        break;
      }
      case EMR.EXTCREATEFONTINDIRECTW:
        objects.set(record.readUInt32LE(8), { font: readFont(record) });
        break;
      case EMR.SELECTOBJECT: {
        const handle = record.readUInt32LE(8);
        // 최상위 비트가 있으면 미리 정의된 개체다. 정의하지 않은 것(기본 글꼴 등)은 무시한다.
        const object = handle >= 0x80000000 ? STOCK[handle - 0x80000000] : objects.get(handle);
        if (!object) break;
        if ('pen' in object) state.pen = object;
        else if ('brush' in object) state.brush = object.brush;
        else state.font = object.font;
        break;
      }
      case EMR.BITBLT: {
        // 비트맵 없이 현재 브러시로 사각형을 칠하는 경우만 지원한다.
        if (record.length < 100 || record.readUInt32LE(40) !== PATCOPY || record.readUInt32LE(96) !== 0) return null;
        const [x, y, w, h] = [24, 28, 32, 36].map((p) => record.readInt32LE(p));
        if (state.brush) draw(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${state.brush}"/>`);
        break;
      }
      case EMR.EXTTEXTOUTW: {
        const element = textElement(record, state);
        if (element === null) return null;
        draw(element);
        break;
      }
      case EMR.COMMENT: {
        // EMF+ 전용 파일은 일반 레코드만으로는 그림이 완성되지 않는다.
        const plusHeader = record.length >= 24 && record.toString('latin1', 12, 16) === 'EMF+';
        if (plusHeader && record.readUInt16LE(16) === 0x4001 && !(record.readUInt16LE(18) & 1)) return null;
        break;
      }
      default:
        if (!IGNORED.has(type)) return null;
    }
  }
  if (!elements.length) return null;

  const defs = [...clips].map(([rect, id]) => `<clipPath id="c${id}"><rect ${rect}/></clipPath>`).join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="${bounds.left + origin.x} ${bounds.top + origin.y} ${width} ${height}">` +
    `<defs>${defs}</defs>${elements.join('')}</svg>`;
  return Buffer.from(svg, 'utf8');
}
