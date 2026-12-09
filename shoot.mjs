// Real screenshots of code and terminal sessions, taken in VS Code: Microsoft's VS Code in local web mode
// (serve.sh) shown by a headless browser (Edge by default), so no window ever opens on the desktop.
//
// Start the server first (bash serve.sh --accept-server-license-terms, in the background), then:
//   node shoot.mjs --plan <plan.json> --cwd <code dir> --out <img dir> [--trans <dir>] [--only 1,3]
// Usually called through capture.sh. See README.md for the plan format.
//
// The code dir is opened as the VS Code folder; each source is shown in the editor (Dark Modern theme), and
// each exercise runs in a new integrated terminal (Git Bash), its inputs typed one by one.
// Options: --kinds code,term  --termw 1060 --termh 1250 (window size for the terminal, CSS px)  --dsf 2
//          --codelines 52 (lines per code screenshot)  --codew 1550 (widest code window, CSS px)
//          --maxlines 34  --pre "<command run first>"
//          --trimright 1 (trim the terminal image to its text, for wide Octave output)  --debug 1
// Environment: TPCAP_STATE (default <this folder>/.state), TPCAP_PORT (default 8898),
//              TPCAP_BROWSER (msedge, chrome or chromium; default msedge), TPCAP_PLAYWRIGHT.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATE = (process.env.TPCAP_STATE || `${HERE}/.state`).replace(/\\/g, '/');
const PORT = process.env.TPCAP_PORT || '8898';
const BASE = `http://127.0.0.1:${PORT}`;
const BROWSER = process.env.TPCAP_BROWSER || 'msedge';

// playwright-core: from TPCAP_PLAYWRIGHT (a folder with node_modules/playwright-core), or this folder (npm install)
function loadPlaywright() {
  const dirs = [process.env.TPCAP_PLAYWRIGHT, HERE].filter(Boolean);
  for (const d of dirs) {
    try { return createRequire(path.join(d, 'package.json'))('playwright-core'); } catch { /* try the next one */ }
  }
  throw new Error('playwright-core not found: run "npm install" in this folder (or set TPCAP_PLAYWRIGHT)');
}
const { chromium } = loadPlaywright();

