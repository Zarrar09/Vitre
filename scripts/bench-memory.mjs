// Memory benchmark: stock Firefox ESR against Vitre, same pages, same profile shape.
//
//   npm run bench:memory -- --firefox <Firefox ESR install folder> [--wait 60] [--samples 5]
//       [--pages live|local] [--tabs 12] [--breakdown [--speed]] [--port 2851] [--cold]
//       [--variant <label>:<pref>=<value>,...]
//
// For each run it starts Firefox with a fresh profile and a fixed list of pages, waits for
// them to settle, then samples the memory of the whole process tree several times and keeps
// the median. The Vitre run uses the dev loader and Vitre's prefs. A markdown report and the
// raw numbers as JSON are written to bench-results/.
//
// --pages live (the default) opens 12 real websites. They change from day to day and show
// different ads to each run, so two runs can differ by more than a pref saves. --pages local
// serves a fixed set of generated pages from loopback addresses instead. Firefox treats each
// address as its own site, so site isolation splits them into processes as it would real
// sites, with shared and unique third party frames, and every run loads the same bytes.
//
// --tabs opens only the first so many of them. A browser with a few tabs is what most people have,
// and there the browser itself weighs more than the pages do.
//
// --breakdown starts Firefox with Marionette and, after the samples, asks the browser which
// process is which (web content per site, GPU, extensions and so on), how many tabs are
// still loaded, and whether every pref of the run is in effect. Marionette makes
// navigator.webdriver true, which some live sites treat as a bot, so totals from a run with
// --breakdown are only compared with other runs with --breakdown.
//
// --speed, with --breakdown, also times opening a tab on a site that has no process yet, a
// new empty tab, and switching back to the second page, after the memory is read. The new
// sites are served locally, so the timings do not depend on the network.
//
// Before the runs, Firefox downloads its tracking protection and Safe Browsing lists once in
// a scratch profile, and every run's new profile starts with a copy, as a profile in daily use
// has them. --cold skips that.
//
// --variant adds a run: Vitre with extra prefs on top of its own, for measuring one lever at
// a time. It can be given more than once. Values true, false and whole numbers are written as
// such; anything else is a string, and so is a value in double quotes. Vitre's own settings
// are stored as JSON in string prefs, so they need the quotes.
// Examples: --variant strict:browser.contentblocking.category=strict
//           --variant nounload:vitre.memory.unload="false"
//
// What is measured is memory each process does not share with others, so shared libraries
// are not counted once per process: the private working set on Windows (what Task Manager
// shows), proportional set size on Linux. macOS has no cheap equivalent, so it uses RSS.
//
// Each run checks itself: the tree must hold more than the launcher and the browser
// process, Vitre must have started in the Vitre runs and not in the stock run, and no
// process of the run may be left once it is closed. Processes are closed by id, never by
// name, so another Firefox using the same install folder is left alone.
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cpus, totalmem, version, release } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import { ROOT, ENGINE } from './engine-lib.mjs';
import { firefoxBinary, installLoader, installUi, vitreUserPrefs, QUIET_PREFS, launchArgs, startBrowser } from './dev-profile.mjs';
import { Marionette, portInUse } from './marionette.mjs';

export const LIVE_PAGES = [
  'https://en.wikipedia.org/wiki/Glass',
  'https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter',
  'https://github.com/mozilla/gecko-dev',
  'https://news.ycombinator.com/',
  'https://www.bbc.com/news',
  'https://www.youtube.com/',
  'https://www.reddit.com/r/firefox/',
  'https://stackoverflow.com/questions',
  'https://www.theverge.com/',
  'https://docs.python.org/3/',
  'https://www.nytimes.com/',
  'https://maps.google.com/',
];

const SAMPLE_GAP_MS = 5000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const METRIC = { win32: 'private working set', linux: 'proportional set size' }[process.platform] ?? 'resident set size';
const MB = 1048576;

// Prefs read in every run with --breakdown besides the run's own, because they decide how
// many processes Firefox starts. Their stock values go into the report for comparison.
export const WATCHED_PREFS = [
  'fission.autostart',
  'fission.webContentIsolationStrategy',
  'dom.ipc.processCount',
  'dom.ipc.processCount.webIsolated',
  'dom.ipc.processPrelaunch.enabled',
  'dom.ipc.processPrelaunch.fission.number',
  'dom.ipc.processReuse.unusedGraceMs',
  'dom.ipc.keepProcessesAlive.privilegedabout',
  'dom.ipc.keepProcessesAlive.web',
  'browser.tabs.remote.subframesPreferUsed',
  'browser.newtab.preload',
  'browser.contentblocking.category',
  'privacy.trackingprotection.enabled',
];

// Now as a Windows file time (100 ns units since 1601), the unit of process start times there.
const fileTimeNow = () => (BigInt(Date.now()) + 11644473600000n) * 10000n;

