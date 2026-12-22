/**
 * Reads the pixels of a PNG as a browser screenshot is one: 8 bits a channel, RGB or RGBA, not
 * interlaced. `run.mjs` counts pixels of a colour with it, which no page can do for itself: what
 * a page reads back from a canvas is the canvas alone, not what is composited over it.
 */
import { inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// Channels by PNG colour type.
const CHANNELS = { 2: 3, 6: 4 };

/**
 * @param {Buffer} png
 * @returns {{ width: number, height: number, channels: number, data: Buffer }}  `data` holds the
 *   rows top to bottom, `channels` bytes a pixel, red first.
 */
export function decodePng(png) {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  let width = 0;
  let height = 0;
  let channels = 0;
  const packed = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      channels = CHANNELS[body[9]] ?? 0;
      if (body[8] !== 8 || channels === 0 || body[12] !== 0) {
        throw new Error(`a PNG of bit depth ${body[8]}, colour type ${body[9]} is not read here`);
      }
    }
    if (type === 'IDAT') packed.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(packed));
  const stride = width * channels;
  const data = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? data[to + x - channels] : 0;
      const up = y > 0 ? data[to + x - stride] : 0;
      const corner = x >= channels && y > 0 ? data[to + x - stride - channels] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const dl = Math.abs(p - left);
        const du = Math.abs(p - up);
        const dc = Math.abs(p - corner);
        predicted = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      }
      data[to + x] = (raw[from + x] + predicted) & 0xff;
    }
  }
  return { width, height, channels, data };
}
