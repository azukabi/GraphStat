// A small grid of coloured cells (0.26): the synergy score of every dose pair of two drugs.
// Diverging colours run blue (below zero) through white to red (above zero).

export type MatrixHeatSpec = {
  kind: 'matrixHeat';
  title: string;
  xLabel: string;
  yLabel: string;
  xTicks: string[];
  yTicks: string[];
  /** values[row][column]; the first row is drawn at the bottom. */
  values: (number | null)[][];
  diverging?: boolean;
};

const mix = (a: [number, number, number], b: [number, number, number], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;

/** Blue for a value below zero, white at zero, red above it. */
export function divergingColor(v: number, span: number): string {
  const t = Math.min(1, Math.abs(v) / (span || 1));
  return v >= 0 ? mix([255, 255, 255], [214, 30, 60], t) : mix([255, 255, 255], [20, 90, 200], t);
}

export function MatrixHeat({ spec }: { spec: MatrixHeatSpec }) {
  const rows = spec.values.length;
  const colsN = Math.max(0, ...spec.values.map((r) => r.length));
  if (!rows || !colsN) return null;
  const all = spec.values.flat().filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const span = Math.max(1e-9, ...all.map((v) => Math.abs(v)));
  const cell = Math.max(34, Math.min(64, 320 / Math.max(rows, colsN)));
  const ML = Math.max(52, ...spec.yTicks.map((t) => t.length * 7 + 18)) + 18;
  const MT = 26;
  const MB = 54;
  const W = colsN * cell;
  const H = rows * cell;
  return (
    <svg className="matrix-heat" xmlns="http://www.w3.org/2000/svg" width={ML + W + 90} height={MT + H + MB} fontFamily="Arial, Helvetica, sans-serif" style={{ background: '#fff' }}>
      <text x={ML} y={14} fontSize={12} fontWeight="bold">
        {spec.title}
      </text>
      <g transform={`translate(${ML},${MT})`}>
        {spec.values.map((r, i) =>
          r.map((v, j) => {
            const y = H - (i + 1) * cell;
            return (
              <g key={`${i}-${j}`}>
                <rect className="heat-cell" x={j * cell} y={y} width={cell} height={cell} fill={typeof v === 'number' ? divergingColor(v, span) : '#f1f3f6'} stroke="#fff" />
                {typeof v === 'number' && (
                  <text x={j * cell + cell / 2} y={y + cell / 2 + 4} fontSize={11} textAnchor="middle" fill={Math.abs(v) > span * 0.6 ? '#fff' : '#222'}>
                    {v.toFixed(0)}
                  </text>
                )}
              </g>
            );
          }),
        )}
        {spec.yTicks.map((t, i) => (
          <text key={`y${i}`} x={-8} y={H - i * cell - cell / 2 + 4} fontSize={11} textAnchor="end">
            {t}
          </text>
        ))}
        {spec.xTicks.map((t, j) => (
          <text key={`x${j}`} x={j * cell + cell / 2} y={H + 16} fontSize={11} textAnchor="middle">
            {t}
          </text>
        ))}
        <text x={W / 2} y={H + 38} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.xLabel}
        </text>
        <text transform={`translate(${-ML + 12},${H / 2}) rotate(-90)`} fontSize={12} fontWeight="bold" textAnchor="middle">
          {spec.yLabel}
        </text>
        <g transform={`translate(${W + 20},0)`}>
          {[1, 0.5, 0, -0.5, -1].map((f, k) => (
            <g key={k} transform={`translate(0,${k * 20})`}>
              <rect width={14} height={14} fill={divergingColor(f * span, span)} stroke="#ccc" />
              <text x={19} y={11} fontSize={10}>
                {(f * span).toFixed(0)}
              </text>
            </g>
          ))}
        </g>
      </g>
    </svg>
  );
}
