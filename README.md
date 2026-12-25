# Graph stat

Statistics and scientific graphing for Windows, macOS and Linux. Enter data in typed tables, run analyses, and make publication-quality graphs that update by themselves when the data changes. Works fully offline.

**Version 0.33**

- **Data tables:** column, XY, grouped, contingency, survival, parts of whole, nested and multiple variables.
- **Analyses:** t tests, ANOVA, nonparametric tests, regression and curve fitting, penalised regression, survival, mixed models, Bayes factors, study planning, diagnostic tests, growth curves, circular data, rates, network meta-analysis, meta-regression with subgroups, item response theory, weighted analyses, survey designs with strata and clusters, repeated events and multi-state models, multinomial and conditional logistic regression, hierarchical dose-response, reference intervals, difference in differences, interrupted time series, decision curves, path models, flexible curves, qPCR, ELISA, western blot, cell viability (IC50), enzyme kinetics, pharmacokinetics, stability, bioequivalence, method validation, time series, model checking, questionnaires and more, with plain-language notes and a guide to choosing a test.
- **Graphs:** many graph types, with full formatting, significance stars and drawing tools. Graphs update when the data changes.
- **Your own code:** a script sheet runs your Python in the app's own engine, against any table.
- **Files:** opens and saves its own `.gstat` projects, and imports data from CSV, Excel, plate reader exports, other stats files and Prism files (data tables only).
- **Export:** PNG, TIFF, PDF and SVG graphs, full reports as PDF or Word, and submission tables as Word, Excel or LaTeX.

## License and trademarks

Graph stat is released under the [MIT License](LICENSE). The open-source parts it is built on, and their licenses, are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Graph stat is an independent program, not affiliated with, endorsed by or supported by GraphPad Software or Dotmatics. GraphPad and Prism are trademarks of their owner and are named here only to say which file formats Graph stat can import data from.

## Download

Open **[Releases](../../releases/latest)** and pick the file for your computer. The installers are not code-signed, so Windows and macOS warn you the first time. The release page says what to click.

## How it is built

- [Electron](https://www.electronjs.org) + React + TypeScript for the app.
- Statistics run in Python ([SciPy](https://scipy.org), [statsmodels](https://www.statsmodels.org), NumPy) through [Pyodide](https://pyodide.org), bundled inside the app. The analysis code is in `python/graphstat/`, and `python/tests/` checks its numbers.
- Graphs are drawn as SVG by Graph stat's own renderer (`src/graph/`).

## Develop

Needs Node.js 22 and, for the statistics tests, Python 3.13.

```
npm install
npm run fetch-pyodide   # once: downloads the Python runtime and libraries (about 340 MB, keeps 42 MB)
npm start               # build and run the app
npm test                # unit tests
python -m pytest python/tests                    # statistics tests
xvfb-run node e2e/smoke.mjs shots                # end-to-end test (Linux)
npm run dist            # installers for this computer, in dist/
```

## Releases

Every push builds and tests the app on all three systems; the installers are under the run's Artifacts on the Actions tab. To publish a release, change `"version"` in `package.json`, then on GitHub open **Releases → Draft a new release**, type a tag such as `v0.1.0`, and click **Publish release**. The installers are attached about 20 minutes later.

## Build every installer on a Mac (no GitHub Actions)

One command on a Mac (Apple Silicon or Intel) makes all the installers at once:

```
npm run dist:local          # or: bash scripts/build-all-local.sh
```

It puts them in `release-local/v<version>/`: Windows x64 and ARM64 (`.exe` installer and `.zip`), macOS Intel, Apple Silicon and Universal (`.dmg`, plus `.zip`), Linux x64 and arm64 (`.deb`, `.rpm`, `.AppImage`, `.tar.gz`), a source archive, and `SHA256SUMS.txt`. The project can be a git clone or a folder unzipped from GitHub's "Download ZIP"; without git the source archive is packed from the folder (leaving out `node_modules` and build output). Leave out parts with `--skip-mac`, `--skip-win`, `--skip-linux` or `--skip-source`.

Install these first (once):

1. **Xcode command line tools:** `xcode-select --install` (gives git and the Mac build tools; full Xcode also works).
2. **Homebrew:** see https://brew.sh.
3. **Node.js 22:** `brew install node@22`, then follow the note it prints to put it on your PATH.
4. **Docker Desktop** (https://www.docker.com/products/docker-desktop/), and keep it running while you build. The Linux packages are built inside Docker. On Apple Silicon, turn on "Use Rosetta for x86_64/amd64 emulation" in Docker's settings; it makes the build much faster.
5. **Wine is not needed.** The Windows installers are built on the Mac, and if that fails, the script builds them in Docker (in an image that already has Wine).

The first run downloads Electron for every system and the Docker images (a few GB) and takes 20 to 40 minutes; later runs are faster. The Mac apps are signed ad hoc, as in the GitHub builds, so the first time you open one, right-click it and choose Open. To publish, create the release on GitHub (Draft a new release, tag `v<version>`) and drag the files from `release-local/v<version>/` onto it.