// [{ pid, ppid, bytes, start, name }] for every process on the machine. On Windows start is
// when the process started, as a file time; elsewhere it is null.
function processes() {
  if (process.platform === 'win32') {
    const out = execFileSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { "$($_.IDProcess),$($_.CreatingProcessID),$($_.WorkingSetPrivate),$($_.ElapsedTime),$($_.Name)" }'], { encoding: 'utf8' });
    return out.trim().split(/\r?\n/).map(l => l.trim().split(',')).filter(f => Number(f[0]) > 0)
      .map(([pid, ppid, bytes, start, ...name]) => ({
        pid: Number(pid), ppid: Number(ppid), bytes: Number(bytes), start: /^\d+$/.test(start) ? BigInt(start) : null,
        // Instances of the same program are named firefox, firefox#1 and so on.
        name: name.join(',').replace(/#\d+$/, ''),
      }));
  }
  const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm='], { encoding: 'utf8' });
  return out.trim().split('\n').map(l => l.trim().split(/\s+/)).map(([pid, ppid, rss, ...name]) => ({
    pid: Number(pid), ppid: Number(ppid), bytes: linuxPss(Number(pid)) ?? Number(rss) * 1024, start: null, name: name.join(' '),
  }));
}

// Proportional set size in bytes, or null where it cannot be read.
function linuxPss(pid) {
  if (process.platform !== 'linux') return null;
  try {
    const m = /^Pss:\s+(\d+) kB/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'));
    return m ? Number(m[1]) * 1024 : null;
  } catch {
    return null;
  }
}

// Windows keeps the id of the process that created each process after that process exits,
// and ids are reused, so a parent id alone can point at an unrelated process. A child must
// also have started after its parent and, if the parent was closed (end), before that.
// Without start times (Linux, macOS) the parent id is trusted: there an orphan is adopted
// by another process and its parent id changes.
function childOf(p, parent) {
  if (p.ppid !== parent.pid || p.pid === parent.pid) return false;
  if (p.start == null || parent.start == null) return true;
  return p.start >= parent.start && (parent.end == null || p.start <= parent.end);
}

// Every process in `all` that descends from one of `roots`. A root may have exited already.
export function descendants(all, roots) {
  const out = [];
  const seen = new Set(roots.map(p => p.pid));
  const stack = [...roots];
  while (stack.length) {
    const parent = stack.pop();
    for (const p of all) {
      if (seen.has(p.pid) || !childOf(p, parent)) continue;
      seen.add(p.pid);
      out.push(p);
      stack.push(p);
    }
  }
  return out;
}

// The running process `pid` and every process it started.
export function processTree(all, pid) {
  const root = all.find(p => p.pid === pid);
  return root ? [root, ...descendants(all, [root])] : [];
}

// The same process: same id and, where known, the same start time.
const same = (a, b) => a.pid === b.pid && (a.start == null || b.start == null || a.start === b.start);

// Vitre's settings write their schema version to the profile prefs when Vitre starts, and
// Firefox saves changed prefs to prefs.js within a second, so the pref shows that Vitre ran
// in a profile even after Firefox was closed by force.
export function vitreRan(prefsJs) {
  return /^user_pref\("vitre\.schemaVersion",/m.test(prefsJs);
}

export function median(xs) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }

// [{ name, value }] for every pref("name", value) or user_pref("name", value) line of a prefs file,
// locked ones too.
export function parsePrefs(text) {
  const out = [];
  for (const m of text.matchAll(/^\s*(?:user_)?pref\(\s*("(?:[^"\\]|\\.)*")\s*,\s*(.+?)\s*(?:,\s*locked\s*)?\)\s*;/gm)) {
    out.push({ name: JSON.parse(m[1]), value: JSON.parse(m[2]) });
  }
  return out;
}

// One user.js line. JSON quoting is what the prefs parser expects for strings.
export const prefLine = ({ name, value }) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});`;

// "<label>:<pref>=<value>,<pref>=<value>" as { label, prefs }.
export function parseVariant(spec) {
  const m = /^([a-z0-9][a-z0-9-]*):(.+)$/.exec(spec);
  if (!m) throw new Error(`--variant ${spec}: expected <label>:<pref>=<value>[,<pref>=<value>...] with a lower case label`);
  const prefs = m[2].split(',').map(pair => {
    const eq = pair.indexOf('=');
    const name = pair.slice(0, eq).trim();
    const raw = pair.slice(eq + 1).trim();
    if (eq < 1 || !name) throw new Error(`--variant ${spec}: "${pair}" is not <pref>=<value>`);
    // A value in double quotes is always a string, for prefs such as vitre.memory.unload
    // that hold JSON text.
    const value = /^".*"$/.test(raw) ? raw.slice(1, -1) : raw === 'true' ? true : raw === 'false' ? false : /^-?\d+$/.test(raw) ? Number(raw) : raw;
    return { name, value };
  });
  if (['stock', 'vitre'].includes(m[1])) throw new Error(`--variant ${spec}: the label ${m[1]} is taken by a built in run`);
  return { label: m[1], prefs };
}

// Command line options. Throws with a usable message on bad input.
export function benchOptions(argv, env = {}) {
  let v;
  try {
    v = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
      firefox: { type: 'string' },
      wait: { type: 'string', default: '60' },
      samples: { type: 'string', default: '5' },
      pages: { type: 'string', default: 'live' },
      tabs: { type: 'string', default: String(LIVE_PAGES.length) },
      breakdown: { type: 'boolean', default: false },
      speed: { type: 'boolean', default: false },
      port: { type: 'string', default: '2851' },
      variant: { type: 'string', multiple: true, default: [] },
      cold: { type: 'boolean', default: false },
    } }).values;
  } catch (e) {
    throw new Error(e.message);
  }
  const firefox = v.firefox ?? env.VITRE_FIREFOX;
  if (!firefox) throw new Error('Pass --firefox <Firefox ESR install folder> or set VITRE_FIREFOX.');
  const waitS = Number(v.wait);
  const samples = Number(v.samples);
  if (!(waitS >= 0) || !(samples >= 1) || !Number.isInteger(samples)) throw new Error('--wait must be 0 or more seconds and --samples a whole number of at least 1.');
  if (!['live', 'local'].includes(v.pages)) throw new Error(`--pages must be live or local, not ${v.pages}`);
  const tabs = Number(v.tabs);
  if (!Number.isInteger(tabs) || tabs < 2 || tabs > LIVE_PAGES.length) throw new Error(`--tabs must be a number from 2 to ${LIVE_PAGES.length}, not ${v.tabs}`);
  const port = Number(v.port);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`--port must be a number from 1024 to 65535, not ${v.port}`);
  const variants = v.variant.map(parseVariant);
  const labels = variants.map(x => x.label);
  const twice = labels.find((l, i) => labels.indexOf(l) !== i);
  if (twice) throw new Error(`--variant ${twice} is given twice`);
  if (v.speed && !v.breakdown) throw new Error('--speed needs --breakdown: the timings are taken over Marionette.');
  return { firefox, waitS, samples, pages: v.pages, tabs, breakdown: v.breakdown, speed: v.speed, port, variants, cold: v.cold };
}

// Local page set ---------------------------------------------------------------------------
// 12 pages on 10 sites: pages 11 and 12 are second pages on the first two sites, as when
// several tabs of one site are open. Every page embeds two of four shared third parties (like
// ads or video embeds that many sites use) and one third party of its own.
export function localLayout() {
  const pages = [];
  for (let i = 0; i < 12; i++) {
    pages.push({
      host: `127.0.0.${11 + (i % 10)}`,
      path: `/page/${i + 1}`,
      frames: [`127.0.0.${31 + (i % 4)}`, `127.0.0.${31 + ((i + 1) % 4)}`, `127.0.0.${41 + i}`],
    });
  }
  return pages;
}

export const localHosts = layout => [...new Set(layout.flatMap(p => [p.host, ...p.frames]))];

// Sites no page uses, for timing a new tab on a site that has no process yet (--speed).
export const FRESH_HOSTS = ['127.0.0.61', '127.0.0.62', '127.0.0.63'];

// A generated page that is the same in every run: text, a drawn canvas, data kept alive in
// script as a web app would, and cross site frames.
export function localPage({ title, paragraphs, objects, canvas: [w, h], frames = [] }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:24px}iframe{border:1px solid #888;margin:4px}p{margin:0 0 6px}</style>
</head><body><h1>${title}</h1>
<canvas width="${w}" height="${h}"></canvas>
${frames.map(src => `<iframe src="${src}" width="480" height="270"></iframe>`).join('\n')}
<main></main>
<script>
const words = 'glass window light frame pane clear frost tint edge sheet'.split(' ');
const main = document.querySelector('main');
for (let i = 0; i < ${paragraphs}; i++) {
  const p = document.createElement('p');
  p.textContent = Array.from({ length: 24 }, (_, j) => words[(i * 7 + j * 3) % words.length]).join(' ');
  main.append(p);
}
window.keep = Array.from({ length: ${objects} }, (_, i) => ({ id: i, name: 'item ' + i, tags: [i % 7, i % 11] }));
const c = document.querySelector('canvas').getContext('2d');
for (let i = 0; i < 400; i++) {
  c.fillStyle = 'hsl(' + (i * 37 % 360) + ' 70% 60%)';
  c.fillRect((i * 53) % ${w}, (i * 29) % ${h}, 60, 40);
}
</script></body></html>
`;
}

