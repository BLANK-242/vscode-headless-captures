#!/usr/bin/env bash
# Start the VS Code that shoot.mjs drives: Microsoft's own VS Code in local web mode (`code serve-web`),
# on 127.0.0.1 only, behind a random token. A headless browser shows it, so no window opens on the desktop.
#
# Usage:  bash serve.sh --accept-server-license-terms     (keeps running: start it in the background)
# Stop:   Ctrl+C, or stop the background task.
#
# The first start downloads the VS Code server that matches your installed VS Code (~240 MB, from
# Microsoft). That server is covered by Microsoft's licence, https://aka.ms/vscode-server-license: read it,
# and pass --accept-server-license-terms to accept it (the script refuses to start otherwise).
#
# Environment:
#   TPCAP_STATE          state folder: token, server data, settings, browser profile (default <this folder>/.state)
#   TPCAP_PORT           port on 127.0.0.1 (default 8898)
#   TPCAP_PATH_PREPEND   folders put first on the terminal's PATH, separated by ":" (e.g. a compiler's bin)
#   TPCAP_COMMIT         VS Code commit to serve (default: the installed VS Code's, from `code --version`)
set -euo pipefail

if [ "${1:-}" != "--accept-server-license-terms" ]; then
  sed -n '2,10p' "$0"   # the usage and licence lines above
  echo "Refusing to start: pass --accept-server-license-terms once you have read the licence above." >&2
  exit 2
fi
command -v code >/dev/null || { echo "error: the 'code' command (VS Code) is not on the PATH" >&2; exit 1; }
command -v cygpath >/dev/null || { echo "error: run this from Git Bash on Windows (cygpath is missing)" >&2; exit 1; }

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
state="$(cygpath -u "${TPCAP_STATE:-$here/.state}")"   # C:\... or /c/... both work
port="${TPCAP_PORT:-8898}"

mkdir -p "$state/server/data/Machine"
cp "$here/vscode/settings.json" "$state/server/data/Machine/settings.json"   # reset the look on every start
if [ ! -s "$state/token.txt" ]; then
  node -e "console.log(require('crypto').randomBytes(24).toString('hex'))" > "$state/token.txt"
fi

# Compilers in VS Code's terminal: TPCAP_PATH_PREPEND first, then WinLibs GCC if it was installed with winget,
# then GNU Octave (octave-cli) if it is installed
if [ -n "${TPCAP_PATH_PREPEND:-}" ]; then export PATH="$TPCAP_PATH_PREPEND:$PATH"; fi
winlibs="${LOCALAPPDATA:-}/Microsoft/WinGet/Packages/BrechtSanders.WinLibs.POSIX.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe/mingw64/bin"
if [ -d "$winlibs" ]; then export PATH="$(cygpath -u "$winlibs"):$PATH"; fi
for base in "${LOCALAPPDATA:-}/Programs/GNU Octave" "/c/Program Files/GNU Octave"; do
  for bin in "$base"/Octave-*/mingw64/bin; do
    if [ -d "$bin" ]; then octave_bin="$bin"; fi
  done
done
if [ -n "${octave_bin:-}" ]; then export PATH="$PATH:$(cygpath -u "$octave_bin")"; fi
export TERM=xterm-256color CHERE_INVOKING=1 MSYS2_PATH_TYPE=inherit

# Same VS Code version as the installed one (serve-web would otherwise fetch the latest release)
commit="${TPCAP_COMMIT:-$(code --version 2>/dev/null | sed -n 2p | tr -d '\r')}"
pin=(); if [ -n "$commit" ]; then pin=(--commit-id "$commit"); fi

w() { cygpath -w "$1"; }
echo "VS Code ${commit:+$commit }for screenshots on http://127.0.0.1:$port (state: $state)"
exec code serve-web --host 127.0.0.1 --port "$port" --connection-token-file "$(w "$state/token.txt")" \
  --accept-server-license-terms --server-data-dir "$(w "$state/server")" --cli-data-dir "$(w "$state/cli")" \
  --disable-telemetry --default-folder "$(w "$PWD")" "${pin[@]}"
