// Sample data gallery (0.24): every invented example of every table kind in one list, with the
// analysis each one is meant for.
import type { AnalysisType, DataTable } from './types';
import { BLAND_ALTMAN_SAMPLE, CONTINGENCY_SAMPLES, GROUPED_SAMPLES, MULTIVAR_SAMPLES, NESTED_SAMPLES, PARTS_SAMPLES, ROC_SAMPLE, SAMPLES, SURVIVAL_SAMPLES, XY_SAMPLES } from './table';

export interface GalleryItem {
  id: string;
  label: string;
  description: string;
  kind: string;
  build: () => DataTable;
  analysis?: AnalysisType;
}

/** The analysis each example was written for. Examples meant for a graph have none. */
export const SAMPLE_ANALYSIS: Record<string, AnalysisType> = {
  twoGroups: 'ttest', threeGroups: 'anova1', fourGroups: 'anova1', doseControl: 'anova1', unequalSpread: 'anova1', rmThree: 'anova1', skewedCounts: 'anova1', panelScores: 'anova1', reaction: 'freq', pstack: 'pstack', summary: 'ttest',
  xyDates: 'linreg', xyLine: 'linreg', xyDose: 'nonlin', xySchild: 'schild', xyDecay: 'nonlin', xyResponse: 'auc', xyBumpy: 'pspline', xyLogistic: 'logistic',
  grDiet: 'anova2', gr3way: 'anova3', grRM: 'anova2', grGenes: 'multit',
  ctNonInf: 'ni', ctVaccine: 'contingency', ctCase: 'contingency', ctPaired: 'contingency', ctDiag: 'contingency', ctTrend: 'contingency',
  pwDice: 'obsexp', pwBudget: 'fraction', pwBlood: 'fraction', rocMarker: 'roc', baMethods: 'blandAltman',
  nestT: 'nestedt', nestAnova: 'nested1',
  mvCox: 'cox', mvLogistic: 'mlogistic', mvFactorial: 'multifactor', mvFlowers: 'hclust', mvRaters: 'icc', mvCounts: 'poisson',
  mvMeta: 'meta', mvDoseTrials: 'metareg', mvChoices: 'multinom', mvMatched: 'clogit', mvWells: 'hiercurve', mvHealthy: 'refint', mvRota: 'did', mvDecide: 'dca', mvPaths: 'pathmodel', mvCommunity: 'diversity', mvCells: 'mixture', mvSpectra: 'pls', mvFill: 'capability', mvDoseTrend: 'trend', mvEscalate: 'escalation', mvPlateRead: 'plateeffect', mvFactors: 'sem', mvHealing: 'flexsurv', mvTraining: 'iv', mvSchools: 'crt', mvTestStudies: 'dta', mvSoilParts: 'composition', mvWalk: 'predictcalc', mvBursary: 'rdd', mvWards: 'frailty', mvAnswers: 'latentclass', mvInterrupt: 'its', mvVillages: 'surveydesign', mvFlareUps: 'recurrent', mvIllness: 'multistate', mvCompeting: 'cmprisk', mvRepeated: 'lmm', mvDiagnostic: 'rocCompare', mvPlants: 'mlr', mvQpcr: 'qpcr',
  mvVisits: 'rmcorr', mvLeaves: 'manova', mvOrdinal: 'ordinal', mvZeros: 'zeroinfl', mvMediation: 'mediation', mvSurvey: 'factor', mvElisa: 'elisa',
  mvCochran: 'cochranq', mvStrata: 'mh', mvDiary: 'glmm', mvChildren: 'partialcorr', mvFish: 'modelcomp',
  mvMissed: 'mmrm', mvBench: 'bmd', mvPlates: 'batchfix',
  mvPredict: 'tree', mvYieldRuns: 'forest', xyThree: 'nonlin',
  mvWide: 'penalized', mvDxTest: 'diagnostic', mvGrowth: 'growth', mvBearings: 'circular', mvRates: 'rates', mvNetwork: 'netmeta', mvExam: 'irt', mvSurveyWeights: 'weighted', xySeries: 'decompose', mvBioeq: 'bioeq', mvValidation: 'validation', mvGage: 'gagerr', mvStability: 'shelflife', mvTransplant: 'tvcox', mvLandmark: 'landmark', mvMarker: 'tdroc', mvProgramme: 'propensity', mvPk: 'pk', mvCalib: 'lod', mvControl: 'qc', mvRelease: 'f2',
  mvCombo: 'combo', mvClono: 'clonogenic', mvScratch: 'scratch',
  mvBlot: 'blot', mvProtein: 'protein', mvViability: 'viability', mvKinetics: 'kinetics', mvTimecourse: 'timecourse', mvParticles: 'particles', mvYield: 'emmeans',
};

/** Examples meant for one form of an analysis (0.26): the Analyze Data entry to pick, by its name. */
export const SAMPLE_PICK: Record<string, string> = {
  threeGroups: 'One-way ANOVA (three or more groups)',
  fourGroups: 'One-way ANOVA (three or more groups)',
  doseControl: 'One-way ANOVA (three or more groups)',
  unequalSpread: "Welch's ANOVA (groups with unequal spread)",
  rmThree: 'Repeated measures one-way ANOVA',
  skewedCounts: 'Kruskal-Wallis test (nonparametric)',
  panelScores: 'Friedman test (nonparametric, matched)',
};

type S = { id: string; label: string; description: string; build: () => DataTable };

export function galleryItems(): GalleryItem[] {
  const lists: [string, S[]][] = [
    ['Column', SAMPLES.filter((s) => s.id !== 'empty')],
    ['XY', XY_SAMPLES],
    ['Grouped', GROUPED_SAMPLES],
    ['Contingency', CONTINGENCY_SAMPLES],
    ['Survival', SURVIVAL_SAMPLES],
    ['Parts of a total', PARTS_SAMPLES],
    ['Nested', NESTED_SAMPLES],
    ['Multiple variables', MULTIVAR_SAMPLES],
  ];
  const seen = new Set<string>();
  const out: GalleryItem[] = [];
  for (const [kind, list] of lists)
    for (const s of list) {
      if (seen.has(s.id)) continue;
      seen.add(s.id);
      out.push({ ...s, kind, analysis: SAMPLE_ANALYSIS[s.id] });
    }
  for (const s of [ROC_SAMPLE, BLAND_ALTMAN_SAMPLE] as S[]) if (!seen.has(s.id)) out.push({ ...s, kind: 'Column', analysis: SAMPLE_ANALYSIS[s.id] });
  return out;
}

export function findSample(id: string): GalleryItem | undefined {
  return galleryItems().find((s) => s.id === id);
}

/** Words of a search matched against the label, description, table kind and analysis. */
export function searchGallery(items: GalleryItem[], q: string, kind: string): GalleryItem[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((s) => (kind === 'all' || s.kind === kind) && words.every((w) => `${s.label} ${s.description} ${s.kind}`.toLowerCase().includes(w)));
}
