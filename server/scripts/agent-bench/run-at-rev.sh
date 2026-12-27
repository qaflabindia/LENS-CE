#!/usr/bin/env bash
# Runs the benchmark against any commit without touching your checkout:
# a throwaway detached worktree of <rev> gets this harness copied in, shares your
# node_modules, and writes its results next to the harness you ran this from.
#
#   server/scripts/agent-bench/run-at-rev.sh <rev> [benchmark flags...]
#
# Pass --env-file as an absolute path; relative paths resolve inside the throwaway worktree.
set -euo pipefail

if [ "$#" -lt 1 ]; then
    echo "usage: $0 <rev> [benchmark flags...]" >&2
    exit 2
fi
REV="$1"
shift

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$(cd "$HERE/../.." && pwd)"
REPO_ROOT="$(git -C "$SERVER_DIR" rev-parse --show-toplevel)"
SERVER_REL="${SERVER_DIR#"$REPO_ROOT"/}"
RESULTS_DIR="$HERE/results"

if [ ! -d "$SERVER_DIR/node_modules" ]; then
    echo "No node_modules in $SERVER_DIR; install or link dependencies first." >&2
    exit 1
fi

SCRATCH="$(mktemp -d "${BENCH_TMP_DIR:-${TMPDIR:-/tmp}}/lens-bench-rev-XXXXXX")"
cleanup() {
    git -C "$REPO_ROOT" worktree remove --force "$SCRATCH" >/dev/null 2>&1 || rm -rf "$SCRATCH"
}
trap cleanup EXIT

git -C "$REPO_ROOT" worktree add --detach "$SCRATCH" "$REV" >/dev/null
echo "[bench] checked out $(git -C "$SCRATCH" rev-parse --short HEAD) ($(git -C "$SCRATCH" log -1 --format=%s))"

TARGET="$SCRATCH/$SERVER_REL"
rm -rf "$TARGET/scripts/agent-bench"
mkdir -p "$TARGET/scripts"
cp -R "$HERE" "$TARGET/scripts/agent-bench"
rm -rf "$TARGET/scripts/agent-bench/results"
ln -s "$SERVER_DIR/node_modules" "$TARGET/node_modules"

cd "$TARGET"
# macOS removes DYLD_* when it starts a script, so a Node build that needs DYLD_LIBRARY_PATH
# gets it through BENCH_DYLD_LIBRARY_PATH instead.
if [ -n "${BENCH_DYLD_LIBRARY_PATH:-}" ]; then
    export DYLD_LIBRARY_PATH="$BENCH_DYLD_LIBRARY_PATH"
fi
node node_modules/tsx/dist/cli.mjs scripts/agent-bench/run.ts --out "$RESULTS_DIR" "$@"
