"""Remove the comments from C, MATLAB/Octave or Python sources, leaving the code itself untouched.

Usage: python strip_comments.py FILE... [--keep-before-functions] [--check]

- C: // and /* */ comments are removed (string and character literals are respected).
  --keep-before-functions keeps a one-line comment placed right before a function definition
  (useful when an assignment requires a comment before each function).
- MATLAB/Octave (.m): % comments and %{ ... %} blocks are removed (strings and the transpose quote are
  respected). The code is not run here: run the script afterwards and compare its output.
- Python (.py): # comments and docstrings are removed.
- Lines that held only a comment are deleted; runs of blank lines are collapsed to one.
- --check: C files are compiled before and after with gcc -S (gcc from the PATH, or $CC; the assembly must
  be identical); Python files must give the same syntax tree. Either proves the program is the same;
  files are rewritten only then.
Line endings (CRLF or LF) and the final newline are kept.
"""

import ast
import io
import os
import re
import shutil
import subprocess
import sys
import tempfile
import tokenize
from pathlib import Path


def strip_c(src: str) -> str:
    out = []
    i, n = 0, len(src)
    while i < n:
        c = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if c in "\"'":                                   # string or character literal
            q = c
            j = i + 1
            while j < n and src[j] != q and src[j] != "\n":
                j += 2 if src[j] == "\\" else 1
            out.append(src[i:j + 1])
            i = j + 1
        elif c == "/" and nxt == "/":                    # line comment: drop up to the newline
            j = src.find("\n", i)
            while j > 0 and src[:j].rstrip("\r").endswith("\\"):   # backslash-newline splices the next line in
                j = src.find("\n", j + 1)
            i = n if j < 0 else j
            out.append("\x00")                           # marks "a comment was here"
        elif c == "/" and nxt == "*":                    # block comment: keep its newlines
            j = src.find("*/", i + 2)
            j = n if j < 0 else j + 2
            body = src[i:j]
            out.append("\x00" + "\n\x00" * body.count("\n"))
            if body.count("\n") == 0:
                out.append(" ")                          # never glue two tokens together
            i = j
        else:
            out.append(c)
            i += 1
    return "".join(out)


def strip_m(src: str) -> str:
    out_lines = []
    in_block = False
    nest = []                                            # open brackets, kept across the lines of a matrix
    for line in src.split("\n"):
        s = line.strip()
        if s == "%{":
            in_block = True
            out_lines.append("\x00")
            continue
        if in_block:
            if s == "%}":
                in_block = False
            out_lines.append("\x00")
            continue
        res = []
        i, n = 0, len(line)
        prev = ""                                        # last significant character (transpose rule)
        while i < n:
            c = line[i]
            if c == '"':
                j = i + 1
                while j < n:
                    if line[j] == '"' and j + 1 < n and line[j + 1] == '"':
                        j += 2
                        continue
                    if line[j] == '"':
                        break
                    j += 1
                res.append(line[i:j + 1]); prev = '"'; i = j + 1
            elif c == "'" and not (prev and (prev.isalnum() or prev in "_)]}.'\"")
                                   and not (line[i - 1].isspace() and nest and nest[-1] in "[{")):
                # after a name or a bracket the quote is a transpose, except after a space inside [ ] or { },
                # where it starts a new element: [num2str(x) ' 50% done']
                j = i + 1
                while j < n:
                    if line[j] == "'" and j + 1 < n and line[j + 1] == "'":
                        j += 2
                        continue
                    if line[j] == "'":
                        break
                    j += 1
                res.append(line[i:j + 1]); prev = "'"; i = j + 1
            elif c == "%":
                res.append("\x00")
                break
            elif line.startswith("...", i):              # continuation: the rest of the line is a comment
                res.append("...")
                if line[i + 3:].strip():
                    res.append("\x00")
                break
            else:
                res.append(c)
                if c in "([{":
                    nest.append(c)
                elif c in ")]}" and nest:
                    nest.pop()
                if not c.isspace():
                    prev = c
                i += 1
        out_lines.append("".join(res))
    return "\n".join(out_lines)


def _alone(doc: ast.Expr, lines: list[str]) -> bool:
    """The docstring has its lines to itself (offsets are UTF-8 byte offsets), apart from a trailing comment."""
    before = lines[doc.lineno - 1].encode()[: doc.col_offset].decode(errors="ignore")
    after = lines[(doc.end_lineno or doc.lineno) - 1].encode()[doc.end_col_offset :].decode(errors="ignore").strip()
    return not before.strip() and (not after or after.startswith("#"))


def _docstring_nodes(tree: ast.AST, src: str) -> list[ast.Expr]:
    """Docstrings that can go: not a whole body, and alone on their lines ('"doc"; x = 1' is kept)."""
    lines = src.split("\n")
    found = []
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)) and node.body:
            first = node.body[0]
            if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) \
                    and isinstance(first.value.value, str) and len(node.body) > 1 and _alone(first, lines):
                found.append(first)
    return found