const tokenFile = `${STATE}/token.txt`;
if (!fs.existsSync(tokenFile)) throw new Error(`no ${tokenFile}: start the server first (bash serve.sh --accept-server-license-terms)`);
const TOKEN = fs.readFileSync(tokenFile, 'utf8').trim();

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => {
  if (v.startsWith('--')) a.push([v.slice(2), arr[i + 1]]);
  return a;
}, []));
for (const k of ['plan', 'cwd', 'out']) {
  if (!args[k] || args[k].startsWith('--')) {
    console.error('usage: node shoot.mjs --plan <plan.json> --cwd <code dir> --out <img dir> [options]  (see README.md)');
    process.exit(2);
  }
}
const plan = JSON.parse(fs.readFileSync(args.plan, 'utf8').replace(/^\uFEFF/, ''));
let codeDir = args.cwd.replace(/\\/g, '/');
if (!(path.isAbsolute(codeDir) || /^[A-Za-z]:/.test(codeDir))) codeDir = `${process.cwd()}/${codeDir}`;
codeDir = path.resolve(codeDir).replace(/\\/g, '/');
const outDir = args.out;
const transDir = args.trans || path.join(outDir, 'transcripts');
const only = args.only ? args.only.split(',').map(Number) : null;
const kinds = (args.kinds || 'code,term').split(',');
const MAX_LINES = Number(args.maxlines || 34);  // a terminal screenshot is split after ~0.62 * MAX_LINES lines
const DSF = Number(args.dsf || 2);
const TERM_W = Number(args.termw || 1060);
const TERM_H = Number(args.termh || 1250);
const MAX_CODE_W = Number(args.codew || 1550);  // widest window for code; longer lines wrap
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(transDir, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => { if (args.debug) console.log('  .', ...a); };

// ---------- VS Code helpers ----------

async function runCommand(page, title) {
  // F1 opens the command palette with ">"; the exact title is typed, then the first match runs
  await page.keyboard.press('Escape');
  await page.keyboard.press('F1');
  const input = page.locator('.quick-input-widget .quick-input-box input');
  await input.waitFor({ state: 'visible', timeout: 15000 });
  await input.fill(`>${title}`);
  await sleep(350);
  const first = await page.evaluate(() => {
    const row = document.querySelector('.quick-input-widget .monaco-list-row.focused .label-name, .quick-input-widget .monaco-list-row .label-name');
    return row ? row.textContent.trim() : '';
  });
  if (!first.toLowerCase().includes(title.toLowerCase().split(':').pop().trim().slice(0, 12))) {
    log(`palette: "${title}" -> first match "${first}"`);
  }
  await page.keyboard.press('Enter');
  await sleep(450);
}

// VS Code asks once per folder whether to trust it (the user's own code folder): answer yes
async function acceptTrust(page) {
  const btn = page.locator('.monaco-dialog-box .monaco-button', { hasText: /Trust Folder|trust the authors/i }).first();
  if (await btn.count() && await btn.isVisible()) { await btn.click(); await sleep(1000); return true; }
  return false;
}

async function openFolder(page, dir) {
  // serve-web opens the folder given in the URL (a path of the server machine)
  const folder = '/' + dir.replace(/^([A-Za-z]):/, (_, d) => `${d.toLowerCase()}:`);
  await page.goto(`${BASE}/?tkn=${TOKEN}&folder=${encodeURIComponent(folder)}`, { waitUntil: 'domcontentloaded' });
  // the editor part may be hidden when the last session ended with a maximized terminal panel
  try {
    await page.waitForSelector('.monaco-workbench .part.editor', { state: 'attached', timeout: 20000 });
  } catch {
    // on its first start for a VS Code version, the server downloads it (~240 MB) and the page reloads meanwhile
    console.log('waiting for VS Code to start (the first start downloads the server, a few minutes)...');
    await page.waitForSelector('.monaco-workbench .part.editor', { state: 'attached', timeout: 900000 });
  }
  await page.waitForSelector('.monaco-workbench .part.statusbar', { timeout: 120000 });
  await sleep(3000);
  // a cold start (first run of a VS Code version) activates extensions for a while: wait for the end of it
  await page.waitForFunction(() => {
    const sb = document.querySelector('.part.statusbar');
    return sb && !/Activating Extensions/i.test(sb.textContent);
  }, null, { timeout: 180000 }).catch(() => log('extensions still activating after 3 min'));
  await acceptTrust(page);
  // toasts (extension tips...) are not part of the work: keep them out of the screenshots
  await page.addStyleTag({ content: '.notifications-toasts, .notification-toast-container { display: none !important; }' });
  // a banner at the top (e.g. a notice about this server version) is closed
  const bannerClose = page.locator('.part.banner .action-label.codicon-close, .part.banner [aria-label*="Close"]').first();
  if (await bannerClose.count()) { await bannerClose.click().catch(() => {}); await sleep(300); }
  // primary side bar closed: the screenshots show the editor or the terminal panel
  if (await page.evaluate(() => { const s = document.querySelector('.part.sidebar'); return !!s && s.offsetWidth > 0; })) {
    await runCommand(page, 'View: Close Primary Side Bar');
  }
  if (await page.evaluate(() => { const s = document.querySelector('.part.auxiliarybar'); return !!s && s.offsetWidth > 0; })) {
    await runCommand(page, 'View: Close Secondary Side Bar');
  }
  // start from a clean window: no terminal left from a previous run, panel hidden, no open editor
  await runCommand(page, 'Terminal: Kill All Terminals');
  await hidePanel(page);
  await runCommand(page, 'View: Close All Editors');
}

async function panelState(page) {
  return page.evaluate(() => {
    const p = document.querySelector('.part.panel');
    const e = document.querySelector('.part.editor');
    return { visible: !!p && p.offsetHeight > 0, h: p ? p.offsetHeight : 0, editorH: e ? e.offsetHeight : 0 };
  });
}

async function hidePanel(page) {
  if ((await panelState(page)).visible) await runCommand(page, 'View: Hide Panel');
}

// ---------- code screenshots ----------

// The first numbered line at the top of the editor, and its distance to the top (a wrapped line
// leaves rows without a number)
async function firstVisibleLine(page) {
  return page.evaluate(() => {
    const ed = document.querySelector('.editor-group-container.active .monaco-editor');
    if (!ed) return { n: 0, off: 0 };
    const top = ed.querySelector('.overflow-guard').getBoundingClientRect().top;
    const nums = [...ed.querySelectorAll('.margin-view-overlays .line-numbers')]
      .map((n) => ({ n: parseInt(n.textContent, 10), t: n.getBoundingClientRect().top }))
      .filter((o) => !Number.isNaN(o.n) && o.t >= top - 2)
      .sort((a, b) => a.t - b.t);
    return nums.length ? { n: nums[0].n, off: nums[0].t - top } : { n: 0, off: 0 };
  });
}

// Puts the keyboard focus in the text: a click at the top left of the text area (not on the line
// numbers, which would select a line; not on .view-lines, which moves away when the view scrolls)
async function focusEditor(page) {
  const pt = await page.evaluate(() => {
    const ed = document.querySelector('.editor-group-container.active .monaco-editor');
    const r = (ed.querySelector('.editor-scrollable') || ed.querySelector('.overflow-guard')).getBoundingClientRect();
    return { x: r.left + 12, y: r.top + 6 };
  });
  await page.mouse.click(pt.x, pt.y);
}

async function shootCode(page, rel, outBase) {
  const file = path.resolve(codeDir, rel);
  // the file must sit in the opened folder: Quick Open only finds files there
  if (path.relative(codeDir, file).startsWith('..') || path.isAbsolute(path.relative(codeDir, file))) {
    throw new Error(`${rel}: the file must be inside the code folder ${codeDir}`);
  }
  const lines = fs.readFileSync(file, 'utf8').replace(/\r/g, '').replace(/\n$/, '').split('\n');
  const longest = Math.max(...lines.map((l) => l.replace(/\t/g, '    ').length));
  await hidePanel(page);
  await page.setViewportSize({ width: MAX_CODE_W, height: 900 });
  await runCommand(page, 'View: Close All Editors');   // one tab: the file shown
  // Quick Open (Ctrl+P), like a person opening the file
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+p');
  const input = page.locator('.quick-input-widget .quick-input-box input');
  await input.waitFor({ state: 'visible', timeout: 15000 });
  const base = path.basename(rel);
  await input.fill(base);
  // wait until the file itself is the highlighted result, then open it
  await page.waitForFunction((name) => {
    const r = document.querySelector('.quick-input-widget .monaco-list-row.focused .label-name');
    return r && r.textContent.trim() === name;
  }, base, { timeout: 20000 });
  await sleep(300);
  await page.keyboard.press('Enter');
  await page.waitForFunction((name) => {
    const t = document.querySelector('.editor-group-container.active .tab.active .label-name');
    return t && t.textContent.trim() === name;
  }, base, { timeout: 20000 });
  // the text itself must be drawn before the editor is focused and measured
  await page.waitForSelector('.editor-group-container.active .monaco-editor .view-line', { timeout: 60000 });
  await sleep(900);
  await focusEditor(page);
  await page.keyboard.press('Control+Home');
  await sleep(300);
  // measured, not guessed: line height, width of the line numbers, width of one character
  const geo = await page.evaluate(() => {
    const g = document.querySelector('.editor-group-container.active');
    const ed = g.querySelector('.monaco-editor');
    const og = ed.querySelector('.overflow-guard');
    const sc = ed.querySelector('.editor-scrollable') || og;
    const line = ed.querySelector('.view-line');
    let charW = 0;
    for (const v of ed.querySelectorAll('.view-line')) {
      const s = v.firstElementChild;
      if (s && s.textContent.length > 10) { charW = s.getBoundingClientRect().width / s.textContent.length; break; }
    }
    const sb = document.querySelector('.part.statusbar');
    return { gx: g.getBoundingClientRect().left, textX: sc.getBoundingClientRect().left, edTop: og.getBoundingClientRect().top,
      lh: line ? line.getBoundingClientRect().height : 19, charW, sbH: sb ? sb.offsetHeight : 22 };
  });
  const charW = geo.charW > 4 && geo.charW < 20 ? geo.charW : 8.5;
  // the editor is as wide as the longest line, within limits; beyond MAX_CODE_W, VS Code wraps the line
  // (editor.wordWrap is on in the capture settings), so no code is ever hidden on the right
  const groupW = Math.min(MAX_CODE_W - geo.gx, Math.max(860, geo.textX - geo.gx + longest * charW + 36));
  const width = Math.round(geo.gx + groupW);
  const PER = Number(args.codelines || 52);
  const parts = Math.ceil(lines.length / PER);
  const per = Math.ceil(lines.length / parts);
  // room for the rows of wrapped lines; the screenshot is cut at the end of the part anyway
  const rows = per + Math.ceil(per * 0.6) + 2;
  await page.setViewportSize({ width, height: Math.ceil(geo.edTop + rows * geo.lh + geo.sbH + 8) });
  await sleep(700);
  const files = [];
  for (let p = 0; p < parts; p++) {
    const want = p * per + 1;
    const n = Math.min(per, lines.length - p * per);
    await focusEditor(page);
    await page.keyboard.press('Control+Home');
    for (let k = 1; k < want; k++) await page.keyboard.press('Control+ArrowDown');  // scroll one row
    await sleep(400);
    // line `want` exactly at the top (scrollBeyondLastLine is on, so the last part can get there too)
    let pos = await firstVisibleLine(page);
    for (let k = 0; k < 80 && pos.n && !(pos.n === want && pos.off < 2); k++) {
      await page.keyboard.press(pos.n < want || (pos.n === want && pos.off >= 2) ? 'Control+ArrowDown' : 'Control+ArrowUp');
      await sleep(80);
      pos = await firstVisibleLine(page);
    }
    if (pos.n !== want || pos.off >= 2) throw new Error(`${rel}: part ${p + 1} starts at line ${pos.n}, expected ${want}`);
    await page.evaluate(() => document.activeElement && document.activeElement.blur());  // no cursor drawn
    await sleep(300);
    // the part ends where line want+n starts, or with the last row of the file
    const g = await page.evaluate((next) => {
      const grp = document.querySelector('.editor-group-container.active');
      const gr = grp.getBoundingClientRect();
      const ed = grp.querySelector('.monaco-editor');
      const og = ed.querySelector('.overflow-guard').getBoundingClientRect();
      const nextNum = [...ed.querySelectorAll('.margin-view-overlays .line-numbers')]
        .find((e) => parseInt(e.textContent, 10) === next);
      const end = nextNum ? nextNum.getBoundingClientRect().top
        : Math.max(...[...ed.querySelectorAll('.view-line')].map((v) => v.getBoundingClientRect().bottom));
      return { x: gr.left, y: gr.top, w: gr.width, end, visibleEnd: og.bottom };
    }, want + n);
    if (g.end > g.visibleEnd + 1) throw new Error(`${rel}: part ${p + 1} does not fit in the editor (wrapped lines)`);
    const name = parts === 1 ? `${outBase}.png` : `${outBase}_${p + 1}.png`;
    await page.screenshot({ path: path.join(outDir, name), clip: { x: g.x, y: g.y, width: g.w, height: g.end - g.y + 2 } });
    log(`${name}: lines ${want}-${want + n - 1}, ${Math.round(g.w)}x${Math.round(g.end - g.y + 2)} px`);
    files.push(name);
  }
  return files;
}

// ---------- terminal sessions ----------

// The rows on the terminal screen (xterm DOM renderer: one div per row)
async function screenRows(page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('.part.panel .terminal-wrapper.active .xterm-rows > div')];
    return rows.map((r) => r.textContent.replace(/\u00a0/g, ' ').replace(/\s+$/, ''));
  });
}
const lastIdx = (rows) => { let i = rows.length - 1; while (i > 0 && !rows[i].trim()) i--; return i; };
const atPrompt = (rows) => /\$$/.test(rows[lastIdx(rows)] || '');

