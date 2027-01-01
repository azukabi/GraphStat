// Small line drawings of each graph type for the Change Graph Type strip.
// Drawn for GraphStat; simple shapes on a 48 × 36 grid.
import type { Graph } from '../../model/types';

const K = '#1f2937';
const F = '#9aa4b2';

function dots(xs: number[], ys: number[], r = 1.7, fill = K) {
  return xs.map((x, i) => <circle key={`${x}-${ys[i]}-${i}`} cx={x} cy={ys[i]} r={r} fill={fill} />);
}

function axes() {
  return <path d="M5,3V32H45" fill="none" stroke={K} strokeWidth={1.2} />;
}

export function GraphTypeIcon({ type }: { type: Graph['type'] }) {
  let body: React.ReactNode = null;
  switch (type) {
    case 'scatter':
      body = (
        <>
          {dots([13, 15, 17, 14, 16], [20, 17, 21, 14, 24])}
          {dots([31, 33, 35, 32, 34], [12, 9, 14, 17, 11])}
          <path d="M10,19H20M28,12.5H38" stroke={K} strokeWidth={1.4} />
        </>
      );
      break;
    case 'scatterBar':
      body = (
        <>
          <rect x={10} y={18} width={10} height={14} fill="none" stroke={K} />
          <rect x={28} y={11} width={10} height={21} fill="none" stroke={K} />
          {dots([13, 15, 17, 14, 16], [20, 17, 21, 14, 24], 1.4)}
          {dots([31, 33, 35, 32, 34], [12, 9, 14, 17, 11], 1.4)}
        </>
      );
      break;
    case 'aligned':
      body = (
        <>
          {dots([15, 15, 15, 15, 15], [24, 20, 17, 14, 11])}
          {dots([33, 33, 33, 33], [22, 16, 12, 8])}
        </>
      );
      break;
    case 'beforeAfter':
      body = (
        <>
          <path d="M15,24L33,12M15,19L33,9M15,14L33,17M15,27L33,20" stroke={F} strokeWidth={1} />
          {dots([15, 15, 15, 15, 33, 33, 33, 33], [24, 19, 14, 27, 12, 9, 17, 20])}
        </>
      );
      break;
    case 'bar':
      body = (
        <>
          <rect x={10} y={16} width={10} height={16} fill={F} stroke={K} />
          <rect x={28} y={10} width={10} height={22} fill={F} stroke={K} />
          <path d="M15,16V11M13,11H17M33,10V5M31,5H35" stroke={K} />
        </>
      );
      break;
    case 'meanPoints':
      body = (
        <>
          <path d="M15,13V25M13,13H17M13,25H17M33,7V19M31,7H35M31,19H35" stroke={K} />
          {dots([15, 33], [19, 13], 2.4)}
        </>
      );
      break;
    case 'meanLine':
      body = (
        <>
          <path d="M12,22L24,14L36,17" stroke={K} fill="none" />
          <path d="M12,17V27M24,9V19M36,12V22" stroke={K} />
          {dots([12, 24, 36], [22, 14, 17], 2.2)}
        </>
      );
      break;
    case 'floating':
      body = (
        <>
          <rect x={10} y={12} width={10} height={14} fill={F} stroke={K} />
          <rect x={28} y={6} width={10} height={16} fill={F} stroke={K} />
          <path d="M10,19H20M28,14H38" stroke={K} />
        </>
      );
      break;
    case 'box':
    case 'groupedBox':
      body = (
        <>
          <path d="M15,6V12M15,22V29M12,6H18M12,29H18M33,4V9M33,18V24M30,4H36M30,24H36" stroke={K} />
          <rect x={10} y={12} width={10} height={10} fill={F} stroke={K} />
          <rect x={28} y={9} width={10} height={9} fill={F} stroke={K} />
          <path d="M10,17H20M28,13H38" stroke={K} strokeWidth={1.4} />
        </>
      );
      break;
    case 'violin':
      body = (
        <>
          <path d="M15,6C20,12 21,18 17,24C16,27 15,29 15,29C15,29 14,27 13,24C9,18 10,12 15,6Z" fill={F} stroke={K} />
          <path d="M33,4C39,9 38,16 34,22L33,26L32,22C28,16 27,9 33,4Z" fill={F} stroke={K} />
        </>
      );
      break;
    case 'raincloud':
      body = (
        <>
          <path d="M14,5C8,10 7,17 14,26Z" fill={F} stroke={K} />
          <rect x={15} y={11} width={4} height={9} fill="none" stroke={K} />
          {dots([23, 25, 22, 24, 26], [9, 14, 17, 20, 12])}
          <path d="M32,4C26,9 26,15 32,22Z" fill={F} stroke={K} />
          <rect x={33} y={9} width={4} height={8} fill="none" stroke={K} />
          {dots([41, 43, 40, 42], [8, 12, 15, 18])}
        </>
      );
      break;
    case 'stackedDots':
      body = dots([10, 14, 18, 10, 14, 10, 30, 34, 30, 34, 38, 30], [25, 25, 25, 20, 20, 15, 18, 18, 13, 13, 13, 8]);
      break;
    case 'waterfall':
      body = <path d="M8,20V6M13,20V9M18,20V12M23,20V16M28,20V22M33,20V25M38,20V28M43,20V30" stroke={K} strokeWidth={3.2} />;
      break;
    case 'xy':
      body = dots([11, 18, 25, 32, 40], [27, 22, 16, 12, 8]);
      break;
    case 'xyBand':
      body = (
        <>
          <path d="M8,26L16,20L24,15L32,11L42,7V13L32,17L24,21L16,26L8,31Z" fill={F} stroke="none" />
          <path d="M8,28L16,23L24,18L32,14L42,10" fill="none" stroke={K} strokeWidth={1.5} />
        </>
      );
      break;
    case 'xySpaghetti':
      body = (
        <>
          <path d="M8,26L18,22L28,18L42,12M8,30L18,24L28,22L42,16M8,22L18,20L28,13L42,8" fill="none" stroke={F} />
          <path d="M8,26L18,22L28,18L42,12" fill="none" stroke={K} strokeWidth={2} />
        </>
      );
      break;
    case 'xyMarginal':
      body = (
        <>
          <path d="M12,6V3M16,6V1M20,6V2M24,6V4M42,14H45M42,18H47M42,22H46M42,26H44" stroke={K} strokeWidth={2.5} />
          {dots([12, 18, 24, 30, 36], [28, 24, 20, 17, 12])}
        </>
      );
      break;
    case 'estimationMulti':
      body = (
        <>
          {dots([9, 10, 9, 21, 22, 21, 33, 34, 33], [6, 9, 12, 4, 7, 10, 3, 6, 8])}
          <path d="M4,24H46" stroke={F} strokeDasharray="2 2" />
          <path d="M22,20V30M34,17V27" stroke={K} strokeWidth={1.5} />
          <circle cx={22} cy={25} r={2} fill={K} />
          <circle cx={34} cy={22} r={2} fill={K} />
        </>
      );
      break;
    case 'xyLine':
      body = (
        <>
          <path d="M11,27L18,22L25,16L32,12L40,8" fill="none" stroke={K} />
          {dots([11, 18, 25, 32, 40], [27, 22, 16, 12, 8])}
        </>
      );
      break;
    case 'xyLineOnly':
      body = <path d="M11,27L18,22L25,16L32,12L40,8" fill="none" stroke={K} strokeWidth={1.4} />;
      break;
    case 'xySpikes':
      body = <path d="M12,32V27M19,32V21M26,32V16M33,32V11M40,32V7" stroke={K} strokeWidth={3} />;
      break;
    case 'xyArea':
      body = <path d="M6,32L11,27L18,22L25,16L32,12L40,8V32Z" fill={F} stroke={K} />;
      break;
    case 'survival':
    case 'survivalCI':
    case 'survivalPoints':
      body = (
        <>
          {type === 'survivalCI' && <path d="M6,3H13V9H21V14H29V20H37V24H44M6,3H13V3H21V7H29V12H37V16H44" fill="none" stroke={F} strokeDasharray="2 2" />}
          <path d="M6,3H13V7H21V12H29V17H37V21H44" fill="none" stroke={K} strokeWidth={1.4} />
          {type === 'survival' && <path d="M17,5V9M33,15V19" stroke={K} />}
          {type === 'survivalPoints' && dots([13, 21, 29, 37, 17], [7, 12, 17, 21, 7])}
        </>
      );
      break;
    case 'groupedScatter':
      body = (
        <>
          {dots([11, 13, 12], [20, 23, 17])}
          {dots([18, 20, 19], [14, 11, 16], 1.7, '#fff')}
          {dots([29, 31, 30], [22, 19, 25])}
          {dots([36, 38, 37], [12, 9, 15], 1.7, '#fff')}
          <g fill="none" stroke={K}>
            {[18, 20, 19, 36, 38, 37].map((x, i) => (
              <circle key={i} cx={x} cy={[14, 11, 16, 12, 9, 15][i]} r={1.7} />
            ))}
          </g>
        </>
      );
      break;
    case 'groupedScatterBar':
      body = (
        <>
          <rect x={9} y={20} width={6} height={12} fill="none" stroke={K} />
          <rect x={16} y={13} width={6} height={19} fill={F} stroke={K} />
          <rect x={27} y={18} width={6} height={14} fill="none" stroke={K} />
          <rect x={34} y={10} width={6} height={22} fill={F} stroke={K} />
          {dots([12, 19, 30, 37], [22, 15, 20, 12], 1.3)}
        </>
      );
      break;
    case 'groupedBar':
      body = (
        <>
          <rect x={9} y={18} width={6} height={14} fill="none" stroke={K} />
          <rect x={15} y={11} width={6} height={21} fill={K} stroke={K} />
          <rect x={28} y={14} width={6} height={18} fill="none" stroke={K} />
          <rect x={34} y={8} width={6} height={24} fill={K} stroke={K} />
        </>
      );
      break;
    case 'separatedBar':
      body = (
        <>
          <rect x={8} y={18} width={5} height={14} fill="none" stroke={K} />
          <rect x={14} y={14} width={5} height={18} fill={F} stroke={K} />
          <rect x={27} y={11} width={5} height={21} fill="none" stroke={K} />
          <rect x={33} y={7} width={5} height={25} fill={F} stroke={K} />
        </>
      );
      break;
    case 'stackedBar':
      body = (
        <>
          <rect x={11} y={20} width={10} height={12} fill={F} stroke={K} />
          <rect x={11} y={12} width={10} height={8} fill={K} stroke={K} />
          <rect x={29} y={17} width={10} height={15} fill={F} stroke={K} />
          <rect x={29} y={6} width={10} height={11} fill={K} stroke={K} />
        </>
      );
      break;
    case 'groupedLine':
      body = (
        <>
          <path d="M11,25L24,18L37,14" fill="none" stroke={K} />
          <path d="M11,18L24,10L37,7" fill="none" stroke={K} strokeDasharray="2 2" />
          {dots([11, 24, 37], [25, 18, 14], 2)}
          {dots([11, 24, 37], [18, 10, 7], 2, '#fff')}
          <g fill="none" stroke={K}>
            <circle cx={11} cy={18} r={2} />
            <circle cx={24} cy={10} r={2} />
            <circle cx={37} cy={7} r={2} />
          </g>
        </>
      );
      break;
    case 'pie':
    case 'donut':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <path d="M24,18L24,3A15,15 0 0 1 38.3,22.6Z" fill={K} stroke="#fff" />
          <path d="M24,18L38.3,22.6A15,15 0 0 1 12.5,27.6Z" fill={F} stroke="#fff" />
          <path d="M24,18L12.5,27.6A15,15 0 0 1 24,3Z" fill="#d1d5db" stroke="#fff" />
          {type === 'donut' && <circle cx={24} cy={18} r={7} fill="#fff" />}
        </svg>
      );
    case 'partsBar':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          {[6, 20].map((y) => (
            <g key={y}>
              <rect x={4} y={y} width={18} height={10} fill={K} />
              <rect x={22} y={y} width={12} height={10} fill={F} />
              <rect x={34} y={y} width={10} height={10} fill="#d1d5db" />
            </g>
          ))}
        </svg>
      );
    case 'panels':
      body = (
        <>
          {[0, 1, 2, 3].map((i) => (
            <rect key={i} x={6 + (i % 2) * 18} y={5 + Math.floor(i / 2) * 16} width={16} height={14} fill="none" stroke="#5a6b7d" strokeWidth={0.8} />
          ))}
          {[
            [10, 14], [14, 11], [18, 8], [28, 15], [33, 10], [12, 30], [17, 27], [29, 31], [35, 26],
          ].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={1.3} fill="#0057ff" />
          ))}
        </>
      );
      break;
    case 'scatterMatrix':
      body = (
        <>
          {[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => <rect key={`${r}${c}`} x={6 + c * 12} y={4 + r * 11} width={11} height={10} fill={r === c ? '#c9dcef' : 'none'} stroke="#5a6b7d" strokeWidth={0.8} />))}
          {[
            [21, 9],
            [24, 12],
            [9, 20],
            [13, 18],
            [33, 30],
            [29, 33],
          ].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={1.3} fill="#0057ff" />
          ))}
        </>
      );
      break;
    case 'bubble':
      body = (
        <>
          {[
            [16, 24, 4],
            [24, 14, 7],
            [34, 20, 5],
            [38, 9, 3],
          ].map(([x, y, r], i) => (
            <circle key={i} cx={x} cy={y} r={r} fill="#0057ff" fillOpacity={0.35 + i * 0.15} />
          ))}
        </>
      );
      break;
    case 'venn':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <circle cx={18} cy={18} r={12} fill="#0057ff" fillOpacity={0.35} stroke="#0057ff" />
          <circle cx={30} cy={18} r={12} fill="#ff1e56" fillOpacity={0.35} stroke="#ff1e56" />
        </svg>
      );
    case 'upset':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          {[16, 11, 7, 4].map((h, i) => (
            <rect key={i} x={10 + i * 9} y={18 - h} width={6} height={h} fill="#1b1b3a" />
          ))}
          {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <circle key={`${r}${c}`} cx={13 + c * 9} cy={23 + r * 5} r={1.8} fill={(c + r) % 2 ? '#d5d7de' : '#0057ff'} />))}
        </svg>
      );
    case 'dumbbell':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          {[8, 16, 24, 32].map((y, i) => (
            <g key={i}>
              <line x1={8 + i * 2} x2={34 - i * 3} y1={y} y2={y} stroke="#b7bec6" strokeWidth={2.4} strokeLinecap="round" />
              <circle cx={8 + i * 2} cy={y} r={3} fill="#0057ff" />
              <circle cx={34 - i * 3} cy={y} r={3} fill="#ff1e56" />
            </g>
          ))}
        </svg>
      );
    case 'lollipop':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          {[[8, 36], [16, 28], [24, 40], [32, 20]].map(([y, x], i) => (
            <g key={i}>
              <line x1={8} x2={x} y1={y} y2={y} stroke="#0057ff" strokeWidth={2} strokeOpacity={0.6} />
              <circle cx={x} cy={y} r={3.4} fill="#0057ff" />
            </g>
          ))}
          <line x1={8} x2={8} y1={2} y2={34} stroke="#1b1b3a" />
        </svg>
      );
    case 'contour':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <rect x={6} y={4} width={36} height={28} fill="#0057ff" fillOpacity={0.12} />
          <ellipse cx={24} cy={18} rx={16} ry={12} fill="#0057ff" fillOpacity={0.18} />
          <ellipse cx={24} cy={18} rx={10.5} ry={8} fill="#0057ff" fillOpacity={0.3} />
          <ellipse cx={24} cy={18} rx={5} ry={4} fill="#ff1e56" fillOpacity={0.6} />
          <rect x={6} y={4} width={36} height={28} fill="none" stroke="#1b1b3a" />
        </svg>
      );
    case 'surface':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <path d="M6,24 L18,16 L30,22 L42,12 L42,24 L30,32 L18,28 L6,30 Z" fill="#0057ff" fillOpacity={0.3} stroke="#1b1b3a" strokeWidth={0.8} />
          <path d="M6,24 L18,16 L30,22 L42,12" fill="none" stroke="#ff1e56" strokeWidth={1.6} />
          <path d="M18,16 L18,28 M30,22 L30,32" stroke="#1b1b3a" strokeWidth={0.6} />
        </svg>
      );
    case 'stackedArea':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <path d="M8,32 L8,26 L20,22 L32,24 L42,18 L42,32 Z" fill="#0057ff" fillOpacity={0.5} />
          <path d="M8,26 L20,22 L32,24 L42,18 L42,10 L32,14 L20,10 L8,16 Z" fill="#ff1e56" fillOpacity={0.4} />
          <line x1={8} x2={8} y1={4} y2={32} stroke="#1b1b3a" />
          <line x1={8} x2={44} y1={32} y2={32} stroke="#1b1b3a" />
        </svg>
      );
    case 'mosaic':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <rect x={6} y={6} width={16} height={14} fill="#0057ff" fillOpacity={0.45} stroke="#1b1b3a" strokeWidth={0.7} />
          <rect x={6} y={21} width={16} height={9} fill="#0057ff" fillOpacity={0.18} stroke="#1b1b3a" strokeWidth={0.7} />
          <rect x={23} y={6} width={9} height={8} fill="#ff1e56" fillOpacity={0.3} stroke="#1b1b3a" strokeWidth={0.7} />
          <rect x={23} y={15} width={9} height={15} fill="#ff1e56" fillOpacity={0.5} stroke="#1b1b3a" strokeWidth={0.7} />
          <rect x={33} y={6} width={9} height={18} fill="#9aa1a9" fillOpacity={0.35} stroke="#1b1b3a" strokeWidth={0.7} />
          <rect x={33} y={25} width={9} height={5} fill="#9aa1a9" fillOpacity={0.2} stroke="#1b1b3a" strokeWidth={0.7} />
        </svg>
      );
    case 'treemap':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <rect x={6} y={6} width={20} height={24} fill="#0057ff" fillOpacity={0.5} stroke="#fff" strokeWidth={1.2} />
          <rect x={27} y={6} width={15} height={13} fill="#ff1e56" fillOpacity={0.5} stroke="#fff" strokeWidth={1.2} />
          <rect x={27} y={20} width={8} height={10} fill="#00c2a8" fillOpacity={0.6} stroke="#fff" strokeWidth={1.2} />
          <rect x={36} y={20} width={6} height={10} fill="#ffb300" fillOpacity={0.6} stroke="#fff" strokeWidth={1.2} />
        </svg>
      );
    case 'waffle':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          {Array.from({ length: 25 }, (_, i) => (
            <rect key={i} x={10 + (i % 5) * 6} y={6 + Math.floor(i / 5) * 6} width={5} height={5} rx={1} fill={i < 9 ? '#0057ff' : i < 16 ? '#ff1e56' : '#9aa1a9'} fillOpacity={0.75} />
          ))}
        </svg>
      );
    case 'flow':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <path d="M12,4 C24,4 24,6 36,6 L36,16 C24,16 24,16 12,16 Z" fill="#0057ff" fillOpacity={0.35} />
          <path d="M12,18 C24,18 24,20 36,20 L36,32 C24,32 24,30 12,30 Z" fill="#ff1e56" fillOpacity={0.35} />
          <rect x={8} y={4} width={4} height={12} fill="#0057ff" />
          <rect x={8} y={18} width={4} height={12} fill="#ff1e56" />
          <rect x={36} y={6} width={4} height={10} fill="#0057ff" />
          <rect x={36} y={20} width={4} height={12} fill="#ff1e56" />
        </svg>
      );
    case 'slope':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <line x1={12} x2={12} y1={4} y2={32} stroke="#d5d9df" />
          <line x1={36} x2={36} y1={4} y2={32} stroke="#d5d9df" />
          <line x1={12} y1={26} x2={36} y2={10} stroke="#0057ff" strokeWidth={1.4} />
          <line x1={12} y1={22} x2={36} y2={14} stroke="#0057ff" strokeWidth={1.4} />
          <line x1={12} y1={12} x2={36} y2={24} stroke="#ff1e56" strokeWidth={1.4} />
          <line x1={12} y1={20} x2={36} y2={15} stroke="#1b1b3a" strokeWidth={3} />
        </svg>
      );
    case 'radar':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <polygon points="24,3 39,13 34,31 14,31 9,13" fill="none" stroke="#d5d9df" />
          <polygon points="24,8 34,14 30,26 17,27 14,15" fill="#0057ff" fillOpacity={0.25} stroke="#0057ff" strokeWidth={1.4} />
          <polygon points="24,12 37,13 27,23 19,24 11,13" fill="#ff1e56" fillOpacity={0.2} stroke="#ff1e56" strokeWidth={1.4} />
        </svg>
      );
    case 'ridgeline':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <path d="M4,14C14,14 16,3 22,3C28,3 30,14 44,14Z" fill="#0057ff" fillOpacity={0.8} />
          <path d="M4,23C10,23 14,10 20,10C27,10 32,23 44,23Z" fill="#ff1e56" fillOpacity={0.8} />
          <path d="M4,32C16,32 22,18 28,18C34,18 36,32 44,32Z" fill="#00b37e" fillOpacity={0.8} />
        </svg>
      );
    case 'superplot':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          {[[12, 20, '#0057ff'], [15, 24, '#ff1e56'], [10, 17, '#00b37e'], [33, 12, '#0057ff'], [36, 9, '#ff1e56'], [31, 14, '#00b37e'], [14, 26, '#0057ff'], [34, 7, '#ff1e56']].map(([x, y, c], i) => (
            <circle key={i} cx={x as number} cy={y as number} r={1.6} fill={c as string} fillOpacity={0.5} />
          ))}
          <circle cx={13} cy={21} r={3.2} fill="#0057ff" stroke="#fff" />
          <circle cx={35} cy={10} r={3.2} fill="#ff1e56" stroke="#fff" />
          <line x1={4} x2={44} y1={33} y2={33} stroke="#999" />
        </svg>
      );
    case 'forest':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          <line x1={24} x2={24} y1={3} y2={33} stroke="#999" strokeDasharray="2 2" />
          {[[14, 30, 22], [20, 38, 29], [10, 26, 18], [22, 34, 28]].map(([a, b, e], i) => (
            <g key={i}>
              <line x1={a} x2={b} y1={7 + i * 7} y2={7 + i * 7} stroke="#1f4e8c" strokeWidth={1.5} />
              <rect x={e - 2.5} y={4.5 + i * 7} width={5} height={5} fill="#1f4e8c" />
            </g>
          ))}
        </svg>
      );
    case 'heatmap':
      return (
        <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
          {[0, 1, 2, 3].flatMap((r) =>
            [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} x={6 + c * 9} y={3 + r * 7.5} width={9} height={7.5} fill={['#3b528b', '#21918c', '#5ec962', '#fde725'][(r + c) % 4]} />),
          )}
        </svg>
      );
  }
  return (
    <svg width="48" height="36" viewBox="0 0 48 36" aria-hidden>
      {axes()}
      {body}
    </svg>
  );
}