def strip_py(src: str) -> str:
    """# comments and docstrings removed (a docstring that is a whole body is kept, so the code stays valid)."""
    lines = src.split("\n")
    marks = [list(line) for line in lines]
    for tok in tokenize.generate_tokens(io.StringIO(src).readline):
        if tok.type == tokenize.COMMENT:
            (r, c0), (_, c1) = tok.start, tok.end
            marks[r - 1][c0:c1] = ["\x00"]
    for doc in _docstring_nodes(ast.parse(src), src):
        for r in range(doc.lineno, (doc.end_lineno or doc.lineno) + 1):
            marks[r - 1] = ["\x00"]
    return "\n".join("".join(m) for m in marks)


def py_same(old: str, new: str) -> bool:
    """Same program: equal syntax trees once the docstrings are taken out of the original."""
    t = ast.parse(old)
    for doc in _docstring_nodes(t, old):
        for node in ast.walk(t):
            body = getattr(node, "body", None)
            if isinstance(body, list) and doc in body:
                body.remove(doc)
    return ast.dump(t) == ast.dump(ast.parse(new))


FUNC_DEF = re.compile(r"^[A-Za-z_][\w\s\*]*\b[A-Za-z_]\w*\s*\([^;]*\)\s*\{?\s*$")


def tidy(marked: str, original_lines: list[str], keep: set[int]) -> str:
    lines = marked.split("\n")
    result = []
    for k, line in enumerate(lines):
        if k in keep:
            result.append(original_lines[k].rstrip())
            continue
        had_comment = "\x00" in line
        text = line.replace("\x00", "").rstrip()
        if had_comment and not text.strip():
            continue                                     # the line held only a comment
        result.append(text)
    tidy_lines = []
    for line in result:                                  # one blank line at most, none at the top
        if not line.strip() and (not tidy_lines or not tidy_lines[-1].strip()):
            continue
        tidy_lines.append(line)
    while tidy_lines and not tidy_lines[-1].strip():
        tidy_lines.pop()
    return "\n".join(tidy_lines) + "\n"


def lines_to_keep(src_lines: list[str]) -> set[int]:
    """One-line comments that sit right above a function definition (--keep-before-functions)."""
    keep = set()
    for k in range(len(src_lines) - 1):
        cur, nxt = src_lines[k].strip(), src_lines[k + 1]
        one_line = (cur.startswith("//") or (cur.startswith("/*") and cur.endswith("*/")))
        if one_line and FUNC_DEF.match(nxt) and not nxt.startswith(("if", "while", "for", "switch", "return")):
            keep.add(k)
    return keep


def asm(path: Path, text: str) -> str:
    gcc = shutil.which(os.environ.get("CC") or "gcc")
    if not gcc:
        sys.exit("gcc not found for --check: put it on the PATH, or set CC to its full path")
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / path.name                          # same file name: same __FILE__
        f.write_text(text, encoding="utf-8", newline="")
        # -iquote: #include "local.h" still finds the headers next to the original file
        r = subprocess.run([gcc, "-std=c11", "-O0", "-S", "-fno-ident", "-iquote", str(path.resolve().parent),
                            str(f), "-o", "-"],
                           capture_output=True, text=True, cwd=d, check=False)
        if r.returncode != 0:
            sys.exit(f"{path}: gcc failed\n{r.stderr}")
        return r.stdout


def main() -> int:
    files = [Path(a) for a in sys.argv[1:] if not a.startswith("--")]
    keep_funcs = "--keep-before-functions" in sys.argv
    check = "--check" in sys.argv
    for p in files:
        raw = p.read_bytes().decode("utf-8")
        crlf = "\r\n" in raw
        src = raw.replace("\r\n", "\n")
        src_lines = src.split("\n")
        if p.suffix == ".c":
            keep = lines_to_keep(src_lines) if keep_funcs else set()
            new = tidy(strip_c(src), src_lines, keep)
        elif p.suffix == ".m":
            new = tidy(strip_m(src), src_lines, set())
        elif p.suffix == ".py":
            new = tidy(strip_py(src), src_lines, set())
        else:
            print(f"skip {p} (not .c, .m or .py)")
            continue
        if new == src:
            print(f"unchanged {p}")
            continue
        if check and p.suffix == ".c" and asm(p, src) != asm(p, new):
            sys.exit(f"{p}: the assembly differs after stripping; file left untouched")
        if check and p.suffix == ".py" and not py_same(src, new):
            sys.exit(f"{p}: the syntax tree differs after stripping; file left untouched")
        out = new.replace("\n", "\r\n") if crlf else new
        p.write_bytes(out.encode("utf-8"))
        proof = {".c": " (gcc -S identical)", ".py": " (same syntax tree)",
                 ".m": " (no automatic proof for .m: rerun the script and compare its output)"}.get(p.suffix, "")
        print(f"stripped {p}: {len(src_lines)} -> {len(new.splitlines())} lines" + (proof if check else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
