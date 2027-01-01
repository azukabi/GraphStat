/**
 * Our own TIFF and BMP writers, so exports can offer the color models and compression that
 * journals ask for: RGB, RGB with alpha, CMYK, 8-bit grayscale and 1-bit monochrome, with no
 * compression, LZW or PackBits.
 */

export type TiffColor = 'rgb' | 'rgba' | 'cmyk' | 'gray' | 'mono';
export type TiffCompression = 'none' | 'lzw' | 'packbits';

/** Turn RGBA pixels into the samples of one color model, row by row. */
export function toSamples(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, color: TiffColor): { data: Uint8Array; rowBytes: number; spp: number; bits: number } {
  const n = width * height;
  if (color === 'rgba') return { data: new Uint8Array(rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + n * 4)), rowBytes: width * 4, spp: 4, bits: 8 };
  if (color === 'rgb') {
    const out = new Uint8Array(n * 3);
    for (let i = 0, j = 0; i < n * 4; i += 4, j += 3) {
      out[j] = rgba[i];
      out[j + 1] = rgba[i + 1];
      out[j + 2] = rgba[i + 2];
    }
    return { data: out, rowBytes: width * 3, spp: 3, bits: 8 };
  }
  if (color === 'cmyk') {
    const out = new Uint8Array(n * 4);
    for (let i = 0; i < n * 4; i += 4) {
      const r = rgba[i] / 255;
      const g = rgba[i + 1] / 255;
      const b = rgba[i + 2] / 255;
      const k = 1 - Math.max(r, g, b);
      const d = 1 - k || 1;
      out[i] = Math.round(((1 - r - k) / d) * 255);
      out[i + 1] = Math.round(((1 - g - k) / d) * 255);
      out[i + 2] = Math.round(((1 - b - k) / d) * 255);
      out[i + 3] = Math.round(k * 255);
    }
    return { data: out, rowBytes: width * 4, spp: 4, bits: 8 };
  }
  const lum = (i: number) => 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
  if (color === 'gray') {
    const out = new Uint8Array(n);
    for (let p = 0; p < n; p++) out[p] = Math.round(lum(p * 4));
    return { data: out, rowBytes: width, spp: 1, bits: 8 };
  }
  // Monochrome: 1 bit per pixel, 1 = white, rows padded to whole bytes.
  const rowBytes = Math.ceil(width / 8);
  const out = new Uint8Array(rowBytes * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) if (lum((y * width + x) * 4) >= 128) out[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
  return { data: out, rowBytes, spp: 1, bits: 1 };
}

/** PackBits, one row at a time as TIFF requires. */
export function packBits(data: Uint8Array, rowBytes: number): Uint8Array {
  const out: number[] = [];
  for (let r = 0; r < data.length; r += rowBytes) {
    const row = data.subarray(r, r + rowBytes);
    let i = 0;
    while (i < row.length) {
      let run = 1;
      while (i + run < row.length && run < 128 && row[i + run] === row[i]) run++;
      if (run >= 2) {
        out.push(257 - run, row[i]);
        i += run;
        continue;
      }
      // A literal stretch, until the next run of 2 or more.
      const start = i;
      while (i < row.length && i - start < 128 && !(i + 1 < row.length && row[i + 1] === row[i])) i++;
      if (i === start) i++;
      out.push(i - start - 1);
      for (let k = start; k < i; k++) out.push(row[k]);
    }
  }
  return Uint8Array.from(out);
}

/** TIFF LZW (MSB-first codes, 9 to 12 bits, early change). */
export function lzw(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let acc = 0;
  let accBits = 0;
  let bits = 9;
  const put = (code: number) => {
    acc = (acc << bits) | code;
    accBits += bits;
    while (accBits >= 8) {
      out.push((acc >>> (accBits - 8)) & 0xff);
      accBits -= 8;
    }
    acc &= (1 << accBits) - 1;
  };
  let table = new Map<number, number>();
  let next = 258;
  put(256);
  if (data.length === 0) {
    put(257);
  } else {
    let w = data[0];
    for (let i = 1; i < data.length; i++) {
      const k = data[i];
      const key = (w << 8) | k;
      const hit = table.get(key);
      if (hit !== undefined) {
        w = hit;
        continue;
      }
      put(w);
      table.set(key, next++);
      if (next === 4094) {
        put(256);
        table = new Map();
        next = 258;
        bits = 9;
      } else if (next > (1 << bits) - 1) bits++;
      w = k;
    }
    put(w);
    // The decoder adds one more entry before reading EOI, so it may already need a wider code.
    if (next + 1 > (1 << bits) - 1 && bits < 12) bits++;
    put(257);
  }
  if (accBits > 0) out.push((acc << (8 - accBits)) & 0xff);
  return Uint8Array.from(out);
}