// Serves the local page set, one small server per loopback address. Resolves to the page
// URLs, the fresh site URLs and a close function.
async function serveLocal() {
  const layout = localLayout();
  const ports = new Map();
  const servers = [];
  const url = (host, path) => `http://${host}:${ports.get(host)}${path}`;
  const handler = (req, res) => {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    let m = /^\/page\/(\d+)$/.exec(req.url);
    const page = m && layout[Number(m[1]) - 1];
    let body = null;
    if (page && page.host === host) {
      body = localPage({ title: `Bench page ${m[1]}`, paragraphs: 3000, objects: 150000, canvas: [1200, 800],
        frames: page.frames.map((f, j) => url(f, `/frame/${m[1]}-${j}`)) });
    } else if ((m = /^\/frame\/(\d+-\d+)$/.exec(req.url))) {
      body = localPage({ title: `Bench frame ${m[1]}`, paragraphs: 300, objects: 20000, canvas: [400, 200] });
    } else if (req.url === '/fresh' && FRESH_HOSTS.includes(host)) {
      body = localPage({ title: `Bench fresh site ${host}`, paragraphs: 3000, objects: 150000, canvas: [1200, 800] });
    }
    if (!body) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(body);
  };
  try {
    for (const host of [...localHosts(layout), ...FRESH_HOSTS]) {
      const server = http.createServer(handler);
      servers.push(server);
      await new Promise((res, rej) => { server.once('error', rej); server.listen(0, host, res); });
      ports.set(host, server.address().port);
    }
  } catch (e) {
    for (const s of servers) s.close();
    throw new Error(`Could not serve the local pages on loopback addresses (${e.message}).`);
  }
  return {
    pages: layout.map(p => url(p.host, p.path)),
    fresh: FRESH_HOSTS.map(h => url(h, '/fresh')),
    close: () => { for (const s of servers) { s.closeAllConnections(); s.close(); } },
  };
}

