# vscode-headless-captures

Real screenshots of your code **in VS Code**, and of your programs **running in VS Code's terminal**,
taken in the background: no window opens, and your mouse and keyboard stay free while it works.

Each source file is shown in the editor; each program is compiled and run in the integrated terminal,
with its inputs typed one by one, as a person would. Next to every terminal screenshot, the tool saves
the exact text of the screen, so you can quote the real output in a report.

![A C file in the VS Code editor](docs/code.png)

![The same program compiled and run in VS Code's terminal, inputs typed](docs/terminal.png)

![A guessing game solved by binary search, typed in the terminal](docs/terminal-bisect.png)

*All three images come from `examples/demo`, captured by this tool (2× pixel ratio).*

It was written for lab reports (code + output screenshots for each exercise), but works for any
documentation that needs genuine VS Code screenshots.

## How it works, in short

- `serve.sh` starts Microsoft's own VS Code in local web mode (`code serve-web`, the same version as your
  installed VS Code) on `127.0.0.1`, behind a random token, with its own settings and state. Your usual
  VS Code, its settings and extensions are not touched.
- `shoot.mjs` drives that VS Code in a **headless** browser (Microsoft Edge by default) with
  [Playwright](https://playwright.dev): it opens your folder, opens each file with Quick Open,
  screenshots the editor, then creates a terminal, types the commands of your plan and waits for the
  prompt before taking each screenshot.
- `capture.sh` is the command you normally run; it adds modes for Octave and Python scripts.
- `strip_comments.py` removes comments from the sources (when you want them out of the screenshots) and
  proves the program did not change.

## Requirements

- **Windows 10 or 11** with **Git for Windows** (Git Bash, expected at `C:\Program Files\Git\bin\bash.exe`).
- **VS Code** with the `code` command on the PATH.
- **Node.js 20+** (needed by Playwright).
- **Microsoft Edge** (part of Windows). Chrome or Playwright's own Chromium can be chosen instead (see
  `TPCAP_BROWSER` below), but only Edge has been tested.
