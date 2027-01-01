import type { Drawing, Graph } from '../model/types';
import { dashArray } from './axes';
import { drawingText } from './liveResults';
import { insetPicture } from './inset';

type Pt = [number, number];

/** The points of a line, corner line or bracket's main line. */
export function linePoints(d: Drawing): Pt[] {
  const x2 = d.x2 ?? d.x;
  const y2 = d.y2 ?? d.y;
  if (d.kind === 'elbow') {
    if (d.route === 'vh') return [[d.x, d.y], [d.x, y2], [x2, y2]];
    if (d.route === 'hvh') {
      const mx = (d.x + x2) / 2;
      return [[d.x, d.y], [mx, d.y], [mx, y2], [x2, y2]];
    }
    return [[d.x, d.y], [x2, d.y], [x2, y2]];
  }
  return [[d.x, d.y], [x2, y2]];
}

/** Which ends of a line carry an arrow head. */
export function headsOf(d: Drawing): { start: boolean; end: boolean } {
  const h = d.heads ?? (d.kind === 'arrow' ? 'end' : 'none');
  return { start: h === 'start' || h === 'both', end: h === 'end' || h === 'both' };
}

/** Unit vector along a bracket and the normal on its tick side. */
function bracketFrame(d: Drawing) {
  const [[x1, y1], [x2, y2]] = linePoints(d);
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / len;
  const uy = (y2 - y1) / len;
  const side = d.side ?? 1;
  // For a left-to-right line the normal points down; for a top-to-bottom line it points left, so flip it to the right.
  return { ux, uy, nx: -uy * side * (Math.abs(uy) > Math.abs(ux) ? -1 : 1), ny: ux * side };
}

/** The lines of a text box: its own line breaks, and with a wrap width, words carried to the next line. */
export function textLines(d: Drawing): string[] {
  const raw = drawingText(d).split('\n');
  if (!d.wrap) return raw;
  const per = Math.max(1, Math.floor(d.wrap / ((d.fontSize ?? 14) * 0.56)));
  const out: string[] = [];
  for (const line of raw) {
    let cur = '';
    for (const word of line.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (next.length > per && cur) {
        out.push(cur);
        cur = word;
      } else cur = next;
      while (cur.length > per) {
        out.push(cur.slice(0, per));
        cur = cur.slice(per);
      }
    }
    out.push(cur);
  }
  return out;
}

/** A picture with its crop: the whole picture is scaled so that the part kept fills the box. */
function InsetGraph({ d, b }: { d: Drawing; b: { x: number; y: number; w: number; h: number } }) {
  const pic = insetPicture(d.inset!);
  if (!pic)
    return (
      <text x={b.x + 6} y={b.y + 16} fontSize={11} fill="#888">
        (the inset graph was deleted)
      </text>
    );
  return <image className="inset-graph" href={pic.url} x={b.x} y={b.y} width={b.w} height={b.h} preserveAspectRatio="xMidYMid meet" />;
}

function CroppedImage({ d, b }: { d: Drawing; b: { x: number; y: number; w: number; h: number } }) {
  const c = d.crop;
  if (!c || (!c.l && !c.t && !c.r && !c.b)) return <image href={d.src} x={b.x} y={b.y} width={b.w} height={b.h} preserveAspectRatio="none" />;
  const fw = Math.max(0.05, 1 - c.l - c.r);
  const fh = Math.max(0.05, 1 - c.t - c.b);
  const W = b.w / fw;
  const H = b.h / fh;
  return (
    <svg x={b.x} y={b.y} width={b.w} height={b.h} overflow="hidden">
      <image href={d.src} x={-c.l * W} y={-c.t * H} width={W} height={H} preserveAspectRatio="none" />
    </svg>
  );
}