// Breakdown ---------------------------------------------------------------------------------
// Runs in the browser's chrome context. arguments[0] is the list of prefs to read.
const INSPECT = `
const names = arguments[0];
const info = await ChromeUtils.requestProcInfo();
const read = name => {
  const p = Services.prefs;
  const type = p.getPrefType(name);
  const value = type === p.PREF_BOOL ? p.getBoolPref(name) : type === p.PREF_INT ? p.getIntPref(name)
    : type === p.PREF_STRING ? p.getStringPref(name) : null;
  return { name, value, user: p.prefHasUserValue(name), locked: p.prefIsLocked(name) };
};
// Origins whose content the page asked for and Firefox blocked, from the tab's content
// blocking log. The log maps origins to [state, blocked, count] entries.
const blocked = async browser => {
  try {
    const log = JSON.parse(await browser.getContentBlockingLog());
    return Object.values(log).filter(entries => entries.some(e => e[1])).length;
  } catch {
    return null;
  }
};
const tabs = [];
for (const win of Services.wm.getEnumerator('navigator:browser')) {
  for (const tab of win.gBrowser.tabs) {
    const loaded = !tab.hasAttribute('pending');
    tabs.push({
      url: tab.linkedBrowser?.currentURI?.spec ?? '', loaded, remoteType: tab.linkedBrowser?.remoteType ?? null,
      blocked: loaded ? await blocked(tab.linkedBrowser) : null,
    });
  }
}
return {
  parent: info.pid,
  children: info.children.map(c => ({ pid: c.pid, type: c.type, origin: c.origin || '', actors: (c.utilityActors || []).map(a => a.actorName) })),
  tabs,
  prefs: names.map(read),
};`;

// Runs in the chrome context after INSPECT and times what the process prefs can slow down:
// a new tab on a site that has no process yet (each after a pause, as a person would open
// them, so a prelaunched spare process has time to start), a new empty tab, and switching
// back to the second page of the run, which an unload policy may have unloaded.
// arguments[0] is the list of fresh site URLs.
// A step that does not finish within 20 seconds is reported as null rather than failing the run.
// Painting is not waited for: a window behind other windows may not paint at all.
const SPEED = `
const urls = arguments[0];
const win = Services.wm.getMostRecentWindow('navigator:browser');
const g = win.gBrowser;
const sleep = ms => new Promise(r => win.setTimeout(r, ms));
const done = (b, url) => b.currentURI?.spec === url && !b.webProgress?.isLoadingDocument;
const time = async (start, finished) => {
  const t0 = win.performance.now();
  start();
  while (!finished()) {
    if (win.performance.now() - t0 > 20000) return null;
    await sleep(4);
  }
  return Math.round(win.performance.now() - t0);
};
const newSite = [];
for (const url of urls) {
  await sleep(3000);
  let tab;
  newSite.push(await time(() => { tab = g.addTrustedTab(url, { inBackground: false }); g.selectedTab = tab; }, () => done(tab.linkedBrowser, url)));
}
await sleep(3000);
const newTab = await time(() => win.BrowserCommands.openTab(), () => done(g.selectedBrowser, 'about:newtab'));
await sleep(3000);
const back = g.tabs[1];
const unloaded = back.hasAttribute('pending');
const url = back.linkedBrowser.currentURI.spec;
const ms = await time(() => { g.selectedTab = back; }, () => done(back.linkedBrowser, url) && !back.hasAttribute('pending'));
return { newSite, newTab, switchBack: { unloaded, ms } };`;

// What a process of the run is: browser, a content process type, a utility process with its
// actors, the launcher, or a program Firefox started that it does not list (other).
export function processKind(p, info, rootPid) {
  if (p.pid === info.parent) return 'browser';
  const c = info.children.find(x => x.pid === p.pid);
  if (c) return c.type === 'utility' && c.actors?.length ? `utility (${c.actors.join(', ')})` : c.type;
  if (p.pid === rootPid) return 'launcher';
  return p.name ? `other (${p.name})` : 'other';
}

