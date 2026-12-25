"""GraphStat statistics engine. Runs in Pyodide inside the app and on CPython in tests."""
import json
import importlib

# Modules load on first use (0.24): the engine is ready sooner, and SciPy's statistics load
# in the background (see warm_up) or when the first analysis needs them.

ANALYSES = {
    "blot": "assays.run_blot",
    "protein": "assays.run_protein",
    "viability": "assays.run_viability",
    "kinetics": "assays.run_kinetics",
    "timecourse": "assays.run_timecourse",
    "particles": "assays.run_particles",
    "combo": "assays2.run_combo",
    "clonogenic": "assays2.run_clonogenic",
    "scratch": "assays2.run_scratch",
    "emmeans": "emmeans.run_emmeans",
    "descriptive": "descriptive.run",
    "ttest.unpaired": "ttest.run_unpaired",
    "ttest": "ttest.run_ttests",
    "onesample": "onesample.run",
    "anova1": "anova.run",
    "normality": "normality.run_normality",
    "outliers": "normality.run_outliers",
    "linreg": "xy.run_linear",
    "correlation": "xy.run_correlation",
    "nonlin": "nonlin.run",
    "anova2": "twoway.run",
    "multit": "twoway.run_multiple_t",
    "contingency": "contingency.run",
    "survival": "survival.run",
    "fraction": "parts.run_fraction",
    "roc": "parts.run_roc",
    "blandAltman": "parts.run_bland_altman",
    "nestedt": "nested.run_t",
    "nested1": "nested.run_anova",
    "corrMatrix": "multivar.run_corr_matrix",
    "mlr": "multivar.run_mlr",
    "pca": "multivar.run_pca",
    "transform": "transforms.run_transform",
    "transformConc": "transforms.run_transform_conc",
    "normalize": "transforms.run_normalize",
    "prune": "transforms.run_prune",
    "baseline": "transforms.run_baseline",
    "transpose": "transforms.run_transpose",
    "auc": "xyextra.run_auc",
    "smooth": "xyextra.run_smooth",
    "spline": "xyextra.run_spline",
    "deming": "xyextra.run_deming",
    "logistic": "xyextra.run_logistic",
    "rowStats": "xyextra.run_row_stats",
    "freq": "colextra.run_freq",
    "pstack": "colextra.run_pstack",
    "anova3": "colextra.run_anova3",
    "cox": "mvmodels.run_cox",
    "mvNonlin": "mvmodels.run_mv_nonlin",
    "mvSurvival": "mvmodels.run_mv_survival",
    "mlogistic": "mvmodels.run_mlogistic",
    "multifactor": "mvmodels.run_multifactor",
    "kmeans": "mvmodels.run_kmeans",
    "hclust": "mvmodels.run_hclust",
    "extract": "mvmodels.run_extract",
    "selectTransform": "mvmodels.run_select_transform",
    "obsexp": "generate.run_obsexp",
    "function": "generate.run_function",
    "simXY": "generate.run_sim_xy",
    "simColumn": "generate.run_sim_column",
    "sim2x2": "generate.run_sim_2x2",
    "montecarlo": "generate.run_montecarlo",
    "power": "power.run",
    "readSas": "readers.run_read_sas",
    "tost": "stage16.run_tost",
    "ancova": "stage16.run_ancova",
    "poisson": "stage17.run_poisson",
    "kappa": "stage17.run_kappa",
    "fleiss": "stage17.run_fleiss",
    "icc": "stage17.run_icc",
    "cronbach": "stage17.run_cronbach",
    "bootstrap": "stage18.run_bootstrap",
    "permutation": "stage18.run_permutation",
    "art": "stage18.run_art",
    "meta": "stage19.run_meta",
    "metareg": "metareg.run_metareg",
    "surveydesign": "surveydesign.run_surveydesign",
    "recurrent": "recurrent.run_recurrent",
    "multistate": "recurrent.run_multistate",
    "script": "script.run_script",
    "glm": "stage19.run_glm",
    "lmm": "stage20.run_lmm",
    "gee": "stage20.run_gee",
    "finegray": "stage20.run_finegray",
    "quantreg": "stage20.run_quantreg",
    "passingBablok": "stage20.run_passing_bablok",
    "mice": "stage20.run_mice",
    "bayesT": "stage21.run_bayes_t",
    "bayesAnova": "stage21.run_bayes_anova",
    "robustReg": "stage21.run_robust",
    "rmst": "stage21.run_rmst",
    "rmcorr": "stage21.run_rmcorr",
    "qpcr": "stage21.run_qpcr",
    "srh": "stage22.run_srh",
    "schild": "stage22.run_schild",
    "manova": "stage23.run_manova",
    "ordinal": "stage23.run_ordinal",
    "multinom": "multinom.run_multinom",
    "clogit": "matched.run_clogit",
    "hiercurve": "hierarchy.run_hiercurve",
    "refint": "refint.run_refint",
    "did": "beforeafter.run_did",
    "its": "beforeafter.run_its",
    "dca": "decision.run_dca",
    "pathmodel": "pathmodel.run_path",
    "diversity": "diversity.run_diversity",
    "mixture": "subgroups.run_mixture",
    "latentclass": "subgroups.run_latentclass",
    "pls": "pls.run_pls",
    "capability": "capability.run_capability",
    "trend": "trend.run_trend",
    "escalation": "escalation.run_escalation",
    "plateeffect": "plateeffect.run_plateeffect",
    "sem": "sem.run_sem",
    "flexsurv": "flexsurv.run_flexsurv",
    "frailty": "flexsurv.run_frailty",
    "iv": "causal.run_iv",
    "rdd": "causal.run_rdd",
    "crt": "crt.run_crt",
    "dta": "dta.run_dta",
    "predictcalc": "predictcalc.run_predict",
    "composition": "composition.run_composition",
    "zeroinfl": "stage23.run_zeroinfl",
    "mediation": "stage23.run_mediation",
    "elisa": "elisa.run_elisa",
    "cochranq": "stage24.run_cochranq",
    "mh": "stage24.run_mh",
    "glmm": "stage24.run_glmm",
    "partialcorr": "stage24.run_partialcorr",
    "modelcomp": "stage24.run_modelcomp",
    "parsurv": "stage23.run_parsurv",
    "lda": "stage23.run_lda",
    "factor": "stage23.run_factor",
    "rocCompare": "stage19.run_roccompare",
    "cmprisk": "stage19.run_cmprisk",
    "mmrm": "stage26.run_mmrm",
    "bmd": "stage26.run_bmd",
    "batchfix": "stage26.run_batch",
    "tree": "trees.run_tree",
    "forest": "trees.run_forest",
    "pk": "labwork.run_pk",
    "lod": "labwork.run_lod",
    "qc": "labwork.run_qc",
    "f2": "labwork.run_f2",
    "propensity": "causal.run_propensity",
    "tvcox": "survextra.run_tvcox",
    "landmark": "survextra.run_landmark",
    "tdroc": "survextra.run_tdroc",
    "interim": "trials.run_interim",
    "pilotn": "trials.run_pilot",
    "ni": "trials.run_ni",
    "nicurve": "trials.run_nicurve",
    "shelflife": "stability.run_shelflife",
    "bioeq": "bioeq.run_bioeq",
    "validation": "validation.run_validation",
    "gagerr": "validation.run_gagerr",
    "acf": "timeseries.run_acf",
    "decompose": "timeseries.run_decompose",
    "changepoint": "timeseries.run_changepoint",
    "forecast": "timeseries.run_forecast",
    "modelcheck": "modelcheck.run_modelcheck",
    "survey": "survey.run_survey",
    "penalized": "penalized.run_penalized",
    "diagnostic": "diagnostic.run_diagnostic",
    "growth": "growth.run_growth",
    "circular": "circular.run_circular",
    "rates": "rates.run_rates",
    "netmeta": "netmeta.run_netmeta",
    "irt": "irt.run_irt",
    "weighted": "weights.run_weighted",
    "pspline": "splines.run_spline",
}