/** The box a drawing covers, in graph px. */
export function drawingBox(d: Drawing): { x: number; y: number; w: number; h: number } {
  if (d.kind === 'text') {
    const fs = d.fontSize ?? 14;
    const lines = textLines(d);
    const w = d.wrap ? d.wrap : Math.max(8, ...lines.map((l) => l.length * fs * 0.56));
    const h = lines.length * fs * (d.lineHeight ?? 1.25);
    const x = d.align === 'middle' ? d.x - w / 2 : d.align === 'end' ? d.x - w : d.x;
    const pad = d.box ? 5 : 0;
    return { x: x - pad, y: d.y - fs - pad, w: w + pad * 2, h: h + pad * 2 };
  }
  const pts = linePoints(d);
  if (d.kind === 'bracket') {
    const f = bracketFrame(d);
    const t = d.tick ?? (d.bracket === 'ticks' ? 5 : 9);
    const a = d.bracket === 'caps' ? -t / 2 : 0;
    const b = d.bracket === 'caps' ? t / 2 : t;
    const [[x1, y1], [x2, y2]] = pts;
    pts.push([x1 + f.nx * a, y1 + f.ny * a], [x1 + f.nx * b, y1 + f.ny * b], [x2 + f.nx * b, y2 + f.ny * b]);
  }
  if (d.label) {
    const m = labelSpot(d);
    const fs = d.labelSize ?? d.fontSize ?? 12;
    const w = d.label.length * fs * 0.6;
    pts.push([m.x - w / 2, m.y - fs], [m.x + w / 2, m.y + 3]);
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Where the text of a line or bracket goes: the middle, on the side away from the ticks. */
function labelSpot(d: Drawing): { x: number; y: number; rot: number } {
  const pts = linePoints(d);
  // Middle segment of the path.
  const k = Math.floor((pts.length - 1) / 2);
  const [x1, y1] = pts[k];
  const [x2, y2] = pts[Math.min(k + 1, pts.length - 1)];
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const vertical = Math.abs(y2 - y1) > Math.abs(x2 - x1);
  const fs = d.labelSize ?? d.fontSize ?? 12;
  const away = d.kind === 'bracket' && d.bracket !== 'caps' ? -(d.side ?? 1) : -1;
  if (vertical) {
    const dir = d.kind === 'bracket' ? ((d.side ?? 1) === 1 ? 1 : -1) * (y2 >= y1 ? 1 : -1) : 1;
    return { x: mx + dir * (fs * 0.4 + 6), y: my + fs * 0.35, rot: 0 };
  }
  return { x: mx, y: away < 0 ? my - 5 : my + fs + 3, rot: 0 };
}

function arrowHead(tip: Pt, from: Pt, L: number, style: Drawing['headStyle'], color: string, w: number) {
  const ang = Math.atan2(tip[1] - from[1], tip[0] - from[0]);
  const a = [tip[0] - L * Math.cos(ang - 0.42), tip[1] - L * Math.sin(ang - 0.42)];
  const b = [tip[0] - L * Math.cos(ang + 0.42), tip[1] - L * Math.sin(ang + 0.42)];
  if (style === 'line' || style === 'open')
    return <path d={`M${a[0]},${a[1]}L${tip[0]},${tip[1]}L${b[0]},${b[1]}${style === 'open' ? 'Z' : ''}`} fill={style === 'open' ? '#fff' : 'none'} stroke={color} strokeWidth={w} strokeLinejoin="round" strokeLinecap="round" />;
  return <path d={`M${tip[0]},${tip[1]}L${a[0]},${a[1]}L${b[0]},${b[1]}Z`} fill={color} stroke={color} strokeWidth={1} strokeLinejoin="round" />;
}

/** Move a point toward another by a distance. */
function pull(p: Pt, q: Pt, by: number): Pt {
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  return [p[0] + ((q[0] - p[0]) / len) * by, p[1] + ((q[1] - p[1]) / len) * by];
}

/** One drawing as SVG. */
export function DrawingShape({ d, font }: { d: Drawing; font?: string }) {
  const w = d.width ?? 1.5;
  const dash = dashArray(d.pattern, w);
  switch (d.kind) {
    case 'text': {
      const fs = (d.fontSize ?? 14) * (d.script ? 0.7 : 1);
      const lh = d.lineHeight ?? 1.25;
      const lines = textLines(d);
      const b = drawingBox(d);
      const y0 = d.y + (d.script === 'super' ? -(d.fontSize ?? 14) * 0.4 : d.script === 'sub' ? (d.fontSize ?? 14) * 0.25 : 0);
      return (
        <g transform={d.rotate ? `rotate(${d.rotate},${d.x},${d.y})` : undefined}>
          {d.box && <rect x={b.x} y={b.y} width={b.w} height={b.h} fill={d.boxFill ?? 'none'} stroke={d.color} strokeWidth={d.boxWidth ?? 1} />}
          <text
            x={d.x}
            y={y0}
            fontSize={fs}
            fill={d.color}
            fontFamily={d.font ? `${d.font}, Helvetica, sans-serif` : font}
            fontWeight={d.bold ? 'bold' : 'normal'}
            fontStyle={d.italic ? 'italic' : 'normal'}
            textDecoration={d.underline ? 'underline' : undefined}
            textAnchor={d.align ?? 'start'}
          >
            {lines.map((l, i) => (
              <tspan key={i} x={d.x} dy={i === 0 ? 0 : fs * lh}>
                {l || ' '}
              </tspan>
            ))}
          </text>
        </g>
      );
    }
    case 'line':
    case 'arrow':
    case 'elbow':
    case 'bracket': {
      let pts = linePoints(d);
      const heads = d.kind === 'bracket' ? { start: false, end: false } : headsOf(d);
      const L = d.headSize ?? 6 + w * 3;
      const parts = [];
      if (d.kind === 'bracket') {
        const f = bracketFrame(d);
        const t = d.tick ?? (d.bracket === 'ticks' ? 5 : 9);
        const [[x1, y1], [x2, y2]] = pts;
        const a = d.bracket === 'caps' ? -t / 2 : 0;
        const b = d.bracket === 'caps' ? t / 2 : t;
        const path =
          d.bracket === 'caps'
            ? `M${x1 + f.nx * a},${y1 + f.ny * a}L${x1 + f.nx * b},${y1 + f.ny * b}M${x1},${y1}L${x2},${y2}M${x2 + f.nx * a},${y2 + f.ny * a}L${x2 + f.nx * b},${y2 + f.ny * b}`
            : `M${x1 + f.nx * b},${y1 + f.ny * b}L${x1},${y1}L${x2},${y2}L${x2 + f.nx * b},${y2 + f.ny * b}`;
        parts.push(<path key="b" d={path} fill="none" stroke={d.color} strokeWidth={w} strokeDasharray={dash} strokeLinejoin="miter" />);
      } else {
        const tip0 = pts[0];
        const tip1 = pts[pts.length - 1];
        // Stop the shaft short of each tip so a thick line does not poke through the head.
        pts = pts.map((p) => [...p] as Pt);
        if (heads.start && (d.headStyle ?? 'filled') !== 'line') pts[0] = pull(tip0, pts[1], L * 0.6);
        if (heads.end && (d.headStyle ?? 'filled') !== 'line') pts[pts.length - 1] = pull(tip1, pts[pts.length - 2], L * 0.6);
        parts.push(<polyline key="l" points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={d.color} strokeWidth={w} strokeDasharray={dash} strokeLinecap={d.kind === 'elbow' ? 'butt' : 'round'} strokeLinejoin="miter" />);
        const raw = linePoints(d);
        if (heads.start) parts.push(<g key="h0">{arrowHead(tip0, raw[1], L, d.headStyle, d.color, w)}</g>);
        if (heads.end) parts.push(<g key="h1">{arrowHead(tip1, raw[raw.length - 2], L, d.headStyle, d.color, w)}</g>);
      }
      if (d.label) {
        const m = labelSpot(d);
        parts.push(
          <text key="t" x={m.x} y={m.y} fontSize={d.labelSize ?? d.fontSize ?? 12} fill={d.color} fontFamily={font} textAnchor="middle" fontWeight={d.bold ? 'bold' : 'normal'}>
            {d.label}
          </text>,
        );
      }
      return <g>{parts}</g>;
    }
    case 'rect': {
      const b = drawingBox(d);
      const r = Math.min(d.radius ?? 0, b.w / 2, b.h / 2);
      return <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={r} ry={r} fill={d.fill ?? 'none'} stroke={d.color} strokeWidth={w} strokeDasharray={dash} />;
    }
    case 'ellipse': {
      const b = drawingBox(d);
      return <ellipse cx={b.x + b.w / 2} cy={b.y + b.h / 2} rx={b.w / 2} ry={b.h / 2} fill={d.fill ?? 'none'} stroke={d.color} strokeWidth={w} strokeDasharray={dash} />;
    }
    case 'arc': {
      // The top half of the ellipse that fills the box.
      const b = drawingBox(d);
      const rx = b.w / 2;
      const ry = b.h;
      return <path d={`M${b.x},${b.y + b.h}A${rx},${ry} 0 0 1 ${b.x + b.w},${b.y + b.h}`} fill={d.fill ?? 'none'} stroke={d.color} strokeWidth={w} strokeDasharray={dash} />;
    }
    case 'image': {
      const b = drawingBox(d);
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      return (
        <g transform={d.rotate ? `rotate(${d.rotate},${cx},${cy})` : undefined}>
          {d.inset ? <InsetGraph d={d} b={b} /> : d.src && <CroppedImage d={d} b={b} />}
          {(d.width ?? 0) > 0 && <rect x={b.x} y={b.y} width={b.w} height={b.h} fill="none" stroke={d.color} strokeWidth={d.width} strokeDasharray={dash} />}
        </g>
      );
    }
  }
}

/** Every drawing of a graph, for export. The graph page has 10px padding in the editor, none in exports. */
export function Drawings({ g }: { g: Graph }) {
  if (!g.drawings?.length) return null;
  return (
    <g className="drawings">
      {g.drawings.map((d) => (
        <DrawingShape key={d.id} d={d} font={`${g.font}, Helvetica, sans-serif`} />
      ))}
    </g>
  );
}

/** Size a graph must have so every drawing fits. */
export function drawingsExtent(g: Graph): { w: number; h: number } {
  let w = 0;
  let h = 0;
  for (const d of g.drawings ?? []) {
    const b = drawingBox(d);
    w = Math.max(w, b.x + b.w + (d.width ?? 1.5) + 2);
    h = Math.max(h, b.y + b.h + (d.width ?? 1.5) + 4);
  }
  return { w, h };
}
