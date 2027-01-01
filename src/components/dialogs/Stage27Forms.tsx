// Parameter forms for the 0.27 prediction analyses: one decision tree, and a random forest.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { Predictors, VarPick, type Stage11Props } from './Stage11Forms';
import { Select } from './Stage24Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const TASKS: [string, string][] = [
  ['auto', 'Work it out from the column'],
  ['class', 'Groups (which group a row belongs to)'],
  ['regress', 'A measurement (predict the number)'],
];

function TreeForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0] ?? '');
  return (
    <div className="form tree-form">
      <p className="muted">
        Grows one tree of yes/no questions that splits the rows into groups as alike as possible. Leave the column to predict
        blank in a row and the tree fills it in.
      </p>
      <VarPick label="Column to predict" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <Field label="What it holds">
        <Select className="tree-task" value={str(params.task, 'auto')} onChange={(v) => set({ task: v })} options={TASKS} />
      </Field>
      <Field label="Deepest the tree may go">
        <NumberInput className="tree-depth" value={num(params.depth, 3)} onChange={(v) => set({ depth: v })} min={1} max={8} step={1} />
      </Field>
      <Field label="Smallest group of rows in a leaf">
        <NumberInput className="tree-leaf" value={num(params.minLeaf, 5)} onChange={(v) => set({ minLeaf: v })} min={1} max={100} step={1} />
      </Field>
      <Field label="Rounds of cross-validation (0 for none)">
        <NumberInput className="tree-folds" value={num(params.folds, 5)} onChange={(v) => set({ folds: v })} min={0} max={20} step={1} />
      </Field>
      <Predictors {...p} exclude={[out]} />
    </div>
  );
}

function ForestForm(p: Stage11Props) {
  const { params, set, names } = p;
  const out = str(params.outcome, names[0] ?? '');
  return (
    <div className="form forest-form">
      <p className="muted">
        Grows many trees, each on a fresh draw of the rows and choosing among a few columns at each split. Every row is scored by
        the trees that never saw it, so nothing has to be held back.
      </p>
      <VarPick label="Column to predict" value={out} names={names} onChange={(v) => set({ outcome: v, predictors: undefined })} />
      <Field label="What it holds">
        <Select className="forest-task" value={str(params.task, 'auto')} onChange={(v) => set({ task: v })} options={TASKS} />
      </Field>
      <Field label="Trees">
        <NumberInput className="forest-trees" value={num(params.trees, 200)} onChange={(v) => set({ trees: v })} min={10} max={500} step={10} />
      </Field>
      <Field label="Columns tried at each split (0 to choose for me)">
        <NumberInput className="forest-mtry" value={num(params.mtry, 0)} onChange={(v) => set({ mtry: v })} min={0} max={50} step={1} />
      </Field>
      <Field label="Smallest group of rows in a leaf">
        <NumberInput className="forest-leaf" value={num(params.minLeaf, 1)} onChange={(v) => set({ minLeaf: v })} min={1} max={100} step={1} />
      </Field>
      <Predictors {...p} exclude={[out]} />
    </div>
  );
}

export const STAGE27_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  tree: TreeForm,
  forest: ForestForm,
};
