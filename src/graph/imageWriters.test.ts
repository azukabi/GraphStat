import { describe, expect, it } from 'vitest';
import UTIF from 'utif';
import { writeBmp, writeTiff, type TiffColor, type TiffCompression } from './imageWriters';

function picture(w: number, h: number, seed: number) {
  const px = new Uint8Array(w * h * 4);
  let s = seed;
  for (let i = 0; i < px.length; i += 4) {
    s = (s * 1103515245 + 12345) >>> 0;
    // Mostly flat areas with some noise, like a graph.
    const noisy = s % 7 === 0;
    const x = (i / 4) % w;
    px[i] = noisy ? s & 255 : x < w / 2 ? 255 : 30;
    px[i + 1] = noisy ? (s >> 8) & 255 : 200;
    px[i + 2] = noisy ? (s >> 16) & 255 : 40;
    px[i + 3] = 255;
  }
  return px;
}

describe('TIFF writer', () => {
  const sizes: [number, number][] = [
    [1, 1],
    [37, 23],
    [300, 211],
    [640, 480],
  ];
  for (const comp of ['none', 'lzw', 'packbits'] as TiffCompression[])
    for (const [w, h] of sizes)
      it(`RGB ${comp} ${w}x${h} decodes to the same pixels`, () => {
        const px = picture(w, h, w * 31 + h);
        const tif = writeTiff(px, w, h, { color: 'rgb', compression: comp, dpi: 300 });
        const ifds = UTIF.decode(tif.buffer);
        UTIF.decodeImage(tif.buffer, ifds[0]);
        const back = UTIF.toRGBA8(ifds[0]);
        expect(ifds[0].width).toBe(w);
        expect(Array.from(back)).toEqual(Array.from(px));
      });
  for (const color of ['gray', 'mono', 'cmyk', 'rgba'] as TiffColor[])
    it(`${color} with LZW decodes`, () => {
      const px = picture(120, 90, 7);
      const tif = writeTiff(px, 120, 90, { color, compression: 'lzw', dpi: 600 });
      const ifds = UTIF.decode(tif.buffer);
      UTIF.decodeImage(tif.buffer, ifds[0]);
      const back = UTIF.toRGBA8(ifds[0]);
      expect(back.length).toBe(120 * 90 * 4);
      expect(ifds[0].t282?.[0]).toBe(600);
    });
});

describe('BMP writer', () => {
  it('writes a valid header', () => {
    const bmp = writeBmp(picture(10, 5, 1), 10, 5, 300);
    const dv = new DataView(bmp.buffer);
    expect(String.fromCharCode(bmp[0], bmp[1])).toBe('BM');
    expect(dv.getUint32(2, true)).toBe(bmp.length);
    expect(dv.getInt32(18, true)).toBe(10);
  });
});