// { kind: { count, bytes } } for a process tree, largest first.
export function groupByKind(tree, info, rootPid) {
  const groups = {};
  for (const p of tree) {
    const kind = processKind(p, info, rootPid);
    groups[kind] ??= { count: 0, bytes: 0 };
    groups[kind].count++;
    groups[kind].bytes += p.bytes;
  }
  return Object.fromEntries(Object.entries(groups).sort((a, b) => b[1].bytes - a[1].bytes));
}

// Prefs whose value in the browser is not the one the run asked for.
export function notInEffect(expected, actual) {
  const got = new Map(actual.map(p => [p.name, p]));
  return expected.filter(p => got.get(p.name)?.value !== p.value)
    .map(p => ({ name: p.name, want: p.value, got: got.get(p.name)?.value ?? null, locked: !!got.get(p.name)?.locked }));
}

// fresh: URLs for the speed probe, or null to skip it. The probe opens tabs, so it runs after
// the process tree has been read.
// `tree` is the process tree of the last memory sample. It is split by type as it was then,
// because a Marionette session and its scripts make the browser process grow by up to a
// few hundred MB for a while.
async function inspect(port, child, expected, fresh, tree) {
  const client = await Marionette.connectRetry(port, { timeout: 30000, alive: () => child.exitCode === null });
  try {
    await client.newSession({ 'moz:accessibilityChecks': false });
    // Scripts time out after 30 seconds by default, which the speed probe can take.
    await client.send('WebDriver:SetTimeouts', { script: 180000 });
    await client.setContext('chrome');
    const names = [...new Set([...expected.map(p => p.name), ...WATCHED_PREFS])];
    const info = await client.run(INSPECT, { args: [names], timeout: 30000 });
    const speed = fresh ? await client.run(SPEED, { args: [fresh], timeout: 120000 }) : null;
    return {
      groups: groupByKind(tree, info, child.pid),
      sites: info.children.filter(c => c.type === 'webIsolated').map(c => c.origin).sort(),
      tabs: info.tabs,
      prefs: info.prefs,
      notInEffect: notInEffect(expected, info.prefs),
      speed,
    };
  } finally {
    await client.close();
  }
}

// Runs ----------------------------------------------------------------------------------------

// Closes every process of a run by id and returns the ones still running afterwards.
// `known` maps ids to every process seen in the run, so a process whose parent was
// closed first is still found.
async function stop(child, known) {
  if (child.exitCode === null && child.signalCode === null) {
    for (const p of processTree(processes(), child.pid)) known.set(p.pid, p);
  }
  const closed = [];
  for (let round = 0; ; round++) {
    const all = processes();
    const live = all.filter(p => known.has(p.pid) && same(known.get(p.pid), p));
    const left = [...new Map([...live, ...descendants(all, [...live, ...closed])].map(p => [p.pid, p])).values()];
    if (!left.length || round === 4) return left;
    for (const p of left) {
      try { process.kill(p.pid, 'SIGKILL'); } catch { /* already gone */ }
    }
    // A closed process may still start a child for a moment; allow a second for that.
    const end = process.platform === 'win32' ? fileTimeNow() + 10_000_000n : null;
    for (const p of left) {
      const rec = { ...p, end };
      known.set(p.pid, rec);
      closed.push(rec);
    }
    await sleep(2000);
  }
}

// Firefox writes this pref once it has downloaded Mozilla's tracking protection lists.
const LISTS_PREF = 'browser.safebrowsing.provider.mozilla.nextupdatetime';
export const listsReady = prefsJs => prefsJs.includes(`user_pref("${LISTS_PREF}",`);

// Asks Firefox to close its windows and quit, as a person would, then closes by force
// whatever is left. Throws if a process of the run survives.
async function quit(child, known, label) {
  for (const p of processTree(processes(), child.pid)) known.set(p.pid, p);
  // On Windows the spawned process is the launcher; the browser is its child.
  const browser = [...known.values()].find(p => p.ppid === child.pid && /^firefox/i.test(p.name ?? '')) ?? { pid: child.pid };
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(browser.pid)], { stdio: 'ignore' });
    else process.kill(browser.pid, 'SIGTERM');
  } catch { /* already gone */ }
  for (let i = 0; i < 60 && child.exitCode === null; i++) await sleep(500);
  const left = await stop(child, known);
  if (left.length) throw new Error(`${label}: processes ${left.map(p => p.pid).join(', ')} were still running after closing Firefox.`);
}

// Deletes a profile of the run. A Firefox that quit normally may leave a helper behind for
// some seconds (the ping sender reads saved-telemetry-pings), so a locked file is waited
// for, and a profile that still cannot be deleted is reported rather than failing the run.
async function removeProfile(dir) {
  for (let attempt = 1; ; attempt++) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      return;
    } catch (e) {
      if (attempt === 6) { console.error(`  could not delete ${dir}: ${e.code ?? e.message}`); return; }
      await sleep(5000);
    }
  }
}