// Waits until the screen changed since `before`, then stayed still for `quiet` ms; returns the rows.
async function settle(page, before, { quiet = 500, timeout = 20000, prompt = false } = {}) {
  const t0 = Date.now();
  let last = null; let since = Date.now(); let changed = false;
  while (Date.now() - t0 < timeout) {
    const rows = await screenRows(page);
    const s = rows.join('\n');
    if (s !== before) changed = true;
    if (s !== last) { last = s; since = Date.now(); }
    if (changed && Date.now() - since >= quiet && (!prompt || atPrompt(rows))) return rows;
    await sleep(80);
  }
  if (prompt) throw new Error(`prompt timeout; screen ends with: ${JSON.stringify((last || '').slice(-200))}`);
  return screenRows(page);
}

// Waits until the program wrote something below its command line. A slow start (an antivirus scan of a
// freshly compiled .exe) would otherwise get the first input typed too early, and Windows drops it.
async function waitForOutput(page, cmd, timeout = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const rows = await screenRows(page);
    if (!rows[lastIdx(rows)].endsWith(cmd.trim())) return;
    await sleep(80);
  }
}

async function typeLine(page, text) {
  if (text.length) await page.keyboard.type(text, { delay: 6 });
  await page.keyboard.press('Enter');
}

async function command(page, text, opts = {}) {
  const before = (await screenRows(page)).join('\n');
  await typeLine(page, text);
  return settle(page, before, { prompt: true, quiet: 300, timeout: opts.timeout || 90000 });
}

