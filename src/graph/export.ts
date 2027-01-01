import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { writeBmp, writeTiff, type TiffCompression } from './imageWriters';
import type { DataTable, Graph } from '../model/types';
import { AnyGraph } from './AnyGraph';
import { graphCurves } from './fits';
import { useStore } from '../model/store';
import { graphBrackets } from './stars';
import { Drawings, drawingsExtent } from './drawings';

export type ExportFormat = 'png' | 'tif' | 'jpg' | 'bmp' | 'pdf' | 'svg';
export type ExportColor = 'rgb' | 'gray' | 'mono' | 'cmyk';

export interface ExportOptions {
  format: ExportFormat;
  dpi: number;
  transparent: boolean;
  color: ExportColor;
  /** TIFF only. */
  compression?: TiffCompression;
  scale?: number;
  /** Width of the whole graph in px (96 per inch); overrides scale. */
  widthPx?: number;
  jpegQuality?: number;
}

export function graphSvg(graph: Graph, table: DataTable): { svg: string; width: number; height: number } {
  const st = useStore.getState();
  const brackets = graphBrackets(st.project, st.results, graph);
  let svg = renderToStaticMarkup(createElement(AnyGraph, { graph, table, brackets, fits: graphCurves(st.project, st.results, graph) }));
  const m = svg.match(/width="(\d+(?:\.\d+)?)" height="(\d+(?:\.\d+)?)"/);
  let width = m ? +m[1] : 600;
  let height = m ? +m[2] : 400;
  if (graph.drawings?.length) {
    // Text and shapes sit on top of the graph; grow the picture if any reach past its edge.
    const ext = drawingsExtent(graph);
    const w = Math.max(width, Math.ceil(ext.w));
    const h = Math.max(height, Math.ceil(ext.h));
    const extra = renderToStaticMarkup(createElement(Drawings, { g: graph }));
    const end = svg.lastIndexOf('</svg>');
    svg = svg.slice(0, end) + extra + svg.slice(end);
    if (w !== width || h !== height) {
      svg = svg
        .replace(/width="[\d.]+" height="[\d.]+" viewBox="[^"]*"/, `width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"`)
        .replace(/(<rect class="page-bg"[^>]*?)width="[\d.]+" height="[\d.]+"/, `$1width="${w}" height="${h}"`);
      width = w;
      height = h;
    }
  }
  return { svg, width, height };
}

async function rasterize(svg: string, width: number, height: number, dpi: number, background: string | null): Promise<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> {
  const scale = dpi / 96;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d')!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
  return { canvas, ctx };
}

/** The SVG of a graph, sized and colored as the options ask. */
export function preparedSvg(graph: Graph, table: DataTable, o: ExportOptions): { svg: string; width: number; height: number } {
  let { svg, width, height } = graphSvg(graph, table);
  const scale = o.widthPx ? o.widthPx / width : o.scale ?? 1;
  if (scale !== 1) {
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    svg = svg.replace(/width="[\d.]+" height="[\d.]+"/, `width="${w}" height="${h}"`);
    width = w;
    height = h;
  }
  if (o.transparent) svg = svg.replace(/<rect class="page-bg"[^>]*><\/rect>/, '').replace(/ style="background:#fff"/, '');
  if (o.color === 'gray' || o.color === 'mono') svg = svg.replace('<svg ', '<svg style="filter:grayscale(1)" ');
  return { svg, width, height };
}

async function canvasBytes(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error(`${type} failed`))), type, quality));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function exportGraph(graph: Graph, table: DataTable, o: ExportOptions): Promise<Uint8Array> {
  const { svg, width, height } = preparedSvg(graph, table, o);
  return exportSvg(svg, width, height, o);
}

/** Write an SVG picture in the chosen file format (used for graphs and layout pages). */
export async function exportSvg(svg: string, width: number, height: number, o: ExportOptions): Promise<Uint8Array> {
  const format = o.format;
  if (format === 'svg') return new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?>\n' + svg);
  // 96 px = 72 pt
  if (format === 'pdf') return window.gs.exportPdf({ svg, widthPt: (width * 72) / 96, heightPt: (height * 72) / 96 });
  const clear = o.transparent && (format === 'png' || format === 'tif');
  const { canvas, ctx } = await rasterize(svg, width, height, o.dpi, clear ? null : '#ffffff');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  if (o.color === 'gray' || o.color === 'mono') {
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      let l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (o.color === 'mono') l = l >= 128 ? 255 : 0;
      d[i] = d[i + 1] = d[i + 2] = l;
    }
    ctx.putImageData(img, 0, 0);
  }
  if (format === 'jpg') return canvasBytes(canvas, 'image/jpeg', o.jpegQuality ?? 0.95);
  if (format === 'png') return setPngDpi(await canvasBytes(canvas, 'image/png'), o.dpi);
  if (format === 'bmp') return writeBmp(img.data, canvas.width, canvas.height, o.dpi);
  const color = o.color === 'cmyk' ? 'cmyk' : o.color === 'mono' ? 'mono' : o.color === 'gray' ? 'gray' : clear ? 'rgba' : 'rgb';
  return writeTiff(img.data, canvas.width, canvas.height, { color, compression: o.compression ?? 'lzw', dpi: o.dpi });
}

/**
 * Copy a graph to the clipboard. It goes on as a picture (PNG at 300 dpi) and, unless pictureOnly,
 * also as a vector drawing (SVG), so PowerPoint and Word offer both when pasting: the vector one
 * stays sharp and can be turned into editable shapes (right-click, Convert to Shape).
 */
export async function copyGraphImage(graph: Graph, table: DataTable, pictureOnly = false): Promise<string> {
  const { svg, width, height } = graphSvg(graph, table);
  const { canvas } = await rasterize(svg, width, height, 300, '#ffffff');
  const png = await canvasBytes(canvas, 'image/png');
  const vector = pictureOnly ? undefined : new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?>\n' + svg);
  return window.gs.copyImage({ png: setPngDpi(png, 300), svg: vector, widthPx: width, heightPx: height });
}

// ----- write the DPI into the PNG (pHYs chunk), so journals and Word see the right print size -----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // pHYs
  dv.setUint32(8, ppm);
  dv.setUint32(12, ppm);
  chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  // insert after IHDR (8-byte signature + 25-byte IHDR chunk)
  const at = 33;
  const out = new Uint8Array(png.length + chunk.length);
  out.set(png.subarray(0, at), 0);
  out.set(chunk, at);
  out.set(png.subarray(at), at + chunk.length);
  return out;
}
