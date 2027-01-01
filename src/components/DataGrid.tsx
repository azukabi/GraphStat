import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { breachMap } from '../model/rules';
import { DEFAULT_TINT, cellTint, tintScales } from '../model/cellTint';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { Draft } from 'immer';
import type { DataTable, Id, Project } from '../model/types';
import { edit, openDialog, showToast, useStore } from '../model/store';
import { formatDate, looksLikeDates, parseDate, type DateOrder } from '../model/dates';
import { formatCell, isExcluded, makeDataSet, parseNumber, subTitles, tableSubCount, trimRowCount } from '../model/table';
import { formatFor } from '../graph/defaults';
import { parsePasted } from '../model/paste';
import { letterName } from '../model/ids';

const ROW_H = 26;
const NUM_W = 46;
const TITLE_W = 150;
const CELL_W = 110;
const EXTRA_SETS = 2;

interface Pos {
  r: number;
  c: number;
}

interface ColDef {
  ds: number;
  sub: number;
}

export function DataGrid({ table }: { table: DataTable }) {
  const nSub = tableSubCount(table);
  // Rows lit up after points were picked on a graph (0.28).
  const picked = useStore((s) => s.picked);
  const bad = useMemo(() => breachMap(table), [table]);
  // 0.33: colour the cells by their value, so the shape of a big table shows at a glance.
  const tint = table.tint ?? { ...DEFAULT_TINT, on: false };
  const tintTo = useMemo(() => tintScales(table, tint), [table, tint]);
  const pickedRows = useMemo(() => new Set(picked && picked.tableId === table.id ? picked.rows : []), [picked, table.id]);
  const xy = table.kind === 'xy' || table.kind === 'survival';
  const xErr = xy && Array.isArray(table.xErr);
  const FIRST = xy ? (xErr ? 3 : 2) : 1; // grid column of the first data set
  const nSets = table.dataSets.length + EXTRA_SETS;
  const cols: ColDef[] = useMemo(() => {
    const out: ColDef[] = [{ ds: -1, sub: 0 }];
    if (xy) out.push({ ds: -2, sub: 0 });
    if (xErr) out.push({ ds: -3, sub: 0 });
    for (let d = 0; d < nSets; d++) for (let s = 0; s < nSub; s++) out.push({ ds: d, sub: s });
    return out;
  }, [nSets, nSub, xy, xErr]);
  const rowCount = Math.max(table.rowCount + 40, 80);

  const [active, setActive] = useState<Pos>({ r: 0, c: 1 });
  const [anchor, setAnchor] = useState<Pos>({ r: 0, c: 1 });
  const [editing, setEditing] = useState<{ r: number; c: number; text: string } | null>(null);
  const [editingTitle, setEditingTitle] = useState<{ ds: number; text: string } | null>(null);
  const dragging = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const rv = useVirtualizer({ count: rowCount, getScrollElement: () => scrollRef.current, estimateSize: () => ROW_H, overscan: 12 });

  // Reset the cursor when switching tables.
  useEffect(() => {
    setActive({ r: 0, c: 1 });
    setAnchor({ r: 0, c: 1 });
    setEditing(null);
    gridRef.current?.focus();
  }, [table.id]);

  const sel = {
    r0: Math.min(active.r, anchor.r),
    r1: Math.max(active.r, anchor.r),
    c0: Math.min(active.c, anchor.c),
    c1: Math.max(active.c, anchor.c),
  };

  // Date columns (0.27): the numbers are days since 1970, written and typed as dates.
  const isDateCol = useCallback(
    (c: number) => {
      const col = cols[c];
      if (!col) return false;
      if (col.ds === -2) return !!table.xDates;
      return col.ds >= 0 && !!table.dataSets[col.ds]?.dates;
    },
    [cols, table],
  );
  const readCell = useCallback(
    (c: number, text: string): number | null | undefined => {
      if (!isDateCol(c)) return parseNumber(text);
      if (text.trim() === '') return parseNumber(text);
      const v = parseDate(text, table.dateOrder ?? 'dmy');
      return v === null ? parseNumber(text) : v;
    },
    [isDateCol, table.dateOrder],
  );

  const cellText = useCallback(
    (r: number, c: number): string => {
      const col = cols[c];
      if (col.ds === -1) return table.rowTitles[r] ?? '';
      if (col.ds === -2) return table.xDates && typeof table.x?.[r] === 'number' ? formatDate(table.x[r]!, table.dateFormat || 'yyyy-MM-dd') : formatCell(table.x?.[r]);
      if (col.ds === -3) return formatCell(table.xErr?.[r]);
      const ds = table.dataSets[col.ds];
      if (ds?.formula && !ds.text?.[r]) {
        // Formula results show 6 significant digits; the full value is kept for analyses.
        const v = ds.sub[col.sub]?.[r];
        return typeof v === 'number' ? String(+v.toPrecision(6)) : '';
      }
      if (ds?.dates && typeof ds.sub[col.sub]?.[r] === 'number') return formatDate(ds.sub[col.sub][r]!, table.dateFormat || 'yyyy-MM-dd');
      return ds ? ds.text?.[r] ?? formatCell(ds.sub[col.sub]?.[r]) : '';
    },
    [cols, table],
  );

  /** Write many cells as one undoable step. Creates data sets and rows as needed. */
  const writeCells = useCallback(
    (updates: { r: number; c: number; text: string }[], label: string) => {
      const textOk = table.kind === 'multivar';
      // Pasting a column of dates into a plain column turns it into a date column (0.27).
      const dateify = new Map<number, DateOrder>();
      if (updates.length > 1) {
        const byCol = new Map<number, string[]>();
        for (const u of updates) {
          const col = cols[u.c];
          if (!col || col.ds === -1 || col.ds === -3 || isDateCol(u.c)) continue;
          const list = byCol.get(u.c) ?? [];
          list.push(u.text);
          byCol.set(u.c, list);
        }
        for (const [c, texts] of byCol) {
          const look = looksLikeDates(texts);
          if (look.dates) dateify.set(c, look.order);
        }
      }
      const valueOf = (u: { c: number; text: string }) => {
        const o = dateify.get(u.c);
        if (o === undefined) return readCell(u.c, u.text);
        if (u.text.trim() === '') return null;
        return parseDate(u.text, o) ?? parseNumber(u.text);
      };
      const bad = updates.filter((u) => cols[u.c] && cols[u.c].ds !== -1 && valueOf(u) === undefined && !(textOk && cols[u.c].ds >= 0 && !isDateCol(u.c) && !dateify.has(u.c)));
      if (bad.length) showToast(`${bad.length === 1 ? `"${bad[0].text}" is` : `${bad.length} values are`} not a number and ${bad.length === 1 ? 'was' : 'were'} skipped.`, 'error');
      edit(label, (p: Draft<Project>) => {
        const t = p.tables[table.id];
        if (!t) return;
        for (const u of updates) {
          const col = cols[u.c];
          if (!col) continue;
          if (col.ds === -1) {
            while (t.rowTitles.length <= u.r) t.rowTitles.push(null);
            t.rowTitles[u.r] = u.text.trim() === '' ? null : u.text;
            continue;
          }
          if (col.ds === -2) {
            const xv = valueOf(u);
            if (xv === undefined) continue;
            if (!t.x) t.x = [];
            while (t.x.length <= u.r) t.x.push(null);
            t.x[u.r] = xv;
            continue;
          }
          if (col.ds === -3) {
            const ev = valueOf(u);
            if (ev === undefined) continue;
            if (!t.xErr) t.xErr = [];
            while (t.xErr.length <= u.r) t.xErr.push(null);
            t.xErr[u.r] = ev;
            continue;
          }
          let v = valueOf(u);
          const isText = v === undefined && textOk && !isDateCol(u.c) && !dateify.has(u.c);
          if (v === undefined && !isText) continue;
          if (isText) v = null;
          if (v === null && !isText && !t.dataSets[col.ds]) continue;
          while (t.dataSets.length <= col.ds) {
            const ds = makeDataSet(t.dataSets.length, t.yFormat, 0, undefined, tableSubCount(t as DataTable));
            t.dataSets.push(ds);
            linkDataSet(p, t.id, ds.id);
          }
          const dsx = t.dataSets[col.ds];
          const arr = dsx.sub[col.sub];
          while (arr.length <= u.r) arr.push(null);
          arr[u.r] = v ?? null;
          if (isText || dsx.text) {
            if (!dsx.text) dsx.text = [];
            while (dsx.text.length <= u.r) dsx.text.push(null);
            dsx.text[u.r] = isText ? u.text.trim() : null;
            if (dsx.text.every((x) => x === null)) delete dsx.text;
          }
        }
        t.rowCount = trimRowCount(t as DataTable);
        for (const ds of t.dataSets) {
          for (const arr of ds.sub) if (arr.length > t.rowCount) arr.length = t.rowCount;
          if (ds.text && ds.text.length > t.rowCount) ds.text.length = t.rowCount;
        }
        if (t.rowTitles.length > t.rowCount) t.rowTitles.length = t.rowCount;
        if (t.x && t.x.length > t.rowCount) t.x.length = t.rowCount;
        if (t.xErr && t.xErr.length > t.rowCount) t.xErr.length = t.rowCount;
        for (const [c, o] of dateify) {
          const col = cols[c];
          t.dateOrder = o;
          if (col.ds === -2) t.xDates = true;
          else if (col.ds >= 0 && t.dataSets[col.ds]) {
            t.dataSets[col.ds].dates = true;
            if (t.dataSets[col.ds].text) t.dataSets[col.ds].text = t.dataSets[col.ds].text!.map(() => null);
          }
        }
      });
    },
    [cols, table.id, readCell, isDateCol],
  );

  const move = useCallback(
    (dr: number, dc: number, extend = false) => {
      const r = Math.max(0, Math.min(rowCount - 1, active.r + dr));
      const c = Math.max(0, Math.min(cols.length - 1, active.c + dc));
      setActive({ r, c });
      if (!extend) setAnchor({ r, c });
      rv.scrollToIndex(r, { align: 'auto' });
    },
    [active, cols.length, rowCount, rv],
  );

  const commit = useCallback(() => {
    if (!editing) return;
    if (editing.text !== cellText(editing.r, editing.c)) writeCells([editing], 'Edit cell');
    setEditing(null);
    gridRef.current?.focus();
  }, [editing, cellText, writeCells]);

  const clearSelection = useCallback(() => {
    const ups: { r: number; c: number; text: string }[] = [];
    for (let r = sel.r0; r <= Math.min(sel.r1, table.rowCount); r++) for (let c = sel.c0; c <= sel.c1; c++) ups.push({ r, c, text: '' });
    if (ups.length) writeCells(ups, 'Clear cells');
  }, [sel.r0, sel.r1, sel.c0, sel.c1, table.rowCount, writeCells]);

  /** Exclude or include the selected values ('toggle' excludes if any is included, else includes all). */
  const setExcluded = useCallback(
    (mode: 'exclude' | 'include' | 'toggle') => {
      edit(mode === 'include' ? 'Include values' : 'Exclude values', (p) => {
        const t = p.tables[table.id];
        let anyIncluded = false;
        for (let r = sel.r0; r <= sel.r1; r++)
          for (let c = Math.max(1, sel.c0); c <= sel.c1; c++) {
            const col = cols[c];
            const ds = t.dataSets[col.ds];
            if (ds && ds.sub[col.sub]?.[r] != null && !ds.excluded.includes(`${col.sub}:${r}`)) anyIncluded = true;
          }
        const exclude = mode === 'exclude' || (mode === 'toggle' && anyIncluded);
        for (let r = sel.r0; r <= sel.r1; r++)
          for (let c = Math.max(1, sel.c0); c <= sel.c1; c++) {
            const col = cols[c];
            const ds = t.dataSets[col.ds];
            if (!ds || ds.sub[col.sub]?.[r] == null) continue;
            const key = `${col.sub}:${r}`;
            const has = ds.excluded.includes(key);
            if (exclude && !has) ds.excluded.push(key);
            if (!exclude && has) ds.excluded = ds.excluded.filter((k) => k !== key);
          }
      });
    },
    [cols, sel.r0, sel.r1, sel.c0, sel.c1, table.id],
  );
  const toggleExclude = useCallback(() => setExcluded('toggle'), [setExcluded]);
  const includeAll = useCallback(() => {
    edit('Include all values', (p) => {
      for (const ds of p.tables[table.id].dataSets) ds.excluded = [];
    });
  }, [table.id]);
  // What the selection holds, for the right-click menu.
  const selCounts = () => {
    let inc = 0;
    let exc = 0;
    for (let r = sel.r0; r <= sel.r1; r++)
      for (let c = Math.max(1, sel.c0); c <= sel.c1; c++) {
        const col = cols[c];
        const ds = col && col.ds >= 0 ? table.dataSets[col.ds] : null;
        if (!ds || ds.sub[col.sub]?.[r] == null) continue;
        if (isExcluded(ds, col.sub, r)) exc++;
        else inc++;
      }
    return { inc, exc };
  };

  // Menu commands that act on the grid.
  useEffect(() => {
    const onCmd = (e: Event) => {
      const cmd = (e as CustomEvent<string>).detail;
      if (cmd === 'edit.exclude') toggleExclude();
      if (cmd === 'edit.clear') clearSelection();
      if (cmd === 'insert.rowAbove') {
        edit('Insert row', (p) => {
          const t = p.tables[table.id];
          if (active.r >= t.rowCount) return;
          t.rowTitles.splice(active.r, 0, null);
          if (t.x && t.x.length > active.r) t.x.splice(active.r, 0, null);
          if (t.xErr && t.xErr.length > active.r) t.xErr.splice(active.r, 0, null);
          for (const ds of t.dataSets) {
            for (const arr of ds.sub) if (arr.length > active.r) arr.splice(active.r, 0, null);
            ds.excluded = ds.excluded.map((k) => {
              const [s, r] = k.split(':').map(Number);
              return r >= active.r ? `${s}:${r + 1}` : k;
            });
          }
          t.rowCount += 1;
        });
      }
      if (cmd === 'insert.deleteRows') {
        edit('Delete rows', (p) => {
          const t = p.tables[table.id];
          const n = sel.r1 - sel.r0 + 1;
          t.rowTitles.splice(sel.r0, n);
          if (t.x) t.x.splice(sel.r0, n);
          if (t.xErr) t.xErr.splice(sel.r0, n);
          for (const ds of t.dataSets) {
            for (const arr of ds.sub) arr.splice(sel.r0, n);
            ds.excluded = ds.excluded
              .map((k) => k.split(':').map(Number))
              .filter(([, r]) => r < sel.r0 || r > sel.r1)
              .map(([s, r]) => `${s}:${r > sel.r1 ? r - n : r}`);
          }
          t.rowCount = trimRowCount(t as DataTable);
        });
      }
      if (cmd === 'insert.dataset') {
        edit('Add data set', (p) => {
          const t = p.tables[table.id];
          const ds = makeDataSet(t.dataSets.length, t.yFormat, t.rowCount, undefined, tableSubCount(t as DataTable));
          t.dataSets.push(ds);
          linkDataSet(p, t.id, ds.id);
        });
      }
    };
    window.addEventListener('gs-command', onCmd);
    return () => window.removeEventListener('gs-command', onCmd);
  }, [toggleExclude, clearSelection, writeCells, active.r, sel.r0, sel.r1, table.id]);

  // Copy and paste as tab-separated text (works with Excel, Google Sheets and other tables).
  useEffect(() => {
    const focused = () => gridRef.current && (document.activeElement === gridRef.current || gridRef.current.contains(document.activeElement)) && !editing;
    const onCopy = (e: ClipboardEvent) => {
      if (!focused()) return;
      const lines: string[] = [];
      for (let r = sel.r0; r <= sel.r1; r++) {
        const cells: string[] = [];
        for (let c = sel.c0; c <= sel.c1; c++) cells.push(cellText(r, c));
        lines.push(cells.join('\t'));
      }
      e.clipboardData?.setData('text/plain', lines.join('\n'));
      e.preventDefault();
    };
    const onCut = (e: ClipboardEvent) => {
      if (!focused()) return;
      onCopy(e);
      clearSelection();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!focused()) return;
      const text = e.clipboardData?.getData('text/plain');
      if (!text) return;
      e.preventDefault();
      // Quoted cells, thousands separators, %, (negatives), spreadsheet error codes and a first row of titles are handled here.
      const pasted = parsePasted(text);
      const firstIsHeader = !!pasted.titles && active.r === 0 && active.c >= 1;
      const rows = firstIsHeader ? [pasted.titles!, ...pasted.rows] : pasted.titles ? [pasted.titles, ...pasted.rows] : pasted.rows;
      const start = firstIsHeader ? 1 : 0;
      const ups: { r: number; c: number; text: string }[] = [];
      rows.slice(start).forEach((cells, i) => cells.forEach((t, j) => ups.push({ r: active.r + i, c: active.c + j, text: t })));
      // Text in a number column is left blank (and counted), so old values never linger under pasted ones.
      const textOk = table.kind === 'multivar';
      const words = ups.filter((u) => cols[u.c] && cols[u.c].ds >= 0 && !textOk && u.text !== '' && parseNumber(u.text) === undefined);
      const example = words[0]?.text;
      for (const u of words) u.text = '';
      if (words.length) showToast(`${words.length} pasted cell${words.length === 1 ? '' : 's'} held text in a number column and ${words.length === 1 ? 'was' : 'were'} left blank (for example "${example}").`, 'error');
      const neededCols = active.c + Math.max(...rows.map((r) => r.length));
      if (neededCols > cols.length) showToast('Pasted data went past the last column. Add more data sets and paste again.', 'error');
      writeCells(
        ups.filter((u) => u.c < cols.length),
        'Paste',
      );
      if (firstIsHeader) {
        edit('Paste titles', (p) => {
          const t = p.tables[table.id];
          rows[0].forEach((title, j) => {
            const col = cols[active.c + j];
            if (col && col.sub === 0 && t.dataSets[col.ds] && title.trim()) t.dataSets[col.ds].title = title.trim();
          });
        });
      }
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCut);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
    };
  }, [sel.r0, sel.r1, sel.c0, sel.c1, cellText, clearSelection, writeCells, active, cols, editing, table.id]);

  const jump = (r: number, c: number, extend: boolean) => move(r - active.r, c - active.c, extend);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing || editingTitle) return;
    const shift = e.shiftKey;
    const ctrl = e.ctrlKey || e.metaKey;
    const lastRow = Math.max(0, table.rowCount - 1);
    const firstCol = cols.length > 1 ? 1 : 0;
    // 0.23: keyboard-only use: jump to the ends of the data, select all, open the cell menu.
    if (ctrl && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      return e.key === 'Home' ? jump(0, firstCol, shift) : jump(lastRow, cols.length - 1, shift);
    }
    if (ctrl && e.key.startsWith('Arrow')) {
      e.preventDefault();
      if (e.key === 'ArrowUp') return jump(0, active.c, shift);
      if (e.key === 'ArrowDown') return jump(lastRow, active.c, shift);
      if (e.key === 'ArrowLeft') return jump(active.r, firstCol, shift);
      return jump(active.r, cols.length - 1, shift);
    }
    if (ctrl && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      setAnchor({ r: 0, c: firstCol });
      setActive({ r: lastRow, c: cols.length - 1 });
      return;
    }
    if (e.key === 'ContextMenu' || (shift && e.key === 'F10')) {
      e.preventDefault();
      const box = gridRef.current?.querySelector('.g-cell.active')?.getBoundingClientRect() ?? gridRef.current?.getBoundingClientRect();
      setCtx({ x: (box?.left ?? 0) + 20, y: (box?.bottom ?? 0) });
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      return jump(active.r, cols.length - 1, shift);
    }
    switch (e.key) {
      case 'ArrowUp':
        e.preventDefault();
        return move(-1, 0, shift);
      case 'ArrowDown':
        e.preventDefault();
        return move(1, 0, shift);
      case 'ArrowLeft':
        e.preventDefault();
        return move(0, -1, shift);
      case 'ArrowRight':
        e.preventDefault();
        return move(0, 1, shift);
      case 'Tab':
        e.preventDefault();
        return move(0, shift ? -1 : 1);
      case 'Enter':
        e.preventDefault();
        if (shift) return move(-1, 0);
        return setEditing({ r: active.r, c: active.c, text: cellText(active.r, active.c) });
      case 'F2':
        e.preventDefault();
        return setEditing({ r: active.r, c: active.c, text: cellText(active.r, active.c) });
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        return clearSelection();
      case 'PageDown':
        e.preventDefault();
        return move(20, 0, shift);
      case 'PageUp':
        e.preventDefault();
        return move(-20, 0, shift);
      case 'Home':
        e.preventDefault();
        return move(0, -active.c + 1, shift);
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setEditing({ r: active.r, c: active.c, text: e.key });
    }
  };

  const onEditKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(null);
      gridRef.current?.focus();
    } else if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      commit();
      move(e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1, 0);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      commit();
      move(0, e.shiftKey ? -1 : 1);
    }
  };

  const commitTitle = () => {
    if (!editingTitle) return;
    const { ds, text } = editingTitle;
    const title = text.trim();
    if (ds === -2) {
      if (title) edit('Rename X', (p) => {
        p.tables[table.id].xTitle = title;
      });
      setEditingTitle(null);
      gridRef.current?.focus();
      return;
    }
    edit('Rename data set', (p) => {
      const t = p.tables[table.id];
      while (t.dataSets.length <= ds) {
        const n = makeDataSet(t.dataSets.length, t.yFormat, t.rowCount, undefined, tableSubCount(t as DataTable));
        t.dataSets.push(n);
        linkDataSet(p, t.id, n.id);
      }
      if (title) t.dataSets[ds].title = title;
    });
    setEditingTitle(null);
    gridRef.current?.focus();
  };

  const removeDataSet = (ds: number) => {
    const target = table.dataSets[ds];
    if (!target) return;
    edit(`Delete ${target.title}`, (p) => {
      const t = p.tables[table.id];
      t.dataSets.splice(ds, 1);
      for (const g of Object.values(p.graphs)) {
        if (g.tableId !== t.id) continue;
        g.dataSetIds = g.dataSetIds.filter((id) => id !== target.id);
        delete g.formats[target.id];
      }
      for (const a of Object.values(p.analyses)) {
        if (a.tableId === t.id) a.dataSetIds = a.dataSetIds.filter((id) => id !== target.id);
      }
      t.rowCount = trimRowCount(t as DataTable);
    });
    showToast(`Deleted ${target.title}. Undo brings it back.`);
  };

  const colX = (c: number) => (c === 0 ? NUM_W : NUM_W + TITLE_W + (c - 1) * CELL_W);
  const colW = (c: number) => (c === 0 ? TITLE_W : CELL_W);
  const totalW = NUM_W + TITLE_W + (cols.length - 1) * CELL_W;
  const headerH = nSub > 1 ? 52 : 30;
  const subs = subTitles(table.yFormat, table.kind !== 'column' ? table.replicates ?? 1 : 1, table.kind === 'grouped' || table.kind === 'contingency' || table.kind === 'parts' || table.kind === 'nested' ? '' : 'Y');

  const onCellMouseDown = (r: number, c: number) => (e: React.MouseEvent) => {
    // A right-click inside the selection keeps it, for the right-click menu.
    if (e.button === 2 && r >= sel.r0 && r <= sel.r1 && c >= sel.c0 && c <= sel.c1) return;
    if (editing) commit();
    if (e.shiftKey) setActive({ r, c });
    else {
      setActive({ r, c });
      setAnchor({ r, c });
    }
    dragging.current = true;
    gridRef.current?.focus();
  };

  useEffect(() => {
    const up = () => (dragging.current = false);
    window.addEventListener('mouseup', up);
    return () => window.removeEventListener('mouseup', up);
  }, []);

  const [ctx, setCtx] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [ctx]);
  /** The values in the selection that are drawn as points: each data set and row with a value. */
  const selectedPoints = () => {
    const out: { dataSetId: Id; row: number }[] = [];
    const seen = new Set<string>();
    for (let r = sel.r0; r <= Math.min(sel.r1, table.rowCount - 1); r++)
      for (let c = sel.c0; c <= sel.c1; c++) {
        const col = cols[c];
        const ds = col && col.ds >= 0 ? table.dataSets[col.ds] : undefined;
        if (!ds || ds.sub[col.sub]?.[r] == null || seen.has(`${ds.id}:${r}`)) continue;
        seen.add(`${ds.id}:${r}`);
        out.push({ dataSetId: ds.id, row: r });
      }
    return out;
  };

  return (
    <div
      className="grid-wrap"
      ref={gridRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      role="grid"
      aria-rowcount={table.rowCount}
      aria-colcount={cols.length}
      aria-label={`Data table ${table.name}`}
      onContextMenu={(e) => {
        e.preventDefault();
        setCtx({ x: e.clientX, y: e.clientY });
      }}
    >
      <div className="sr-only grid-announce" aria-live="polite">
        {(() => {
          const col = cols[active.c];
          const name = !col ? '' : col.ds === -1 ? 'Row title' : col.ds === -2 ? table.xTitle ?? 'X' : col.ds === -3 ? 'X error' : `${table.dataSets[col.ds]?.title ?? ''}${nSub > 1 ? ` ${col.sub + 1}` : ''}`;
          const v = cellText(active.r, active.c);
          return `Row ${active.r + 1}, ${name}: ${v === '' ? 'blank' : v}`;
        })()}
      </div>
      {ctx && (
        <div className="pop menu-pop ctx-menu grid-ctx" role="menu" style={{ position: 'fixed', left: Math.min(ctx.x, window.innerWidth - 260), top: Math.min(ctx.y, window.innerHeight - 160), zIndex: 50 }} onMouseDown={(e) => e.stopPropagation()}>
          <button
            className="mi"
            role="menuitem"
            onClick={() => {
              setCtx(null);
              const points = selectedPoints();
              if (!points.length) return showToast('Select cells with values first.');
              openDialog({ kind: 'formatPoints', tableId: table.id, points });
            }}
          >
            Format Points on Graphs…
          </button>
          {(() => {
            const { inc, exc } = selCounts();
            const anyExcluded = table.dataSets.some((d) => d.excluded.length);
            return (
              <>
                <button className="mi ctx-exclude" role="menuitem" disabled={!inc} onClick={() => (setCtx(null), setExcluded('exclude'))}>
                  Exclude {inc > 1 ? `${inc} Values` : 'Value'} from Analyses and Graphs <span className="kbd">Ctrl+Shift+E</span>
                </button>
                <button className="mi ctx-include" role="menuitem" disabled={!exc} onClick={() => (setCtx(null), setExcluded('include'))}>
                  Include {exc > 1 ? `${exc} Values` : 'Value'} Again
                </button>
                <button className="mi ctx-include-all" role="menuitem" disabled={!anyExcluded} onClick={() => (setCtx(null), includeAll())}>
                  Include All Values in This Table
                </button>
              </>
            );
          })()}
          <button
            className="mi"
            role="menuitem"
            onClick={() => {
              setCtx(null);
              clearSelection();
            }}
          >
            Clear
          </button>
        </div>
      )}
      <div className="grid-scroll" ref={scrollRef}>
        <div style={{ width: totalW, height: headerH + rv.getTotalSize(), position: 'relative' }}>
          {/* header */}
          <div className="grid-head" style={{ width: totalW, height: headerH }}>
            <div className="gh-corner" style={{ left: 0, width: NUM_W, height: headerH }} />
            <div className="gh-cell gh-title" style={{ left: NUM_W, width: TITLE_W, height: headerH }}>
              Row title
            </div>
            {xy && (
              <div className="gh-ds gh-x" style={{ left: colX(1), width: CELL_W, height: headerH }}>
                <div className="gh-ds-title" style={{ height: headerH }} onDoubleClick={() => setEditingTitle({ ds: -2, text: table.xTitle ?? 'X' })} title="Double-click to rename">
                  {editingTitle?.ds === -2 ? (
                    <input
                      autoFocus
                      className="gh-input"
                      value={editingTitle.text}
                      onChange={(e) => setEditingTitle({ ds: -2, text: e.target.value })}
                      onBlur={commitTitle}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitTitle();
                        if (e.key === 'Escape') setEditingTitle(null);
                        e.stopPropagation();
                      }}
                    />
                  ) : (
                    <>
                      <span className="gh-letter">X</span>
                      <span className="gh-name">{table.xTitle ?? 'X'}</span>
                    </>
                  )}
                </div>
              </div>
            )}
            {xErr && (
              <div className="gh-ds gh-x gh-xerr" style={{ left: colX(2), width: CELL_W, height: headerH }}>
                <div className="gh-ds-title" style={{ height: headerH }} title="Error of each X value, drawn as horizontal error bars">
                  <span className="gh-letter">X</span>
                  <span className="gh-name">X error (±)</span>
                </div>
              </div>
            )}
            {Array.from({ length: nSets }, (_, d) => {
              const ds = table.dataSets[d];
              const x = colX(FIRST + d * nSub);
              const w = CELL_W * nSub;
              return (
                <div key={d} className={`gh-ds ${ds ? '' : 'placeholder'}`} style={{ left: x, width: w, height: headerH }}>
                  <div className="gh-ds-title" style={{ height: nSub > 1 ? 28 : headerH }} onDoubleClick={() => setEditingTitle({ ds: d, text: ds?.title ?? `Group ${letterName(d)}` })} title="Double-click to rename">
                    {editingTitle?.ds === d ? (
                      <input
                        autoFocus
                        className="gh-input"
                        value={editingTitle.text}
                        onChange={(e) => setEditingTitle({ ds: d, text: e.target.value })}
                        onBlur={commitTitle}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitTitle();
                          if (e.key === 'Escape') setEditingTitle(null);
                          e.stopPropagation();
                        }}
                      />
                    ) : (
                      <>
                        <span className="gh-letter">{letterName(d)}</span>
                        <span className="gh-name" title={ds ? ds.title : 'Type values here to add a data set'}>{ds ? ds.title : 'New data set'}</span>
                        {ds?.formula && (
                          <span className="gh-formula" title={`Formula column: = ${ds.formula}. Its values follow the other columns.`}>
                            =
                          </span>
                        )}
                        {ds && (
                          <button className="gh-del" title={`Delete ${ds.title}`} onClick={() => removeDataSet(d)}>
                            ×
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {nSub > 1 && (
                    <div className="gh-subs">
                      {subs.map((s) => (
                        <div key={s} className="gh-sub" style={{ width: CELL_W }}>
                          {s}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {/* rows */}
          {rv.getVirtualItems().map((vr) => {
            const r = vr.index;
            return (
              <div key={r} className={`grid-row ${r >= table.rowCount ? 'empty' : ''}${pickedRows.has(r) ? ' picked' : ''}`} style={{ top: headerH + vr.start, height: ROW_H, width: totalW }}>
                <div className="g-num" style={{ width: NUM_W }}>
                  {r + 1}
                </div>
                {cols.map((col, c) => {
                  const inSel = r >= sel.r0 && r <= sel.r1 && c >= sel.c0 && c <= sel.c1;
                  const isActive = r === active.r && c === active.c;
                  const ds = col.ds >= 0 ? table.dataSets[col.ds] : null;
                  const excluded = ds ? isExcluded(ds, col.sub, r) : false;
                  // 0.32: every rule a column keeps, not only the allowed range.
                  const broken = ds ? bad.get(`${ds.id}:${col.sub}:${r}`) : undefined;
                  const isEditing = editing && editing.r === r && editing.c === c;
                  return (
                    <div
                      key={c}
                      className={`g-cell ${c === 0 ? 'g-rowtitle' : ''} ${inSel ? 'sel' : ''} ${isActive ? 'active' : ''} ${excluded ? 'excluded' : ''} ${broken ? 'out-of-range' : ''} ${(col.sub === nSub - 1 && c > 0) || col.ds === -2 || col.ds === -3 ? 'ds-end' : ''} ${col.ds === -2 || col.ds === -3 ? 'g-x' : ''}`}
                      style={{ left: colX(c), width: colW(c), ...(ds && !excluded && !broken && !inSel ? cellTint(ds.sub[col.sub]?.[r], ds.id, tintTo, tint) ?? {} : {}) }}
                      onMouseDown={onCellMouseDown(r, c)}
                      onMouseEnter={() => {
                        if (dragging.current) setActive({ r, c });
                      }}
                      onDoubleClick={() => setEditing({ r, c, text: cellText(r, c) })}
                      title={excluded ? 'Excluded: kept in the table, ignored by analyses and graphs' : broken ? `Breaks a rule of this column: ${broken}` : undefined}
                    >
                      {isEditing ? (
                        <input className="g-input" autoFocus value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} onKeyDown={onEditKey} onBlur={commit} />
                      ) : (
                        cellText(r, c)
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** A new data set joins every graph of its table, and the analyses that always use every data set. */
function linkDataSet(p: Draft<Project>, tableId: string, dsId: string) {
  for (const g of Object.values(p.graphs)) {
    if (g.tableId !== tableId) continue;
    g.dataSetIds.push(dsId);
    g.formats[dsId] = formatFor(g.dataSetIds.length - 1, g.colorScheme);
  }
  for (const a of Object.values(p.analyses)) {
    if (a.tableId === tableId && (a.type === 'survival' || a.type === 'contingency') && !a.dataSetIds.includes(dsId)) a.dataSetIds.push(dsId);
  }
}
