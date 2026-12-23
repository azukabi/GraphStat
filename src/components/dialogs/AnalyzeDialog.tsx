import { useMemo, useState } from 'react';
import { Modal } from '../Modal';
import { closeDialog, openDialog, useStore } from '../../model/store';
import { ANALYSES, ANALYZE_TREE, appliesTo, noteAnalysisUsed, recentAnalyses, type AnalyzeGroup, type AnalyzeItem } from '../../model/analyses';
import type { DataTable, Id } from '../../model/types';

const KIND_NAMES: Record<DataTable['kind'], string> = {
  column: 'column',
  xy: 'XY',
  grouped: 'grouped',
  contingency: 'contingency',
  survival: 'survival',
  parts: 'parts of whole',
  nested: 'nested',
  multivar: 'multiple variables',
};

const keyOf = (g: string, i: AnalyzeItem) => `${g}/${i.label}`;

/** Analyze Data: a searchable tree of analyses on the left, the table and data sets to analyze on the right. */
export function AnalyzeDialog({ tableId: initialTable, pick }: { tableId?: Id; pick?: string }) {
  const project = useStore((s) => s.project);
  const tables = Object.values(project.tables);
  const [tableId, setTableId] = useState<Id>(initialTable && project.tables[initialTable] ? initialTable : tables[0]?.id);
  const table = project.tables[tableId];
  const recent = useMemo(() => recentAnalyses(), []);
  const groups: AnalyzeGroup[] = useMemo(() => [{ label: 'Recently used', items: recent }, ...ANALYZE_TREE], [recent]);

  // Pick the first analysis of the group that matches the table, as the dialog opens.
  const firstFor = (t: DataTable | undefined): string => {
    const g = ANALYZE_TREE.find((x) => x.kind === t?.kind) ?? ANALYZE_TREE[2];
    const item = g.items.find((i) => i.type) ?? ANALYZE_TREE[2].items[0];
    return keyOf(g.label, item);
  };
  const [selKey, setSelKey] = useState<string>(() => {
    if (pick) {
      // A pick can also name an entry, such as "Kruskal-Wallis test (nonparametric)".
      for (const g of ANALYZE_TREE) for (const i of g.items) if (i.label === pick && i.type) return keyOf(g.label, i);
      // Prefer the entry in the group of this table's kind, then any entry with that analysis.
      const g = ANALYZE_TREE.find((x) => x.kind === table?.kind && x.items.some((i) => i.type === pick)) ?? ANALYZE_TREE.find((x) => x.items.some((i) => i.type === pick));
      const it = g?.items.find((i) => i.type === pick);
      if (g && it) return keyOf(g.label, it);
    }
    return firstFor(table);
  });
  const [closed, setClosed] = useState<Set<string>>(() => new Set(['Recently used']));
  const [search, setSearch] = useState('');
  const [help, setHelp] = useState(false);

  const selItem = useMemo(() => {
    for (const g of groups) for (const i of g.items) if (keyOf(g.label, i) === selKey) return i;
    return undefined;
  }, [groups, selKey]);
  const def = selItem?.type ? ANALYSES.find((a) => a.type === selItem.type) : undefined;

  const usable = table ? table.dataSets.filter((d) => d.sub.some((col) => col.some((v) => v !== null)) || (d.text ?? []).some((t) => t !== null && t !== '')) : [];
  const [picked, setPicked] = useState<Set<Id>>(() => new Set(usable.map((d) => d.id)));
  const pickedList = useMemo(() => usable.filter((d) => picked.has(d.id)).map((d) => d.id), [usable, picked]);
  const minSets = def ? (def.type === 'correlation' && table?.kind !== 'xy' ? 2 : def.minSets) : 1;

  const problem = !table
    ? 'Make a data table first.'
    : !selItem
      ? 'Choose an analysis.'
      : !def
        ? `${selItem.label} comes in a later version of Graph stat.`
        : !appliesTo(def, table)
          ? `${selItem.label} works on ${(def.tables ?? ['column']).map((k) => KIND_NAMES[k]).join(' and ')} tables. Pick another table or analysis.`
          : def.rawOnly && table.yFormat !== 'raw'
            ? `${selItem.label} needs raw values, but this table holds summary data (mean, SD, N).`
            : pickedList.length < minSets
              ? `Select ${minSets === def.maxSets ? 'exactly' : 'at least'} ${minSets} data set${minSets > 1 ? 's' : ''}.`
              : pickedList.length > def.maxSets
                ? `Select exactly ${def.maxSets} data sets. You selected ${pickedList.length}.`
                : null;

  // Other tables the same analysis can run on, for a batch with a combined summary.
  const [also, setAlso] = useState<Set<Id>>(() => new Set());
  const others = def && table ? tables.filter((t) => t.id !== tableId && appliesTo(def, t) && t.kind === table.kind && !(def.rawOnly && t.yFormat !== 'raw')) : [];
  const alsoList = others.filter((t) => also.has(t.id)).map((t) => t.id);

  const next = () => {
    if (problem || !selItem || !def) return;
    noteAnalysisUsed(selItem);
    openDialog({ kind: 'params', draft: { type: def.type, tableId, dataSetIds: pickedList, also: alsoList.length ? alsoList : undefined, params: selItem.params } });
  };

  const q = search.trim().toLowerCase();
  const toggle = (g: string) => {
    const n = new Set(closed);
    if (n.has(g)) n.delete(g);
    else n.add(g);
    setClosed(n);
  };

  return (
    <Modal
      title="Analyze Data"
      onOk={next}
      okDisabled={!!problem}
      onCancel={closeDialog}
      width={860}
      extraButtons={
        <button className={`btn ${help ? 'on' : ''}`} onClick={() => setHelp(!help)}>
          Help
        </button>
      }
    >
      <div className="an-use">
        <span>Use:</span>
        <select className="inp" value="builtin" onChange={() => undefined}>
          <option value="builtin">Built-in analysis</option>
        </select>
      </div>
      <div className="analyze">
        <div className="an-tree-wrap">
          <div className="side-head">Which analysis?</div>
          <input className="inp an-search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="an-tree" role="tree">
            {groups.map((g) => {
              const items = q ? g.items.filter((i) => i.label.toLowerCase().includes(q)) : g.items;
              if (q && items.length === 0) return null;
              const open = q ? true : !closed.has(g.label);
              return (
                <div key={g.label} className="an-node" role="treeitem" aria-expanded={open}>
                  <button className="an-group" onClick={() => toggle(g.label)}>
                    <span className="an-box">{open ? '−' : '+'}</span>
                    {g.label}
                  </button>
                  {open && (
                    <div className="an-children">
                      {items.length === 0 && <div className="an-item disabled">None yet</div>}
                      {items.map((i) => {
                        const k = keyOf(g.label, i);
                        const d = i.type ? ANALYSES.find((a) => a.type === i.type) : undefined;
                        const off = !d ? 'disabled' : table && !appliesTo(d, table) ? 'off' : '';
                        return (
                          <button
                            key={k}
                            className={`an-item ${k === selKey ? 'on' : ''} ${off}`}
                            title={!d ? 'Coming in a later version' : d.description}
                            onClick={() => setSelKey(k)}
                            onDoubleClick={() => {
                              setSelKey(k);
                              if (d && table && appliesTo(d, table)) next();
                            }}
                          >
                            {i.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="an-detail">
          <div className="side-head">Analyze which data sets?</div>
          <label className="field an-table">
            <span className="field-label">Table:</span>
            <select
              className="inp"
              value={tableId}
              onChange={(e) => {
                setTableId(e.target.value);
                const t = project.tables[e.target.value];
                setPicked(new Set(t.dataSets.map((d) => d.id)));
                if (!def || !appliesTo(def, t)) setSelKey(firstFor(t));
              }}
            >
              {tables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <div className="ds-picks an-sets">
            {usable.length <= 1 && <p className="muted an-placeholder">When you analyze tables or graphs with more than one data set, use this space to select which data set(s) to analyze.</p>}
            {usable.length === 0 && table && <p className="muted">This table has no data yet.</p>}
            {usable.map((d, i) => (
              <label key={d.id} className="check-row">
                <input
                  type="checkbox"
                  checked={picked.has(d.id)}
                  onChange={(e) => {
                    const n = new Set(picked);
                    if (e.target.checked) n.add(d.id);
                    else n.delete(d.id);
                    setPicked(n);
                  }}
                />
                {table?.kind === 'xy' || table?.kind === 'survival' ? `Y${i + 1}: ` : `${String.fromCharCode(65 + (i % 26))}: `}
                {d.title}
              </label>
            ))}
          </div>
          <div className="pick-buttons">
            <button className="btn small" onClick={() => setPicked(new Set(usable.map((d) => d.id)))}>
              Select All
            </button>
            <button className="btn small" onClick={() => setPicked(new Set())}>
              Deselect All
            </button>
          </div>
          {others.length > 0 && (
            <div className="an-also">
              <div className="side-head">Also analyze these tables (same settings, with a combined summary)</div>
              {others.map((t) => (
                <label key={t.id} className="check-row">
                  <input
                    type="checkbox"
                    className="an-also-table"
                    checked={also.has(t.id)}
                    onChange={(e) => {
                      const n = new Set(also);
                      if (e.target.checked) n.add(t.id);
                      else n.delete(t.id);
                      setAlso(n);
                    }}
                  />
                  {t.name}
                </label>
              ))}
            </div>
          )}
          {help && (
            <div className="an-help">
              <strong>{selItem?.label ?? 'Analyze Data'}</strong>
              <p>{def ? def.description : selItem ? 'This analysis comes in a later version of Graph stat.' : 'Choose an analysis on the left, then the data sets to analyze. OK opens its parameters.'}</p>
            </div>
          )}
          {problem && <p className="warn">{problem}</p>}
        </div>
      </div>
    </Modal>
  );
}