// The prefs that record when Firefox last fetched each provider's lists and when it will
// fetch them next, as user.js lines.
export function listPrefs(prefsJs) {
  return prefsJs.split(/\r?\n/).filter(l => /^user_pref\("browser\.safebrowsing\.provider\.[^"]+\.(last|next)updatetime",/.test(l));
}

// Downloads the tracking protection and Safe Browsing lists once, in a scratch profile, so
// that every run can start with the same lists. A new profile fetches them some seconds
// after it starts, so without this the pages of a run load with or without tracking
// protection depending on timing, and a run with strict blocking may block nothing. A
// profile in daily use always has them. Resolves to the scratch profile, or null.
// The scratch profile gets Vitre's prefs, which turn off the studies, telemetry and other
// first start work of a new profile: with stock prefs the lists sometimes took minutes to
// arrive. Only the lists and their update times are carried into the runs.
async function fetchLists(exe) {
  const dir = join(ROOT, 'bench-results', 'profile-lists');
  const prefsFile = join(dir, 'prefs.js');
  await removeProfile(dir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'user.js'), [QUIET_PREFS, vitreUserPrefs(), prefLine({ name: 'browser.sessionstore.resume_from_crash', value: false })].join('\n') + '\n');
  for (let attempt = 1; attempt <= 2; attempt++) {
    console.log(`lists: ${attempt === 1 ? 'downloading' : 'trying again to download'} the tracking protection and Safe Browsing lists`);
    const start = Date.now();
    const child = startBrowser(exe, launchArgs(dir, ['about:blank']), { stdio: 'ignore' });
    const known = new Map();
    let ready = false;
    while (!ready && Date.now() - start < 150_000 && child.exitCode === null) {
      await sleep(2000);
      for (const p of processTree(processes(), child.pid)) known.set(p.pid, p);
      ready = existsSync(prefsFile) && listsReady(readFileSync(prefsFile, 'utf8'));
    }
    // Safe Browsing's lists are fetched along with these; give them a moment to be written.
    if (ready) await sleep(10_000);
    await quit(child, known, 'lists');
    if (ready) {
      console.log(`  done in ${((Date.now() - start) / 1000).toFixed(0)}s`);
      return dir;
    }
  }
  console.log('  the lists did not arrive, every run starts without them');
  await removeProfile(dir);
  return null;
}

// Gives a new profile the downloaded lists, and the update times that tell Firefox not to
// fetch them again during the run.
function copyLists(from, profile) {
  cpSync(join(from, 'safebrowsing'), join(profile, 'safebrowsing'), { recursive: true });
  return listPrefs(readFileSync(join(from, 'prefs.js'), 'utf8'));
}

// The prefs a run asks for on top of the quiet base: Vitre's own and the variant's.
function runPrefs({ vitre, prefs = [] }) {
  const own = vitre ? parsePrefs(readFileSync(join(ENGINE, 'prefs', 'vitre.js'), 'utf8')) : [];
  const extra = new Map(prefs.map(p => [p.name, p]));
  return [...own.filter(p => !extra.has(p.name)), ...extra.values()];
}

function makeProfile(dir, spec, opts) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // Same base for every run, so the only difference is Vitre and its prefs.
  const lines = [QUIET_PREFS];
  if (spec.vitre) {
    lines.push(vitreUserPrefs());
    installUi(dir);
  }
  // A variant's prefs come after Vitre's, and the last value of a pref in user.js wins.
  lines.push(...(spec.prefs ?? []).map(prefLine));
  // If a run has to be closed by force, the next start must not restore its tabs.
  lines.push(prefLine({ name: 'browser.sessionstore.resume_from_crash', value: false }));
  if (opts.lists) lines.push(...copyLists(opts.lists, dir));
  if (opts.breakdown) {
    // Marionette would otherwise change prefs for automation, such as turning off tracking
    // protection and Safe Browsing, which changes what is measured.
    lines.push(prefLine({ name: 'marionette.port', value: opts.port }), prefLine({ name: 'remote.prefs.recommended', value: false }));
  }
  writeFileSync(join(dir, 'user.js'), lines.join('\n') + '\n');
}

