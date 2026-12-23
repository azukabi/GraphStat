import { useState } from 'react';
import { Modal, NumberInput } from '../Modal';
import { closeDialog } from '../../model/store';
import type { Axis, DataTable, ExtraTick, Graph, Id } from '../../model/types';
import { defaultAxis, familyOf } from '../../graph/defaults';
import { makeScale } from '../../graph/axes';
import { DATE_FORMATS } from '../../model/dates';
import { ColorPick, P, PatternSelect, Section, Sel, ThickSelect } from './controls';
import { GraphPreview, useGraphDraft } from './FormatGraph';

export type FormatAxesTab = 'frame' | 'x' | 'y' | 'y2' | 'titles';

const FONTS = ['Arial', 'Helvetica', 'Calibri', 'Segoe UI', 'Times New Roman', 'Georgia', 'Verdana', 'Courier New'];
const FONT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];

function FrameTab({ draft, setDraft, table }: { draft: Graph; setDraft: (g: Graph) => void; table: DataTable }) {
  const set = (patch: Partial<Graph>) => setDraft({ ...draft, ...patch });
  const xy = familyOf(table) === 'xy';
  const W = xy ? draft.plotWidth ?? 360 : Math.max(1, draft.dataSetIds.length) * draft.columnWidth;
  const [shape, setShape] = useState<'auto' | 'tall' | 'wide' | 'square' | 'custom'>('auto');
  const applyShape = (s: typeof shape) => {
    setShape(s);
    if (s === 'auto' || s === 'custom') return;
    // The long axis is 1.5 times the short one on tall and wide graphs.
    const ratio = s === 'tall' ? 1.5 : s === 'wide' ? 1 / 1.5 : 1;
    if (xy) set({ plotHeight: Math.round((draft.plotWidth ?? 360) * ratio) });
    else set({ plotHeight: Math.round(Math.max(120, W * ratio)) });
  };
  return (
    <div className="pform">
      <Section title="Shape, size and position">
        <div className="pg">
          <P label="Shape:">
            <Sel
              value={shape}
              onChange={applyShape}
              options={[
                { id: 'auto', label: 'Auto' },
                { id: 'tall', label: 'Tall' },
                { id: 'wide', label: 'Wide' },
                { id: 'square', label: 'Square' },
                { id: 'custom', label: 'Custom' },
              ]}
            />
          </P>
          <P label="Height (px):">
            <NumberInput value={draft.plotHeight} min={60} max={1500} onChange={(v) => v !== null && set({ plotHeight: v })} />
          </P>
          {xy ? (
            <P label="Width (px):">
              <NumberInput value={draft.plotWidth ?? 360} min={60} max={2000} onChange={(v) => v !== null && set({ plotWidth: v })} />
            </P>
          ) : (
            <P label="Column width (px):">
              <NumberInput value={draft.columnWidth} min={10} max={300} onChange={(v) => v !== null && set({ columnWidth: v })} />
            </P>
          )}
        </div>
      </Section>
      <Section title="Axes and colors">
        <div className="pg">
          <P label="Axis thickness:">
            <ThickSelect value={draft.axisWidth ?? 1.2} onChange={(v) => set({ axisWidth: v })} />
          </P>
          <P label="Axis color:">
            <ColorPick value={draft.axisColor ?? '#222222'} onChange={(c) => set({ axisColor: c })} />
          </P>
          <span className="pl" />
          <span className="pc" />
          <P label="Plotting area color:">
            <ColorPick value={draft.plotBg ?? '#ffffff'} onChange={(c) => set({ plotBg: c })} />
          </P>
          <P label="Page background:">
            <ColorPick value={draft.pageBg ?? '#ffffff'} onChange={(c) => set({ pageBg: c })} />
          </P>
        </div>
      </Section>
      <Section title="Frame and axes">
        <div className="pg">
          <P label="Frame style:">
            <Sel
              value={draft.frame === 'none' ? 'axes' : draft.frame}
              onChange={(v) => set({ frame: v })}
              options={[
                { id: 'axes', label: 'No frame' },
                { id: 'offset', label: 'Offset X and Y axes' },
                { id: 'box', label: 'Plain frame' },
                { id: 'mirrored', label: 'Frame with ticks mirrored' },
              ]}
            />
          </P>
          <P label="Hide axes:">
            <Sel
              value={draft.frame === 'none' ? 'both' : draft.hideAxes ?? 'none'}
              onChange={(v) => (v === 'both' ? set({ frame: 'none', hideAxes: 'none' }) : set({ frame: draft.frame === 'none' ? 'axes' : draft.frame, hideAxes: v }))}
              options={[
                { id: 'none', label: 'Show both axes' },
                { id: 'x', label: 'Hide X axis' },
                { id: 'y', label: 'Hide Y axis' },
                { id: 'both', label: 'Hide both axes' },
              ]}
            />
          </P>
        </div>
      </Section>
      <Section title="Grid lines">
        <div className="pg">
          <P label="Major grid:">
            <Sel
              value={draft.majorGrid ?? (draft.gridY ? 'y' : 'none')}
              onChange={(v) => set({ majorGrid: v, gridY: v === 'y' || v === 'xy' })}
              options={[
                { id: 'none', label: 'None' },
                { id: 'y', label: 'Y (horizontal lines)' },
                { id: 'x', label: 'X (vertical lines)', disabled: !xy },
                { id: 'xy', label: 'X and Y', disabled: !xy },
              ]}
            />
          </P>
          <P label="Minor grid:">
            <Sel
              value={draft.minorGrid ?? 'none'}
              onChange={(v) => set({ minorGrid: v })}
              options={[
                { id: 'none', label: 'None' },
                { id: 'y', label: 'Y (horizontal lines)' },
                { id: 'x', label: 'X (vertical lines)', disabled: !xy },
                { id: 'xy', label: 'X and Y', disabled: !xy },
              ]}
            />
          </P>
          <span className="pl" />
          <span className="pc" />
          <P label="Color:">
            <ColorPick value={draft.gridColor ?? '#d9dde3'} onChange={(c) => set({ gridColor: c })} />
          </P>
          <P label="Thickness:">
            <ThickSelect value={draft.gridWidth ?? 1} onChange={(v) => set({ gridWidth: v })} />
          </P>
          <P label="Pattern:">
            <PatternSelect value={draft.gridPattern ?? 'solid'} onChange={(v) => set({ gridPattern: v })} />
          </P>
        </div>
      </Section>
    </div>
  );
}