- Whatever your plan runs (`gcc`, `python`, `octave-cli`...), on the PATH. `serve.sh` also finds
  [WinLibs](https://winlibs.com/) GCC installed with winget, and GNU Octave in its default folders.
- For `strip_comments.py`: Python 3, and `gcc` for its `--check` on C files.

Tested on Windows 11 with VS Code 1.149, Node 24, Edge, playwright-core 1.64.1, GCC 16.2 (WinLibs),
Python 3.14 and GNU Octave 11.3.

## Install

```bash
git clone https://github.com/BLANK-242/vscode-headless-captures.git
cd vscode-headless-captures
npm install
```

## Quick start

Run these in Git Bash, from this folder.

1. **Start the server** and leave it running (in a second terminal, or in the background):

   ```bash
   bash serve.sh --accept-server-license-terms
   ```

   The first start downloads the VS Code server that matches your installed VS Code (about 240 MB, from
   Microsoft; again after each VS Code update). The first capture waits for that download, which takes a
   few minutes. That server is covered by
   [Microsoft's VS Code Server licence](https://aka.ms/vscode-server-license): the flag says you accept
   it, and the script refuses to start without it.

2. **Capture** the demo:

   ```bash
   bash capture.sh examples/demo/plan.json examples/demo examples/demo/out
   ```

   It takes about a minute: `examples/demo/out` then holds `code_ex1.png`, `term_ex1.png`... and
   `transcripts/term_ex1.txt`...

3. **Stop the server** when you are done: Ctrl+C in its terminal. If you started it in the background
   and stop that job, check that no `code-tunnel.exe` is left running (Task Manager): it keeps the port.

## The plan (`plan.json`)

A plan lists the exercises to capture. Each exercise names the file to show and the commands to type.

```json
{
  "title": "Demo: two C programs and a Python script",
  "exercises": [
    {
      "num": 1,
      "file": "greet.c",
      "steps": [
        { "cmd": "gcc -Wall -Wextra -std=c11 -o greet greet.c" },
        { "cmd": "./greet", "inputs": ["Ada", "36"] },
        { "cmd": "echo $?" }
      ]
    },
    {
      "num": 2,
      "file": "guess.c",
      "steps": [
        { "cmd": "gcc -Wall -Wextra -std=c11 -o guess guess.c" },
        { "cmd": "./guess 37", "bisect": [1, 100] }
      ]
    }
  ]
}
```

| Key | Meaning |
|---|---|
| `num` | Exercise number, used in the file names (`code_ex1.png`, `term_ex1.png`). |
| `file` | The source shown in the editor, relative to the code folder. Leave it out for a terminal-only exercise. |
| `steps` | The commands typed in one terminal session, in order. |
| `steps[].cmd` | The command line. Any shell command works, redirections and pipes included. |
| `steps[].inputs` | Lines typed one by one, each once the program has stopped printing (it waits for input). |
| `steps[].bisect` | `[low, high]`: a guessing game. The tool types guesses and narrows them when the program answers "higher" or "lower" (also "bigger/smaller", "greater/less", and the French "plus grand/plus petit"). |
| `steps[].higher`, `steps[].lower` | Your own regular expressions for those two answers, if the program uses other words. |
| `steps[].wait` | Quiet time in ms before typing each input (default 500). Raise it for slow programs. |
| `steps[].timeout` | Time in ms to wait for the prompt after the command (default 90000). Octave may need 300000. |

French key names are accepted too: `exercices`, `fichier`, `etapes`, `saisies`, `dichotomie`, `attente`.

## Output

In the output folder:

- `code_exN.png`: the source in the editor. Long files are split into `code_exN_1.png`, `code_exN_2.png`...
  (52 lines per image by default). Lines wider than the window wrap instead of being cut.
- `term_exN.png`: the terminal session. A long session is split into `term_exN_1.png`, `_2`... with
  `clear` typed in between.
- `transcripts/term_exN*.txt`: the text of each terminal screenshot, exactly as on screen.
- `captures.json`: the list of images for each exercise. A partial run (`--only`, `--kinds`) keeps the
  entries of the other exercises.

## Modes

- `--octave`: for GNU Octave scripts. Figures stay invisible and `print()` does nothing, so no window
  opens on your desktop and no image file is written; the terminal is wider and trimmed to its text.
- `--python`: for Python scripts that use matplotlib. Figures are not shown (`MPLBACKEND=Agg`). The
  virtual environment in `$TPCAP_VENV`, or `<code dir>/.venv`, is activated first if it exists.

In both modes the terminal screenshots come from a run without figures: make the figures themselves with
a normal run, and say so if the screenshots go into a report.

## Options

Extra options of `capture.sh` are passed to `shoot.mjs`. Every option takes a value.

| Option | Default | Meaning |
|---|---|---|
| `--only 3,5` | all | Capture only these exercises. Delete their old images yourself first: a rerun with fewer parts leaves the extra ones behind. |
| `--kinds code` | `code,term` | Only the code screenshots (`code`) or only the terminal ones (`term`). |
| `--codelines 52` | 52 | Lines of code per image. |
| `--codew 1550` | 1550 | Widest editor window, in CSS pixels; longer lines wrap. |
| `--termw 1060` / `--termh 1250` | 1060 / 1250 | Window size for the terminal, in CSS pixels. |
| `--maxlines 34` | 34 | A terminal session is split after about 0.62 × this many lines. |
| `--dsf 2` | 2 | Device pixel ratio (2 = sharp images). |
| `--trimright 1` | off | Trim the terminal image to its text (used by `--octave`). |
| `--pre "<command>"` | none | A command run, and checked, in each terminal before the steps. |
| `--debug 1` | off | Log measurements and save `_last_state.png` at the end. |

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `TPCAP_STATE` | `<this folder>/.state` | Token, VS Code server data, settings, browser profile. |
| `TPCAP_PORT` | 8898 | Port of the local server. |
| `TPCAP_BROWSER` | `msedge` | `msedge`, `chrome`, or `chromium` (Playwright's build: `npx playwright-core install chromium`). Only Edge has been tested. |
| `TPCAP_COMMIT` | installed VS Code | VS Code commit the server runs (from `code --version`). Read by `serve.sh`. |
| `TPCAP_PATH_PREPEND` | none | Folders put first on the terminal's PATH (`:`-separated), e.g. a compiler's `bin`. Read by `serve.sh`. |
| `TPCAP_VENV` | `<code dir>/.venv` | Virtual environment for `--python`. |
| `TPCAP_PLAYWRIGHT` | this folder | A folder whose `node_modules` holds `playwright-core`. |

## Removing comments from the screenshots

`strip_comments.py` removes comments **from the files themselves** (C, MATLAB/Octave, Python), so work on a
copy or under git. With `--check` it proves the program is unchanged before rewriting anything:

```bash
python strip_comments.py src/*.c --check                          # C: same gcc -S assembly before and after
python strip_comments.py src/*.c --check --keep-before-functions  # keep a one-line comment before each function
python strip_comments.py script.py --check                        # Python: same syntax tree, apart from the docstrings it removes
python strip_comments.py script.m                                 # Octave: rerun the script and compare
```

String literals are respected (`"http://x"` and `"/* not a comment */"` stay). Lines that held only a
comment are deleted and runs of blank lines are collapsed to one, so line numbers in error messages
shift. `gcc` comes from the PATH, or from `$CC`; local headers (`#include "defs.h"`) are found next to the
original file.

## Tips and known pitfalls

- **One capture at a time.** Captures share one browser profile. If a capture is killed, close the
  headless Edge it leaves behind (an `msedge.exe` whose command line holds `.state\browser-profile`).
- **Plans run commands as you.** Every `cmd` and `--pre` runs in a real shell: only use plans you wrote
  or read. The capture VS Code also trusts the folder it opens (no "trust the authors" question), so point it
  at your own code only.
- **Unique file names.** Quick Open finds files by name, so two files with the same name in different
  subfolders of the code folder can be confused. The file must be inside the code folder.
- **Exact inputs.** An input the program does not read lands in bash ("command not found" in the
  screenshot). Give exactly the inputs the program asks for (watch `scanf("%c")`, which reads the newline).
- **`echo $?`** must follow the run it checks. The tool never splits a session right before it, because the
  `clear` in between would reset the status to 0.
- **Read the transcripts** before using the images: they show what really ran, warnings included.
- **A program that waits for input it never gets** ends in a timeout; check the `inputs`.
- **New PATH.** A VS Code (or terminal) started before you installed a compiler does not see it: restart it.
- **Accents.** VS Code frames non-ASCII characters in untrusted folders; the capture settings switch that
  off, so `é` and `°` look as in your own VS Code.

## Technical notes

- The capture settings (`vscode/settings.json`) use the Dark Modern theme, hide the minimap, hovers, AI
  features and git decorations, turn on word wrap and `scrollBeyondLastLine`, and define a terminal
  profile `bash --noprofile --norc -i` with the prompt `<folder> $`. They are copied into the state folder
  at every start.
- The UI is forced to English, and WebGL is off so that xterm draws with its DOM renderer: the tool reads
  the screen text from xterm's rows (a headless WebGL canvas would come out blank).
- Code screenshots are measured, not guessed: the window fits the longest line, each part starts exactly
  on its first line, and each image ends where the next line number starts.
- The first keys typed in a new terminal can be lost while bash starts, so the tool types `clear` until the
  screen holds only the prompt, and checks that `--pre` really ran. Likewise, the first input of a program
  is typed only once the program has written something (a freshly compiled `.exe` can start slowly while
  the antivirus scans it, and Windows drops keys typed before it reads them).
- On a cold start VS Code activates its extensions slowly and may open a terminal of its own; the tool
  waits for the activation and closes any extra terminal, so each screenshot shows one terminal.
- `serve.sh` pins the server to the installed VS Code's commit (`code --version`); `code serve-web` would
  otherwise serve the latest release.
- The server listens on `127.0.0.1` only and needs the token in `.state/token.txt`. Telemetry is off.

## Licence

MIT, see [LICENSE](LICENSE). The VS Code server that `code serve-web` downloads is Microsoft's software,
under its own licence; this repository does not include it.