export function writeTiff(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, opts: { color: TiffColor; compression: TiffCompression; dpi: number }): Uint8Array {
  const s = toSamples(rgba, width, height, opts.color);
  const body = opts.compression === 'lzw' ? lzw(s.data) : opts.compression === 'packbits' ? packBits(s.data, s.rowBytes) : s.data;
  const photometric = opts.color === 'cmyk' ? 5 : opts.color === 'gray' || opts.color === 'mono' ? 1 : 2;
  const compression = opts.compression === 'lzw' ? 5 : opts.compression === 'packbits' ? 32773 : 1;
  type Tag = [number, number, number[]]; // tag, type (3 SHORT, 4 LONG, 5 RATIONAL), values
  const tags: Tag[] = [
    [256, 4, [width]],
    [257, 4, [height]],
    [258, 3, Array(s.spp).fill(s.bits)],
    [259, 3, [compression]],
    [262, 3, [photometric]],
    [273, 4, [0]], // strip offset, filled in below
    [277, 3, [s.spp]],
    [278, 4, [height]],
    [279, 4, [body.length]],
    [282, 5, [Math.round(opts.dpi), 1]],
    [283, 5, [Math.round(opts.dpi), 1]],
    [284, 3, [1]],
    [296, 3, [2]],
  ];
  if (opts.color === 'rgba') tags.push([338, 3, [2]]);
  const size = (t: Tag) => (t[1] === 3 ? 2 : 4) * t[2].length;
  const ifdSize = 2 + tags.length * 12 + 4;
  const extraSize = tags.reduce((a, t) => a + (size(t) > 4 ? size(t) + (size(t) & 1) : 0), 0);
  const dataStart = 8 + ifdSize + extraSize;
  const buf = new Uint8Array(dataStart + body.length);
  const dv = new DataView(buf.buffer);
  buf.set([0x49, 0x49, 42, 0]);
  dv.setUint32(4, 8, true);
  dv.setUint16(8, tags.length, true);
  let extra = 8 + ifdSize;
  tags.forEach((t, i) => {
    if (t[0] === 273) t[2] = [dataStart];
    const at = 10 + i * 12;
    const count = t[1] === 5 ? t[2].length / 2 : t[2].length;
    dv.setUint16(at, t[0], true);
    dv.setUint16(at + 2, t[1], true);
    dv.setUint32(at + 4, count, true);
    const write = (off: number) => t[2].forEach((v, k) => (t[1] === 3 ? dv.setUint16(off + k * 2, v, true) : dv.setUint32(off + k * 4, v, true)));
    if (size(t) <= 4) write(at + 8);
    else {
      dv.setUint32(at + 8, extra, true);
      write(extra);
      extra += size(t) + (size(t) & 1);
    }
  });
  dv.setUint32(10 + tags.length * 12, 0, true);
  buf.set(body, dataStart);
  return buf;
}

/** A 24-bit BMP (white background, no alpha), with the print resolution. */
export function writeBmp(rgba: Uint8ClampedArray | Uint8Array, width: number, height: number, dpi: number): Uint8Array {
  const rowBytes = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + rowBytes * height;
  const buf = new Uint8Array(size);
  const dv = new DataView(buf.buffer);
  buf.set([0x42, 0x4d]);
  dv.setUint32(2, size, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, width, true);
  dv.setInt32(22, height, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(34, rowBytes * height, true);
  const ppm = Math.round(dpi / 0.0254);
  dv.setInt32(38, ppm, true);
  dv.setInt32(42, ppm, true);
  for (let y = 0; y < height; y++) {
    const dst = 54 + (height - 1 - y) * rowBytes;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = rgba[i + 3] / 255;
      // Blend any transparency onto white.
      buf[dst + x * 3] = Math.round(rgba[i + 2] * a + 255 * (1 - a));
      buf[dst + x * 3 + 1] = Math.round(rgba[i + 1] * a + 255 * (1 - a));
      buf[dst + x * 3 + 2] = Math.round(rgba[i] * a + 255 * (1 - a));
    }
  }
  return buf;
}