function AxisTab({ axis, onChange, numeric, which, values }: { axis: Axis; onChange: (a: Axis) => void; numeric: boolean; which: 'x' | 'y'; values: number[] }) {
  const set = (patch: Partial<Axis>) => onChange({ ...axis, ...patch });
  const auto = axis.min === null && axis.max === null && axis.tick === null;
  const cur = makeScale(axis, values, [0, 100], which === 'y');
  const [d0, d1] = cur.s.domain() as [number, number];
  const dirLabels = which === 'x' ? { out: 'Down', in: 'Up', cross: 'Both', none: 'None' } : { out: 'Left', in: 'Right', cross: 'Both', none: 'None' };
  const extra = axis.extraTicks ?? [];
  const setExtra = (list: ExtraTick[]) => set({ extraTicks: list });
  return (
    <div className="pform">
      <div className="pg">
        <P label="Gaps and Direction:">
          <Sel
            value={axis.gap && numeric ? 'gap' : axis.direction ?? 'standard'}
            onChange={(v) => {
              if (v === 'gap') {
                const lo = Math.min(d0, d1);
                const hi = Math.max(d0, d1);
                set({ direction: 'standard', scale: 'linear', gap: { from: +(lo + (hi - lo) * 0.3).toPrecision(3), to: +(lo + (hi - lo) * 0.6).toPrecision(3), at: 50 } });
              } else set({ direction: v, gap: null });
            }}
            options={[
              { id: 'standard', label: 'Standard' },
              { id: 'reverse', label: 'Reverse', disabled: !numeric },
              { id: 'gap', label: 'Two segments (with a gap)', disabled: !numeric },
              { id: 'none', label: 'No axis' },
            ]}
          />
        </P>
        {numeric && (
          <P label="Scale:">
            <Sel
              value={axis.scale}
              onChange={(v) => set({ scale: v, min: null, max: null, tick: null, minorTicks: v === 'linear' ? axis.minorTicks : 0 })}
              options={[
                { id: 'linear', label: 'Linear' },
                { id: 'log10', label: 'Log 10' },
                { id: 'log2', label: 'Log 2' },
                { id: 'ln', label: 'Ln' },
              ]}
            />
          </P>
        )}
      </div>
      {numeric && (
        <>
          <label className="check-row">
            <input
              type="checkbox"
              checked={auto}
              onChange={(e) => (e.target.checked ? set({ min: null, max: null, tick: null }) : set({ min: +Math.min(d0, d1).toPrecision(6), max: +Math.max(d0, d1).toPrecision(6), tick: cur.ticks.length > 1 && !cur.log ? +(cur.ticks[1] - cur.ticks[0]).toPrecision(6) : null }))}
            />{' '}
            Automatically determine the range and interval
          </label>
          <Section title="Range" off={auto}>
            <div className="pg">
              <P label="Minimum:">
                <NumberInput value={axis.min ?? +Math.min(d0, d1).toPrecision(6)} onChange={(v) => set({ min: v })} />
              </P>
              <P label="Maximum:">
                <NumberInput value={axis.max ?? +Math.max(d0, d1).toPrecision(6)} onChange={(v) => set({ max: v })} />
              </P>
            </div>
          </Section>
        </>
      )}
      {numeric && axis.gap && (
        <Section title="Gap (break in the axis)">
          <div className="pg">
            <P label="Leave out values from:">
              <NumberInput className="gap-from" value={axis.gap.from} onChange={(v) => v !== null && set({ gap: { ...axis.gap!, from: v } })} />
            </P>
            <P label="to:">
              <NumberInput className="gap-to" value={axis.gap.to} onChange={(v) => v !== null && set({ gap: { ...axis.gap!, to: v } })} />
            </P>
            <P label="First segment length (% of axis):">
              <NumberInput value={axis.gap.at} min={10} max={90} onChange={(v) => v !== null && set({ gap: { ...axis.gap!, at: Math.min(90, Math.max(10, v)) } })} />
            </P>
          </div>
          {axis.gap.to <= axis.gap.from && <p className="warn-text">The end of the gap must be larger than its start.</p>}
        </Section>
      )}
      <Section title="All ticks">
        <div className="pg">
          <P label="Ticks direction:">
            <Sel value={axis.tickDirection} onChange={(v) => set({ tickDirection: v })} options={(['out', 'in', 'cross', 'none'] as const).map((d) => ({ id: d, label: dirLabels[d] }))} />
          </P>
          <P label="Numbering location:">
            <Sel value={axis.numbering ?? 'auto'} onChange={(v) => set({ numbering: v })} options={[{ id: 'auto', label: which === 'x' ? 'Auto (below)' : 'Auto (left)' }, { id: 'none', label: 'None' }]} />
          </P>
          <P label="Ticks length:">
            <Sel value={axis.tickLength ?? 'normal'} onChange={(v) => set({ tickLength: v })} options={[{ id: 'short', label: 'Short' }, { id: 'normal', label: 'Normal' }, { id: 'long', label: 'Long' }, { id: 'veryLong', label: 'Very long' }]} />
          </P>
          {which === 'x' && (
            <P label="Numbering angle:">
              <Sel value={axis.labelAngle} onChange={(v) => set({ labelAngle: v })} options={[{ id: 0, label: '0° (horizontal)' }, { id: 45, label: '45°' }, { id: 90, label: '90° (vertical)' }]} />
            </P>
          )}
        </div>
      </Section>
      {numeric && (
        <Section title="Dates" checked={!!axis.dates} onCheck={(v) => set({ dates: v })}>
          <p className="muted">The values are days since 1 January 1970, so the ticks fall on days, months or years.</p>
          <div className="pg">
            <P label="Written as:">
              <Sel className="inp sm axis-date-format" value={axis.dateFormat ?? 'auto'} onChange={(v) => set({ dateFormat: v })} options={DATE_FORMATS.map(([id, label]) => ({ id, label }))} />
            </P>
          </div>
        </Section>
      )}
      {numeric && (
        <Section title="Regularly spaced ticks">
          <div className="pg">
            <P label={cur.log ? 'Major ticks every (powers):' : 'Major ticks interval:'}>
              <NumberInput value={axis.tick} allowEmpty placeholder="Auto" min={0} onChange={(v) => set({ tick: v && v > 0 ? v : null })} />
            </P>
            <P label="Number format:">
              <Sel value={axis.numberFormat ?? 'decimal'} onChange={(v) => set({ numberFormat: v })} options={[{ id: 'decimal', label: 'Decimal' }, { id: 'scientific', label: 'Scientific' }, { id: 'power10', label: 'Power of 10' }, { id: 'antilog', label: 'Antilog' }]} />
            </P>
            <P label="Prefix:">
              <input className="inp sm" value={axis.prefix ?? ''} onChange={(e) => set({ prefix: e.target.value })} />
            </P>
            <P label="Minor ticks:">
              <Sel
                value={axis.minorTicks}
                onChange={(v) => set({ minorTicks: v })}
                options={[{ id: 0, label: 'None' }, ...[1, 2, 3, 4, 5, 9].map((v) => ({ id: v, label: String(v) })), ...(cur.log ? [{ id: 8, label: 'Log (2 to 9)' }] : [])]}
              />
            </P>
            <P label="Thousands:">
              <Sel value={axis.thousands ?? 'none'} onChange={(v) => set({ thousands: v })} options={[{ id: 'none', label: '1000' }, { id: 'comma', label: '1,000' }, { id: 'space', label: '1 000' }, { id: 'period', label: '1.000' }]} />
            </P>
            <P label="Suffix:">
              <input className="inp sm" value={axis.suffix ?? ''} onChange={(e) => set({ suffix: e.target.value })} />
            </P>
            <span className="pl" />
            <span className="pc" />
            <P label="Decimals:">
              <Sel value={axis.decimals === null ? -1 : axis.decimals} onChange={(v) => set({ decimals: v < 0 ? null : v })} options={[{ id: -1, label: 'Auto' }, ...[0, 1, 2, 3, 4, 5, 6].map((d) => ({ id: d, label: String(d) }))]} />
            </P>
          </div>
        </Section>
      )}
      {numeric && (
        <Section title="Additional ticks and grid lines">
          <table className="extra-ticks">
            <thead>
              <tr>
                <th>At {which.toUpperCase()} =</th>
                <th>Tick</th>
                <th>Line</th>
                <th>Text</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {extra.map((et, k) => (
                <tr key={k}>
                  <td>
                    <NumberInput value={et.at} onChange={(v) => v !== null && setExtra(extra.map((e, j) => (j === k ? { ...e, at: v } : e)))} />
                  </td>
                  <td>
                    <input type="checkbox" checked={et.tick} onChange={(e) => setExtra(extra.map((x, j) => (j === k ? { ...x, tick: e.target.checked } : x)))} />
                  </td>
                  <td>
                    <input type="checkbox" checked={et.line} onChange={(e) => setExtra(extra.map((x, j) => (j === k ? { ...x, line: e.target.checked } : x)))} />
                  </td>
                  <td>
                    <input className="inp sm" value={et.text} onChange={(e) => setExtra(extra.map((x, j) => (j === k ? { ...x, text: e.target.value } : x)))} />
                  </td>
                  <td>
                    <button className="btn small" onClick={() => setExtra(extra.filter((_, j) => j !== k))} aria-label="Remove">
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="btn small" onClick={() => setExtra([...extra, { at: +((d0 + d1) / 2).toPrecision(3), tick: true, line: true, text: '' }])}>
            + Add tick or grid line
          </button>
        </Section>
      )}
    </div>
  );
}

function TitleRow({ label, text, onText, size, onSize, bold, onBold, italic, onItalic, show, onShow }: { label: string; text: string; onText: (s: string) => void; size: number; onSize: (n: number) => void; bold?: boolean; onBold: (b: boolean) => void; italic?: boolean; onItalic: (b: boolean) => void; show?: boolean; onShow?: (b: boolean) => void }) {
  return (
    <div className="title-row">
      <span className="pl">{label}</span>
      {onShow && <input type="checkbox" checked={!!show} onChange={(e) => onShow(e.target.checked)} aria-label={`Show ${label}`} />}
      <input className="inp" value={text} onChange={(e) => onText(e.target.value)} aria-label={label} />
      <Sel value={size} onChange={onSize} options={[...new Set([...FONT_SIZES, size])].sort((a, b) => a - b).map((s) => ({ id: s, label: `${s} pt` }))} />
      <button className={`btn small ${bold !== false ? 'on' : ''}`} onClick={() => onBold(bold === false)} aria-label="Bold" aria-pressed={bold !== false}>
        <b>B</b>
      </button>
      <button className={`btn small ${italic ? 'on' : ''}`} onClick={() => onItalic(!italic)} aria-label="Italic" aria-pressed={!!italic}>
        <i>I</i>
      </button>
    </div>
  );
}

const defaultAxisLocal = () => defaultAxis('');

function TitlesTab({ draft, setDraft }: { draft: Graph; setDraft: (g: Graph) => void }) {
  const set = (patch: Partial<Graph>) => setDraft({ ...draft, ...patch });
  const setAx = (k: 'x' | 'y', patch: Partial<Axis>) => setDraft({ ...draft, [k]: { ...draft[k], ...patch } });
  return (
    <div className="pform">
      <Section title="Titles">
        <TitleRow label="Chart title" show={draft.showTitle} onShow={(v) => set({ showTitle: v })} text={draft.title} onText={(v) => set({ title: v })} size={draft.titleSize} onSize={(v) => set({ titleSize: v })} bold={draft.titleBold} onBold={(v) => set({ titleBold: v })} italic={draft.titleItalic} onItalic={(v) => set({ titleItalic: v })} />
        <TitleRow label="Y axis title" text={draft.y.title} onText={(v) => setAx('y', { title: v })} size={draft.y.titleSize} onSize={(v) => setAx('y', { titleSize: v })} bold={draft.y.titleBold} onBold={(v) => setAx('y', { titleBold: v })} italic={draft.y.titleItalic} onItalic={(v) => setAx('y', { titleItalic: v })} />
        {draft.dataSetIds.some((id) => draft.formats[id]?.rightAxis) && (
          <TitleRow label="Right Y title" text={draft.y2?.title ?? ''} onText={(v) => set({ y2: { ...(draft.y2 ?? defaultAxisLocal()), title: v } })} size={draft.y2?.titleSize ?? 14} onSize={(v) => set({ y2: { ...(draft.y2 ?? defaultAxisLocal()), titleSize: v } })} bold={draft.y2?.titleBold} onBold={(v) => set({ y2: { ...(draft.y2 ?? defaultAxisLocal()), titleBold: v } })} italic={draft.y2?.titleItalic} onItalic={(v) => set({ y2: { ...(draft.y2 ?? defaultAxisLocal()), titleItalic: v } })} />
        )}
        <TitleRow label="X axis title" text={draft.x.title} onText={(v) => setAx('x', { title: v })} size={draft.x.titleSize} onSize={(v) => setAx('x', { titleSize: v })} bold={draft.x.titleBold} onBold={(v) => setAx('x', { titleBold: v })} italic={draft.x.titleItalic} onItalic={(v) => setAx('x', { titleItalic: v })} />
      </Section>
      <Section title="Numbering and labeling">
        <div className="pg">
          <P label="Y axis size:">
            <Sel value={draft.y.fontSize} onChange={(v) => setAx('y', { fontSize: v })} options={[...new Set([...FONT_SIZES, draft.y.fontSize])].sort((a, b) => a - b).map((s) => ({ id: s, label: `${s} pt` }))} />
          </P>
          <P label="X axis size:">
            <Sel value={draft.x.fontSize} onChange={(v) => setAx('x', { fontSize: v })} options={[...new Set([...FONT_SIZES, draft.x.fontSize])].sort((a, b) => a - b).map((s) => ({ id: s, label: `${s} pt` }))} />
          </P>
          <span className="pc wide">
            <label className="check-row">
              <input type="checkbox" checked={!!draft.y.numberBold} onChange={(e) => setDraft({ ...draft, y: { ...draft.y, numberBold: e.target.checked }, x: { ...draft.x, numberBold: e.target.checked } })} /> Bold numbers and labels
            </label>
          </span>
        </div>
      </Section>
      <Section title="Font">
        <div className="pg">
          <P label="Font for the whole graph:">
            <Sel value={draft.font} onChange={(v) => set({ font: v })} options={FONTS.map((f) => ({ id: f, label: f }))} />
          </P>
        </div>
      </Section>
    </div>
  );
}

export function FormatAxesDialog({ graphId, tab }: { graphId: Id; tab?: FormatAxesTab }) {
  const { draft, setDraft, apply, table } = useGraphDraft(graphId);
  const [t, setT] = useState<FormatAxesTab>(tab ?? 'frame');
  if (!table) return null;
  const xy = familyOf(table) === 'xy';
  const numbers = (k: 'x' | 'y') => {
    if (k === 'x') return (table.x ?? []).filter((v): v is number => v !== null && Number.isFinite(v));
    return table.dataSets.flatMap((d) => d.sub.flat()).filter((v): v is number => v !== null && Number.isFinite(v));
  };
  const tabs: { id: FormatAxesTab; label: string }[] = [
    { id: 'frame', label: 'Frame and axes' },
    { id: 'x', label: 'X axis' },
    { id: 'y', label: 'Left Y axis' },
    ...(xy ? [{ id: 'y2' as const, label: 'Right Y axis' }] : []),
    { id: 'titles', label: 'Titles and text' },
  ];
  return (
    <Modal
      title="Format Axes"
      onOk={() => {
        apply('Format axes');
        closeDialog();
      }}
      onApply={() => apply('Format axes')}
      onCancel={closeDialog}
      width={1060}
    >
      <div className="fmt-layout">
        <div className="fmt-controls">
          <div className="tab-list" role="tablist">
            {tabs.map((x) => (
              <button key={x.id} role="tab" aria-selected={t === x.id} className={`tab ${t === x.id ? 'on' : ''}`} onClick={() => setT(x.id)}>
                {x.label}
              </button>
            ))}
          </div>
          {t === 'frame' && <FrameTab draft={draft} setDraft={setDraft} table={table} />}
          {t === 'x' && <AxisTab axis={draft.x} numeric={xy} which="x" values={numbers('x')} onChange={(x) => setDraft({ ...draft, x })} />}
          {t === 'y' && <AxisTab axis={draft.y} numeric which="y" values={numbers('y')} onChange={(y) => setDraft({ ...draft, y })} />}
          {t === 'y2' && (
            <>
              {!draft.dataSetIds.some((id) => draft.formats[id]?.rightAxis) && <p className="muted small">No data set is plotted on the right Y axis yet. In Format Graph, choose "Plot data on: Right Y axis" for a data set.</p>}
              <AxisTab axis={draft.y2 ?? defaultAxis('')} numeric which="y" values={table.dataSets.filter((d) => draft.formats[d.id]?.rightAxis).flatMap((d) => d.sub.flat()).filter((v): v is number => v !== null && Number.isFinite(v))} onChange={(y2) => setDraft({ ...draft, y2 })} />
            </>
          )}
          {t === 'titles' && <TitlesTab draft={draft} setDraft={setDraft} />}
        </div>
        <div className="fmt-preview">
          <div className="side-head">Preview</div>
          <GraphPreview graph={draft} table={table} />
        </div>
      </div>
    </Modal>
  );
}
