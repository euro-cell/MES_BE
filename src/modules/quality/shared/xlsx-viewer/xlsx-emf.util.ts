import { deflateSync } from 'zlib';

// 브라우저는 EMF를 그리지 못한다. 다만 IQC 파일의 그래프처럼 비트맵 한 장을 그리기만 하는
// EMF는 그 비트맵을 꺼내 PNG로 바꿀 수 있다. 그 밖의 벡터 EMF는 지원하지 않는다.

const EMR_BITBLT = 76;
const EMR_STRETCHDIBITS = 81;
const EMR_ALPHABLEND = 114;
const TEXT_RECORDS = [83, 84];
const SRCCOPY = 0x00cc0020;
const BI_RGB = 0;
const BI_BITFIELDS = 3;

interface Dib {
  header: Buffer;
  bits: Buffer;
}

/** 원본을 그대로 복사하는 비트맵이 정확히 하나이고 글자가 없는 EMF에서만 DIB를 돌려준다. */
function findSingleBitmap(emf: Buffer): Dib | null {
  const found: Dib[] = [];
  for (let offset = 0; offset + 8 <= emf.length;) {
    const type = emf.readUInt32LE(offset);
    const size = emf.readUInt32LE(offset + 4);
    if (size < 8 || offset + size > emf.length) break;
    if (TEXT_RECORDS.includes(type) || type === EMR_ALPHABLEND) return null;
    if (type === EMR_BITBLT || type === EMR_STRETCHDIBITS) {
      const record = emf.subarray(offset, offset + size);
      const stretch = type === EMR_STRETCHDIBITS;
      const at = stretch ? 48 : 84;
      if (record.length >= at + 16) {
        const [offHeader, headerSize, offBits, bitsSize] = [0, 4, 8, 12].map((p) => record.readUInt32LE(at + p));
        // 비트맵이 없는 레코드는 단색 칠이므로 건너뛴다.
        if (headerSize && bitsSize && record.readUInt32LE(stretch ? 68 : 40) === SRCCOPY) {
          found.push({
            header: record.subarray(offHeader, offHeader + headerSize),
            bits: record.subarray(offBits, offBits + bitsSize),
          });
        }
      }
    }
    offset += size;
  }
  return found.length === 1 ? found[0] : null;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** 24, 32비트 비압축 DIB를 불투명한 RGB PNG로 바꾼다. */
function dibToPng({ header, bits }: Dib): Buffer | null {
  if (header.length < 40) return null;
  const width = header.readInt32LE(4);
  const rawHeight = header.readInt32LE(8);
  const height = Math.abs(rawHeight);
  const bpp = header.readUInt16LE(14);
  const compression = header.readUInt32LE(16);
  if (width <= 0 || height === 0 || (bpp !== 24 && bpp !== 32)) return null;

  // 32비트 BITFIELDS는 채널 위치가 마스크로 주어진다. 8비트 단위 마스크만 지원한다.
  let channels = [2, 1, 0];
  if (compression === BI_BITFIELDS) {
    if (bpp !== 32 || header.length < 52) return null;
    channels = [40, 44, 48].map((p) => [0xff, 0xff00, 0xff0000, 0xff000000].indexOf(header.readUInt32LE(p)));
    if (channels.includes(-1)) return null;
  } else if (compression !== BI_RGB) return null;

  const bytes = bpp / 8;
  const stride = Math.ceil((width * bytes) / 4) * 4;
  if (bits.length < stride * height) return null;

  // PNG 각 행의 첫 바이트는 필터 종류(0: 없음)다.
  const rowSize = width * 3 + 1;
  const raw = Buffer.alloc(rowSize * height);
  for (let y = 0; y < height; y++) {
    // 높이가 양수인 DIB는 아래 행부터 저장한다.
    const source = (rawHeight > 0 ? height - 1 - y : y) * stride;
    for (let x = 0; x < width; x++) {
      for (let i = 0; i < 3; i++) raw[y * rowSize + 1 + x * 3 + i] = bits[source + x * bytes + channels[i]];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 채널당 비트 수
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

export function emfToPng(emf: Buffer): Buffer | null {
  const dib = findSingleBitmap(emf);
  return dib ? dibToPng(dib) : null;
}
