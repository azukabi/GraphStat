/// <reference lib="webworker" />
// Runs Python (Pyodide) with NumPy, SciPy and statsmodels, all bundled with the app.

const sources = import.meta.glob('../../python/graphstat/*.py', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

interface PyodideLike {
  loadPackage(names: string[], opts?: { messageCallback?: (m: string) => void; errorCallback?: (m: string) => void }): Promise<unknown>;
  runPython(code: string): unknown;
  FS: { mkdirTree(p: string): void; writeFile(p: string, data: string): void };
  globals: { get(name: string): { run_json: (t: string, d: string, p: string) => string } };
}

let py: PyodideLike | null = null;
let runJson: ((t: string, d: string, p: string) => string) | null = null;

async function init() {
  // The built worker lives in assets/; Pyodide is copied next to it in pyodide/.
  const url = new URL('../pyodide/', self.location.href).href;
  const mod = await import(/* @vite-ignore */ url + 'pyodide.mjs');
  py = (await mod.loadPyodide({ indexURL: url, fullStdLib: false })) as PyodideLike;
  // NumPy and SciPy first: most analyses need only these, so the engine is ready sooner (0.20).
  // pandas and statsmodels load in the background; a calculation that needs them waits for them.
  await py.loadPackage(['numpy', 'scipy'], { messageCallback: () => {}, errorCallback: () => {} });
  py.FS.mkdirTree('/home/pyodide/graphstat');
  for (const [p, src] of Object.entries(sources)) {
    const name = p.split('/').pop()!;
    py.FS.writeFile(`/home/pyodide/graphstat/${name}`, src);
  }
  py.runPython('import sys\nsys.path.insert(0, "/home/pyodide")\nimport graphstat');
  runJson = py.globals.get('graphstat').run_json;
  const versions = JSON.parse(String(py.runPython('import json, graphstat\njson.dumps(graphstat.versions())')));
  return versions;
}

const ready = init();
let full: Promise<unknown> | null = null;
let restDone = false;
// Engine modules import one at a time while the worker is idle (0.24), so the engine is
// ready as soon as NumPy and SciPy are in, and a calculation asked for meanwhile waits for
// one module at most.
const pause = () => new Promise((r) => setTimeout(r, 0));
const warmUp = async () => {
  const order = JSON.parse(String(py!.runPython('import json, graphstat\njson.dumps(graphstat.WARM_ORDER)'))) as string[];
  for (const m of order) {
    await pause();
    try {
      py!.runPython(`import graphstat\ngraphstat.warm_up(${JSON.stringify(m)})`);
    } catch {
      /* loads again on first use */
    }
  }
};
const loadRest = () =>
  (full ??= ready
    .then(warmUp)
    .then(() => py!.loadPackage(['pandas', 'statsmodels'], { messageCallback: () => {}, errorCallback: () => {} }))
    .then(() => { restDone = true; }));
void ready.then(loadRest);
// While pandas and statsmodels are still loading, an import of them can fail half way
// ("No module named", or a native module that is not ready yet). Then wait, forget the
// half-imported modules and run again.
const needsRest = (err: unknown) =>
  !restDone && /No module named '(statsmodels|pandas|patsy)|dynamic module|PyInit_|ImportError|partially initialized/.test(String(err));
const forgetPartial = () =>
  py!.runPython("import sys\nfor _k in [k for k in sys.modules if k.split('.')[0] in ('statsmodels', 'pandas', 'patsy')]:\n    del sys.modules[_k]");

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data as { kind: 'init' } | { kind: 'run'; id: number; type: string; data: unknown; params: unknown };
  if (msg.kind === 'init') {
    try {
      const versions = await ready;
      self.postMessage({ kind: 'ready', versions });
    } catch (err) {
      self.postMessage({ kind: 'failed', error: String(err) });
    }
    return;
  }
  if (msg.kind === 'run') {
    try {
      await ready;
      const args = [msg.type, JSON.stringify(msg.data), JSON.stringify(msg.params)] as const;
      let out: string;
      try {
        out = runJson!(...args);
      } catch (err) {
        if (!needsRest(err)) throw err;
        await loadRest();
        forgetPartial();
        out = runJson!(...args);
      }
      self.postMessage({ kind: 'result', id: msg.id, result: JSON.parse(String(out)) });
    } catch (err) {
      self.postMessage({ kind: 'error', id: msg.id, error: cleanError(String(err)) });
    }
  }
};

function cleanError(s: string): string {
  // Python tracebacks: show only the last line ("ValueError: message").
  const lines = s.trim().split('\n');
  const last = lines[lines.length - 1] || s;
  return last.replace(/^\w*Error:\s*/, '');
}