async function shootTerm(page, name) {
  await sleep(300);
  const rows = await screenRows(page);
  const last = lastIdx(rows);
  const box = await page.evaluate((li) => {
    const p = document.querySelector('.part.panel').getBoundingClientRect();
    const rowEls = [...document.querySelectorAll('.part.panel .terminal-wrapper.active .xterm-rows > div')];
    const r = rowEls[li] ? rowEls[li].getBoundingClientRect() : p;
    // rightmost text, for wide (Octave) terminals
    let right = 0;
    for (const el of rowEls) for (const sp of el.querySelectorAll('span')) {
      if (sp.textContent.trim()) right = Math.max(right, sp.getBoundingClientRect().right);
    }
    return { x: p.left, y: p.top, w: p.width, h: p.height, bottom: r.bottom, right };
  }, last);
  const height = Math.min(box.h, box.bottom - box.y + 14);
  let width = box.w;
  if (args.trimright && box.right > 0) width = Math.min(box.w, Math.max(640, box.right - box.x + 40));
  log('term box', JSON.stringify(box), 'rows', rows.length, 'last', last);
  await page.screenshot({ path: path.join(outDir, name), clip: { x: box.x, y: box.y, width, height } });
  fs.writeFileSync(path.join(transDir, name.replace(/\.png$/, '.txt')), rows.slice(0, last + 1).join('\n') + '\n');
}