async function run(exe, spec, opts) {
  const { label } = spec;
  const profile = join(ROOT, 'bench-results', `profile-${label}`);
  makeProfile(profile, spec, opts);
  if (opts.breakdown && await portInUse(opts.port)) {
    throw new Error(`Something already listens on port ${opts.port}, maybe another Firefox. Pick another --port.`);
  }
  console.log(`${label}: opening ${opts.pages.length} pages, waiting ${opts.waitS}s`);
  const extra = opts.breakdown ? ['-marionette', '-remote-allow-system-access'] : [];
  const child = startBrowser(exe, launchArgs(profile, [...opts.pages, ...extra]), { stdio: 'ignore' });
  const known = new Map();
  const taken = [];
  let detail = null;
  let left;
  try {
    await sleep(opts.waitS * 1000);
    let list = [];
    for (let i = 0; i < opts.samples; i++) {
      if (i) await sleep(SAMPLE_GAP_MS);
      list = processTree(processes(), child.pid);
      for (const p of list) known.set(p.pid, p);
      const bytes = list.reduce((sum, p) => sum + p.bytes, 0);
      taken.push({ bytes, procs: list.length });
      console.log(`  sample ${i + 1}: ${(bytes / MB).toFixed(0)} MB in ${list.length} processes`);
    }
    if (opts.breakdown) {
      // The memory samples are taken already, so a breakdown that fails is reported, not fatal.
      try {
        detail = await inspect(opts.port, child, runPrefs(spec), opts.speed ? opts.fresh : null, list);
      } catch (e) {
        console.error(`  ${label}: no breakdown: ${e.message.split('\n')[0]}`);
      }
    }
  } finally {
    left = await stop(child, known);
  }
  if (left.length) {
    throw new Error(`${label}: processes ${left.map(p => p.pid).join(', ')} were still running after closing Firefox.`);
  }
  console.log(`  closed Firefox, none of the ${known.size} processes seen in the run are left`);
  const procs = Math.min(...taken.map(t => t.procs));
  if (procs < 3) {
    throw new Error(`${label}: only ${procs} process(es) found under Firefox. The web content processes are missing from the tree; did the launcher exit early?`);
  }
  const prefsFile = join(profile, 'prefs.js');
  const ran = existsSync(prefsFile) && vitreRan(readFileSync(prefsFile, 'utf8'));
  if (ran !== spec.vitre) {
    throw new Error(`${label}: Vitre ${ran ? 'started' : 'did not start'} in this run (vitre.schemaVersion ${ran ? 'found' : 'missing'} in ${prefsFile}). The numbers would not compare what they claim to.`);
  }
  if (detail && detail.tabs.length !== opts.pages.length) throw new Error(`${label}: ${detail.tabs.length} tabs were open, not ${opts.pages.length}.`);
  await removeProfile(profile);
  const mb = taken.map(t => t.bytes / MB);
  const mid = [...taken].sort((a, b) => a.bytes - b.bytes)[Math.floor(taken.length / 2)];
  return { label, vitre: spec.vitre, prefs: spec.prefs ?? [], mb: median(mb), min: Math.min(...mb), max: Math.max(...mb), procs: mid.procs, detail };
}

// The loader may already be installed by the dev loader; then the install folder is left untouched.
function loaderInPlace(firefoxDir) {
  const identical = (src, dest) => existsSync(dest) && readFileSync(src).equals(readFileSync(dest));
  return identical(join(ENGINE, 'dev', 'config.js'), join(firefoxDir, 'config.js')) &&
    identical(join(ENGINE, 'dev', 'config-prefs.js'), join(firefoxDir, 'defaults', 'pref', 'config-prefs.js'));
}

function firefoxVersion(firefoxDir) {
  const ini = join(firefoxDir, 'application.ini');
  return existsSync(ini) ? /^Version=(.+)$/m.exec(readFileSync(ini, 'utf8'))?.[1]?.trim() ?? '' : '';
}

// Report ----------------------------------------------------------------------------------------

const mbText = bytes => `${(bytes / MB).toFixed(0)} MB`;
const runName = (r, ver) => r.label === 'stock' ? `Stock Firefox ESR ${ver}`.trim() : r.label === 'vitre' ? 'Vitre' : `Vitre + ${r.label}`;

