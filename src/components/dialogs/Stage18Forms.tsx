// Parameter forms for the 0.18 analyses: bootstrap CIs, permutation tests and the ART ANOVA.
import type { ReactNode } from 'react';
import { Field, NumberInput } from '../Modal';
import type { AnalysisType } from '../../model/types';
import { CI, type Stage11Props } from './Stage11Forms';

const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function Select({ value, onChange, options, className }: { value: string; onChange: (v: string) => void; options: [string, string][]; className?: string }) {
  return (
    <select className={`inp ${className ?? ''}`} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, l]) => (
        <option key={v} value={v}>
          {l}
        </option>
      ))}
    </select>
  );
}

function Seed({ params, set, d }: Pick<Stage11Props, 'params' | 'set'> & { d: number }) {
  return (
    <Field label="Random seed" hint="The same seed gives the same result every time.">
      <NumberInput value={num(params.seed, d)} min={0} onChange={(v) => set({ seed: Math.max(0, Math.round(v ?? d)) })} />
    </Field>
  );
}

function BootstrapForm({ params, set, names }: Stage11Props) {
  return (
    <div className="form bootstrap-form">
      <p className="muted">Resampling with replacement shows how much a statistic would vary from sample to sample, without assuming a Gaussian distribution.</p>
      <Field label="Statistic">
        <Select
          className="boot-stat"
          value={str(params.statistic, 'mean')}
          onChange={(v) => set({ statistic: v })}
          options={[
            ['mean', 'Mean'],
            ['median', 'Median'],
            ['sd', 'Standard deviation'],
            ['trimmed', '20% trimmed mean'],
          ]}
        />
      </Field>
      <Field label="Interval">
        <Select
          className="boot-method"
          value={str(params.method, 'bca')}
          onChange={(v) => set({ method: v })}
          options={[
            ['bca', 'BCa: bias corrected and accelerated (recommended)'],
            ['percentile', 'Percentile'],
            ['basic', 'Basic (reverse percentile)'],
          ]}
        />
      </Field>
      <Field label="Confidence level">
        <Select value={String(params.ciLevel ?? 0.95)} onChange={(v) => set({ ciLevel: Number(v) })} options={CI} />
      </Field>
      <Field label="Also the difference between two data sets">
        <Select
          className="boot-diff"
          value={str(params.difference, 'none')}
          onChange={(v) => set({ difference: v })}
          options={[
            ['none', 'No'],
            ['unpaired', `Yes, unpaired${names.length === 2 ? ` (${names[1]} minus ${names[0]})` : ' (choose two data sets)'}`],
            ['paired', 'Yes, paired: resample whole rows'],
          ]}
        />
      </Field>
      <Field label="Number of resamples">
        <NumberInput value={num(params.resamples, 10000)} min={200} max={200000} onChange={(v) => set({ resamples: Math.round(v ?? 10000) })} />
      </Field>
      <Seed params={params} set={set} d={18001} />
    </div>
  );
}

function PermutationForm({ params, set, names }: Stage11Props) {
  const design = str(params.design, names.length > 2 ? 'anova' : 'unpaired');
  return (
    <div className="form permutation-form">
      <p className="muted">Shuffle the group labels many times. The P value is the fraction of shuffles that give a result at least as extreme as the data. When every arrangement can be listed, the P value is exact.</p>
      <Field label="Design">
        <Select
          className="perm-design"
          value={design}
          onChange={(v) => set({ design: v })}
          options={[
            ['unpaired', 'Two unpaired groups'],
            ['paired', 'Two paired groups (matched rows)'],
            ['anova', 'Three or more groups (one-way ANOVA F)'],
          ]}
        />
      </Field>
      {design !== 'anova' && (
        <>
          <Field label="Compare">
            <Select value={str(params.statistic, 'mean')} onChange={(v) => set({ statistic: v })} options={[['mean', 'Means'], ['median', 'Medians']]} />
          </Field>
          <Field label="P value">
            <Select
              value={str(params.tail, 'two-sided')}
              onChange={(v) => set({ tail: v })}
              options={[
                ['two-sided', 'Two-tailed'],
                ['greater', `One-tailed: ${names[1] ?? 'second'} larger`],
                ['less', `One-tailed: ${names[1] ?? 'second'} smaller`],
              ]}
            />
          </Field>
        </>
      )}
      <Field label="Random rearrangements (when not exact)">
        <NumberInput value={num(params.permutations, 20000)} min={999} max={500000} onChange={(v) => set({ permutations: Math.round(v ?? 20000) })} />
      </Field>
      <Seed params={params} set={set} d={18002} />
    </div>
  );
}

function ArtForm({ params, set }: Stage11Props) {
  return (
    <div className="form art-form">
      <p className="muted">
        A two-way ANOVA for data that are skewed or have outliers. For each effect (rows, data sets, interaction) the values are aligned to that effect, ranked, and analyzed with an ordinary ANOVA. Rows are one factor and data sets the other; replicates are the subcolumns.
      </p>
      <Field label="Significance level (alpha)">
        <NumberInput value={num(params.alpha, 0.05)} min={0.0001} max={0.5} onChange={(v) => set({ alpha: v ?? 0.05 })} />
      </Field>
      <Field label="Compare the levels of each factor (ART-C)">
        <Select
          className="art-posthoc"
          value={str(params.posthoc, 'tukey')}
          onChange={(v) => set({ posthoc: v })}
          options={[
            ['tukey', 'Every pair, Tukey adjusted'],
            ['holm', 'Every pair, Holm-Sidak adjusted'],
            ['bonferroni', 'Every pair, Bonferroni adjusted'],
            ['none', 'No comparisons'],
          ]}
        />
      </Field>
    </div>
  );
}

export const STAGE18_FORMS: Partial<Record<AnalysisType, (p: Stage11Props) => ReactNode>> = {
  bootstrap: BootstrapForm,
  permutation: PermutationForm,
  art: ArtForm,
};