async function newTerminal(page) {
  await page.setViewportSize({ width: TERM_W, height: TERM_H });
  await runCommand(page, 'Terminal: Create New Terminal');
  for (let k = 0; k < 10 && !(await acceptTrust(page)); k++) {
    if (await page.locator('.part.panel .terminal-wrapper.active .xterm-rows > div').count()) break;
    await sleep(300);
  }
  await page.waitForSelector('.part.panel .terminal-wrapper.active .xterm-rows', { timeout: 60000 });
  // maximized panel: the terminal uses the whole window height
  for (let k = 0; k < 2; k++) {
    const s = await panelState(page);
    if (s.visible && s.editorH > 40) await runCommand(page, 'View: Toggle Maximized Panel');
  }
  await settle(page, '', { prompt: true, quiet: 600, timeout: 60000 });
  // on a slow start VS Code may open a terminal of its own while ours is being created: keep only one
  for (let k = 0; k < 3; k++) {
    await sleep(1500);
    const n = await page.evaluate(() => document.querySelectorAll('.part.panel .tabs-list .monaco-list-row').length);
    if (n <= 1) break;
    log(`${n} terminals open: closing the extra one`);
    await runCommand(page, 'Terminal: Kill the Active Terminal Instance');
    await page.waitForSelector('.part.panel .terminal-wrapper.active .xterm-rows', { timeout: 60000 });
    await settle(page, '', { prompt: true, quiet: 600, timeout: 60000 });
  }
  await page.locator('.part.panel .terminal-wrapper.active .xterm-screen').click();
}

// `clear` until the screen holds the prompt only (the first keys typed in a new terminal can be lost)
async function clearScreen(page) {
  for (let k = 0; k < 4; k++) {
    await command(page, 'clear');
    await sleep(300);
    const rows = await screenRows(page);
    if (lastIdx(rows) === 0 && atPrompt(rows)) return;
  }
  throw new Error('the terminal could not be cleared');
}