export function report(runs, { date, ver, pages, samples, waitS, pageSet, lists = false }) {
  const stock = runs.find(r => r.label === 'stock');
  const lines = [`# Memory benchmark ${date}`, '',
    `| Build | Memory (${METRIC}), median | Samples | Processes | Compared with stock |`,
    '| --- | --- | --- | --- | --- |'];
  for (const r of runs) {
    const diff = r === stock ? '' : `${(r.mb - stock.mb).toFixed(0)} MB (${((r.mb / stock.mb - 1) * 100).toFixed(1)} percent), ${r.procs - stock.procs} processes`;
    lines.push(`| ${runName(r, ver)} | ${r.mb.toFixed(0)} MB | ${r.min.toFixed(0)} to ${r.max.toFixed(0)} MB | ${r.procs} | ${diff} |`);
  }
  lines.push('', `${pages} ${pageSet} pages open, median of ${samples} samples taken ${SAMPLE_GAP_MS / 1000} seconds apart after ${waitS} seconds.`,
    'Vitre started in its runs and not in the stock run (checked by vitre.schemaVersion in prefs.js).');
  lines.push(lists
    ? 'Every profile was new and started with the same tracking protection and Safe Browsing lists, downloaded once before the runs.'
    : 'Every profile was new and started without the tracking protection lists, so Firefox may have fetched them during the run.');
  for (const r of runs.filter(x => x.prefs.length)) {
    lines.push(`Vitre + ${r.label} adds ${r.prefs.map(p => `\`${p.name}\` = ${JSON.stringify(p.value)}`).join(', ')}.`);
  }
  if (runs.every(r => r.detail)) {
    const kinds = [...new Set(runs.flatMap(r => Object.keys(r.detail.groups)))];
    lines.push('', '## Processes by type', '', 'Count and memory of each kind of process at the last memory sample of each run.', '',
      `| Process | ${runs.map(r => runName(r, ver)).join(' | ')} |`, `| --- |${runs.map(() => ' --- |').join('')}`);
    for (const k of kinds) {
      lines.push(`| ${k} | ${runs.map(r => { const g = r.detail.groups[k]; return g ? `${g.count}, ${mbText(g.bytes)}` : '0'; }).join(' | ')} |`);
    }
    lines.push('', '## Tabs and prefs', '');
    for (const r of runs) {
      const loaded = r.detail.tabs.filter(t => t.loaded).length;
      const bad = r.detail.notInEffect;
      const prefs = r.label === 'stock' ? 'stock prefs' : bad.length
        ? `not in effect: ${bad.map(p => `\`${p.name}\` is ${JSON.stringify(p.got)}, not ${JSON.stringify(p.want)}${p.locked ? ' (locked)' : ''}`).join('; ')}`
        : 'every pref of the run in effect';
      const blocked = r.detail.tabs.reduce((n, t) => n + (t.blocked ?? 0), 0);
      lines.push(`- ${runName(r, ver)}: ${loaded} of ${r.detail.tabs.length} tabs loaded, ${r.detail.sites.length} isolated sites, ${blocked} blocked origins over the loaded tabs, ${prefs}.`);
    }
    const watched = runs.map(r => new Map(r.detail.prefs.map(p => [p.name, p.value])));
    lines.push('', `| Pref | ${runs.map(r => runName(r, ver)).join(' | ')} |`, `| --- |${runs.map(() => ' --- |').join('')}`);
    for (const name of WATCHED_PREFS) lines.push(`| \`${name}\` | ${watched.map(m => JSON.stringify(m.get(name) ?? null)).join(' | ')} |`);
  }
  if (runs.every(r => r.detail?.speed)) {
    lines.push('', '## Speed', '', 'Milliseconds from asking to the page being loaded, after the memory samples.', '',
      '| Build | New tab on a new site (each of 3) | New empty tab | Back to the second page |', '| --- | --- | --- | --- |');
    const ms = v => v ?? 'over 20000';
    for (const r of runs) {
      const s = r.detail.speed;
      lines.push(`| ${runName(r, ver)} | ${s.newSite.map(ms).join(', ')} | ${ms(s.newTab)} | ${ms(s.switchBack.ms)} (${s.switchBack.unloaded ? 'was unloaded' : 'was loaded'}) |`);
    }
  }
  lines.push('', `Machine: ${cpus()[0]?.model.trim() ?? 'unknown CPU'}, ${(totalmem() / 2 ** 30).toFixed(1)} GB usable RAM, ${version()} ${release()} (${process.platform} ${process.arch}).`, '');
  return lines.join('\n');
}

async function main() {
  let opts;
  try {
    opts = benchOptions(process.argv.slice(2), process.env);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
  const exe = firefoxBinary(opts.firefox);
  if (!exe) { console.error(`No Firefox binary in ${opts.firefox}`); process.exit(1); }

  mkdirSync(join(ROOT, 'bench-results'), { recursive: true });
  // The loader only acts on profiles with the Vitre manifest, so it can stay installed for every run.
  if (!loaderInPlace(opts.firefox)) installLoader(opts.firefox);

  const lists = opts.cold ? null : await fetchLists(exe);
  const local = opts.pages === 'local' || opts.speed ? await serveLocal() : null;
  const runs = [];
  const shared = { ...opts, lists, pages: (opts.pages === 'local' ? local.pages : LIVE_PAGES).slice(0, opts.tabs), fresh: local?.fresh ?? null };
  try {
    for (const spec of [{ label: 'stock', vitre: false }, { label: 'vitre', vitre: true }, ...opts.variants.map(v => ({ ...v, vitre: true }))]) {
      runs.push(await run(exe, spec, shared));
    }
  } finally {
    local?.close();
    if (lists) await removeProfile(lists);
  }
  // The local date, not the UTC one, so a run late in the evening is not dated the day before.
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const time = [now.getHours(), now.getMinutes()].map(n => String(n).padStart(2, '0')).join('');
  const text = report(runs, { date, ver: firefoxVersion(opts.firefox), pages: shared.pages.length, samples: opts.samples, waitS: opts.waitS, pageSet: opts.pages, lists: Boolean(lists) });
  const base = join(ROOT, 'bench-results', `memory-${date}-${time}-${opts.pages}`);
  writeFileSync(`${base}.md`, text);
  writeFileSync(`${base}.json`, JSON.stringify({ date, firefox: firefoxVersion(opts.firefox), options: { ...opts, firefox: undefined }, lists: Boolean(lists), runs }, null, 2));
  console.log(`\n${text}\nWritten to ${base}.md and .json`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
