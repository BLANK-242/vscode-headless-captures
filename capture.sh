#!/usr/bin/env bash
# Take real screenshots in VS Code: each source in the editor, each run in the integrated terminal.
# The server must be running (bash serve.sh --accept-server-license-terms, in the background).
# Run one capture at a time: captures share one browser profile.
#
# Usage:  bash capture.sh <plan.json> <code dir> <out dir> [--octave|--python] [shoot.mjs options]
#   <code dir>  opened as the VS Code folder; the commands of the plan run there
#   <out dir>   receives code_exN*.png, term_exN*.png, captures.json, and transcripts/term_exN*.txt
#               (the exact text of each terminal screenshot)
#   --octave    Octave scripts: figures stay invisible and print() does nothing, so no window opens on
#               the desktop; the terminal is wide and trimmed to its text.
#   --python    Python scripts with matplotlib: figures are not shown (MPLBACKEND=Agg); the virtual
#               environment in $TPCAP_VENV, or <code dir>/.venv, is activated if it exists.
#   e.g. --only 3,5  (redo some exercises)   --kinds code  (code screenshots only)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ $# -lt 3 ]; then sed -n '2,15p' "$0"; exit 2; fi
plan="$(cygpath -m "$1")"; code="$(cygpath -m "$2")"; out="$(cygpath -m "$3")"; shift 3   # /c/x -> C:/x for Node

mode=""; extra=()
for a in "$@"; do
  case "$a" in
    --octave) mode=octave ;;
    --python) mode=python ;;
    *) extra+=("$a") ;;
  esac
done

# paths typed into the terminal are quoted for bash with printf %q (any character is safe)
if [ "$mode" = octave ]; then
  rc="$(printf %q "$(cygpath -w "$here/octave/capture_octaverc.m")")"
  stub="$(printf %q "$(cygpath -w "$here/octave/stub")")"
  extra=(--termw 1500 --codelines 50 --trimright 1 \
         --pre "export OCTAVE_VERSION_INITFILE=$rc TPCAP_OCTAVE_STUB=$stub" "${extra[@]}")
elif [ "$mode" = python ]; then
  pre="export MPLBACKEND=Agg PYTHONWARNINGS=ignore::UserWarning"
  venv="${TPCAP_VENV:-$code/.venv}"
  for act in "$venv/Scripts/activate" "$venv/bin/activate"; do
    if [ -f "$act" ]; then pre="source $(printf %q "$(cd "$(dirname "$act")" && pwd)/activate") && $pre"; break; fi
  done
  extra=(--pre "$pre" "${extra[@]}")
fi

# stack lines are dropped from errors; `|| true` because grep fails when it prints nothing (node's own
# exit status still counts, through pipefail)
node "$here/shoot.mjs" --plan "$plan" --cwd "$code" --out "$out" --trans "$out/transcripts" "${extra[@]}" 2>&1 \
  | { grep -v "^\s*at " || true; }
echo "done: $out (captures.json), $out/transcripts"