async function runSession(page, ex, outBase) {
  // one terminal only: VS Code may restore a terminal left by an interrupted run, after the start-up cleanup
  await runCommand(page, 'Terminal: Kill All Terminals');
  await sleep(500);
  await newTerminal(page);
  await sleep(800);
  await clearScreen(page);
  if (args.pre) {
    // the setup command must really have run (it keeps Octave and matplotlib windows off the desktop)
    let ok = false;
    for (let k = 0; k < 3 && !ok; k++) {
      const rows = await command(page, `${args.pre} && echo TPCAP_PRE_OK`);
      ok = rows.some((r) => r.trim() === 'TPCAP_PRE_OK');
    }
    if (!ok) throw new Error('setup command (--pre) failed');
    await clearScreen(page);
  }
  const shots = [];
  let part = 1;
  let linesSince = 0;
  const steps = ex.steps || ex.etapes || [];
  for (let i = 0; i < steps.length; i++) {
    const st = steps[i];
    // a long session is split into several screenshots, with `clear` in between;
    // never right before `echo $?`, because `clear` would reset the exit status it shows
    if (linesSince > MAX_LINES * 0.62 && i > 0 && !/^echo \$\?/.test(st.cmd.trim())) {
      const nm = `${outBase}_${part}.png`;
      await shootTerm(page, nm); shots.push(nm); part++;
      await clearScreen(page);
      linesSince = 0;
    }
    let before = (await screenRows(page)).join('\n');
    await typeLine(page, st.cmd);
    const inputs = st.inputs || st.saisies || [];
    const bisect = st.bisect || st.dichotomie;
    if (bisect || inputs.length) await waitForOutput(page, st.cmd);
    if (bisect) {
      // guessing game: each "higher" / "lower" answer of the program narrows a binary search
      let [lo, hi] = bisect;
      const higher = new RegExp(st.higher || 'higher|bigger|greater|plus grand', 'i');
      const lower = new RegExp(st.lower || 'lower|smaller|less|plus petit', 'i');
      for (let k = 0; k < 12; k++) {
        const rows = await settle(page, before, { quiet: 500 });
        if (atPrompt(rows)) break;
        const tail = rows.slice(Math.max(0, lastIdx(rows) - 2), lastIdx(rows) + 1).join('\n');
        if (k > 0) {
          const lastGuess = Math.floor((lo + hi) / 2);
          if (higher.test(tail)) lo = lastGuess + 1;
          else if (lower.test(tail)) hi = lastGuess - 1;
          else break;
        }
        const g = Math.floor((lo + hi) / 2);
        before = rows.join('\n');
        await typeLine(page, String(g));
      }
    } else {
      for (const inp of inputs) {
        const rows = await settle(page, before, { quiet: Number(st.wait || st.attente || 500) });
        before = rows.join('\n');
        await typeLine(page, inp);
      }
    }
    const rows = await settle(page, before, { prompt: true, quiet: 300, timeout: Number(st.timeout || 90000) });
    await sleep(500);
    linesSince = lastIdx(rows) + 1;
    if (linesSince >= rows.length - 1) console.warn(`  ! ex${ex.num}: screen full (${linesSince} lines), output may have scrolled`);
  }
  const nm = part === 1 ? `${outBase}.png` : `${outBase}_${part}.png`;
  await shootTerm(page, nm); shots.push(nm);
  await runCommand(page, 'Terminal: Kill the Active Terminal Instance');
  await sleep(600);
  return shots;
}

// ---------- main ----------

// English UI (a browser in another language gets a half-translated web UI); "chromium" = Playwright's own build
const browser = await chromium.launchPersistentContext(`${STATE}/browser-profile`, {
  channel: BROWSER === 'chromium' ? undefined : BROWSER, headless: true,
  viewport: { width: TERM_W, height: 900 }, deviceScaleFactor: DSF,
  locale: 'en-US', args: ['--disable-3d-apis', '--disable-webgl', '--lang=en-US'],
});
const page = browser.pages()[0] || await browser.newPage();
const manifest = [];
try {
  await openFolder(page, codeDir);
  for (const ex of plan.exercises || plan.exercices) {
    if (only && !only.includes(Number(ex.num))) continue;
    const file = ex.file || ex.fichier;
    const entry = { num: ex.num, file, code: [], term: [] };
    const t0 = Date.now();
    if (kinds.includes('code') && file) entry.code = await shootCode(page, file, `code_ex${ex.num}`);
    if (kinds.includes('term')) entry.term = await runSession(page, ex, `term_ex${ex.num}`);
    console.log(`ex${ex.num}: ${[...entry.code, ...entry.term].join(', ')} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    manifest.push(entry);
  }
} finally {
  if (args.debug) await page.screenshot({ path: path.join(outDir, '_last_state.png') }).catch(() => {});
  await browser.close();
  // captures.json lists the images of each exercise; a partial run (--only) keeps the other entries
  const mf = path.join(outDir, 'captures.json');
  const old = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')) : [];
  // with --kinds code (or term) only, the other list of an exercise is kept from the previous run
  for (const n of manifest) {
    const o = old.find((e) => e.num === n.num);
    if (o) for (const k of ['code', 'term']) if (!kinds.includes(k)) n[k] = o[k] || [];
  }
  const merged = [...old.filter((o) => !manifest.some((n) => n.num === o.num)), ...manifest].sort((a, b) => a.num - b.num);
  // Windows may hold the file for a moment (an antivirus scan): retry before giving up
  for (let k = 0; ; k++) {
    try { fs.writeFileSync(mf, JSON.stringify(merged, null, 2)); break; } catch (e) {
      if (k >= 9) throw e;
      await sleep(500);
    }
  }
}