VERSION = "0.34.0"


def run(analysis_type, data, params):
    """Run one analysis. `data` and `params` are plain dicts. Returns a plain dict."""
    if analysis_type not in ANALYSES:
        raise ValueError(f"Unknown analysis: {analysis_type}")
    from .style import house_style

    return house_style(_resolve(analysis_type)(data, params))


def _resolve(analysis_type):
    mod, fn = ANALYSES[analysis_type].rsplit(".", 1)
    return getattr(importlib.import_module(f".{mod}", __name__), fn)


# Most used first, so a first t test or ANOVA is quick.
WARM_ORDER = ["style", "descriptive", "ttest", "anova", "normality", "xy", "nonlin", "twoway", "contingency", "survival", "parts"]


def warm_up(name):
    """Import one engine module ahead of use. The worker calls this module by module while idle."""
    importlib.import_module(f".{name}", __name__)
    return name


def run_json(analysis_type, data_json, params_json):
    """Entry point used by the app's worker: JSON in, JSON out."""
    result = run(analysis_type, json.loads(data_json), json.loads(params_json))
    return json.dumps(result, allow_nan=True)


def versions():
    import sys

    import numpy
    import scipy
    out = {"graphstat": VERSION, "python": sys.version.split()[0], "numpy": numpy.__version__, "scipy": scipy.__version__}
    try:  # statsmodels may still be loading in the background (0.20)
        import statsmodels
        out["statsmodels"] = statsmodels.__version__
    except ImportError:
        pass
    return out
