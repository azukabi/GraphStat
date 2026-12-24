#!/usr/bin/env bash
# Build every Graph stat installer on one Mac, without GitHub Actions.
#
#   scripts/build-all-local.sh            build everything
#   scripts/build-all-local.sh --skip-linux --skip-win   only the macOS ones
#   scripts/build-all-local.sh --skip-win-installer      Windows zips but no .exe installers
#
# Makes, in release-local/v<version>/:
#   Windows  x64 and ARM64 installers (.exe) and zips
#   macOS    Intel, Apple Silicon and Universal .dmg, plus Intel and Apple Silicon zips
#   Linux    .deb, .rpm, .AppImage and .tar.gz for x64 and arm64 (built in Docker)
#   Source   graph-stat-<version>-source.tar.gz
#   SHA256SUMS.txt
#
# Needs: macOS with the Xcode command line tools, Node.js 22, git, and Docker Desktop (running)
# for the Linux packages. Windows installers are built natively on the Mac first; if that fails
# (electron-builder sometimes wants Wine), they are built in Docker instead.
set -euo pipefail

cd "$(dirname "$0")/.."
ROOT="$(pwd)"

SKIP_MAC=0
SKIP_WIN=0
SKIP_WIN_NSIS=0
SKIP_LINUX=0
WIN_NSIS_FAILED=0
LINUX_FAILED=0
SKIP_SOURCE=0
for arg in "$@"; do
  case "$arg" in
    --skip-mac) SKIP_MAC=1 ;;
    --skip-win | --skip-windows) SKIP_WIN=1 ;;
    --skip-win-installer) SKIP_WIN_NSIS=1 ;;
    --skip-linux) SKIP_LINUX=1 ;;
    --skip-source) SKIP_SOURCE=1 ;;
    -h | --help)
      sed -n '2,17p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg (try --help)" >&2
      exit 2
      ;;
  esac
done

say() { printf '\n\033[1;32m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*" >&2; }
die() {
  printf '\033[1;31mxx %s\033[0m\n' "$*" >&2
  exit 1
}

# ---------- check the tools ----------
say "Checking the tools"
[ "$(uname -s)" = "Darwin" ] || warn "This script is written for macOS. On Linux, use --skip-mac."
command -v git >/dev/null || warn "git is missing; the source archive will be packed from this folder instead."
command -v node >/dev/null || die "Node.js is missing. Install it with: brew install node@22"
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 22 ] || die "Node.js 22 or newer is needed (you have $(node -v)). Install it with: brew install node@22"
if [ "$(uname -s)" = "Darwin" ] && [ $SKIP_MAC -eq 0 ]; then
  xcode-select -p >/dev/null 2>&1 || die "The Xcode command line tools are missing. Install them with: xcode-select --install"
fi
DOCKER_OK=0
if command -v docker >/dev/null && docker info >/dev/null 2>&1; then DOCKER_OK=1; fi
if [ $SKIP_LINUX -eq 0 ] && [ $DOCKER_OK -eq 0 ]; then
  die "Docker Desktop is not running (needed for the Linux packages). Start it, or run with --skip-linux."
fi

VERSION="$(node -p 'require("./package.json").version')"
OUT="$ROOT/release-local/v$VERSION"
echo "Graph stat $VERSION -> $OUT"
# Keep files already built for this version, so a run with --skip-… only adds or replaces its own part.
rm -rf dist
mkdir -p "$OUT"

# Ad-hoc signing only (no Apple developer certificate), as in the GitHub builds.
export CSC_IDENTITY_AUTO_DISCOVERY=false

# ---------- prepare ----------
say "Installing packages"
npm ci
# electron-builder kills makensis after 4 minutes, which is hard-coded. Packing this app
# (the statistics engine is a few hundred megabytes) takes longer than that on a laptop, so the
# Windows installer never finished. Raise the limit in the copy npm just installed; it is a local
# build folder, and npm ci puts the file back untouched every time.
say "Giving the Windows installer more time"
BU=node_modules/builder-util/out/util.js
if [ -f "$BU" ] && grep -q '4 \* 60 \* 1000' "$BU"; then
  perl -pi -e 's/4 \* 60 \* 1000/45 * 60 * 1000/g; s/timed out after 4 minutes/timed out after 45 minutes/g' "$BU"
  echo "makensis may now take up to 45 minutes."
fi

say "Fetching the statistics engine (Pyodide)"
npm run fetch-pyodide
say "Building the app"
npm run build

