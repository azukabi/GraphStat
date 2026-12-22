import { useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, edit, selectDrawing, useStore } from '../../model/store';
import type { Drawing, Id } from '../../model/types';
import { ColorPick, P, PatternSelect, Section, ThickSelect } from './controls';
import { DrawingShape, drawingBox, headsOf } from '../../graph/drawings';
import { drawingText } from '../../graph/liveResults';
import { LABEL_CHOICES, SPECIAL_CHARS, setDrawDefaults } from '../../model/drawPresets';

const KIND_NAMES: Record<Drawing['kind'], string> = { text: 'Text', line: 'Line', arrow: 'Arrow', rect: 'Rectangle', ellipse: 'Ellipse', arc: 'Arc', elbow: 'Corner Line', bracket: 'Bracket', image: 'Picture' };
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48];

/** Format Object: the text, font, color, line and fill of one drawn object. */
export function FormatObjectDialog({ graphId, drawingId }: { graphId: Id; drawingId: string }) {
  const graph = useStore((s) => s.project.graphs[graphId]);
  const orig = graph?.drawings?.find((d) => d.id === drawingId);
  const [d, setD] = useState<Drawing | undefined>(orig);
  if (!graph || !orig || !d) return null;
  const set = (patch: Partial<Drawing>) => setD({ ...d, ...patch });
  const apply = () =>
    edit(`Format ${KIND_NAMES[d.kind].toLowerCase()}`, (p) => {
      const list = p.graphs[graphId].drawings ?? [];
      const i = list.findIndex((x) => x.id === drawingId);
      if (i >= 0) list[i] = { ...d, text: d.kind === 'text' ? (d.text ?? '').trimEnd() || 'Text' : d.text };
    });
  const remove = () => {
    selectDrawing(null);
    edit('Delete object', (p) => {
      const g = p.graphs[graphId];
      g.drawings = (g.drawings ?? []).filter((x) => x.id !== drawingId);
    });
    closeDialog();
  };
  const b = drawingBox(d);
  const pad = 12;
  const [savedDefault, setSavedDefault] = useState(false);
  return (
    <Modal
      title={`Format ${KIND_NAMES[d.kind]}`}
      onOk={() => {
        apply();
        closeDialog();
      }}
      onApply={apply}
      onCancel={closeDialog}
      width={560}
      extraButtons={
        <button className="btn danger" onClick={remove}>
          Delete
        </button>
      }
    >
      <div className="pform">
        {d.kind === 'text' && (
          <>
            <Section title="Text">
              {d.live && (
                <label className="check-row live-note">
                  <input type="checkbox" checked onChange={() => set({ live: undefined, text: drawingText(d) })} /> Live results table: shows the analysis's current results. Untick to keep a fixed copy you can edit.
                </label>
              )}
              <textarea
                readOnly={!!d.live} aria-label="Text" className="object-text" rows={3} value={d.live ? drawingText(d) : d.text ?? ''} autoFocus onFocus={(e) => e.currentTarget.select()} onChange={(e) => set({ text: e.target.value })} style={{ width: '100%', fontFamily: graph.font }} />
              <SpecialChars onPick={(c) => set({ text: (d.text ?? '') + c })} />
              <div className="pg">
                <label className="check-row">
                  <input type="checkbox" aria-label="Wrap text" checked={!!d.wrap} onChange={(e) => set({ wrap: e.target.checked ? Math.max(60, Math.round(drawingBox({ ...d, wrap: undefined }).w)) : undefined })} /> Wrap text at a width of
                </label>
                <input aria-label="Wrap width" type="number" min={20} max={2000} value={d.wrap ?? ''} disabled={!d.wrap} onChange={(e) => set({ wrap: Math.max(20, +e.target.value || 20) })} style={{ width: 70 }} /> px
              </div>
            </Section>
            <Section title="Angle">
              <div className="pg">
                <P label="Orientation:">
                  <select aria-label="Orientation" value={[0, -90, 90].includes(d.rotate ?? 0) ? String(d.rotate ?? 0) : 'custom'} onChange={(e) => e.target.value !== 'custom' && set({ rotate: +e.target.value })}>
                    <option value="0">Horizontal</option>
                    <option value="-90">Vertical, reading up</option>
                    <option value="90">Vertical, reading down</option>
                    <option value="custom">Custom angle</option>
                  </select>
                </P>
                <P label="Angle (°):">
                  <input aria-label="Angle" type="number" step={15} value={d.rotate ?? 0} onChange={(e) => set({ rotate: +e.target.value || 0 })} style={{ width: 70 }} />
                </P>
              </div>
            </Section>
            <Section title="Border and background" checked={!!d.box} onCheck={(v) => set({ box: v })}>
              <div className="pg">
                <P label="Border:">
                  <ThickSelect value={d.boxWidth ?? 1} onChange={(v) => set({ boxWidth: v })} />
                </P>
                <P label="Fill:">
                  <ColorPick value={d.boxFill ?? '#ffffff'} onChange={(c) => set({ boxFill: c })} disabled={!d.box} />
                </P>
              </div>
            </Section>
            <Section title="Font">
              <div className="pg">
                <P label="Size:">
                  <select aria-label="Font size" value={d.fontSize ?? 14} onChange={(e) => set({ fontSize: +e.target.value })}>
                    {SIZES.map((v) => (
                      <option key={v} value={v}>
                        {v} pt
                      </option>
                    ))}
                  </select>
                </P>
                <P label="Color:">
                  <ColorPick value={d.color} onChange={(c) => set({ color: c })} />
                </P>
                <P label="Align:">
                  <select aria-label="Align" value={d.align ?? 'start'} onChange={(e) => set({ align: e.target.value as Drawing['align'] })}>
                    <option value="start">Left</option>
                    <option value="middle">Center</option>
                    <option value="end">Right</option>
                  </select>
                </P>
              </div>
              <div className="radios">
                <label className="check-row">
                  <input type="checkbox" checked={!!d.bold} onChange={(e) => set({ bold: e.target.checked })} /> Bold
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={!!d.italic} onChange={(e) => set({ italic: e.target.checked })} /> Italic
                </label>
                <label className="check-row">
                  <input type="checkbox" checked={!!d.underline} onChange={(e) => set({ underline: e.target.checked })} /> Underline
                </label>
              </div>
            </Section>
          </>
        )}
        {d.kind !== 'text' && d.kind !== 'image' && (
          <Section title={d.kind === 'rect' || d.kind === 'ellipse' || d.kind === 'arc' ? 'Border' : 'Line'}>
            <div className="pg">
              <P label="Color:">
                <ColorPick value={d.color} onChange={(c) => set({ color: c })} />
              </P>
              <P label="Thickness:">
                <ThickSelect value={d.width ?? 1.5} onChange={(v) => set({ width: v })} />
              </P>
              <P label="Pattern:">
                <PatternSelect value={d.pattern ?? 'solid'} onChange={(v) => set({ pattern: v })} />
              </P>
            </div>
            {(d.kind === 'line' || d.kind === 'arrow' || d.kind === 'elbow') && (
              <div className="pg">
                <P label="Arrow heads:">
                  <select
                    aria-label="Arrow heads"
                    value={(() => {
                      const h = headsOf(d);
                      return h.start && h.end ? 'both' : h.start ? 'start' : h.end ? 'end' : 'none';
                    })()}
                    onChange={(e) => set({ kind: d.kind === 'arrow' ? 'line' : d.kind, heads: e.target.value as Drawing['heads'] })}
                  >
                    <option value="none">None</option>
                    <option value="end">At the end</option>
                    <option value="start">At the start</option>
                    <option value="both">At both ends</option>
                  </select>
                </P>
                <P label="Head style:">
                  <select aria-label="Head style" value={d.headStyle ?? 'filled'} onChange={(e) => set({ headStyle: e.target.value as Drawing['headStyle'] })}>
                    <option value="filled">Filled</option>
                    <option value="open">Open</option>
                    <option value="line">Lines only</option>
                  </select>
                </P>
                <P label="Head size:">
                  <input aria-label="Head size" type="number" min={3} max={40} value={Math.round(d.headSize ?? 6 + (d.width ?? 1.5) * 3)} onChange={(e) => set({ headSize: +e.target.value || undefined })} style={{ width: 60 }} />
                </P>
                {d.kind === 'elbow' && (
                  <P label="Route:">
                    <select aria-label="Route" value={d.route ?? 'hv'} onChange={(e) => set({ route: e.target.value as Drawing['route'] })}>
                      <option value="hv">Across, then up or down</option>
                      <option value="vh">Up or down, then across</option>
                      <option value="hvh">Step</option>
                    </select>
                  </P>
                )}
              </div>
            )}
            {d.kind === 'bracket' && (
              <div className="pg">
                <P label="Ends:">
                  <select aria-label="Bracket ends" value={d.bracket ?? 'side'} onChange={(e) => set({ bracket: e.target.value as Drawing['bracket'] })}>
                    <option value="side">Bracket</option>
                    <option value="ticks">Short ticks</option>
                    <option value="caps">End caps across the line</option>
                  </select>
                </P>
                <P label="Ticks point:">
                  <select aria-label="Tick side" value={String(d.side ?? 1)} onChange={(e) => set({ side: +e.target.value as 1 | -1 })}>
                    <option value="1">Down or right</option>
                    <option value="-1">Up or left</option>
                  </select>
                </P>
                <P label="Tick length:">
                  <input aria-label="Tick length" type="number" min={2} max={60} value={d.tick ?? (d.bracket === 'ticks' ? 5 : 9)} onChange={(e) => set({ tick: +e.target.value || undefined })} style={{ width: 60 }} />
                </P>
              </div>
            )}
            {d.kind === 'rect' && (
              <div className="pg">
                <P label="Corner radius:">
                  <input aria-label="Corner radius" type="number" min={0} max={100} value={d.radius ?? 0} onChange={(e) => set({ radius: +e.target.value || 0 })} style={{ width: 60 }} />
                </P>
              </div>
            )}
          </Section>
        )}
        {(d.kind === 'line' || d.kind === 'arrow' || d.kind === 'elbow' || d.kind === 'bracket') && (
          <Section title="Text on the line" checked={!!d.label} onCheck={(v) => set({ label: v ? '****' : undefined })}>
            <div className="pg">
              <P label="Text:">
                <input aria-label="Line text" list="gs-label-choices" value={d.label ?? ''} onChange={(e) => set({ label: e.target.value || undefined })} disabled={!d.label} style={{ width: 140 }} />
                <datalist id="gs-label-choices">
                  {LABEL_CHOICES.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </P>
              <P label="Size:">
                <select aria-label="Line text size" value={d.labelSize ?? 12} onChange={(e) => set({ labelSize: +e.target.value })}>
                  {SIZES.map((v) => (
                    <option key={v} value={v}>
                      {v} pt
                    </option>
                  ))}
                </select>
              </P>
            </div>
          </Section>
        )}
        {d.kind === 'image' && (
          <Section title="Picture">
            <div className="pg">
              <P label="Border:">
                <ThickSelect value={d.width ?? 0} onChange={(v) => set({ width: v })} />
              </P>
              <P label="Color:">
                <ColorPick value={d.color} onChange={(c) => set({ color: c })} />
              </P>
              <P label="Angle (°):">
                <input aria-label="Picture angle" type="number" step={15} value={d.rotate ?? 0} onChange={(e) => set({ rotate: +e.target.value || 0 })} style={{ width: 70 }} />
              </P>
            </div>
          </Section>
        )}
        {d.kind === 'image' && (
          <Section title="Crop (percent cut off each side)">
            <div className="pg">
              {(['l', 't', 'r', 'b'] as const).map((k) => (
                <P key={k} label={{ l: 'Left:', t: 'Top:', r: 'Right:', b: 'Bottom:' }[k]}>
                  <input
                    aria-label={`Crop ${{ l: 'left', t: 'top', r: 'right', b: 'bottom' }[k]}`}
                    type="number"
                    min={0}
                    max={90}
                    value={Math.round((d.crop?.[k] ?? 0) * 100)}
                    onChange={(e) => {
                      const c = { l: 0, t: 0, r: 0, b: 0, ...d.crop, [k]: Math.min(0.9, Math.max(0, (+e.target.value || 0) / 100)) };
                      // Keep the box showing the kept part at the same scale: shrink or grow it with the crop.
                      const old = { l: 0, t: 0, r: 0, b: 0, ...d.crop };
                      const bx = drawingBox(d);
                      const W = bx.w / Math.max(0.05, 1 - old.l - old.r);
                      const H = bx.h / Math.max(0.05, 1 - old.t - old.b);
                      const w = W * Math.max(0.05, 1 - c.l - c.r);
                      const h = H * Math.max(0.05, 1 - c.t - c.b);
                      const x0 = Math.min(d.x, d.x2 ?? d.x);
                      const y0 = Math.min(d.y, d.y2 ?? d.y);
                      set({ crop: c, x: x0, y: y0, x2: Math.round(x0 + w), y2: Math.round(y0 + h) });
                    }}
                    style={{ width: 60 }}
                  />
                </P>
              ))}
              <button className="btn small" onClick={() => set({ crop: undefined })} disabled={!d.crop}>
                Reset crop
              </button>
            </div>
          </Section>
        )}
        <Section title="Position">
          <div className="pg">
            <P label="Left (px):">
              <input aria-label="Left" type="number" value={Math.round(Math.min(d.x, d.x2 ?? d.x))} onChange={(e) => {
                const v = +e.target.value;
                const dx = v - Math.min(d.x, d.x2 ?? d.x);
                set({ x: d.x + dx, x2: d.x2 === undefined ? undefined : d.x2 + dx });
              }} style={{ width: 70 }} />
            </P>
            <P label="Top (px):">
              <input aria-label="Top" type="number" value={Math.round(Math.min(d.y, d.y2 ?? d.y))} onChange={(e) => {
                const v = +e.target.value;
                const dy = v - Math.min(d.y, d.y2 ?? d.y);
                set({ y: d.y + dy, y2: d.y2 === undefined ? undefined : d.y2 + dy });
              }} style={{ width: 70 }} />
            </P>
            <label className="check-row">
              <input type="checkbox" checked={!!d.locked} onChange={(e) => set({ locked: e.target.checked })} /> Lock (cannot be moved)
            </label>
          </div>
        </Section>
        {(d.kind === 'rect' || d.kind === 'ellipse' || d.kind === 'arc') && (
          <Section title="Fill" checked={!!d.fill && d.fill !== 'none'} onCheck={(v) => set({ fill: v ? '#dfe8f7' : undefined })}>
            <div className="pg">
              <P label="Color:">
                <ColorPick value={d.fill && d.fill !== 'none' ? d.fill : '#dfe8f7'} onChange={(c) => set({ fill: c })} disabled={!d.fill || d.fill === 'none'} />
              </P>
            </div>
          </Section>
        )}
        <div className="pg">
          <button
            className="btn small"
            data-testid="set-default"
            onClick={() => {
              setDrawDefaults(d, d.kind);
              setSavedDefault(true);
            }}
            title="New objects of this kind start with this font, color, line and fill"
          >
            Set as default for new objects
          </button>
          <button className="btn small" onClick={() => setDrawDefaults(null, d.kind)} title="New objects start with the built-in look again">
            Revert to built-in defaults
          </button>
          {savedDefault && <span className="hint">Saved</span>}
        </div>
        <div className="side-head">Preview</div>
        <div className="object-preview">
          <svg width={Math.min(480, b.w + pad * 2)} height={Math.min(160, b.h + pad * 2)} viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`}>
            <DrawingShape d={d} font={`${graph.font}, Helvetica, sans-serif`} />
          </svg>
        </div>
      </div>
    </Modal>
  );
}

function SpecialChars({ onPick }: { onPick: (c: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="special-chars">
      <button className="btn small" onClick={() => setOpen(!open)} aria-expanded={open}>
        αβ Special characters ▾
      </button>
      {open && (
        <div className="char-grid">
          {[...SPECIAL_CHARS].map((c) => (
            <button key={c} className="char" onClick={() => onPick(c)} title={c}>
              {c}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