collect() {
  shopt -s nullglob
  local f
  for f in dist/*.exe dist/*.zip dist/*.dmg dist/*.deb dist/*.rpm dist/*.AppImage dist/*.tar.gz; do
    mv -f "$f" "$OUT/"
  done
  shopt -u nullglob
}

# ---------- macOS ----------
if [ $SKIP_MAC -eq 0 ]; then
  say "macOS: Intel and Apple Silicon (dmg and zip)"
  npx electron-builder --mac dmg zip --x64 --arm64 --publish never
  collect
  say "macOS: Universal dmg (runs on both)"
  npx electron-builder --mac dmg --universal --publish never
  collect
fi

# Docker runs the electron-builder image; node_modules for Linux live in a Docker volume so the
# Mac's own node_modules are not touched.
docker_build() {
  local image="$1"
  shift
  docker run --rm --platform linux/amd64 \
    -v "$ROOT":/project \
    -v graph-stat-node-modules:/project/node_modules \
    -v "$HOME/.cache/electron":/root/.cache/electron \
    -v "$HOME/.cache/electron-builder":/root/.cache/electron-builder \
    -e CSC_IDENTITY_AUTO_DISCOVERY=false \
    -w /project "$image" \
    /bin/bash -lc "npm ci --ignore-scripts && $*"
}

# ---------- Windows ----------
# The zips come first, so they are safe even if an installer fails, and the installers are built
# one architecture at a time: three makensis runs at once used to starve each other and time out.
win_nsis() {
  local arch="$1"
  say "Windows: installer ($arch)"
  if npx electron-builder --win nsis "--$arch" --publish never; then
    collect
    return 0
  fi
  if [ $DOCKER_OK -eq 1 ]; then
    warn "The $arch installer did not build on the Mac; trying Docker (electronuserland/builder:wine)."
    mkdir -p "$HOME/.cache/electron" "$HOME/.cache/electron-builder"
    if docker_build electronuserland/builder:wine "npx electron-builder --win nsis --$arch --publish never"; then
      collect
      return 0
    fi
    warn "Docker could not build it either (it needs to reach hub.docker.com the first time)."
  fi
  warn "No $arch .exe installer this time. The Windows zip is still in the folder: unzip it and run Graph stat.exe."
  WIN_NSIS_FAILED=1
  return 0
}

if [ $SKIP_WIN -eq 0 ]; then
  say "Windows: zips (x64 and ARM64)"
  npx electron-builder --win zip --x64 --arm64 --publish never
  collect
  if [ $SKIP_WIN_NSIS -eq 0 ]; then
    win_nsis x64
    win_nsis arm64
  fi
fi

# ---------- Linux ----------
if [ $SKIP_LINUX -eq 0 ]; then
  say "Linux: deb, rpm, AppImage and tar.gz for x64 and arm64 (in Docker)"
  mkdir -p "$HOME/.cache/electron" "$HOME/.cache/electron-builder"
  if docker_build electronuserland/builder "npx electron-builder --linux deb rpm AppImage tar.gz --x64 --arm64 --publish never"; then
    collect
  else
    LINUX_FAILED=1
    warn "The Linux packages did not build. Docker needs to reach hub.docker.com the first time, to pull"
    warn "electronuserland/builder. Check Docker Desktop's network (and its proxy settings), then run:"
    warn "  docker pull electronuserland/builder && bash scripts/build-all-local.sh --skip-mac --skip-win --skip-source"
  fi
fi

# ---------- source ----------
if [ $SKIP_SOURCE -eq 0 ]; then
  say "Source archive"
  SRC="$OUT/graph-stat-$VERSION-source.tar.gz"
  if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    git diff --quiet HEAD 2>/dev/null || warn "You have uncommitted changes; the source archive has the last commit only."
    git archive --format=tar.gz --prefix="graph-stat-$VERSION/" -o "$SRC" HEAD
  else
    # Downloaded as a ZIP from GitHub (no .git folder): pack the folder itself, without build output.
    STAGE="$(mktemp -d)"
    mkdir -p "$STAGE/graph-stat-$VERSION"
    tar -C "$ROOT" \
      --exclude=./node_modules --exclude=./release-local --exclude=./release --exclude=./dist --exclude=./dist-app --exclude=./dist-electron --exclude='__pycache__' --exclude=./.pytest_cache \
      --exclude=./public/pyodide --exclude=./.DS_Store --exclude='*/.DS_Store' -cf - . | tar -C "$STAGE/graph-stat-$VERSION" -xf -
    COPYFILE_DISABLE=1 tar -C "$STAGE" -czf "$SRC" "graph-stat-$VERSION"
    rm -rf "$STAGE"
  fi
fi

# ---------- checksums ----------
say "Checksums"
(cd "$OUT" && shasum -a 256 -- * | grep -v SHA256SUMS > SHA256SUMS.txt || true)
ls -lh "$OUT"
if [ $LINUX_FAILED -eq 1 ]; then
  warn "The Linux packages are missing from this run; everything else is in the folder."
fi
if [ $WIN_NSIS_FAILED -eq 1 ]; then
  warn "One or more Windows .exe installers could not be built; their zips are there instead."
  warn "To skip them on purpose next time: scripts/build-all-local.sh --skip-win-installer"
fi
say "Done. The installers are in release-local/v$VERSION"
