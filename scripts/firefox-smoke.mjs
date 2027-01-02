// Boots Vitre inside a stock Firefox ESR and checks that it works, over Marionette.
//
//   node scripts/firefox-smoke.mjs --firefox <dir> [--headless] [--shots <dir>] [--port 2829] [--part 1/4] [--only <words>|<words>]
//   node scripts/firefox-smoke.mjs --built --firefox engine/src/obj-vitre/dist/bin
//
// <dir> is the same Firefox folder that npm run firefox:dev takes; scripts/fetch-firefox.mjs
// prints one. The script makes a throwaway profile, installs the dev loader and the UI,
// starts Firefox with Marionette on the port, prints a PASS or FAIL line per check and saves
// a screenshot of the browser window after each stage. With --shots it also writes the
// results, the browser's errors and Firefox's output there. The Firefox it started is
// stopped by process id and the profile removed, whatever happens. Exits non-zero when a
// check fails. Use a port no other Firefox is using: it refuses to start if one answers.
//
// With --built, <dir> holds a Vitre build instead. The UI and prefs are part of the build,
// so nothing is installed, and an extra check makes sure the build carries Vitre branding.
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { firefoxBinary, installLoader, installUi, vitreUserPrefs, QUIET_PREFS, launchArgs, startBrowser } from './dev-profile.mjs';
import { Marionette, portInUse } from './marionette.mjs';
import { smokeOptions, vitreErrors } from './firefox-ci.mjs';
import { LEFT_OUT } from '../src/hosts/firefox/settings-less.mjs';

let opts;
try {
  opts = smokeOptions(process.argv.slice(2), process.env);
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const exe = firefoxBinary(opts.firefox);
if (!exe) {
  console.error(`No Firefox binary found in ${opts.firefox}`);
  process.exit(2);
}
if (await portInUse(opts.port)) {
  console.error(`Something already listens on port ${opts.port}, maybe another Firefox. Pick another --port.`);
  process.exit(2);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const notes = [];
function record(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
function note(text) {
  notes.push(text);
  console.log(`note  ${text}`);
}

// A plain web page for the checks that need one, served from here so none of them needs the
// network. It does not keep the script alive.
// An address that uBlock Origin's own lists stop on any site.
const ADVERT = '/advanced-ads-layer/public/assets/js/layer.js';
const PAGES = {
  [ADVERT]: 'document.title = "The advert came";',
  '/advert': `<!doctype html><title>Advert</title><script src="${ADVERT}" onerror="document.title = 'No advert'"></script>`,
  // Says what is after the # in its address, and writes what it hears of that in its title.
  '/notify': `<!doctype html><title>Notify</title><script>const heard = [], tell = () => { document.title = 'Notify ' + heard.join(' '); };
    onhashchange = () => { const title = decodeURIComponent(location.hash.slice(1)), said = new Notification(title, { body: 'To be read', tag: title, silent: true });
      for (const kind of ['show', 'click', 'close', 'error']) said['on' + kind] = () => { heard.push(title + ':' + kind); tell(); }; };</script>`,
  '/suggest': `<!doctype html><title>Suggest</title><style>* { box-sizing: border-box; margin: 0; } input, button { position: absolute; top: 200px; height: 40px; }</style>
    <input id=field list=words style="left: 300px; width: 200px"><button id=beside style="left: 500px; width: 90px">Go</button>
    <datalist id=words><option>One of a few longer words<option>Two of a few longer words</datalist>`,
  '/form': `<!doctype html><title>Form</title><style>#coloured { color: rgb(17, 17, 17); background: rgb(255, 255, 255); }</style>
    <input id="day" type="date" value="2026-12-22"><select id="plain"><option>One<option selected>Two<option disabled>Three</select><select id="coloured"><option>One<option selected>Two</select>
    <input id="town" list="towns"><datalist id="towns"><option>Lahore<option>Lisbon</datalist>`,
  '/story': `<!doctype html><html lang="en"><title>Story</title><article><h1>Story</h1>${`<p>${'Long enough to be read, and so the reader offers itself for it. '.repeat(9)}</p>`.repeat(6)}</article>`,
  // Opens a blank tab and fills it, as shops do.
  '/receipt': '<!doctype html><title>Shop</title><script>const page = open("").document; page.title = "Receipt"; page.body.textContent = "Paid";</script>',
  // Records a second of its own drawing with a tone, and plays that over and over.
  '/call': `<!doctype html><title>Call</title><button id="start">Start</button><script>
    document.getElementById('start').onclick = async () => {
      window.stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      for (const track of stream.getTracks()) track.onended = () => { document.title = 'Ended'; };
      document.title = 'In a call';
    };</script>`,
  // A voice over a line that stays open once it is silent, as in a call. It is silent at /voice#silent.
  '/voice': `<!doctype html><title>Voice</title><audio id="line"></audio><script>
    const sound = new AudioContext(), tone = new OscillatorNode(sound), voice = new GainNode(sound, { gain: 0.01 }), out = sound.createMediaStreamDestination();
    tone.connect(voice).connect(out);
    tone.start();
    line.srcObject = out.stream;
    line.play().then(() => { document.title = 'Speaking'; }, e => { document.title = 'Failed: ' + e.message; });
    onhashchange = () => { voice.gain.value = 0; document.title = 'Silent'; };
  </script>`,
  '/film': `<!doctype html><title>Film</title><video id="film" width="480" height="270" loop></video><canvas id="drawing" width="480" height="270" hidden></canvas><script>
    const pen = drawing.getContext('2d');
    let step = 0;
    setInterval(() => { pen.fillStyle = 'hsl(' + (step += 5) + ' 60% 45%)'; pen.fillRect(0, 0, 480, 270); }, 40);
    const sound = new AudioContext(), tone = new OscillatorNode(sound), quiet = new GainNode(sound, { gain: 0.01 }), out = sound.createMediaStreamDestination();
    tone.connect(quiet).connect(out);
    tone.start();
    const stream = drawing.captureStream(25), parts = [];
    stream.addTrack(out.stream.getAudioTracks()[0]);
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => parts.push(e.data);
    recorder.onstop = () => {
      film.src = URL.createObjectURL(new Blob(parts, { type: 'video/webm' }));
      film.play().then(() => { document.title = 'Playing'; }, e => { document.title = 'Failed: ' + e.message; });
    };
    recorder.start();
    setTimeout(() => recorder.stop(), 1200);
  </script>`,
};
// Stands in for Mozilla's site for extensions, which it asks for by their ids (issue #280): it has
// one, that a check puts in the profile.
const ADD_ON = 'brought@vitre.test', askedFor = [];
const ADD_ONS = {
  '/add-ons': req => {
    askedFor.push(decodeURIComponent(new URL(req.url, site).searchParams.get('ids')));
    return ['application/json', JSON.stringify({ next: null, results: [{ guid: ADD_ON, name: 'Brought', type: 'extension', current_version: { version: '1.0', files: [{ platform: 'all', url: `${site}add-on.xpi` }] } }] })];
  },
  '/add-on.xpi': () => ['application/x-xpinstall', readFileSync(join(profile, 'add-on.xpi'))],
};
// A file that takes a few seconds, and goes on where it is asked to.
const SLOW_FILE = 6 * 1024 * 1024;
function sendSlowly(req, res) {
  let at = Number(/bytes=(\d+)/.exec(req.headers.range ?? '')?.[1] ?? 0);
  res.writeHead(at ? 206 : 200, { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', ETag: '"slow"', 'Content-Length': SLOW_FILE - at,
    ...(at ? { 'Content-Range': `bytes ${at}-${SLOW_FILE - 1}/${SLOW_FILE}` } : {}) });
  const timer = setInterval(() => {
    const part = Math.min(SLOW_FILE - at, 80 * 1024);
    res.write(Buffer.alloc(part));
    if ((at += part) === SLOW_FILE) { clearInterval(timer); res.end(); }
  }, 50);
  res.on('close', () => clearInterval(timer));
}
const crashNotes = [];   // that Vitre crashed, as they came in
const pages = createServer((req, res) => {
  if (req.url === '/crash-note') {
    let note = '';
    req.on('data', part => { note += part; }).on('end', () => { crashNotes.push({ method: req.method, type: req.headers['content-type'], cookie: req.headers.cookie, from: req.headers.referer, note }); res.writeHead(crashNotes.length > 1 ? 204 : 503).end(); });
    return;
  }
  if (req.url === '/slow') { sendSlowly(req, res); return; }
  if (req.url === '/endless') { res.writeHead(200, { 'Content-Type': 'text/html' }).write('<!doctype html><title>Endless</title>'); return; }
  if (req.url === '/late') { setTimeout(() => res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Late</title>'), 700); return; }
  const [type, body] = ADD_ONS[req.url.split('?')[0]]?.(req) ?? ['text/html', PAGES[req.url] ?? '<!doctype html><title>Vitre smoke page</title><p>Hello'];
  res.writeHead(200, { 'Content-Type': type }).end(body);
});
await new Promise((ok, fail) => pages.once('error', fail).listen(0, '127.0.0.1', ok));
pages.unref();
const site = `http://127.0.0.1:${pages.address().port}/`;

// Before a check of the downloads: start(url, name) as a link would, into a folder of its own, and
// over() to put everything back.
const DOWNLOADS = `
const { library } = win.vitre, { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs'), result = {}, names = [];
const list = await Downloads.getList(Downloads.PUBLIC), folder = await IOUtils.createUniqueDirectory(PathUtils.tempDir, 'vitre-downloads'), begun = [];
Services.prefs.setIntPref('browser.download.folderList', 2); Services.prefs.setStringPref('browser.download.dir', folder);
const rows = () => [...library.bodyEl.querySelectorAll('.vt-list-row')];
const start = async (url, name) => {
  const target = PathUtils.join(folder, name), download = await Downloads.createDownload({ source: { url }, target: { path: target, partFilePath: target + '.part' } });
  download.tryToKeepPartialData = true; begun.push(download); names.push(name);
  await list.add(download); download.start().catch(() => {});
  return download;
};
const over = async () => {
  library.close();
  for (const download of begun) { await list.remove(download); await download.finalize(true).catch(() => {}); }
  for (const pref of ['browser.download.folderList', 'browser.download.dir']) Services.prefs.clearUserPref(pref);
  await IOUtils.remove(folder, { recursive: true, ignoreAbsent: true });
};
`;

// What Vitre leaves out of Firefox's settings page, as selectors.
const LEFT_OUT_THERE = [
  ...LEFT_OUT.groups.map(id => `setting-group[groupid="${id}"]`),
  ...LEFT_OUT.settings.map(id => `#setting-control-${id}`),
];

// Runs in the browser before every check. Waits for the first browser window.
const PRELUDE = `
const sleep = ms => new Promise(r => setTimeout(r, ms));
// The style of what paints a window's background: its root, or on Linux, where the system draws that, the layer behind the page (linux-ground.css).
const groundOf = window => {
  const root = window.document.documentElement, own = window.getComputedStyle(root), layer = window.getComputedStyle(root, '::before');
  return own.backgroundImage === 'none' && layer.content !== 'none' && layer.position === 'fixed' ? layer : own;
};
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  for (;;) { const v = fn(); if (v || Date.now() > end) return v; await sleep(50); }
};
const win = await until(() => {
  const w = Services.wm.getMostRecentWindow('navigator:browser');
  return w && w.document.readyState === 'complete' ? w : null;
}, 60000);
if (!win) throw new Error('no browser window');
const doc = win.document;
const vitre = win.vitre;
// The notch shows a tab that was opened behind the page for a moment before it is at rest again,
// and begins with that a little after the tab is there (opened-behind.mjs).
const quietNotch = async () => { await sleep(150); return until(() => vitre.dock.notch.dataset.island !== 'opened', 6000); };
`;

const newProfile = () => mkdtempSync(join(tmpdir(), 'vitre-smoke-'));
let profile = newProfile();
let child = null;
let exited = false;
let client = null;
let shotCount = 0;
let logFd = null;

async function shot(name) {
  if (!opts.shots || !client) return;
  const file = join(opts.shots, `${String(++shotCount).padStart(2, '0')}-${name}.png`);
  try {
    writeFileSync(file, await client.screenshot());
  } catch (e) {
    note(`screenshot ${name} failed: ${e.message.split('\n')[0]}`);
  }
}

// With --part 2/4 a run does every fourth check, so that four runs side by side, each with its
// own port, do them all. With --only it does those with these words in their name; with several,
// apart by a |, it shows what one check leaves behind for a later one. ours() says whether the
// next check(), the one of that name, is this run's.
let turn = 0, done = 0;
const ours = name => (opts.only.length ? opts.only.some(words => name.toLowerCase().includes(words)) : turn % opts.parts === opts.part - 1);

async function check(name, ...rest) {
  const mine = ours(name);
  turn++;
  if (!mine) return null;
  done++;
  return always(name, ...rest);
}

// Each check runs in the browser. A thrown error fails the named check instead of the run.
// This is for the ones every run does, and for those that go on from a check that passed.
async function always(name, body, judge, timeout = 30000) {
  try {
    const value = await client.run(PRELUDE + body, { timeout });
    const [ok, detail] = judge(value);
    record(name, ok, detail);
    return ok;
  } catch (e) {
    record(name, false, e.message.split('\n').slice(0, 3).join(' | '));
    return false;
  }
}

function descendants(pid) {
  try {
    const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' })
      .trim().split('\n').map(l => l.trim().split(/\s+/).map(Number));
    const out = [];
    const stack = [pid];
    while (stack.length) {
      const p = stack.pop();
      for (const [c, pp] of rows) if (pp === p && c !== p) { out.push(c); stack.push(c); }
    }
    return out;
  } catch {
    return [];
  }
}

// Starts Firefox with the profile and waits until it answers. prefs: lines for user.js that
// come after the ones here, and so win. quiet: without the prompts and first pages that Firefox
// has for people, which its remote control and QUIET_PREFS keep away.
// Movement is on, whatever this computer's own setting is (issue #377).
async function startFirefox(prefs = '', { quiet = true } = {}) {
  writeFileSync(join(profile, 'user.js'), `${opts.built ? '' : vitreUserPrefs()}
${quiet ? QUIET_PREFS : 'user_pref("remote.prefs.recommended", false);'}
user_pref("marionette.port", ${opts.port});
user_pref("app.update.auto", false);
user_pref("ui.prefersReducedMotion", 0);
user_pref("app.update.disabledForTesting", true);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("devtools.console.stdout.chrome", true);
user_pref("browser.dom.window.dump.enabled", true);
user_pref("vitre.motion.looks", "false");
user_pref("vitre.import.firefoxFolder", ${JSON.stringify(join(profile, 'another-firefox'))});
${prefs}
`);
  const extra = ['-marionette', '-remote-allow-system-access', ...(opts.headless ? ['-headless'] : [])];
  exited = false;
  child = startBrowser(exe, launchArgs(profile, extra), {
    stdio: ['ignore', logFd ?? 'ignore', logFd ?? 'ignore'],
    // Its own process group elsewhere, so the whole group can be stopped.
    detached: process.platform !== 'win32',
    // On Linux a built Vitre puts itself into the app menu: not into that of whoever runs this.
    env: { ...process.env, MOZ_CRASHREPORTER_DISABLE: '1', ...(process.platform === 'linux' ? { XDG_DATA_HOME: join(profile, 'data-home') } : {}) },
  });
  child.once('exit', () => { exited = true; });
  child.once('error', e => { exited = true; note(`could not start Firefox: ${e.message}`); });

  client = await Marionette.connectRetry(opts.port, { timeout: 120000, alive: () => !exited && !timedOut });
  await client.newSession({ 'moz:accessibilityChecks': false });
  await client.setContext('chrome');
}

// Stops the Firefox this script started, and everything it started, by process id only.
// crash: without a word first, as when the power goes.
async function stopFirefox({ crash = false } = {}) {
  if (!child) return;
  if (client && crash) {
    await client.close().catch(() => {});
    client = null;
  }
  if (client) {
    // A clean quit first, so Firefox does not report a crash next time. Best effort.
    await Promise.race([client.send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => {}), sleep(10000)]);
    await client.close().catch(() => {});
    client = null;
    for (let i = 0; i < 20 && !exited; i++) await sleep(250);
  }
  if (!exited) {
    if (process.platform === 'win32') {
      try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
    } else {
      const pids = descendants(child.pid);
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
      for (const pid of [child.pid, ...pids]) { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
    }
    for (let i = 0; i < 40 && !exited; i++) await sleep(250);
  }
  child = null;
}

function removeProfile() {
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  } catch (e) {
    note(`could not remove the profile ${profile}: ${e.message}`);
  }
}

async function cleanup() {
  await stopFirefox();
  if (logFd !== null) { try { closeSync(logFd); } catch { /* closed */ } logFd = null; }
  removeProfile();
}

// Gives up on a run that hangs, which also fails any pending Marionette command.
let timedOut = false;
const watchdog = setTimeout(() => {
  timedOut = true;
  console.error(`Giving up after ${opts.timeout}s`);
  stopFirefox();
  setTimeout(() => process.exit(1), 60000).unref();
}, opts.timeout * 1000);
process.once('SIGINT', () => { cleanup().finally(() => process.exit(130)); });

async function main() {
  if (opts.shots) mkdirSync(opts.shots, { recursive: true });
  if (!opts.built) {
    installLoader(opts.firefox);
    installUi(profile);
  }
  logFd = opts.shots ? openSync(join(opts.shots, 'firefox.log'), 'w') : null;
  console.log(`Starting ${exe}${opts.headless ? ' headless' : ''}, Marionette on port ${opts.port}`);
  await startFirefox();
  await client.send('WebDriver:SetWindowRect', { width: 1280, height: 800 }).catch(() => {});

  const mounted = await always('Vitre mounted', `
    await until(() => win.vitre && doc.documentElement.getAttribute('vitre') === 'true', 60000);
    const parts = ['model', 'sidebar', 'dock', 'launcher', 'settingsPage', 'settings', 'host'];
    return {
      vitre: typeof win.vitre === 'object' && win.vitre !== null,
      attr: doc.documentElement.getAttribute('vitre'),
      missing: parts.filter(k => !win.vitre?.[k]),
      version: Services.appinfo.version,
      os: Services.appinfo.OS,
    };`,
  v => [v.vitre && v.attr === 'true' && v.missing.length === 0,
    `Firefox ${v.version} on ${v.os}, window.vitre ${v.vitre ? 'set' : 'missing'}, vitre="${v.attr}"${v.missing.length ? `, missing ${v.missing.join(', ')}` : ''}`],
  90000);

  // The system's sounds are counted and not played: these checks run while somebody works.
  await client.run(PRELUDE + `
    const sound = { QueryInterface: ChromeUtils.generateQI(['nsISound']), init() {}, play() {}, beep() {}, playEventSound() { win.vitreSounds = (win.vitreSounds ?? 0) + 1; } };
    win.Components.manager.QueryInterface(Ci.nsIComponentRegistrar).registerFactory(Services.uuid.generateUUID(), 'sound', '@mozilla.org/sound;1', { createInstance: iid => sound.QueryInterface(iid) });`);
  await shot('mounted');

  if (opts.built) {
    await always('Built as Vitre', `
      // brand.ftl only holds terms, which Fluent cannot format on their own; the string
      // bundle carries the same names.
      const brand = Services.strings.createBundle('chrome://branding/locale/brand.properties');
      return {
        name: Services.appinfo.name,
        vendor: Services.appinfo.vendor,
        brand: brand.GetStringFromName('brandShortName'),
        prefs: Services.prefs.getDefaultBranch('').getBoolPref('toolkit.legacyUserProfileCustomizations.stylesheets', false),
        boot: !!doc.querySelector('script[src="chrome://browser/content/vitre/hosts/firefox/load.js"]'),
        // Where profiles go when none is given. It must be Vitre's own, never Firefox's. On Linux they have no folder of their own in it.
        profiles: Services.dirsvc.get('DefProfRt', Ci.nsIFile).path,
        // Not Mozilla's, which Firefox gives a new profile (issue #236).
        bookmarks: (await win.PlacesUtils.bookmarks.getRecent(5)).map(b => b.url.href),
      };`,
    v => [v.name === 'Vitre' && v.brand === 'Vitre' && v.prefs && v.boot && !v.bookmarks.length && /[\\/]vitre([\\/]profiles)?$/i.test(v.profiles),
      `name ${v.name}, vendor ${v.vendor}, brand ${v.brand}, Vitre default prefs ${v.prefs ? 'built in' : 'missing'}, load script ${v.boot ? 'in browser.xhtml' : 'missing'}, profiles in ${v.profiles}, bookmarks ${v.bookmarks.join(' ') || 'none'}`]);
  }

  if (opts.built && process.platform === 'linux') {
    await check('Vitre is in the app menu of Linux, which finds it there as a browser', `
      const path = win.PathUtils.join(Services.env.get('XDG_DATA_HOME'), 'applications', 'vitre.desktop'), { startup } = vitre.host;
      for (let i = 0; i < 50 && !await win.IOUtils.exists(path); i++) await sleep(100);
      const text = await win.IOUtils.readUTF8(path), at = key => text.split('\\n').find(l => l.startsWith(key + '=')).slice(key.length + 1);
      const result = { leads: at('X-Vitre-Program') === win.PathUtils.join(Services.dirsvc.get('GreD', Ci.nsIFile).path, 'vitre'), icon: await win.IOUtils.exists(at('Icon')), before: await startup.isDefault() };
      // Only on a machine that is nobody's: this is a setting of the whole desktop.
      if (${!!process.env.CI}) { result.made = await startup.makeDefault(); result.after = await startup.isDefault(); }
      return result;`,
    v => [v.leads && v.icon && (v.made === undefined || (!v.before && v.made && v.after)), JSON.stringify(v)]);

    // Older file managers take a program that can lie anywhere in memory for a library, and do not
    // start it. So what is pressed is a small one of the other kind (MOZ_NO_PIE_COMPAT).
    await check('A file manager on Linux takes Vitre for a program', `
      const folder = Services.dirsvc.get('GreD', Ci.nsIFile).path, head = await win.IOUtils.read(win.PathUtils.join(folder, 'vitre'), { maxBytes: 18 });
      return { magic: String.fromCharCode(...head.slice(1, 4)), type: head[16], browser: await win.IOUtils.exists(win.PathUtils.join(folder, 'vitre-bin')) };`,
    v => [v.magic === 'ELF' && v.type === 2 && v.browser, `${v.magic} of type ${v.type}, where 2 is a program and 3 may be a library, the browser beside it ${v.browser}`]);
  }

  if (mounted) {
    await check('Tab strip hidden', `
      const tabs = doc.getElementById('tabbrowser-tabs');
      if (!tabs) return { found: false };
      const r = tabs.getBoundingClientRect();
      return { found: true, visibility: win.getComputedStyle(tabs).visibility, width: r.width, height: r.height };`,
    v => [!v.found || v.visibility === 'collapse' || v.width === 0 || v.height === 0,
      v.found ? `visibility ${v.visibility}, ${Math.round(v.width)}x${Math.round(v.height)}` : 'no #tabbrowser-tabs']);

    await check('Sidebar and notch exist', `
      const root = doc.getElementById('vitre-root');
      const sidebar = root?.querySelector('.vt-sidebar');
      const notch = root?.querySelector('.vt-notch');
      return { root: !!root, sidebar: !!sidebar && sidebar === vitre.sidebar.el, notch: !!notch && notch === vitre.dock.notch, state: vitre.dock.state };`,
    v => [v.root && v.sidebar && v.notch, `root ${v.root}, sidebar ${v.sidebar}, notch ${v.notch}, dock ${v.state}`]);

    const opened = await check('New tab appears in the tab model', `
      const before = new Set(vitre.model.list().map(t => t.id));
      const size = vitre.model.size;
      const tab = win.gBrowser.addTab('about:blank', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      await until(() => vitre.model.size === size + 1, 5000);
      const added = vitre.model.list().filter(t => !before.has(t.id));
      win.__vitreSmoke = { tab, ids: added.map(t => t.id), size };
      // Show the sidebar so the screenshot has the new tab in it.
      if (vitre.dock.state === 'hidden') vitre.dock.peek({ focus: true });
      await sleep(600);
      return { size, after: vitre.model.size, added: added.length, sidebar: vitre.dock.state };`,
    v => [v.after === v.size + 1 && v.added === 1, `${v.size} tabs before, ${v.after} after, ${v.added} new in the model, sidebar ${v.sidebar}`]);
    await shot('tab-opened');

    // A window opened cold, its stylesheets not in yet, shows nothing of Vitre until they are, and
    // then everything in its place: the notch used to sweep across it (issue #150).
    await check('A new window opens with the notch in its place', `
      win.ChromeUtils.clearResourceCache({ chrome: true, types: ['stylesheet'] });
      const opened = win.OpenBrowserWindow();
      const seen = { notch: 0, sidebar: 0, widths: new Set() };
      try {
        const there = () => opened.document?.querySelector?.('#vitre-root > .vt-notch');
        await until(there, 10000);
        const start = win.performance.now();
        for (let shown = 0; !shown || win.performance.now() - shown < 900;) {
          if (win.performance.now() - start > 10000) break;
          const r = there().getBoundingClientRect();
          if (r.width) {
            shown ||= win.performance.now();
            seen.widths.add(Math.round(r.width));
            seen.notch = Math.max(seen.notch, r.width);
            seen.sidebar = Math.max(seen.sidebar, opened.document.querySelector('.vt-sidebar').getBoundingClientRect().width);
          }
          await sleep(8);
        }
      } finally { opened.close(); win.focus(); }
      return { notch: seen.notch, sidebar: seen.sidebar, widths: [...seen.widths].slice(0, 8) };`,
    v => [v.notch > 0 && v.notch < 40 && v.sidebar < 500, `the notch at most ${Math.round(v.notch)} wide (${v.widths.join(', ')}), the sidebar ${Math.round(v.sidebar)}`]);

    // Nor does it show anything of Firefox's before (issue #371): at every frame from the first there
    // is Vitre's background and nothing else, and then Vitre with its start page.
    if (opts.built) await check('A new window shows nothing of Firefox\'s before Vitre is there', `
      const open = async options => {
        const seen = { frames: 0, curtain: 0, bare: 0, drawn: '', focus: '' };
        let over;
        const shown = new Promise(ok => { over = ok; });
        const watch = opened => {
          const el = opened.document.documentElement, clear = part => !part || opened.getComputedStyle(part).opacity < 0.01;
          seen.drawn = groundOf(opened).backgroundImage.split('(')[0];
          const frame = () => {
            const isClear = clear(opened.document.body) && clear(opened.document.getElementById('urlbar'));
            const isHome = el.hasAttribute('vitre') && 'vtHome' in el.dataset;
            seen.frames++;
            if (isClear) seen.curtain++; else if (!isHome) seen.bare++;
            // On for a while: what is in its place at first may not stay there.
            if (!isClear && isHome) opened.setTimeout(() => { seen.focus = opened.document.activeElement?.id; over(); }, 600);
            opened.requestAnimationFrame(frame);
          };
          frame();
        };
        Services.obs.addObserver(watch, 'browser-window-before-show');
        const opened = win.OpenBrowserWindow(options);
        try { await Promise.race([shown, sleep(10000)]); } finally { Services.obs.removeObserver(watch, 'browser-window-before-show'); opened.close(); win.focus(); }
        return seen;
      };
      return [await open({}), await open({ private: true })];`,
    windows => [windows.every(v => v.curtain > 0 && v.frames > v.curtain && !v.bare && v.drawn.endsWith('gradient') && v.focus === 'urlbar-input'),
      windows.map(v => `${v.curtain} of ${v.frames} frames of the background alone (${v.drawn || 'none'}), ${v.bare} of Firefox's own, then the keyboard is in "${v.focus}"`).join('; private: ')], 30000);

    // One with a page, as where the last tabs come back: the bar is away from the start (issue #441).
    if (opts.built) await check('The address bar does not flash in a window that opens with a page', `
      let opened = null, most = 0, frames = 0;
      const watch = one => { opened = one; const frame = () => { const bar = one.document.getElementById('urlbar'); if (bar) { frames++; most = Math.max(most, Number(one.getComputedStyle(bar).opacity)); } one.requestAnimationFrame(frame); }; frame(); };
      Services.obs.addObserver(watch, 'browser-window-before-show');
      try {
        win.openDialog(AppConstants.BROWSER_CHROME_URL, '_blank', 'chrome,all,dialog=no', 'about:license');
        await until(() => opened?.document.documentElement.hasAttribute('vitre') && !opened.document.documentElement.hasAttribute('data-vt-curtain'), 10000);
        await sleep(700);
        return { most, frames, url: opened.gBrowser.currentURI.spec };
      } finally { Services.obs.removeObserver(watch, 'browser-window-before-show'); opened?.close(); win.focus(); }`,
    v => [v.frames > 5 && v.most < 0.01 && v.url === 'about:license', `${v.most} at most in ${v.frames} frames, with ${v.url}`], 20000);

    // The notch island (issue #85): a line at rest; hovering shows the tabs pinned to it and no
    // others (issue #146), and a click on one goes to it without opening the sidebar.
    await check('Notch island: a line at rest, pinned tabs on hover, click to switch', `
      const notch = vitre.dock.notch;
      const gb = win.gBrowser;
      const before = gb.selectedTab;
      const other = gb.addTab('about:robots', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      // Its icon is found by the page's title below, so the page has to be in first.
      await until(() => vitre.model.list().some(t => t.title.includes('Gort')), 10000);
      vitre.host.tabs.setNotch(vitre.model.list().find(t => t.title.includes('Gort')).id, true);
      vitre.dock.hide();
      await sleep(100);
      await quietNotch();
      const rest = notch.dataset.island;
      notch.dispatchEvent(new win.PointerEvent('pointerenter'));
      await sleep(100);
      const peek = notch.dataset.island;
      // The island grows for a moment and clips its icons until it has; a pointer lands
      // after that, so the test waits for it too. Slow machines need the wait.
      await Promise.all(notch.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {})));
      const icons = notch.querySelectorAll('.vt-island-tab').length;
      const tabs = vitre.model.list().length;
      const target = [...notch.querySelectorAll('.vt-island-tab')].find(el => el.dataset.tab !== String(vitre.model.active()?.id) && el.title.includes('Gort'));
      const tb = target?.getBoundingClientRect();
      const reachable = !!tb && target.contains(doc.elementFromPoint(tb.left + tb.width / 2, tb.top + tb.height / 2));
      target?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 1 }));
      await sleep(200);
      const switched = gb.selectedTab === other;
      const sidebar = vitre.dock.state;
      notch.dispatchEvent(new win.PointerEvent('pointerleave'));
      await sleep(150);
      const held = notch.dataset.island;
      await sleep(400);
      const after = notch.dataset.island;
      gb.selectedTab = before;
      gb.removeTab(other, { animate: false });
      return { rest, peek, icons, tabs, switched, reachable, sidebar, held, after };`,
    v => [v.reachable && v.rest === 'rest' && v.peek === 'peek' && v.icons === 1 && v.tabs > 1 && v.switched && v.sidebar === 'hidden' && v.held === 'peek' && v.after !== 'peek',
      `at rest ${v.rest}, on hover ${v.peek} with the ${v.icons} pinned of ${v.tabs} tabs, its icon under the pointer ${v.reachable}, switched ${v.switched}, sidebar ${v.sidebar}, just after leaving ${v.held}, then ${v.after}`]);

    // The sidebar opens the moment the pointer is pushed at the window's edge, at any height but
    // the notch's own, and stays while it is there (issue #153).
    await check('The sidebar opens at the window edge, and the notch beside itself', `
      const dock = vitre.dock, page = win.gBrowser.selectedBrowser;
      const move = (x, y) => page.dispatchEvent(new win.PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y }));
      const pill = dock.notch.getBoundingClientRect();
      const push = async y => {
        move(400, y); dock.hide();
        await until(() => dock.state === 'hidden' && vitre.island.state !== 'peek' && dock.notch.getBoundingClientRect().height <= pill.height + 2, 4000);
        move(400, y); move(0, y);
        const side = dock.state;
        await sleep(120);
        return side === 'peek' ? 'sidebar' : vitre.island.state === 'peek' ? 'notch' : 'nothing';
      };
      dock.hide();
      const opened = [];
      for (const y of [20, pill.top - 24, pill.top + pill.height / 2, pill.bottom + 24, win.innerHeight - 20]) opened.push(await push(y));
      await sleep(vitre.settings.get('sidebar.hideDelay') + 300);
      const stays = dock.state;
      move(700, 300);
      await until(() => dock.state === 'hidden', 4000);
      return { opened, stays, folds: dock.state };`,
    v => [v.opened.join() === 'sidebar,sidebar,notch,sidebar,sidebar' && v.stays === 'peek' && v.folds === 'hidden',
      `from top to bottom ${v.opened.join(', ')}; at the edge it stays ${v.stays}, then ${v.folds}`]);

    // The browser's own pages count positions from their own corner, which for a tile on the
    // right is the middle of the window (issue #171).
    await check('The left side of a tile is not the window edge', `
      const b = win.gBrowser, before = b.selectedTab, dock = vitre.dock;
      const left = b.addTrustedTab('data:text/html,<title>Left</title>'), right = b.addTrustedTab('about:preferences');
      b.selectedTab = left;
      b.addTabSplitView([left, right], { insertBefore: left });
      const page = right.linkedBrowser, at = () => page.getBoundingClientRect().left;
      dock.hide();
      await until(() => page.contentDocument?.URL === 'about:preferences' && page.contentDocument.readyState === 'complete' && at() > 200, 8000);
      // An open sidebar has the page aside, until it has slid back.
      for (let was = -1; was !== at();) { was = at(); await sleep(120); }
      const r = page.getBoundingClientRect(), y = r.top + r.height * 0.8;
      let views = 0;
      const seen = e => { if (e.view !== win) views++; };
      win.addEventListener('pointermove', seen);
      for (const x of [200, 60, 8, 3]) { win.synthesizeMouseEvent('mousemove', r.left + x, y, {}); await sleep(30); }
      await sleep(300);
      win.removeEventListener('pointermove', seen);
      const state = dock.state;
      win.synthesizeMouseEvent('mousemove', win.innerWidth - 80, y, {});
      dock.hide();
      b.selectedTab = before;
      b.removeTab(right); b.removeTab(left);
      return { state, views, at: Math.round(r.left) };`,
    v => [v.state === 'hidden' && v.views > 0, `the tile starts at ${v.at}px, ${v.views} moves came from its page, the sidebar is ${v.state}`]);

    // Notch tabs (issue #115): pinned to the top of the hover column, kept by SessionStore,
    // and Alt+1 opens the first. Ctrl+Tab offers them right after the last used tab, so the
    // second press lands on the pinned one and not on the tab used more recently than it.
    await check('Notch tabs: pinned at the top, Alt+1, Ctrl+Tab and kept in the session', `
      const gb = win.gBrowser;
      const before = gb.selectedTab;
      const system = { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() };
      const [other, third, fourth] = ['about:robots', 'about:mozilla', 'about:license'].map(url => gb.addTab(url, system));
      const notch = vitre.dock.notch;
      try {
        await sleep(300);
        const id = vitre.model.list().find(t => t.url === 'about:robots').id;
        vitre.host.tabs.setNotch(id, true);
        await sleep(100);
        const kept = !!win.SessionStore.getCustomTabValue(other, 'vitre.notch');
        vitre.dock.hide();
        await quietNotch();
        notch.dispatchEvent(new win.PointerEvent('pointerenter'));
        await sleep(150);
        const first = notch.querySelector('.vt-island-tab');
        const top = first?.dataset.tab === id;
        notch.dispatchEvent(new win.PointerEvent('pointerleave'));
        gb.selectedTab = third;
        await sleep(100);
        doc.documentElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: '1', code: 'Digit1', altKey: true, bubbles: true, cancelable: true }));
        await sleep(150);
        const alt = gb.selectedTab === other;
        for (const tab of [fourth, third, before]) { gb.selectedTab = tab; await sleep(60); }
        vitre.switcher.press();
        vitre.switcher.press();
        const ctrlTab = vitre.switcher.highlighted === id;
        const said = await until(() => vitre.switcher.said?.textContent.startsWith(vitre.model.get(id).title), 2000);
        vitre.switcher.cancel();
        vitre.host.tabs.setNotch(id, false);
        await sleep(100);
        const off = !win.SessionStore.getCustomTabValue(other, 'vitre.notch') && !(vitre.model.get(id)?.notch > 0);
        return { kept, top, alt, ctrlTab, said: !!said, off };
      } finally {
        vitre.switcher.cancel();
        notch.dispatchEvent(new win.PointerEvent('pointerleave'));
        gb.selectedTab = before;
        for (const tab of [other, third, fourth]) gb.removeTab(tab, { animate: false });
      }`,
    v => [v.kept && v.top && v.alt && v.ctrlTab && v.said && v.off, `kept in the session ${v.kept}, at the top ${v.top}, Alt+1 ${v.alt}, second in Ctrl+Tab ${v.ctrlTab}, and said by name ${v.said}, taken off ${v.off}`]);

    // Notch widgets (issue #105): the hover column ends with the chosen tools; a timer
    // started from its card shows on the resting island and goes when it is reset.
    await check('Notch widgets: a timer card from the island, and the timer at rest', `
      const notch = vitre.dock.notch;
      const island = vitre.island;
      vitre.dock.hide();
      await sleep(100);
      notch.dispatchEvent(new win.PointerEvent('pointerenter'));
      await sleep(150);
      const widgets = [...notch.querySelectorAll('.vt-island-widget')].map(el => el.dataset.widget);
      notch.querySelector('.vt-island-widget[data-widget="timer"]')?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 1 }));
      await sleep(250);
      const card = island.cardEl;
      const open = !card.hidden && card.dataset.widget === 'timer' && notch.dataset.island === 'card';
      // What a mouse would hit: the card must take the pointer, not let it through to the page.
      const chip = card.querySelector('[data-tool="5 min"]');
      const box = chip.getBoundingClientRect();
      const reachable = chip.contains(doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
      chip.click();
      await sleep(50);
      const big = card.querySelector('.vt-tool-big')?.textContent;
      island.closeCard();
      notch.dispatchEvent(new win.PointerEvent('pointerleave'));
      await sleep(600);
      const rest = notch.dataset.island;
      const time = notch.querySelector('.vt-island-time')?.textContent;
      vitre.notchTools.timer = { end: 0, left: 0, length: 0 };
      await sleep(100);
      return { widgets, open, reachable, big, rest, time, after: notch.dataset.island };`,
    v => [v.widgets.join() === 'downloads,extensions,timer,note' && v.open && v.reachable && /^[45]:\d\d$/.test(v.big) && v.rest === 'timer' && /^[45]:\d\d$/.test(v.time) && v.after === 'rest',
      `widgets ${v.widgets.join(', ')}, card open ${v.open}, its buttons under the pointer ${v.reachable}, showing ${v.big}, island at rest ${v.rest} with ${v.time}, after reset ${v.after}`]);

    // A finished timer (issue #130): hovering used to swap it for the tab column, which took the
    // click meant to dismiss it. The pill also sits clear of the window's edge, fully round.
    await check('Notch timer: a finished one stays under the pointer and one click dismisses it', `
      const notch = vitre.dock.notch;
      vitre.dock.hide();
      win.focus();
      await until(() => Services.focus.activeWindow === win, 4000);
      win.vitreSounds = 0;
      vitre.notchTools.timer = { end: Date.now() + 300, left: 0, length: 60000 };
      await sleep(700);
      const rang = notch.dataset.island, sounds = win.vitreSounds, messages = vitre.host.alerts.list.length;
      notch.dispatchEvent(new win.PointerEvent('pointerenter'));
      await sleep(400);
      const hovered = notch.dataset.island;
      const box = notch.getBoundingClientRect();
      const edge = vitre.root.getBoundingClientRect();
      const gap = Math.round(Math.min(box.left - edge.left, edge.right - box.right));
      const round = parseFloat(win.getComputedStyle(notch).borderRadius) >= box.width / 2 - 1;
      const under = doc.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const hit = notch.contains(under);
      under.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 1 }));
      notch.dispatchEvent(new win.PointerEvent('pointerleave'));
      await sleep(900);
      const after = notch.dataset.island;
      const left = vitre.notchTools.timer.end;
      vitre.notchTools.timer = { end: 0, left: 0, length: 0 };
      return { rang, sounds, messages, hovered, gap, round, hit, after, left, sidebar: vitre.dock.state };`,
    v => [v.rang === 'alarm' && v.sounds === 1 && v.messages === 0 && v.hovered === 'alarm' && v.gap >= 8 && v.round && v.hit && v.after !== 'alarm' && v.left === 0 && v.sidebar === 'hidden',
      `rang ${v.rang} with ${v.sounds} sound and ${v.messages} messages, under the pointer ${v.hovered}, ${v.gap}px from the edge, round ${v.round}, clickable ${v.hit}, after a click ${v.after}, sidebar ${v.sidebar}`]);

    // From an installer as from the build's own folder (issue #345).
    if (opts.built) await check('The ad blocker comes along and stops an advert', `
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const blocker = await until(() => AddonManager.getAddonByID('uBlock0@raymondhill.net'), 5000);
      const before = win.gBrowser.selectedTab, tab = win.gBrowser.addTrustedTab('${site}advert');
      try {
        win.gBrowser.selectedTab = tab;
        await until(() => /advert/.test(tab.label), 15000);
        const count = await until(() => Number(vitre.sidebar.shieldBtn.textContent.trim()), 5000);
        return { on: !!blocker?.isActive, title: tab.label, count: count || 0 };
      } finally {
        win.gBrowser.selectedTab = before;
        win.gBrowser.removeTab(tab, { animate: false });
      }`,
    v => [v.on && v.title === 'No advert' && v.count === 1, `there and on ${v.on}, the page says "${v.title}", the shield counts ${v.count}`], 30000);

    // The shield (issue #106) shows what the blocker stopped. A panel of Firefox's that hangs
    // from the sidebar keeps it open, and it folds once the panel closes, even though Firefox
    // then puts the focus back on the button.
    await check('Shield: the count shows, and the sidebar waits for a panel opened from it', `
      const { sidebar, dock } = vitre;
      const shield = sidebar.shieldBtn;
      const before = win.gBrowser.selectedTab;
      const tab = win.gBrowser.addTrustedTab('${site}');
      win.gBrowser.selectedTab = tab;
      await until(() => vitre.model.active()?.url === '${site}', 8000);
      sidebar.setBlocked({ count: '12' });
      const shown = !shield.hidden && shield.textContent.trim() === '12';
      const patience = vitre.settings.get('sidebar.hideDelay') + 500;
      dock.peek();
      await sleep(300);
      const panel = doc.createXULElement('panel');
      const inside = doc.createElement('button');
      inside.textContent = 'In the panel';
      panel.append(inside);
      doc.getElementById('mainPopupSet').append(panel);
      try {
        shield.focus({ focusVisible: false });
        const open = new Promise(r => panel.addEventListener('popupshown', r, { once: true }));
        panel.openPopup(shield, 'after_start');
        await Promise.race([open, sleep(5000)]);
        inside.focus();
        sidebar.el.dispatchEvent(new win.PointerEvent('pointerleave'));
        await sleep(patience);
        const held = dock.state;
        const closed = new Promise(r => panel.addEventListener('popuphidden', r, { once: true }));
        panel.hidePopup();
        await Promise.race([closed, sleep(5000)]);
        const refocused = await until(() => doc.activeElement === shield || dock.state === 'hidden', 2000) && doc.activeElement === shield;
        await until(() => dock.state === 'hidden', 5000);
        const folds = dock.state === 'hidden';
        sidebar.setBlocked(null);
        return { shown, held, refocused, folds, gone: shield.hidden };
      } finally {
        panel.remove();
        dock.hide();
        win.gBrowser.selectedTab = before;
        win.gBrowser.removeTab(tab, { animate: false });
      }`,
    v => [v.shown && v.held === 'peek' && v.refocused && v.folds && v.gone, `count shown ${v.shown}, with a panel open ${v.held}, focus back on the shield ${v.refocused}, folds after it closes ${v.folds}, no blocker no shield ${v.gone}`]);

    // Clear icons (issue #135): site icons are symbols in the text colour on clear tiles, and the
    // open notch is the sidebar's glass, so both follow light and dark.
    await check('Notch icons: one tone on clear glass, in light and dark', `
      const notch = vitre.dock.notch;
      const theme = vitre.settings.get('appearance.theme');
      const seen = {};
      const pin = vitre.model.active().id;
      vitre.host.tabs.setNotch(pin, true);
      vitre.dock.hide();
      notch.dispatchEvent(new win.PointerEvent('pointerenter'));
      try {
        for (const t of ['light', 'dark']) {
          vitre.settings.set('appearance.theme', t);
          await until(() => notch.querySelector('.vt-island-tab .vt-glyph') && !notch.getAnimations().length, 5000);
          const tabs = [...notch.querySelectorAll('.vt-island-tab')];
          const glyphs = tabs.map(el => el.querySelector('.vt-glyph'));
          const text = win.getComputedStyle(notch).color;
          const glass = win.getComputedStyle(notch, '::after');
          seen[t] = { kind: notch.dataset.island, all: tabs.length > 0 && glyphs.every(g => g && win.getComputedStyle(g).backgroundColor === text && win.getComputedStyle(g).maskImage.includes('data:image/png')),
            text, glass: glass.backgroundImage, shown: glass.opacity === '1' };
        }
      } finally {
        notch.dispatchEvent(new win.PointerEvent('pointerleave'));
        vitre.host.tabs.setNotch(pin, false);
        vitre.settings.set('appearance.theme', theme);
      }
      return seen;`,
    v => [v.light.all && v.dark.all && v.light.shown && v.dark.shown && v.light.text !== v.dark.text && v.light.glass !== v.dark.glass,
      `every icon a symbol ${v.light.all && v.dark.all}, ${v.light.text} in light and ${v.dark.text} in dark, on the sidebar's glass ${v.light.shown && v.dark.shown && v.light.glass !== v.dark.glass}`]);

    // Site icons in the tab list take the text colour, so a dark one shows on a dark sidebar
    // (issue #139), and the setting gives them their own colours back.
    await check('Site icons: one tone in the tab list, or their own colours', `
      const bar = vitre.sidebar.el;
      const theme = vitre.settings.get('appearance.theme');
      const read = () => [...bar.querySelectorAll('.vt-tab-icon')].map(i => { const s = win.getComputedStyle(i); return { on: s.maskImage.includes('data:image/'), fits: s.backgroundColor === s.color, color: s.color }; });
      const seen = {};
      try {
        await until(() => read().length && read().every(i => i.on), 5000);
        for (const t of ['light', 'dark']) { vitre.settings.set('appearance.theme', t); seen[t] = read(); }
        vitre.settings.set('appearance.siteIcons', 'colour');
        seen.colour = read();
      } finally {
        vitre.settings.reset('appearance.siteIcons');
        vitre.settings.set('appearance.theme', theme);
      }
      return { n: seen.light.length, clear: ['light', 'dark'].every(t => seen[t].length && seen[t].every(i => i.on && i.fits)), follows: seen.light[0]?.color !== seen.dark[0]?.color, colour: seen.colour.every(i => !i.on) };`,
    v => [v.n > 0 && v.clear && v.follows && v.colour, `${v.n} icons, in the text colour ${v.clear}, follow the theme ${v.follows}, own colours when asked ${v.colour}`]);

    // The logo's light made a blur of the symbol worked out from its pixels (issue #286).
    await check('A page of the browser has the logo as a drawing in one tone', `
      const before = win.gBrowser.selectedTab, own = win.gBrowser.addTrustedTab('about:addons');
      const icon = () => [...vitre.sidebar.el.querySelectorAll('.vt-tab-icon')].find(i => i.src?.startsWith('chrome://branding/'));
      try {
        win.gBrowser.selectedTab = own;
        await until(() => icon()?.classList.contains('vt-glyph'), 5000);
        return { drawn: !!icon() && win.getComputedStyle(icon()).maskImage.includes('data:image/svg+xml') };
      } finally {
        win.gBrowser.selectedTab = before;
        win.gBrowser.removeTab(own);
      }`,
    v => [v.drawn, `its own drawing: ${v.drawn}`]);

    // A page that cannot be bookmarked hides the star and the shield, which used to stay there, on
    // top of the address (issue #137).
    await check('Hidden parts do not show', `
      const parts = [...vitre.root.querySelectorAll('[hidden]:not(.vt-st-reset)')];
      return { n: parts.length, shown: parts.filter(e => win.getComputedStyle(e).display !== 'none').map(e => String(e.className)) };`,
    v => [v.n > 0 && !v.shown.length, `${v.n} hidden, ${v.shown.length ? 'showing anyway: ' + v.shown.join(', ') : 'none of them showing'}`]);

    // High contrast (issue #138): every token a system colour, over an accent and a background
    // of the person's own, and all of it back afterwards. The probe is left out of Firefox's own
    // recolouring, so it shows what Vitre's rules say.
    await check('High contrast: the system colours, and the look back after it', `
      const root = vitre.root, bc = win.browsingContext, s = vitre.settings;
      const saved = ['appearance.accent', 'appearance.background', 'appearance.backgroundColor'].map(k => [k, s.get(k)]);
      const probe = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
      probe.style.forcedColorAdjust = 'none';
      const colour = (parent, value) => { parent.append(probe); probe.style.backgroundColor = ''; probe.style.backgroundColor = value; const c = win.getComputedStyle(probe).backgroundColor; probe.remove(); return c; };
      const parts = [root, root.querySelector('.vt-sidebar'), vitre.dock.notch];
      const read = () => parts.map(p => ['--vt-text', '--vt-text-dim', '--vt-bg', '--vt-accent', '--vt-accent-contrast', '--vt-glass-rim-low'].map(t => colour(p, 'var(' + t + ')')).join(' '));
      try {
        s.set('appearance.accent', '#ff00aa'); s.set('appearance.backgroundColor', '#123456'); s.set('appearance.background', 'colour');
        await sleep(100);
        const before = read();
        bc.forcedColorsOverride = 'active';
        const on = await until(() => win.matchMedia('(forced-colors)').matches, 3000);
        await sleep(50);
        const want = ['CanvasText', 'CanvasText', 'Canvas', 'SelectedItem', 'SelectedItemText', 'CanvasText'].map(c => colour(root, c)).join(' ');
        const got = read();
        const lens = win.getComputedStyle(root.querySelector('.vt-sidebar'), '::before').display;
        bc.forcedColorsOverride = 'none';
        await until(() => !win.matchMedia('(forced-colors)').matches, 3000);
        await sleep(50);
        return { on: !!on, want, got, lens, changed: before[0] !== got[0], back: JSON.stringify(read()) === JSON.stringify(before) };
      } finally {
        bc.forcedColorsOverride = 'none';
        for (const [k, v] of saved) s.set(k, v);
      }`,
    v => [v.on && v.got.every(g => g === v.want) && v.lens === 'none' && v.changed && v.back,
      `on ${v.on}, system colours on the window, sidebar and notch ${v.got.every(g => g === v.want)}${v.got.every(g => g === v.want) ? '' : ` (${JSON.stringify(v.got)} for ${v.want})`}, no sheen ${v.lens === 'none'}, the look back after it ${v.back}`]);

    // Where the keyboard is (issue #264). A control shows it as a line around itself or a part of
    // itself, whatever shadow it has of its own. Fields have their caret and sliders their thumb,
    // which a script cannot read, and what the Tab key passes by is for the mouse.
    await check('Every control in the sidebar, the settings, Notes and History shows that it has the focus', `
      const CONTROLS = 'button:not(:disabled, [tabindex="-1"]), [role="tab"], [role="slider"], input:is([type="radio"], [type="checkbox"], [type="color"])';
      const lines = el => [el, ...el.querySelectorAll('*'), ...(el.localName === 'input' ? el.parentElement.parentElement.querySelectorAll('*') : [])]
        .some(part => { const st = win.getComputedStyle(part); return st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) >= 2 && st.opacity !== '0'; });
      const without = [], had = win.document.activeElement;
      let count = 0;
      const look = (name, area) => {
        for (const el of area.querySelectorAll(CONTROLS)) {
          if (!el.checkVisibility({ visibilityProperty: true })) continue;
          el.focus({ focusVisible: true, preventScroll: true });
          if (win.document.activeElement !== el) continue;
          count++;
          if (!lines(el)) without.push(name + ' ' + (el.getAttribute('aria-label') || el.textContent.trim() || el.className).slice(0, 24));
        }
      };
      const page = vitre.settingsPage;
      try {
        vitre.dock.toggle();
        await until(() => vitre.dock.state === 'docked', 2000);
        look('sidebar', vitre.root.querySelector('.vt-sidebar'));
        vitre.dock.toggle();
        page.open();
        await sleep(300);
        look('settings', page.element);
        for (const id of ['appearance', 'layout', 'notch']) { page.open(id); await sleep(150); look(id, page.element); }
        page.close();
        vitre.library.open('history');
        await sleep(200);
        look('history', vitre.root.querySelector('.vt-library'));
        vitre.library.close();
        vitre.pad.open();
        await sleep(300);
        look('notes', vitre.root.querySelector('.vt-pad'));
      } finally {
        page.close(); vitre.library.close(); vitre.pad.close();
        had?.focus?.();
      }
      return { count, without };`,
    v => [v.count > 80 && !v.without.length, `${v.count} controls, ${v.without.length ? `${v.without.length} without: ${v.without.slice(0, 6).join(', ')}` : 'all with a line'}`]);

    // Tab goes round in a window over the page (issue #266), with real presses: the browser moves
    // the focus between the ends.
    await check('Tab goes round in the settings, their panels, History and the notch\'s cards', `
      const keys = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor);
      keys.beginInputTransactionForTests(win);
      const shift = new win.KeyboardEvent('', { key: 'Shift', code: 'ShiftLeft', keyCode: 16 }), tab = new win.KeyboardEvent('', { key: 'Tab', code: 'Tab', keyCode: 9 });
      const left = [], page = vitre.settingsPage, had = win.document.activeElement;
      // Round once and a little more, each way.
      const round = async (name, el) => {
        for (const back of [false, true]) {
          (el.querySelector('input:not([type="radio"]), button') ?? el).focus();
          if (back) keys.keydown(shift);
          const seen = new Set();
          let steps = 0;
          for (; steps < 70 && el.contains(win.document.activeElement); steps++) {
            if (seen.has(win.document.activeElement) && steps > seen.size + 1) break;
            seen.add(win.document.activeElement);
            keys.keydown(tab); keys.keyup(tab);
          }
          if (back) keys.keyup(shift);
          if (!el.contains(win.document.activeElement) || !el.checkVisibility()) left.push(name + (back ? ' back' : '') + ' after ' + steps);
        }
      };
      try {
        page.open('appearance');
        await sleep(300);
        await round('settings', page.panel);
        const button = [...page.panel.querySelectorAll('button')].find(b => b.title === 'Colours of each part');
        button.focus(); button.click();
        await sleep(300);
        await round('colours', vitre.root.querySelector('.vt-cp'));
        page.close();
        await sleep(100);
        vitre.library.open('history');
        await sleep(300);
        await round('history', vitre.root.querySelector('.vt-library'));
        vitre.library.close();
        vitre.island.openCard('timer');
        await sleep(400);
        await round('timer', vitre.root.querySelector('.vt-island-card'));
      } finally {
        page.close(); vitre.library.close(); vitre.island.closeCard();
        had?.focus?.();
      }
      return { left };`,
    v => [!v.left.length, v.left.length ? 'left ' + v.left.join(', ') : 'four windows, both ways, and the focus stayed in each']);

    // The way to the tabs without a mouse (issue #268), with real presses.
    await check('F6 goes from the address bar to the tabs and the page, and Tab passes by what cannot be seen', `
      const keys = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor);
      keys.beginInputTransactionForTests(win);
      const shift = new win.KeyboardEvent('', { key: 'Shift', code: 'ShiftLeft', keyCode: 16 });
      const press = async (key, keyCode, back = false) => {
        const event = new win.KeyboardEvent('', { key, code: key, keyCode });
        if (back) keys.keydown(shift);
        keys.keydown(event); keys.keyup(event);
        if (back) keys.keyup(shift);
        await sleep(150);
      };
      const urlbar = doc.getElementById('urlbar'), sidebar = vitre.root.querySelector('.vt-sidebar');
      const where = () => {
        const at = win.document.activeElement;
        return urlbar.contains(at) ? 'bar' : sidebar.contains(at) ? 'sidebar' : at === vitre.dock.notch ? 'notch' : at === win.gBrowser.selectedBrowser ? 'page' : at?.id || at?.localName;
      };
      const tab = win.gBrowser.addTrustedTab('data:text/html,<title>Keys</title><input>'), before = win.gBrowser.selectedTab;
      const way = [], stops = [];
      try {
        win.gBrowser.selectedTab = tab;
        await until(() => !tab.hasAttribute('busy') && !vitre.model.home(), 3000);
        await sleep(200);
        vitre.addressBar.show({ focus: true });
        await sleep(200);
        for (let i = 0; i < 2; i++) { await press('F6', 117); way.push(where()); }
        vitre.dock.toggle();
        await until(() => vitre.dock.state === 'docked', 2000);
        vitre.addressBar.show({ focus: true });
        await sleep(200);
        for (const back of [false, true]) { await press('F6', 117, back); way.push(where()); }
        for (let i = 0; i < 5 && where() === 'bar'; i++) await press('Tab', 9);
        stops.push(where());
      } finally {
        if (vitre.dock.state === 'docked') vitre.dock.toggle();
        win.gBrowser.selectedTab = before;
        win.gBrowser.removeTab(tab);
      }
      return { way: way.join(' '), after: stops[0] };`,
    v => [v.way === 'notch page sidebar bar' && v.after === 'page', `from the bar: ${v.way}; Tab after the bar leads to the ${v.after}`]);

    // The focus stays on the notch, which says what the keys are at (island-keys.mjs).
    await check('The arrow keys open the notch and go through it, Enter opens a card, and Escape leads back', `
      const keys = Cc['@mozilla.org/text-input-processor;1'].createInstance(Ci.nsITextInputProcessor);
      keys.beginInputTransactionForTests(win);
      const press = async (key, keyCode, wait = 150) => {
        const event = new win.KeyboardEvent('', { key, code: key, keyCode });
        keys.keydown(event); keys.keyup(event);
        await sleep(wait);
      };
      const { island, dock: { notch } } = vitre, at = () => doc.getElementById(notch.getAttribute('aria-activedescendant'));
      const result = {}, seen = [];
      await quietNotch();
      const tab = win.gBrowser.addTrustedTab('${site}story'), before = win.gBrowser.selectedTab;
      try {
        win.gBrowser.selectedTab = tab;
        await until(() => vitre.model.active()?.title === 'Story', 3000);
        vitre.dock.focus();
        await press('ArrowDown', 40, 500);
        result.opened = island.state === 'peek' && doc.activeElement === notch && notch.getAttribute('role') === 'toolbar';
        const count = notch.querySelectorAll('.vt-island-body:not(.vt-island-leaving) > [data-act]').length;
        for (let i = 0; i < count; i++) { seen.push(at()?.getAttribute('aria-label')); await press('ArrowDown', 40, 40); }
        result.round = new Set(seen).size === count && at()?.getAttribute('aria-label') === seen[0];
        result.pin = at().dataset.act === 'pin';
        await press('Enter', 13, 500);
        result.pinned = at()?.dataset.act === 'tab' && at().getAttribute('aria-label') === 'Story' && island.state === 'peek';
        for (let i = 0; i < count && at()?.dataset.widget !== 'timer'; i++) await press('ArrowDown', 40, 40);
        await press('Enter', 13, 700);
        result.card = island.card === 'timer' && island.cardEl.contains(doc.activeElement) && island.cardEl !== doc.activeElement;
        await press('Escape', 27, 600);
        result.back = !island.card && doc.activeElement === notch && island.state !== 'peek' && notch.getAttribute('role') === 'button';
        await press('ArrowUp', 38, 400);
        result.last = at()?.getAttribute('aria-label') === seen.at(-1);
        await press('Escape', 27, 400);
        result.folded = island.state !== 'peek' && doc.activeElement === notch && !at();
        await press('ArrowDown', 40, 400);
        await press('Enter', 13, 400);
        result.page = doc.activeElement === win.gBrowser.selectedBrowser && island.state !== 'peek';
      } finally {
        island.closeCard();
        win.gBrowser.selectedTab = before;
        win.gBrowser.removeTab(tab);
      }
      return { result, seen };`,
    ({ result, seen }) => { const not = Object.keys(result).filter(k => !result[k]); return [!not.length, `${not.length ? `not: ${not.join(', ')}; ` : ''}went through ${seen.join(', ')}`]; });

    // Crystal glass (issue #48): with the sidebar open the lens redraws the background in
    // it and bends it at the edges. Hidden, the panel is not painted, and the map is kept so
    // the next open does no work mid-slide (issue #118).
    await check('Liquid edges: the lens is on while the sidebar shows, and ready again at once', `
      const root = vitre.root;
      vitre.dock.peek();
      await sleep(400);
      const lens = vitre.sidebar.el.querySelector('.vt-lens');
      const on = root.hasAttribute('data-vt-lens') && win.getComputedStyle(lens).display === 'block';
      const map = !!lens.querySelector('feImage')?.getAttribute('href');
      vitre.settings.set('appearance.lens', false);
      const off = !!await until(() => !root.hasAttribute('data-vt-lens'), 2000);
      vitre.settings.reset('appearance.lens');
      await sleep(150);
      vitre.dock.hide();
      await sleep(700);
      const before = lens.querySelector('feImage')?.getAttribute('href');
      const hidden = win.getComputedStyle(vitre.sidebar.el).visibility === 'hidden';
      vitre.dock.peek();
      await new Promise(r => win.requestAnimationFrame(r));
      const ready = root.hasAttribute('data-vt-lens') && lens.querySelector('feImage')?.getAttribute('href') === before;
      vitre.dock.hide();
      await sleep(700);
      return { on, map, off, hidden, ready };`,
    v => [v.on && v.map && v.off && v.hidden && v.ready, `on while shown ${v.on} with a map ${v.map}, setting off ${v.off}, not painted when hidden ${v.hidden}, ready with the same map on the next open ${v.ready}`]);

    // Sidebar motion (issue #118): peeking slides the page aside without resizing it, so a
    // heavy page is never laid out again on hover; docking resizes it once.
    await check('Sidebar motion: a peek slides the page without resizing it', `
      const page = doc.getElementById('tabbrowser-tabbox');
      const width = () => Math.round(page.getBoundingClientRect().width);
      const base = width();
      vitre.dock.peek({ focus: true });
      await sleep(700);
      const peekWidth = width(), slid = parseFloat(page.style.translate) > 0, peekCard = page.classList.contains('vt-page-peek');
      vitre.dock.hide();
      await sleep(900);
      const back = width() === base && !page.style.translate;
      vitre.settings.set('sidebar.autoHide', false);
      await sleep(900);
      const dockedWidth = width();
      vitre.settings.set('sidebar.autoHide', true);
      await sleep(900);
      return { base, peekWidth, slid, peekCard, back, dockedWidth };`,
    v => [v.peekWidth === v.base && v.slid && v.peekCard && v.back && v.dockedWidth < v.base,
      `page ${v.base}px wide, ${v.peekWidth}px while peeking and slid ${v.slid}, back in place ${v.back}, ${v.dockedWidth}px when docked`]);

    // The background (issue #100): Vitre paints its own behind the glass, so the window is
    // never see-through, and the Background setting changes it.
    await check('Vitre paints the background, and the window is never see-through', `
      const root = doc.documentElement;
      const cs = () => groundOf(win), isRoot = cs().position !== 'fixed';
      const painted = !isRoot || win.getComputedStyle(root).appearance === 'none';   // the system leaves the root's own colour out
      const own = { image: cs().backgroundImage.includes('radial-gradient'), solid: !/rgba\\(.*, 0\\)|transparent/.test(cs().backgroundColor) };
      vitre.settings.set('appearance.background', 'colour');
      vitre.settings.set('appearance.backgroundColor', '#336699');
      await sleep(100);
      const colour = root.dataset.vtBg === 'colour' && cs().backgroundColor === 'rgb(51, 102, 153)';
      vitre.settings.reset('appearance.background');
      vitre.settings.reset('appearance.backgroundColor');
      vitre.settingsPage.open('appearance');
      await sleep(300);
      const tiles = vitre.settingsPage.element.querySelectorAll('[data-bg]').length;
      vitre.settingsPage.close();
      await sleep(300);
      return { ...own, painted, colour, tiles, look: root.getAttribute('vitre-backdrop') };`,
    v => [v.image && v.solid && v.painted && v.colour && v.tiles === 7,
      `gradient ${v.image}, opaque ${v.solid}, painted ${v.painted}, colour follows the setting ${v.colour}, ${v.tiles} background tiles, glass ${v.look}`]);

    // A picture that comes with Vitre (issue #288), shown as a photo of the user's is.
    await check('Mist: a picture of its own as the background', `
      const root = doc.documentElement, s = vitre.settings;
      try {
        s.set('appearance.background', 'mist');
        const address = win.getComputedStyle(root).getPropertyValue('--vt-ground').match(/url\\("([^"]+mist\\.webp)"\\)/)?.[1];
        const picture = new win.Image();
        picture.src = address ?? '';
        await picture.decode().catch(() => {});
        vitre.settingsPage.open('appearance');
        await sleep(300);
        const tile = vitre.settingsPage.element.querySelector('[data-bg="mist"]');
        return { wide: picture.naturalWidth, as: root.dataset.vtBg, picked: tile?.getAttribute('aria-pressed') };
      } finally {
        s.reset('appearance.background');
        vitre.settingsPage.close();
        await sleep(300);
      }`,
    v => [v.wide >= 2560 && v.as === 'photo' && v.picked === 'true', `${v.wide} pixels wide, shown as a ${v.as}, its tile picked ${v.picked}`]);

    await check("Firefox's own menus open out of the pointer too, every time, and at once with animations off", `
      const { settings } = vitre, menu = doc.createXULElement('menupopup'), result = {};
      for (const label of ['One', 'Two', 'Three']) menu.append(Object.assign(doc.createXULElement('menuitem'), { label }));
      doc.getElementById('mainPopupSet').append(menu);
      const opened = async (x, y) => {
        const at = [win.mozInnerScreenX + x, win.mozInnerScreenY + y], shown = new Promise(r => menu.addEventListener('popupshown', r, { once: true }));
        menu.openPopupAtScreen(...at, true, new win.MouseEvent('contextmenu', { screenX: at[0], screenY: at[1] }));
        await shown;
        const drawn = menu.scrollBox, moves = drawn.getAnimations().length > 0, usable = menu.state === 'open';
        await Promise.all(drawn.getAnimations().map(a => a.finished));
        const from = drawn.style.transformOrigin.split(' ').map(parseFloat), right = from[0] > drawn.offsetWidth / 2, down = from[1] > drawn.offsetHeight / 2;
        menu.hidePopup(); await sleep(150);
        return [moves ? 'moves' : 'still', usable ? 'usable' : '', right ? 'right' : 'left', down ? 'bottom' : 'top'].join(' ');
      };
      try {
        settings.set('motion.mode', 'full');
        result.first = await opened(300, 200);
        result.again = await opened(300, 200);
        // Under Wayland the desktop alone knows where the window is, and turns the menu round by itself.
        result.turns = Services.appinfo.OS !== 'Linux' || Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).windowProtocol !== 'wayland';
        const screen = win.screen;
        if (result.turns) result.corner = await opened(screen.availLeft + screen.availWidth - win.mozInnerScreenX - 6, screen.availTop + screen.availHeight - win.mozInnerScreenY - 6);
        settings.set('motion.mode', 'off');
        result.off = await opened(300, 200);
      } finally { settings.reset('motion.mode'); menu.remove(); }
      return result;`,
    v => [v.first === 'moves usable left top' && v.again === v.first && (!v.turns || v.corner === 'moves usable right bottom') && v.off.startsWith('still usable'), JSON.stringify(v)]);

    await check('In the settings the mark slides to the chosen page, which comes in from its side of the list', `
      const { settings, settingsPage } = vitre, result = {};
      const mark = () => settingsPage.element.querySelector('.vt-st-navmark'), at = () => Math.round(mark().getBoundingClientRect().y);
      const go = async id => {
        const before = at(); settingsPage.show(id);
        const start = at(), side = Math.sign(parseFloat(win.getComputedStyle(settingsPage.body).translate.split(' ')[1]) || 0);
        await sleep(700);
        return [start === before ? 'slides' : 'jumps', side, mark().parentNode.dataset.page, settingsPage.panel.getAnimations({ subtree: true }).length].join(' ');
      };
      try {
        settings.set('motion.mode', 'full');
        settingsPage.open('layout'); await sleep(700);
        result.down = await go('about');
        result.up = await go('tabs');
        settingsPage.navItems[0].focus(); settingsPage.show('appearance'); await sleep(400);
        const faint = [];
        for (let i = 0; i < 9; i++) {
          doc.activeElement.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await sleep(33);
          if (i) faint.push(+win.getComputedStyle(settingsPage.body).opacity);
        }
        result.held = Math.min(...faint) + ' ' + mark().parentNode.dataset.page;
        settings.set('motion.mode', 'off');
        result.off = await go('about');
      } finally { settings.reset('motion.mode'); settingsPage.close(); await sleep(300); }
      return result;`,
    v => [v.down === 'slides 1 about 0' && v.up === 'slides -1 tabs 0' && v.held === '1 layout' && v.off === 'jumps 0 about 0', JSON.stringify(v)]);

    await check('Tabs pinned to the notch go where they are dragged, a playing one too, and Shift with the arrow keys moves them', `
      const { model, host, island, dock, settings } = vitre, notch = dock.notch, result = {}, mine = [];
      const principal = Services.scriptSecurityManager.getSystemPrincipal();
      const before = win.gBrowser.selectedTab, names = new Map();
      const order = () => model.all().filter(t => t.notch > 0).sort((a, b) => a.notch - b.notch).map(t => names.get(t.id) ?? '?').join('');
      const body = () => notch.querySelector('.vt-island-body:not(.vt-island-leaving)');
      const thing = name => [...body().children].find(el => names.get(el.dataset.tab) === name && el.dataset.act !== 'pin');
      const mid = el => { const r = el.getBoundingClientRect(); return { clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }; };
      const send = (type, at, on = doc.documentElement) => on.dispatchEvent(new win.PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 77, ...at }));
      const carry = async (name, to, look) => {
        const from = mid(thing(name));
        send('pointerdown', from, thing(name));
        send('pointermove', { ...from, clientY: from.clientY - 10 });
        send('pointermove', to());
        await sleep(350);
        const seen = look?.();
        send('pointerup', to());
        await sleep(700);
        return [order(), seen].filter(Boolean).join(' ');
      };
      const above = name => { const at = mid(thing(name)); return () => ({ ...at, clientY: at.clientY - 6 }); };
      try {
        for (const name of 'abcd') {
          const tab = win.gBrowser.addTab('data:text/html,<title>' + name + '</title>', { triggeringPrincipal: principal });
          mine.push(tab); await sleep(60);
          const id = model.all().at(-1).id; names.set(id, name);
          if (name !== 'd') host.tabs.setNotch(id, true);
        }
        win.gBrowser.selectedTab = mine[0];
        await quietNotch();
        island.reach(true);
        await until(() => notch.dataset.island === 'peek', 3000); await sleep(500);
        const gap = () => 'room ' + ['a', 'b'].every(n => parseFloat(thing(n).style.translate.split(' ')[1]) > 20);
        result.up = await carry('c', above('a'), gap);
        result.same = await carry('a', () => mid(thing('a')));
        const end = mid(body().querySelector('.vt-island-new'));
        result.down = await carry('c', () => ({ ...end, clientY: end.clientY - 30 }));
        result.off = await carry('b', () => ({ ...mid(thing('b')), clientX: 400 }), () => doc.querySelector('.vt-island-ghost')?.hasAttribute('data-off') ? 'faded' : 'whole');
        mine[3].setAttribute('soundplaying', 'true');
        win.gBrowser._tabAttrModified(mine[3], ['soundplaying']);
        await until(() => thing('d'), 3000); await sleep(400);
        result.playing = thing('d').className + ' ' + await carry('d', above('c'), () => 'room ' + (parseFloat(thing('c').style.translate.split(' ')[1]) > 20));
        const key = (k, shiftKey = false) => notch.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true }));
        key('ArrowDown'); key('ArrowDown', true); await sleep(400);
        result.byKey = order() + ' at ' + names.get(body().querySelector('.vt-at')?.dataset.tab);
        key('ArrowDown', true); await sleep(400); key('ArrowDown', true); await sleep(400);
        result.last = order();
        key('Escape');
        result.left = body().querySelectorAll('.vt-island-lifted').length + doc.querySelectorAll('.vt-island-ghost').length + [...body().children].filter(el => el.style.translate).length;
      } finally { island.reach(false); win.gBrowser.selectedTab = before; for (const tab of mine) win.gBrowser.removeTab(tab); await sleep(900); }
      return result;`,
    v => [v.up === 'cab room true' && v.same === 'cab' && v.down === 'abc' && v.off === 'ac faded' && v.playing === 'vt-island-now adc room true' && v.byKey === 'dac at a' && v.last === 'dca' && v.left === 0, JSON.stringify(v)]);

    await check('With more tabs than fit the list fades where it goes on, and New tab stays in view', `
      const { sidebar, dock } = vitre, docked = dock.state === 'docked', added = [], result = {}, size = [win.outerWidth, win.outerHeight];
      const list = sidebar.scrollEl, button = sidebar.el.querySelector('.vt-sb-newtab');
      const top = el => el.getBoundingClientRect().top, bottom = el => el.getBoundingClientRect().bottom;
      const say = () => [list.dataset.more ?? 'all of it', win.getComputedStyle(list).maskImage === 'none' ? 'plain' : 'faded',
        bottom(button) <= top(sidebar.el.querySelector('.vt-sb-bottom')) ? 'in view' : 'gone'].join(', ');
      try {
        if (!docked) { dock.toggle(); await sleep(700); }
        await sleep(200);
        result.few = say() + (Math.abs(top(button) - bottom(sidebar.listEl.lastElementChild)) < 6 ? ', under the last tab' : ', apart');
        const principal = Services.scriptSecurityManager.getSystemPrincipal();
        for (let i = 0; i < 4; i++) added.push(win.gBrowser.addTab('data:text/html,<title>few ' + i + '</title>', { triggeringPrincipal: principal, skipAnimation: true }));
        await sleep(900);
        win.gBrowser.removeTab(added.shift(), { animate: false });   // the others glide up, and all of them still fit
        const seen = new Set();
        for (let i = 0; i < 30; i++) { await new Promise(done => win.requestAnimationFrame(done)); seen.add(say() + ', ' + win.getComputedStyle(list).overflowY); }
        await sleep(700); seen.add(say() + ', ' + win.getComputedStyle(list).overflowY); result.closing = [...seen].join(' then ');
        for (let i = 0; i < 40; i++) added.push(win.gBrowser.addTab('data:text/html,<title>' + i + '</title>', { triggeringPrincipal: principal, skipAnimation: true }));
        await until(() => list.dataset.more === 'end', 4000); result.many = say();
        list.scrollTop = 200; await until(() => list.dataset.more === 'start end', 2000); result.middle = say();
        list.scrollTop = 99999; await until(() => list.dataset.more === 'start', 2000); result.end = say();
        for (const tab of added.slice(0, 28)) win.gBrowser.pinTab(tab);
        win.resizeTo(900, 420); await until(() => win.innerHeight <= 430, 3000); await sleep(400);
        result.low = say() + (list.clientHeight >= 72 ? ', two tabs' : ', ' + list.clientHeight + 'px of tabs') + (bottom(sidebar.el.querySelector('.vt-sb-bottom')) <= bottom(sidebar.el) ? '' : ', too tall');
        win.resizeTo(...size); await until(() => win.innerHeight > 430, 3000);
        for (const tab of added.splice(0)) win.gBrowser.removeTab(tab, { animate: false });
        await until(() => !list.dataset.more, 4000); result.after = say();
      } finally {
        if (win.outerHeight !== size[1]) win.resizeTo(...size);
        for (const tab of added) win.gBrowser.removeTab(tab, { animate: false }); if (!docked) { dock.toggle(); await sleep(500); } }
      return result;`,
    v => [v.few === 'all of it, plain, in view, under the last tab' && v.closing === 'all of it, plain, in view, visible' && v.many === 'end, faded, in view' && v.middle === 'start end, faded, in view' && v.end === 'start, faded, in view' && v.low.endsWith('faded, in view, two tabs') && v.after === 'all of it, plain, in view', JSON.stringify(v)]);

    await check('The sidebar scrolls to the active tab, and leaves the list to who scrolls it', `
      const { sidebar, dock } = vitre, docked = dock.state === 'docked', added = [], result = {}, was = win.gBrowser.selectedTab;
      const lists = { tabs: sidebar.scrollEl, pinned: sidebar.pinnedEl };
      const say = (list = lists.tabs) => {
        const row = list.querySelector('[aria-selected="true"]')?.getBoundingClientRect(), box = list.getBoundingClientRect();
        return row && row.top >= box.top - 1 && row.bottom <= box.bottom + 1 ? 'in view' : row ? 'out of view' : 'elsewhere';
      };
      const rest = async () => { let last = -1; await until(() => { const now = lists.tabs.scrollTop + lists.pinned.scrollTop, still = now === last; last = now; return still; }, 3000); await sleep(150); };
      const principal = Services.scriptSecurityManager.getSystemPrincipal();
      const add = (title, options) => { const tab = win.gBrowser.addTab('data:text/html,<title>' + title + '</title>', { triggeringPrincipal: principal, skipAnimation: true, ...options }); added.push(tab); return tab; };
      const choose = async (tab, list) => { win.gBrowser.selectedTab = tab; await sleep(250); await until(() => say(list) === 'in view', 4000); await rest(); };
      try {
        if (!docked) { dock.toggle(); await sleep(700); }
        for (let i = 0; i < 40; i++) add('t' + i);
        await sleep(600);
        await choose(add('newest')); result.opened = say();
        await choose(added[2]); result.up = say();
        if (docked || dock.state === 'docked') dock.toggle();
        await until(() => win.getComputedStyle(sidebar.el).visibility === 'hidden', 4000);
        win.gBrowser.selectedTab = added[30]; await sleep(300); result.whileHidden = say();   // before it shows
        dock.toggle(); await sleep(700);
        const before = lists.tabs.scrollTop; await choose(added[29]); result.inViewStays = lists.tabs.scrollTop === before;
        lists.tabs.dispatchEvent(new win.WheelEvent('wheel', { deltaY: -400, bubbles: true })); lists.tabs.scrollTo({ top: 0, behavior: 'instant' });
        add('in the background'); await sleep(500); result.byHand = lists.tabs.scrollTop === 0 ? 'left alone' : 'taken back';
        await choose(added[31]); result.next = say();
        for (const tab of added.slice(0, 28)) win.gBrowser.pinTab(tab);
        await sleep(600); await choose(added[27], lists.pinned); result.pinned = say(lists.pinned);
      } finally {
        win.gBrowser.selectedTab = was;
        for (const tab of added) win.gBrowser.removeTab(tab, { animate: false });
        if ((dock.state === 'docked') !== docked) { dock.toggle(); await sleep(500); }
      }
      return result;`,
    v => [v.opened === 'in view' && v.up === 'in view' && v.whileHidden === 'in view' && v.inViewStays && v.byHand === 'left alone' && v.next === 'in view' && v.pinned === 'in view', JSON.stringify(v)]);

    await check('The history fades at its end as long as there is more of it, also while it grows', `
      const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs');
      const { library } = vitre, result = {}, page = i => 'https://grows.example/' + i;
      try {
        await PlacesUtils.history.insertMany(Array.from({ length: 80 }, (_, i) => ({ url: page(i), title: 'Page ' + i, visits: [{ date: new Date(Date.now() - i * 3600000) }] })));
        library.open('history'); await sleep(900);
        const body = library.el.querySelector('.vt-lib-body'), most = () => body.scrollTopMax, wrong = [];
        for (let i = 0; i < 8; i++) {
          body.scrollTo({ top: most(), behavior: 'instant' }); await sleep(350);
          const more = body.scrollTop < most() - 20;   // the room under the last row is no more of it
          if (more !== (body.dataset.more ?? '').includes('end')) wrong.push(Math.round(body.scrollTop) + ' of ' + most() + ' says ' + body.dataset.more);
        }
        result.wrong = wrong; result.end = body.dataset.more;
      } finally {
        library.close(); await sleep(400);
        for (let i = 0; i < 80; i++) await PlacesUtils.history.remove(page(i));
      }
      return result;`,
    v => [!v.wrong.length && v.end === 'start', JSON.stringify(v)]);

    await check('An open Notes window makes way for the top bar when that is switched on', `
      const { pad, settings } = vitre, result = {};
      if (!pad.isOpen) { pad.toggle(); await sleep(700); }
      const el = doc.querySelector('.vt-pad'), top = () => Math.round(el.getBoundingClientRect().top), bar = () => Math.round(doc.querySelector('.vt-topbar').getBoundingClientRect().bottom);
      const head = el.querySelector('.vt-window-head'), at = { button: 0, pointerId: 78, clientX: 700, bubbles: true };
      const drag = async (to, left = 0) => {   // left: out from under the window's buttons
        const y = head.getBoundingClientRect().top + 8, was = head.setPointerCapture;
        head.setPointerCapture = () => {};
        head.dispatchEvent(new win.PointerEvent('pointerdown', { ...at, clientY: y }));
        for (const type of ['pointermove', 'pointerup']) head.dispatchEvent(new win.PointerEvent(type, { ...at, clientX: at.clientX - left, clientY: y + to - top() }));
        delete head.setPointerCapture; await sleep(100);
      };
      try {
        await drag(-200, 200); const high = top();
        settings.set('layout.topBar', 'always'); await sleep(700);
        result.clear = high < bar() && top() >= bar() ? 'clear of it' : 'at ' + top() + ', bar to ' + bar() + ', was at ' + high;
        settings.reset('layout.topBar'); await sleep(500);
        await drag(150); const low = top();
        settings.set('layout.topBar', 'always'); await sleep(700);
        result.low = low === top() ? 'stays' : low + ' to ' + top();
      } finally { settings.reset('layout.topBar'); if (pad.isOpen) pad.toggle(); await sleep(500); }
      return result;`,
    v => [v.clear === 'clear of it' && v.low === 'stays', JSON.stringify(v)]);

    // Measured on the settings over a bright photo, which is the least there is under them (issue #312).
    await check('Words in the accent, and on what is chosen, read with every accent', `
      const { settings, settingsPage } = vitre, was = ['appearance.theme', 'appearance.accent'].map(k => [k, settings.get(k)]);
      const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), paint = canvas.getContext('2d', { willReadFrequently: true });
      canvas.width = canvas.height = 1;
      const colourOf = layers => { paint.clearRect(0, 0, 1, 1); for (const layer of layers) { paint.fillStyle = layer; paint.fillRect(0, 0, 1, 1); } return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const { contrast } = await import('chrome://browser/content/vitre/core/colour.mjs').catch(() => import('chrome://vitre/content/core/colour.mjs'));
      const least = {}, note = (what, ratio, by) => { if (!(least[what]?.ratio <= ratio)) least[what] = { ratio: Math.round(ratio * 10) / 10, by }; };
      try {
        settingsPage.open('appearance'); await sleep(500);
        const find = selector => settingsPage.element.querySelector(selector);
        for (const [theme, ground] of [['dark', 'rgb(66 66 68)'], ['light', 'rgb(232 233 235)']]) for (const accent of ['', '#0a84ff', '#5e5ce6', '#bf5af2', '#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#8e8e93']) {
          settings.set('appearance.theme', theme); settings.set('appearance.accent', accent); await sleep(260);
          const style = selector => win.getComputedStyle(find(selector));
          const chosen = style('.vt-st-seg input:checked + span'), page = style('.vt-st-navitem[aria-current="page"]'), by = theme + ' ' + (accent || 'none');
          note('heading', contrast(colourOf([style('.vt-st-grouphead').color]), colourOf([ground])), by);
          note('page', contrast(colourOf([page.color]), colourOf([ground, style('.vt-st-navmark').backgroundColor])), by);
          note('chosen', contrast(colourOf([chosen.color]), colourOf([ground, style('.vt-st-segmented').backgroundColor, chosen.backgroundColor])), by);
        }
      } finally { for (const [k, value] of was) settings.set(k, value); settingsPage.close(); await sleep(300); }
      return least;`,
    v => [v.heading.ratio >= 4.5 && v.page.ratio >= 4 && v.chosen.ratio >= 4.5, Object.entries(v).map(([what, { ratio, by }]) => `${what} ${ratio} at least, with ${by}`).join(', ')]);

    // Off in the profile of these checks, which read a look as soon as they have set it.
    await check('A new background or theme fades in, in one go, and its switch turns that off', `
      const s = vitre.settings, root = vitre.root, html = doc.documentElement, covers = [];
      const watch = new win.MutationObserver(list => { for (const { addedNodes } of list) for (const el of addedNodes) if (el.className === 'vt-look-was') covers.push([el.getBoundingClientRect().width === win.innerWidth, el.matches(':popover-open'), root.dataset.vtBg, root.dataset.vtTheme].join(' ')); });
      const gone = () => until(() => !root.querySelector('.vt-look-was') && !doc.querySelector('.vt-look-was'), 4000);
      watch.observe(root, { childList: true });
      try {
        s.set('motion.looks', true);
        s.set('appearance.theme', 'light'); s.set('appearance.background', 'mist');
        const held = html.dataset.vtBg ?? 'as it was';
        await until(() => html.dataset.vtBg === 'photo', 3000);
        const gone1 = !!(await gone()), first = covers.splice(0).join('; ');
        s.set('appearance.opacity', 0.31);
        const slid = root.style.getPropertyValue('--vt-glass-opacity');
        s.set('motion.looks', false);
        s.set('appearance.theme', 'dark');
        const off = root.dataset.vtTheme + ' ' + covers.length;
        return { held, first, gone: gone1, slid, off };
      } finally {
        s.set('motion.looks', false); watch.disconnect();
        for (const key of ['theme', 'background', 'opacity']) s.reset('appearance.' + key);
      }`,
    v => [v.held === 'as it was' && v.first === 'true true photo light' && v.gone && v.slid === '0.31' && v.off === 'dark 0', JSON.stringify(v)]);

    await check('A menu opens out of the point it was asked for at, over its own part of the background', `
      const { sidebar, dock, settings } = vitre, docked = dock.state === 'docked', result = {};
      const menu = () => sidebar.menu.element, item = () => [{ label: 'One', run() {} }, { label: 'Two', run() {} }];
      const opened = async (x, y, more) => {
        sidebar.menuBtn.click(); sidebar.menu.close();
        sidebar.menu.open(item(), x, y, more);
        await new Promise(r => win.requestAnimationFrame(() => win.requestAnimationFrame(r)));
        const el = menu(), moves = el.getAnimations().length > 0;
        await Promise.all(el.getAnimations().map(a => a.finished)); await sleep(60);
        const box = el.getBoundingClientRect(), style = win.getComputedStyle(el), [fromX, fromY] = style.transformOrigin.split(' ').map(parseFloat);
        const own = [el.style.getPropertyValue('--vt-x'), el.style.getPropertyValue('--vt-y')].join() === [-box.left + 'px', -box.top + 'px'].join();
        sidebar.menu.close();
        return [moves, own, Math.round(box.left + fromX), Math.round(box.top + fromY)].join(' ');
      };
      try {
        if (!docked) { dock.toggle(); await sleep(700); }
        settings.set('motion.mode', 'full');
        result.down = await opened(300, 200);
        result.up = await opened(300, 500, { above: true });
        result.corner = await opened(win.innerWidth - 20, win.innerHeight - 20);
        settings.set('motion.mode', 'off');
        result.off = await opened(300, 200);
        result.at = [win.innerWidth - 20, win.innerHeight - 20].join(' ');
      } finally { sidebar.menu?.close(); settings.reset('motion.mode'); if (!docked) { dock.toggle(); await sleep(500); } }
      return result;`,
    v => [v.down === 'true true 300 200' && v.up === 'true true 300 500' && v.corner === 'true true ' + v.at && v.off === 'false true 300 200', JSON.stringify(v)]);

    // Home (issue #55): a blank tab is the window with the address bar in the middle;
    // going to a page brings the page back and lets the bar go.
    await check('Home on a blank tab, page on a site', `
      const gb = win.gBrowser;
      const before = gb.selectedTab;
      const tab = gb.addTab('about:blank', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      gb.selectedTab = tab;
      const root = doc.documentElement;
      await until(() => root.hasAttribute('data-vt-home'), 5000);
      const panels = doc.getElementById('tabbrowser-tabpanels');
      const box = doc.getElementById('urlbar-container').getBoundingClientRect();
      const home = { on: root.hasAttribute('data-vt-home'), panels: win.getComputedStyle(panels).visibility,
        bar: root.dataset.vtUrlbar === 'shown', middle: box.top > win.innerHeight * 0.3 && box.top < win.innerHeight * 0.6 };
      tab.linkedBrowser.fixupAndLoadURIString('about:robots', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      await until(() => !root.hasAttribute('data-vt-home'), 8000);
      const away = !root.hasAttribute('data-vt-home') && win.getComputedStyle(panels).visibility === 'visible';
      // Its place is gone with the home page, so it does not fade out at the top (issue #341).
      const bar = doc.getElementById('urlbar'), seen = [];
      const watch = async () => { for (let i = 0; i < 6; i++) { await new Promise(done => win.requestAnimationFrame(done)); seen.push(Number(win.getComputedStyle(bar).opacity)); } };
      gb.selectedTab = gb.addTab('about:blank', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      await until(() => root.hasAttribute('data-vt-home') && win.getComputedStyle(bar).opacity === '1', 5000);
      const blank = gb.selectedTab;
      gb.selectedTab = tab;
      await watch();
      gb.selectedTab = before;
      gb.removeTab(blank, { animate: false });
      gb.removeTab(tab, { animate: false });
      return { ...home, away, seen: Math.max(...seen.slice(1)) };`,
    v => [v.on && v.panels === 'hidden' && v.bar && v.middle && v.away && v.seen === 0,
      `home ${v.on}, page ${v.panels}, bar in ${v.bar}, in the middle ${v.middle}, page back on a site ${v.away}, the bar seen after home ${v.seen}`]);

    // Firefox pales the hint twice over, to a third of the text (issue #394).
    await check('The hint in the address bar is as strong as those of Vitre', `
      const hint = win.getComputedStyle(doc.getElementById('urlbar-input'), '::placeholder');
      return { opacity: hint.opacity, colour: hint.color };`,
    v => [v.opacity === '1' && Number(/\/ ([\d.]+)\)$/.exec(v.colour)?.[1]) >= 0.7, `${v.colour}, times ${v.opacity}`]);

    // On a page nothing unseen may lie over it (issue #128): every point along its top, where
    // the hidden toolbar is, must belong to the page. The window buttons come in when asked.
    await check('Hidden toolbar leaves the page its clicks', `
      const gb = win.gBrowser;
      const before = gb.selectedTab;
      const autoHide = vitre.settings.get('sidebar.autoHide');
      vitre.settings.set('sidebar.autoHide', true);
      const tab = gb.addTab('about:robots', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      gb.selectedTab = tab;
      const root = doc.documentElement;
      await until(() => !root.hasAttribute('data-vt-home') && tab.linkedBrowser.currentURI.spec === 'about:robots', 8000);
      tab.linkedBrowser.focus();
      vitre.dock.hide();
      vitre.addressBar.hide();
      await sleep(400);
      const taken = new Set();
      let points = 0;
      for (let y = 14; y < 90; y += 6) for (let x = 12; x < win.innerWidth - 12; x += 12) {
        points++;
        const el = doc.elementFromPoint(x, y);
        if (el?.localName !== 'browser') taken.add(el ? el.id || el.className || el.localName : 'nothing');
      }
      const box = doc.querySelector('#nav-bar .titlebar-buttonbox-container');
      const rest = Math.round(box?.getBoundingClientRect().width ?? 0);
      root.dataset.vtControls = 'shown';
      const shown = Math.round(box?.getBoundingClientRect().width ?? 0), buttons = [...box?.querySelectorAll('.titlebar-button') ?? []].filter(b => b.getClientRects().length).length;
      delete root.dataset.vtControls;
      gb.selectedTab = before;
      gb.removeTab(tab, { animate: false });
      vitre.settings.set('sidebar.autoHide', autoHide);
      return { points, taken: [...taken].slice(0, 5), rest, shown, buttons };`,
    v => [v.taken.length === 0 && v.rest < 10 && (!v.shown || v.shown >= v.buttons * 38),   // GNOME has the X alone
      `${v.points} points${v.taken.length ? `, taken by ${v.taken.join(', ')}` : ', all the page\'s'}, ${v.buttons} window buttons ${v.rest} px wide at rest and ${v.shown} px at their corner`]);

    // Nothing lies over the buttons of the window while they are seen (issue #355): not the strip that
    // comes in for moving it, and no panel. In a full window the X is pressed in the corner too.
    await check('The window\'s buttons take every press on them, whatever else is there', `
      const gb = win.gBrowser, before = gb.selectedTab, root = doc.documentElement, over = [], full = root.getAttribute('sizemode') === 'maximized';
      const box = doc.querySelector('#nav-bar .titlebar-buttonbox-container');
      const autoHide = vitre.settings.get('sidebar.autoHide');
      vitre.settings.set('sidebar.autoHide', true);
      const tab = gb.addTab('about:robots', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      gb.selectedTab = tab;
      await until(() => !root.hasAttribute('data-vt-home') && tab.linkedBrowser.currentURI.spec === 'about:robots', 8000);
      vitre.dock.hide();
      // While they are away Firefox has to go on painting them, small: else Windows takes a press on
      // the page where they were for one on them. It does not paint what is clear and takes no pointer.
      await until(() => root.dataset.vtControls !== 'shown', 2000);
      const painted = win.getComputedStyle(box).pointerEvents !== 'none' && box.getBoundingClientRect().height > 0;
      const seen = el => el && el.getClientRects().length > 0;
      const look = name => {
        root.dataset.vtControls = 'shown';
        root.dataset.vtHandle = 'in';
        for (const el of [...box.querySelectorAll('.titlebar-button')].filter(seen)) {
          const { left, top, width, height } = el.getBoundingClientRect(), it = doc.elementFromPoint(left + width / 2, top + height / 2);
          if (!el.contains(it)) over.push(name + ': ' + (it?.className || it?.localName));
        }
      };
      const { width } = (look('a page'), box.getBoundingClientRect());
      vitre.openSettings();
      await until(() => vitre.settingsPage.isOpen, 2000);
      look('settings');
      await vitre.settingsPage.close();
      vitre.pad.open();
      await sleep(500);
      look('notes');
      const pad = vitre.root.querySelector('.vt-pad').getBoundingClientRect(), last = box.getBoundingClientRect();
      const apart = pad.right <= last.left || pad.top >= last.bottom;
      vitre.pad.close();
      vitre.openWelcome();
      await sleep(400);
      look('the tour');
      vitre.welcome?.close();
      await until(() => !vitre.welcome, 3000);
      if (!full) win.maximize();
      await until(() => root.getAttribute('sizemode') === 'maximized', 3000);
      await sleep(200);
      look('a full window');
      const corner = doc.elementFromPoint(win.innerWidth - 1, 0), closes = !!corner?.closest('.titlebar-close');
      if (!full) win.restore();
      delete root.dataset.vtControls;
      delete root.dataset.vtHandle;
      gb.selectedTab = before;
      gb.removeTab(tab, { animate: false });
      vitre.settings.set('sidebar.autoHide', autoHide);
      await sleep(300);
      return { width: Math.round(width), buttons: [...box?.querySelectorAll('.titlebar-button') ?? []].filter(seen).length, over, apart, closes, painted, there: seen(box), corner: corner?.className };`,
    v => [!v.there || (v.over.length === 0 && v.width >= v.buttons * 38 && v.apart && v.closes && v.painted),
      `${v.buttons} of them, ${v.width} px wide, painted while away ${v.painted}, ${v.over.length ? `under ${v.over.join(', ')}` : 'over everything'}, the notes beside them ${v.apart}, the corner closes ${v.closes} (${v.corner})`]);

    // The launcher's list (issue #129) opens in one piece and stays where it opened while you
    // type: its rows are inside the panel, in order and never over each other.
    await check('Launcher list holds still while typing', `
      const gb = win.gBrowser;
      const layout = vitre.settings.get('launcher.layout');
      const sys = Services.scriptSecurityManager.getSystemPrincipal();
      const tabs = Array.from({ length: 14 }, () => gb.addTab('about:robots', { triggeringPrincipal: sys }));
      const L = vitre.launcher;
      const look = () => {
        const panel = L.element.querySelector('.vt-ln-panel').getBoundingClientRect();
        const stage = L.element.querySelector('.vt-ln-stage').getBoundingClientRect();
        const rows = [...L.element.querySelectorAll('.vt-ln-item')].map(el => el.getBoundingClientRect()).filter(r => r.bottom > stage.top && r.top < stage.bottom);
        return { x: panel.left, y: panel.top, height: panel.height, rows: rows.length,
          inside: rows.every(r => r.left >= panel.left && r.right <= panel.right),
          apart: rows.every((r, i) => !i || r.top >= rows[i - 1].bottom - 0.5),
          fits: panel.bottom <= win.innerHeight };
      };
      try {
        vitre.settings.set('launcher.layout', 'list');
        await L.open();
        await sleep(700);
        const open = look();
        const last = L.items.length - 1;
        L.setIndex(last);
        const row = L.items[last].getBoundingClientRect(), box = L.element.querySelector('.vt-ln-stage').getBoundingClientRect();
        const reached = row.top >= box.top && row.bottom <= box.bottom;
        L.input.value = 'no tab is called this';
        L.input.dispatchEvent(new win.Event('input'));
        const none = look();
        L.input.value = '';
        L.input.dispatchEvent(new win.Event('input'));
        const again = look();
        return { open, none, again, reached, still: none.x === open.x && none.y === open.y && again.y === open.y };
      } finally {
        await L.close({ animate: false });
        vitre.settings.set('launcher.layout', layout);
        for (const tab of tabs) gb.removeTab(tab, { animate: false });
      }`,
    v => [v.still && v.reached && v.none.rows === 0 && [v.open, v.again].every(l => l.inside && l.apart && l.fits && l.rows > 5),
      `${v.open.rows} rows inside ${v.open.inside}, apart ${v.open.apart}, stays put ${v.still}, last row reached ${v.reached}`]);

    // A tab that gets its page changes icon while the one before it is loading. Each has to get its
    // own symbol, and not the one the tab had (issue #165). Firefox decodes them in a process that
    // closes again when it has nothing to do, so the first ones wait for it to start: seconds on a slow machine.
    await check('An icon that changes fast gets its own symbol', `
      const glass = [...doc.querySelectorAll('link')].find(l => l.href.endsWith('/ui/glass.css')).href;
      const { showSiteIcon } = win.ChromeUtils.importESModule(glass.replace('glass.css', 'site-icon.mjs'), { global: 'current' });
      const icon = (d, n) => 'moz-remote-image://?url=' + encodeURIComponent('data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="' + d + '"/><!--' + n + '--></svg>')) + '&height=64&width=64&colorScheme=dark';
      let slowest = 0;
      const symbol = async (...sources) => {
        const img = doc.createElementNS('http://www.w3.org/1999/xhtml', 'img'), began = Date.now();
        vitre.root.append(img);
        for (const src of sources) { showSiteIcon(img, { icon: src }); await sleep(1); }
        await until(() => img.classList.contains('vt-glyph'), 15000);
        slowest = Math.max(slowest, Date.now() - began);
        const found = img.style.getPropertyValue('--vt-glyph');
        img.remove();
        return found;
      };
      const first = icon('M2 2h28v6H2z', 0), second = n => icon('M12 2h8v28h-8z', n);
      const old = await symbol(first), right = await symbol(second('alone'));
      const found = await Promise.all(Array.from({ length: 40 }, (_, n) => symbol(first, second(n))));
      return { came: !!old && !!right, differ: old !== right, wrong: found.filter(f => f !== right).length, of: found.length, slowest };`,
    v => [v.came && v.differ && v.wrong === 0, `both came ${v.came}, ${v.wrong} of ${v.of} wrong, the slowest after ${v.slowest} ms`]);

    // Every look of the launcher (issue #165): its tabs are on the panel and apart, an arrow key
    // moves the marker, and a tab closed from it leaves the others in place.
    await check('Launcher looks place, aim and close tabs', `
      const gb = win.gBrowser;
      const layout = vitre.settings.get('launcher.layout');
      const sys = Services.scriptSecurityManager.getSystemPrincipal();
      const tabs = Array.from({ length: 17 }, () => gb.addTab('about:robots', { triggeringPrincipal: sys, skipAnimation: true }));
      const L = vitre.launcher;
      const box = el => el.getBoundingClientRect();
      const apart = (a, b) => Math.hypot(a.x + a.width / 2 - b.x - b.width / 2, a.y + a.height / 2 - b.y - b.height / 2);
      const faults = [];
      try {
        // The dial after the others too, which leave nothing of theirs on it.
        for (const look of ['circle', 'cards', 'ring', 'list', 'circle']) {
          vitre.settings.set('launcher.layout', look);
          await L.open();
          await sleep(700);
          const panel = box(L.element.querySelector('.vt-ln-panel'));
          const seen = L.items.map(box).filter(r => r.top < panel.bottom);
          if (!seen.every(r => r.left >= panel.left && r.right <= panel.right && r.top >= panel.top)) faults.push(look + ': a tab is off the panel');
          if (seen.some((a, i) => seen.some((b, j) => i < j && apart(a, b) < Math.min(a.width, a.height) - 1))) faults.push(look + ': tabs overlap');
          L.setIndex(3);
          await sleep(400);
          const spot = box(L.element.querySelector('.vt-ln-spot')), at = box(L.items[3]);
          if (apart(spot, at) > 3) faults.push(look + ': the marker is not on its tab');
          const nameless = L.items.find(el => !el.getAttribute('aria-label')?.startsWith(vitre.model.get(el.dataset.id).title));
          if (nameless) faults.push(look + ': a screen reader says "' + nameless.getAttribute('aria-label') + '" for ' + vitre.model.get(nameless.dataset.id).title);
          const count = L.items.length;
          L.closeTab(L.items.findIndex(el => vitre.model.get(el.dataset.id).url === 'about:robots'));
          if (!(await until(() => L.items.length === count - 1, 2000))) faults.push(look + ': closing left ' + L.items.length + ' of ' + count);
          await L.close({ animate: false });
          if (L.element.querySelector('.vt-ln-item, .vt-goo')) faults.push(look + ': something is left behind');
        }
        return { faults };
      } finally {
        await L.close({ animate: false });
        vitre.settings.set('launcher.layout', layout);
        for (const tab of tabs) if (tab.isConnected && !tab.closing) gb.removeTab(tab, { animate: false });
      }`,
    v => [v.faults.length === 0, v.faults.join(', ') || 'circle, ring, list and cards']);

    // The Round 6 sidebar (issue #84): Back follows Firefox, the address pill names the
    // site, and the window buttons sit in the sidebar while Firefox's own step aside.
    await check('Sidebar navigation, address and window buttons', `
      const sb = vitre.sidebar;
      // Docked rather than a peek, which folds itself away on a timer.
      const autoHide = vitre.settings.get('sidebar.autoHide');
      vitre.settings.set('sidebar.autoHide', false);
      await sleep(300);
      const box = doc.querySelector('#nav-bar .titlebar-buttonbox-container');
      const result = {
        back: sb.el.querySelector('[title="Back"]')?.disabled === !win.gBrowser.canGoBack,
        address: sb.addressText?.textContent ?? '',
        winbtns: sb.el.querySelectorAll('.vt-winbtn').length,
        firefoxButtons: Math.round(box?.getBoundingClientRect().width ?? 0),
        bottom: sb.el.querySelectorAll('.vt-sb-bottom button').length,
      };
      vitre.settings.set('sidebar.autoHide', autoHide);
      await sleep(300);
      return result;`,
    v => [v.back && v.address.length > 0 && v.winbtns === 3 && v.firefoxButtons < 10 && v.bottom >= 3,
      `back in step ${v.back}, address "${v.address}", ${v.winbtns} window buttons, Firefox's ${v.firefoxButtons} px wide, ${v.bottom} buttons at the foot`]);

    if (opened) {
      await always('Closed tab leaves the tab model', `
        const { tab, ids, size } = win.__vitreSmoke;
        delete win.__vitreSmoke;
        win.gBrowser.removeTab(tab, { animate: false });
        await until(() => vitre.model.size === size && !ids.some(id => vitre.model.get(id)), 5000);
        vitre.dock.hide();
        await sleep(400);
        return { size, after: vitre.model.size, left: ids.filter(id => vitre.model.get(id)).length };`,
      v => [v.after === v.size && v.left === 0, `${v.after} tabs after closing, expected ${v.size}`]);
    }

    // The tabs in use stay loaded (issue #226), as many as there are.
    await check('Going round a dozen tabs loads none of them again', `
      const g = win.gBrowser, before = g.selectedTab, tabs = Array.from({ length: 13 }, (_, i) => g.addTrustedTab('data:text/html,<title>Round ' + i + '</title>'));
      let loads = 0;
      const count = e => { if (e.detail.changed.includes('busy') && e.target.hasAttribute('busy')) loads++; };
      try {
        await until(() => tabs.every(t => t.label.startsWith('Round') && !t.hasAttribute('busy')), 15000);
        g.tabContainer.addEventListener('TabAttrModified', count);
        for (let i = 0; i < 26; i++) { g.selectedTab = tabs[(i * 5) % 13]; await sleep(40); }
        await sleep(300);
        return { loads, unloaded: tabs.filter(t => t.hasAttribute('pending')).length, memory: Math.round(vitre.host.memory) };
      } finally {
        g.tabContainer.removeEventListener('TabAttrModified', count);
        g.selectedTab = before;
        for (const t of tabs) g.removeTab(t, { animate: false });
      }`,
    v => [v.loads === 0 && v.unloaded === 0 && v.memory > 0, `${v.loads} pages loaded again, ${v.unloaded} tabs unloaded, with ${v.memory} GB`]);

    // More tabs at once than may stay loaded (issue #144): each gets its page first, and the
    // ones over the limit are unloaded after that, with their address kept.
    await check('Tabs over the limit load before they are unloaded', `
      const g = win.gBrowser, KEY = 'memory.maxLoaded', was = vitre.settings.get(KEY);
      vitre.settings.set(KEY, 2);
      const urls = [1, 2, 3, 4, 5].map(n => '${site}?tab=' + n);
      const tabs = urls.map(url => g.addTrustedTab(url));
      const at = () => tabs.map(t => t.linkedBrowser.currentURI.spec);
      const unloaded = () => tabs.filter(t => t.hasAttribute('pending')).length;
      await until(() => at().every((u, i) => u === urls[i]) && unloaded() >= 3, 15000);
      const result = { kept: at().filter((u, i) => u === urls[i]).length, unloaded: unloaded() };
      const first = tabs.find(t => t.hasAttribute('pending')) ?? tabs[0], back = g.selectedTab;
      g.selectedTab = first;
      result.back = !!await until(() => first.linkedBrowser.contentTitle === 'Vitre smoke page' && !first.hasAttribute('pending'), 8000);
      g.selectedTab = back;
      for (const t of tabs) g.removeTab(t, { animate: false });
      vitre.settings.set(KEY, was);
      return result;`,
    v => [v.kept === 5 && v.unloaded >= 3 && v.back, `${v.kept} of 5 kept their page, ${v.unloaded} unloaded, one comes back when selected ${v.back}`]);

    // Nobody asked for a tab to be unloaded, so nothing may be lost by it (issue #380). Each page is one
    // that is to go, or one that is to stay.
    await check('A tab with something unsaved in it stays loaded, and one that only could have goes', `
      const g = win.gBrowser, KEY = 'memory.maxLoaded', was = vitre.settings.get(KEY), ASKS = 'addEventListener("beforeunload", e => e.preventDefault());';
      // With keys, as a page cannot tell a person's from these.
      const type = (at, text) => "for (const field of [...content.document." + at + "]) { field.focus(); const keys = Components.classes['@mozilla.org/text-input-processor;1'].createInstance(Components.interfaces.nsITextInputProcessor); keys.beginInputTransactionForTests(field.ownerDocument.defaultView); for (const key of '" + text + "') { const press = new content.KeyboardEvent('', { key }); keys.keydown(press); keys.keyup(press); } }";
      const PAGES = {
        plain: ['<p>Words</p>', '', false],
        listens: ['<script>addEventListener("beforeunload", () => {});</script>', '', false],
        asks: ['<script>' + ASKS + '</script>', '', true],
        asksLate: ['<script>' + ASKS + '</script>', 'content.setTimeout(() => { const end = Date.now() + 2500; while (Date.now() < end); }, 150);', true],
        message: ['<div contenteditable></div>', type('querySelectorAll("div")', 'Dear Ada'), true],
        sent: ['<div contenteditable></div>', type('querySelectorAll("div")', 'Dear Ada') + 'content.document.querySelector("div").textContent = "";', false],
        given: ['<div contenteditable>Words of the page</div><textarea>And more</textarea>', '', false],
        // Editors that write every letter themselves, and fields whose page keeps what is in them.
        editor: ['<div contenteditable></div><script>document.querySelector("div").addEventListener("beforeinput", e => { e.preventDefault(); e.stopImmediatePropagation(); e.target.textContent += e.data; });</script>', type('querySelectorAll("div")', 'Dear Ada'), true],
        kept: ['<textarea oninput="this.defaultValue = this.value"></textarea>', type('querySelectorAll("textarea")', 'I agree'), true],
        comment: ['<textarea></textarea>', type('querySelectorAll("textarea")', 'I agree'), true],
        search: ['<input>', type('querySelectorAll("input")', 'cats'), false],
        form: ['<input><input>', type('querySelectorAll("input")', 'Ada'), true],
        filled: ['<input><input>', 'for (const field of content.document.querySelectorAll("input")) field.setUserInput("Ada");', false],
        frame: ['<iframe srcdoc="<textarea></textarea>"></iframe>', type('querySelector("iframe").contentDocument.querySelectorAll("textarea")', 'I agree'), true],
        shadow: ['<p></p><script>document.querySelector("p").attachShadow({ mode: "closed" }).innerHTML = "<textarea></textarea>";</script>', type('querySelector("p").openOrClosedShadowRoot.querySelectorAll("textarea")', 'I agree'), true],
      };
      const before = g.selectedTab, names = Object.keys(PAGES), tabs = names.map(name => g.addTrustedTab('data:text/html,' + encodeURIComponent('<title>' + name + '</title>' + PAGES[name][0])));
      const chat = g.addTrustedTab('${site}?tab=chat'), all = [...tabs, chat], loaded = tab => !tab.hasAttribute('pending');
      let site;
      try {
        await until(() => tabs.every((tab, i) => tab.label === names[i] && !tab.hasAttribute('busy')) && chat.label === 'Vitre smoke page', 15000);
        site = chat.linkedBrowser.contentPrincipal;
        // Whoever controls the browser from outside has every page let go.
        Services.prefs.setBoolPref('dom.disable_beforeunload', false);
        Services.prefs.setBoolPref('dom.require_user_interaction_for_beforeunload', false);
        Services.perms.addFromPrincipal(site, 'desktop-notification', Services.perms.ALLOW_ACTION);
        // Typed in the tab in front, as people do.
        for (const [i, tab] of tabs.entries()) {
          g.selectedTab = tab;
          await sleep(120);
          tab.linkedBrowser.messageManager.loadFrameScript('data:,' + encodeURIComponent('content.document.notifyUserGestureActivation();' + PAGES[names[i]][1]), false);
          await sleep(120);
        }
        g.selectedTab = before;
        vitre.settings.set(KEY, 1);
        await until(() => tabs.every((tab, i) => loaded(tab) === PAGES[names[i]][2]), 8000);
        await sleep(1500);
        const wrong = names.filter((name, i) => loaded(tabs[i]) !== PAGES[name][2]);
        const result = { wrong, chat: loaded(chat), gone: tabs.filter(tab => !loaded(tab)).length };
        // Somebody who presses "Unload tab" has seen what is in it. Only the page itself may object.
        const id = tab => vitre.model.all().find(t => t.title === tab.label).id;
        result.asked = await vitre.host.tabs.discard(id(tabs[names.indexOf('comment')]));
        result.objects = await vitre.host.tabs.discard(id(tabs[names.indexOf('asks')]));
        return result;
      } finally {
        if (site) Services.perms.removeFromPrincipal(site, 'desktop-notification');
        for (const pref of ['disable_beforeunload', 'require_user_interaction_for_beforeunload']) Services.prefs.clearUserPref('dom.' + pref);
        vitre.settings.set(KEY, was);
        for (const tab of all) g.removeTab(tab, { animate: false, skipPermitUnload: true });
      }`,
    v => [!v.wrong.length && v.chat && v.gone === 6 && v.asked === true && v.objects === false, JSON.stringify(v)], 60000);

    // Real key presses, so Firefox's own Ctrl+Tab handling would show up as well. The strip
    // order is first, a, b and the recently used order first, b, a: Firefox's next tab is a,
    // Vitre's is b.
    await client.run(PRELUDE + `
      const g = win.gBrowser;
      const sys = Services.scriptSecurityManager.getSystemPrincipal();
      const first = g.selectedTab;
      const a = g.addTab('about:blank', { triggeringPrincipal: sys });
      const b = g.addTab('about:blank', { triggeringPrincipal: sys });
      g.selectedTab = b; await sleep(150);
      g.selectedTab = first; await sleep(300);
      win.__vitreCtrlTab = { first, a, b };
      win.focus();`).catch(() => {});
    await client.send('WebDriver:PerformActions', { actions: [{ type: 'key', id: 'keyboard', actions: [
      { type: 'keyDown', value: '\uE009' }, { type: 'keyDown', value: '\uE004' }, { type: 'keyUp', value: '\uE004' }, { type: 'keyUp', value: '\uE009' },
    ] }] }).then(() => client.send('WebDriver:ReleaseActions')).catch(() => {});
    await check('Ctrl+Tab switches to the last used tab', `
      const { first, a, b } = win.__vitreCtrlTab;
      delete win.__vitreCtrlTab;
      await sleep(300);
      const active = win.gBrowser.selectedTab;
      const result = active === b ? 'last used' : active === a ? 'next in the strip' : active === first ? 'same' : 'other';
      win.gBrowser.selectedTab = first;
      for (const t of [a, b]) win.gBrowser.removeTab(t, { animate: false });
      return { result };`,
    v => [v.result === 'last used', `switched to the ${v.result} tab`]);

    // The address bar is hidden until Ctrl+L, and Escape sends it away again. On a page: on a
    // start page the bar is home and stays in.
    await client.run(PRELUDE + `
      const gb = win.gBrowser;
      win.__vtSmokeBack = gb.selectedTab;
      gb.selectedTab = gb.addTab('about:robots', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      await until(() => !doc.documentElement.hasAttribute('data-vt-home') && !gb.selectedBrowser.webProgress?.isLoadingDocument, 8000);
      await sleep(300);`, { timeout: 15000 });
    const keys = list => client.send('WebDriver:PerformActions', { actions: [{ type: 'key', id: 'keyboard', actions: list }] })
      .then(() => client.send('WebDriver:ReleaseActions')).catch(() => {});
    const urlbarState = `
      const root = doc.documentElement;
      return { mode: root.dataset.vtAddressbar ?? null, shown: root.dataset.vtUrlbar === 'shown',
        focused: doc.activeElement?.id === 'urlbar-input', top: Math.round(win.gBrowser.selectedBrowser.getBoundingClientRect().top),
        opacity: win.getComputedStyle(doc.getElementById('urlbar')).opacity };`;
    if (ours('Ctrl+L brings the address bar in')) await keys([{ type: 'keyDown', value: '\uE009' }, { type: 'keyDown', value: 'l' }, { type: 'keyUp', value: 'l' }, { type: 'keyUp', value: '\uE009' }]);
    const barIn = await check('Ctrl+L brings the address bar in', `await sleep(400);${urlbarState}`,
      v => [v.mode === 'auto' && v.shown && v.focused && v.opacity === '1', `mode ${v.mode}, shown ${v.shown}, focused ${v.focused}, opacity ${v.opacity}`]);
    await shot('address-bar');
    if (barIn) {
      for (let i = 0; i < 2; i++) await keys([{ type: 'keyDown', value: '\uE00C' }, { type: 'keyUp', value: '\uE00C' }]);
      await always('Escape sends it away and the page starts at the top', `await sleep(400);${urlbarState}`,
        v => [!v.shown && !v.focused && v.opacity === '0' && v.top === 0, `shown ${v.shown}, focused ${v.focused}, opacity ${v.opacity}, page top ${v.top}px`]);
    }
    await client.run(PRELUDE + `
      const gb = win.gBrowser; const page = gb.selectedTab;
      if (win.__vtSmokeBack) gb.selectedTab = win.__vtSmokeBack;
      if (page !== gb.selectedTab) gb.removeTab(page, { animate: false });
      delete win.__vtSmokeBack;`, { timeout: 15000 }).catch(() => {});

    // Memory that is only kept in case is given back by what nobody sees or hears (issue #380), and
    // that costs nothing: the page stays, and so does the one that Back shows at once.
    await check('Pages in the background give back memory and stay as they are', `
      const gb = win.gBrowser, front = gb.selectedTab, { processes } = vitre.host, own = Services.appinfo.processID, result = {};
      const open = path => gb.addTab('${site}' + path, { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) });
      const tab = open('story'), plays = open('voice'), other = gb.addTab('${site}form'.replace('127.0.0.1', 'localhost'), { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) });
      const pid = tab => tab.linkedBrowser.browsingContext.currentWindowGlobal?.osPid;
      const loaded = (tab, title) => until(() => tab.label === title && !tab.hasAttribute('busy'), 10000);
      try {
        await loaded(tab, 'Story'); await loaded(other, 'Form');
        gb.selectedTab = tab; await sleep(300);
        tab.linkedBrowser.loadURI(Services.io.newURI('${site}form'), { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) });
        await loaded(tab, 'Form');
        const entry = () => tab.linkedBrowser.browsingContext.sessionHistory.getEntryAtIndex(0);
        result.kept = await until(() => entry().isInBFCache, 5000);
        gb.selectedTab = front; await sleep(300);
        const all = await processes.list(), of = id => all.find(p => p.id === id);
        result.knows = of(own)?.isSeen && of(own).mb > 50 && of(pid(other))?.isSeen === false && !of(pid(other)).isBusy && of(pid(front))?.isSeen !== false;
        result.did = (await Promise.all([own, pid(tab), pid(other)].map(id => processes.tidy(id)))).join();
        result.gone = await processes.tidy(1);
        await sleep(300);
        result.stays = entry().isInBFCache;
        gb.selectedTab = tab; tab.linkedBrowser.gotoIndex(0);
        result.back = await loaded(tab, 'Story');
      } finally { gb.selectedTab = front; for (const t of [tab, plays, other]) gb.removeTab(t); }
      return result;`,
      v => [v.kept && v.knows && v.did === 'true,true,true' && v.gone === false && v.stays && v.back, JSON.stringify(v)], 40000);

    // The bookmark button opens a panel over the page with Firefox's own bookmarks, which follows
    // changes, opens folders in place, finds one by name and leaves nothing behind when it closes.
    await check('Bookmark panel follows Firefox bookmarks', `
      const panel = win.vitre.sidebar.bookmarks, button = win.vitre.sidebar.bookmarksBtn;
      const b = PlacesUtils.bookmarks;
      const folder = await b.insert({ parentGuid: b.toolbarGuid, type: b.TYPE_FOLDER, title: 'Vitre smoke folder' });
      await b.insert({ parentGuid: folder.guid, url: 'https://example.org/', title: 'Vitre smoke bookmark' });
      const mark = name => [...panel.gridEl.children].find(el => el.getAttribute('aria-label') === name);
      const result = { away: !panel.isOpen && !panel.gridEl.children.length };
      button.click();
      await until(() => mark('Vitre smoke folder'), 4000);
      result.focused = doc.activeElement === panel.searchEl;
      const spot = mark('Vitre smoke folder').getBoundingClientRect();
      mark('Vitre smoke folder').dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: spot.left + 10, clientY: spot.top + 10 }));
      const item = await until(() => doc.querySelector('#vitre-root .vt-menu .vt-menu-item'), 2000);
      await until(() => ![panel.el, item.closest('.vt-menu')].some(el => el.getAnimations().length), 5000);
      const at = item.getBoundingClientRect();
      result.menu = item.contains(doc.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2));
      win.vitre.sidebar.menu.close();
      mark('Vitre smoke folder')?.click();
      result.opened = !!await until(() => mark('Vitre smoke bookmark'), 4000);
      await until(() => !panel.el.getAnimations().length, 2000);
      const box = panel.el.getBoundingClientRect();
      result.small = box.width > 300 && box.width < win.innerWidth * 0.6 && box.height < win.innerHeight * 0.8 && box.top > 0;
      await win.vitre.host.bookmarks.rename(folder.guid, 'Vitre smoke renamed');
      result.renamed = !!await until(() => panel.titleEl.value === 'Vitre smoke renamed', 4000);
      await b.remove(folder.guid);
      result.removed = !!await until(() => panel.headEl.hidden && !mark('Vitre smoke renamed'), 4000);
      const deep = await b.insert({ parentGuid: b.unfiledGuid, url: 'https://example.net/', title: 'Vitre smoke elsewhere' });
      panel.searchEl.value = 'smoke else';
      panel.searchEl.dispatchEvent(new win.Event('input'));
      result.found = !!await until(() => panel.gridEl.children.length === 1 && mark('Vitre smoke elsewhere'), 4000);
      const cross = mark('Vitre smoke elsewhere').querySelector('.vt-mark-x');
      cross.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
      const pill = () => doc.querySelector('.vt-undo:not([hidden]) .vt-undo-action');
      result.crossed = !!await until(pill, 4000) && !await b.fetch(deep.guid);
      pill()?.click();
      for (let i = 0; i < 80 && !await b.fetch(deep.guid); i++) await sleep(50);
      result.undone = !!await b.fetch(deep.guid);
      await b.remove(deep.guid).catch(() => {});
      button.click();
      result.closed = !!await until(() => panel.el.hidden && !panel.gridEl.children.length, 4000);
      return result;`,
      v => [v.away && v.opened && v.small && v.focused && v.menu && v.renamed && v.removed && v.found && v.crossed && v.undone && v.closed,
        `away at rest ${v.away}, folder opened ${v.opened}, small ${v.small}, search focused ${v.focused}, its menu on top ${v.menu}, renamed ${v.renamed}, gone after removal ${v.removed}, found elsewhere ${v.found}, its x removes it ${v.crossed}, undo brings it back ${v.undone}, closed ${v.closed}`]);

    // Firefox's own windows, in Vitre's glass (issue #180): still Firefox's, only dressed.
    await check('Find in the page floats over it, with its options in a menu', `
      const { gBrowser } = win, before = gBrowser.selectedTab, result = {};
      const tab = gBrowser.selectedTab = gBrowser.addTrustedTab('data:text/html,<title>Find</title><p>one One one');
      try {
        await until(() => tab.linkedBrowser.contentTitle === 'Find', 5000);
        const height = tab.linkedBrowser.clientHeight;
        const bar = await gBrowser.getFindBar(tab);
        bar.onFindCommand();
        await until(() => !bar.hidden, 3000);
        result.floats = tab.linkedBrowser.clientHeight === height && win.getComputedStyle(bar).position === 'absolute';
        const button = bar.querySelector('.vt-find-options'), menu = button.querySelector('menupopup');
        menu.openPopup(button, 'before_end', 0, 0);
        await until(() => menu.state === 'open', 3000);
        const items = [...menu.children], box = bar.getElement('find-case-sensitive'), was = box.checked;
        result.options = items.length;
        menu.activateItem(items[1]);
        result.pressed = !!await until(() => box.checked !== was, 3000);
        box.click();
        // What Vitre says at the foot of the page steps above the bar, and down again in a tab without one.
        const notice = win.vitre.notice, high = () => bar.getBoundingClientRect().top - notice.el.getBoundingClientRect().bottom;
        notice.show('release', { text: 'A newer one', action: 'See it', run() {} });
        result.above = !!await until(() => high() > 4, 2000);
        gBrowser.selectedTab = before;
        result.below = !!await until(() => win.innerHeight - notice.el.getBoundingClientRect().bottom < 40, 2000);
        gBrowser.selectedTab = tab;
        result.again = !!await until(() => high() > 4, 2000);
        bar.close();
        result.closed = !!await until(() => bar.hidden && win.innerHeight - notice.el.getBoundingClientRect().bottom < 40, 2000);
      } finally { win.vitre.notice.hide('release'); gBrowser.selectedTab = before; gBrowser.removeTab(tab, { animate: false }); }
      return result;`,
      v => [v.floats && v.options === 4 && v.pressed && v.above && v.below && v.again && v.closed, `the page keeps its size ${v.floats}, ${v.options} options, an option presses Firefox's own box ${v.pressed}, a notice is above it ${v.above && v.again}, and down in a tab without it ${v.below}, closed ${v.closed}`]);

    // Firefox has these in its toolbar, over the page's heading and in its own colours (issue #229).
    await check('A message about the page is a small card at its top edge', `
      const { gBrowser } = win, { settings } = win.vitre, before = gBrowser.selectedTab, result = {};
      const was = { popups: Services.prefs.getBoolPref('dom.disable_open_during_load'), bar: settings.get('layout.addressBar'), theme: settings.get('appearance.theme') };
      Services.prefs.setBoolPref('dom.disable_open_during_load', true);
      const height = before.linkedBrowser.clientHeight;
      const tab = gBrowser.selectedTab = gBrowser.addTrustedTab('data:text/html,<title>Popups</title><script>open("about:blank")</scr' + 'ipt>');
      const message = () => gBrowser.getNotificationBox(tab.linkedBrowser).currentNotification;
      const inFront = () => { const r = message().getBoundingClientRect(); return message().contains(doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); };
      try {
        result.told = !!await until(message, 8000);
        await until(() => message().getBoundingClientRect().height > 20, 3000);
        const card = message().getBoundingClientRect(), page = gBrowser.tabpanels.getBoundingClientRect();
        result.small = card.width < 660 && card.height < 60 && Math.abs(card.left + card.width / 2 - page.left - page.width / 2) < 4;
        result.kept = tab.linkedBrowser.clientHeight === height;
        for (const bar of ['auto hide', 'always']) {
          settings.set('layout.addressBar', bar);
          result[bar] = !!await until(inFront, 2000);
        }
        const text = {};
        for (const theme of ['light', 'dark']) {
          settings.set('appearance.theme', theme);
          await sleep(50);
          text[theme] = [message(), doc.getElementById('PanelUI-menu-button')].map(el => win.getComputedStyle(el).color);
        }
        result.themed = text.light[0] !== text.dark[0] && text.light[1] !== text.dark[1];
        message().close();
        result.closed = !!await until(() => !message(), 3000);
      } finally {
        Services.prefs.setBoolPref('dom.disable_open_during_load', was.popups);
        settings.set('layout.addressBar', was.bar);
        settings.set('appearance.theme', was.theme);
        gBrowser.selectedTab = before;
        gBrowser.removeTab(tab, { animate: false });
      }
      return result;`,
      v => [v.told && v.small && v.kept && v['auto hide'] && v.always && v.themed && v.closed,
        `told ${v.told}, small and in the middle ${v.small}, the page keeps its size ${v.kept}, in front ${v['auto hide']}, also with the address bar there ${v.always}, it and the toolbar in the theme's colours ${v.themed}, closed ${v.closed}`]);

    // The engine has to listen to the line for this (patch 0015), or the tab plays for as long as it is open.
    if (opts.built) await check('A tab stops playing once a line in it is silent, though the line is open', `
      const { gBrowser } = win, { model } = win.vitre, before = gBrowser.selectedTab, result = {};
      Services.prefs.setIntPref('media.autoplay.default', 0);
      const tab = gBrowser.selectedTab = gBrowser.addTrustedTab('${site}voice');
      try {
        const now = () => model.active();
        // A machine that plays its first sound takes its time, so the voice goes on until it was heard.
        let from = Date.now();
        result.heard = !!await until(() => now().audible, 20000) && Date.now() - from;
        tab.linkedBrowser.loadURI(Services.io.newURI('${site}voice#silent'), { triggeringPrincipal: tab.linkedBrowser.contentPrincipal });
        result.silent = !!await until(() => tab.label === 'Silent', 4000);
        from = Date.now();
        result.left = !!await until(() => !now().audible, 6000) && Date.now() - from;
      } finally {
        Services.prefs.clearUserPref('media.autoplay.default');
        gBrowser.selectedTab = before;
        gBrowser.removeTab(tab);
      }
      return result;`,
      v => [v.heard && v.silent && v.left, `heard after ${v.heard} ms, silent ${v.silent}, no longer playing after ${v.left} ms`], 40000);

    // The way it is wanted: from another tab, with the film going on behind (issue #230).
    await check('A video that plays goes out into a small window from the notch, and back', `
      const { gBrowser } = win, { model, host, island } = win.vitre, before = gBrowser.selectedTab, result = {};
      const prefs = { 'media.videocontrols.picture-in-picture.video-toggle.min-video-secs': 0, 'media.autoplay.default': 0 };
      const small = () => [...Services.wm.getEnumerator('Toolkit:PictureInPicture')].filter(w => !w.closed).length;
      const button = () => island.cardEl.querySelector('[data-tool="video"]');
      for (const [name, value] of Object.entries(prefs)) Services.prefs.setIntPref(name, value);
      const tab = gBrowser.selectedTab = gBrowser.addTrustedTab('${site}film');
      try {
        await until(() => /^(Playing|Failed)/.test(tab.label), 12000);
        result.plays = tab.label;
        const { id } = model.active();
        await until(() => host.tabs.videoPlace(id) === 'page', 5000);
        gBrowser.selectedTab = before;
        await until(() => !gBrowser._switcher && !tab.linkedBrowser.docShellIsActive, 5000);
        island.openCard('media', undefined, { tab: id });
        result.offered = !!await until(() => button() && !button().hidden, 3000);
        button().click();
        result.out = !!await until(() => small() === 1 && host.tabs.videoPlace(id) === 'window', 8000);
        result.awake = tab.linkedBrowser.docShellIsActive && !(await host.tabs.discard(id));
        await until(() => /back/.test(button().title), 3000);
        button().click();
        result.back = !!await until(() => small() === 0 && host.tabs.videoPlace(id) === 'page', 8000);
        result.goesOn = host.tabs.mediaInfo(id)?.playing;
      } finally {
        island.closeCard();
        for (const name of Object.keys(prefs)) Services.prefs.clearUserPref(name);
        gBrowser.selectedTab = before;
        gBrowser.removeTab(tab, { animate: false });
      }
      return result;`,
      v => [v.offered && v.out && v.awake && v.back && v.goesOn, `${v.plays}, offered ${v.offered}, out ${v.out}, its tab stays awake ${v.awake}, back ${v.back}, and plays on ${v.goesOn}`]);

    await check('The page menu puts a link beside the page and words into Notes', `
      const { gBrowser } = win, before = gBrowser.selectedTab, menu = doc.getElementById('contentAreaContextMenu'), result = {};
      const tab = gBrowser.selectedTab = gBrowser.addTrustedTab('data:text/html,<title>Menu</title><body style="margin:0;padding-top:100px"><a href="about:blank" style="display:block;height:80vh">link</a>');
      const row = label => [...menu.children].find(el => el.label === label);
      let beside = null;
      try {
        await until(() => tab.linkedBrowser.contentTitle === 'Menu', 5000);
        await sleep(300);
        const r = tab.linkedBrowser.getBoundingClientRect();
        const openAt = y => { win.synthesizeMouseEvent('contextmenu', r.x + r.width / 2, r.y + y, { button: 2 }); return until(() => menu.state === 'open', 4000); };
        // The page's own menu first: its rows leave no line behind in the menu of the link.
        await openAt(50);
        const ofPage = !row('Find in Page…').hidden;
        menu.hidePopup();
        await until(() => menu.state === 'closed', 4000);
        await openAt(r.height / 2);
        result.lines = ofPage && [...menu.children].find(el => el.getClientRects().length).localName === 'menuitem';
        const link = row('Open Link Beside This Page');
        result.rows = !link.hidden && row('Find in Page…').hidden && row('Put in Notes').hidden;
        const icon = win.getComputedStyle(link.querySelector('.menu-icon'));
        result.icon = icon.maskImage.startsWith('url(') && icon.visibility === 'visible';
        menu.activateItem(link);
        result.beside = !!await until(() => tab.splitview?.tabs.length === 2, 4000);
        beside = tab.splitview?.tabs.find(t => t !== tab);
        await win.vitre.pad.write('Smoke words');
        result.words = !!await until(() => win.vitre.pad.sheet.pad?.items.some(i => i.text === 'Smoke words'), 3000);
        win.vitre.pad.sheet.pad.undo();
      } finally {
        if (menu.state === 'open') menu.hidePopup();
        await win.vitre.pad.close();
        gBrowser.selectedTab = before;
        for (const t of [beside, tab]) if (t) gBrowser.removeTab(t, { animate: false });
      }
      return result;`,
      v => [v.rows && v.lines && v.icon && v.beside && v.words, `rows for a link ${v.rows}, no line above them ${v.lines}, with icons ${v.icon}, opened beside ${v.beside}, words in Notes ${v.words}`]);

    await check('A question of a site hangs beside the notch', `
      const { gBrowser, PopupNotifications: questions } = win, panel = questions.panel, result = {};
      const before = gBrowser.selectedTab, tab = gBrowser.selectedTab = gBrowser.addTrustedTab('data:text/html,<title>Ask</title>');
      let question = null;
      try {
        await until(() => tab.linkedBrowser.contentTitle === 'Ask', 5000);
        tab.linkedBrowser.focus();
        question = questions.show(tab.linkedBrowser, 'vitre-smoke', 'May it?', null, { label: 'Allow', accessKey: 'A', callback() {} }, null, { persistent: true });
        result.open = !!await until(() => panel.state === 'open', 5000);
        // Around the card is room for its shadow, where the system can show one.
        const room = -parseFloat(win.getComputedStyle(panel).marginLeft), left = panel.getOuterScreenRect().x - win.mozInnerScreenX;
        const side = [...doc.querySelectorAll('.vt-sidebar, .vt-notch')].map(el => el.getBoundingClientRect()).find(r => r.width && r.right > 0);
        result.gap = Math.round(left + room - side.right);
        result.named = panel.querySelector('popupnotification')?.getAttribute('label')?.length > 0;
      } finally { question?.remove(); gBrowser.selectedTab = before; gBrowser.removeTab(tab, { animate: false }); }
      result.gone = !!await until(() => panel.state === 'closed', 3000);
      return result;`,
      v => [v.open && v.gap >= 0 && v.gap <= 24 && v.named && v.gone, `open ${v.open}, ${v.gap} px from the notch or sidebar, says its words ${v.named}, gone ${v.gone}`]);

    await check('A question of a page is a glass card that follows the theme', `
      const { gBrowser } = win, { settings } = win.vitre, before = gBrowser.selectedTab, theme = settings.get('appearance.theme'), result = {};
      const tab = gBrowser.selectedTab = gBrowser.addTrustedTab('data:text/html,<title>Dialog</title>');
      try {
        await until(() => tab.linkedBrowser.contentTitle === 'Dialog', 5000);
        settings.set('appearance.theme', 'dark');
        const done = Services.prompt.asyncAlert(tab.linkedBrowser.browsingContext, Services.prompt.MODAL_TYPE_CONTENT, 'site.example', 'Is this glass?');
        const box = await until(() => doc.querySelector('.dialogBox.vt-dialog-box'), 5000);
        const inside = await until(() => { const d = box.querySelector('browser').contentDocument; return d?.querySelector('#infoBody')?.textContent && d; }, 5000);
        const root = inside.documentElement, style = inside.defaultView.getComputedStyle(root);
        await until(() => style.backgroundColor === 'rgba(0, 0, 0, 0)', 3000);
        result.clear = style.backgroundColor === 'rgba(0, 0, 0, 0)';
        result.dark = style.colorScheme === 'dark' && style.color === win.getComputedStyle(doc.getElementById('vitre-root')).color;
        inside.querySelector('dialog').acceptDialog();
        await done;
        result.answered = true;
      } finally { settings.set('appearance.theme', theme); gBrowser.selectedTab = before; gBrowser.removeTab(tab, { animate: false }); }
      return result;`,
      v => [v.clear && v.dark && v.answered, `clear inside ${v.clear}, dark with Vitre ${v.dark}, answered ${v.answered}`]);

    // Windows draws the picked cursors from files (issue #168), which takes Vitre's own engine;
    // elsewhere they are not offered.
    await check('A picked cursor is handed to Windows, and the system one comes back', `
      const { settings, settingsPage, cursors, host } = win.vitre, result = { offered: !!host.cursors };
      const folder = () => Services.prefs.getStringPref('vitre.cursor.folder', '');
      settingsPage.open();
      const tiles = [...doc.querySelectorAll('[data-cursor]')];
      result.tiles = tiles.length;
      try {
        if (result.offered) {
          tiles.find(el => el.dataset.cursor === 'pixel').click();
          await cursors.apply();
          result.files = (await win.IOUtils.getChildren(folder())).length;
          const bytes = await win.IOUtils.read(win.PathUtils.join(folder(), 'default.cur'));
          result.cursor = bytes[2] === 2 && bytes[4] > 1;
          settings.set('appearance.cursor', 'system');
          await cursors.apply();
        }
        result.back = !folder();
      } finally { settings.reset('appearance.cursor'); await settingsPage.close(); }
      return result;`,
      v => [v.back && (v.offered ? v.tiles === 6 && v.files === 12 && v.cursor : !v.tiles),
        v.offered ? `${v.tiles} looks, ${v.files} files, a Windows cursor ${v.cursor}, back to the system's ${v.back}` : `not offered here, ${v.tiles} tiles shown`]);

    // Everyday things to do with a tab (issue #204), as they are pressed in its menu.
    // Windows takes a press for itself where the window can be moved, so there no button works.
    // The rule is that of Firefox's display list: every box marked drag, minus every one marked no-drag.
    // Neither the computed style nor a rule's own property says, so it is read from the rules' text,
    // the last of which wins.
    await check('No button of Vitre lies where a press moves the window', `
      const texts = new Map();
      const said = rule => { if (!texts.has(rule)) texts.set(rule, rule.style?.cssText.match(/-moz-window-dragging: ([a-z-]+)/)?.[1]); return texts.get(rule); };
      const lies = () => {
        const boxes = { drag: [], 'no-drag': [] };
        for (const el of doc.querySelectorAll('*')) {
          const kind = win.InspectorUtils.getMatchingCSSRules(el).map(said).filter(Boolean).at(-1);
          if (boxes[kind] && win.getComputedStyle(el).visibility === 'visible') boxes[kind].push(...el.getClientRects());
        }
        const within = (list, x, y) => list.some(r => x >= r.left && x < r.right && y >= r.top && y < r.bottom);
        const moves = (x, y) => within(boxes.drag, x, y) && !within(boxes['no-drag'], x, y);
        const buttons = [...vitre.root.querySelectorAll('button, input, [role="button"]')].map(el => ({ el, r: el.getBoundingClientRect() })).filter(({ el, r }) => r.width > 4 && r.height > 4 && el.contains(doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)));
        return { count: buttons.length, bad: buttons.filter(({ r }) => moves(r.left + r.width / 2, r.top + r.height / 2)).map(({ el }) => el.getAttribute('aria-label') || el.textContent.trim() || el.className), moves };
      };
      const seen = {};
      const gb = win.gBrowser, before = gb.selectedTab;
      const home = gb.addTab('about:blank', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      const look = async (name, wanted = 1, inside = null) => {
        const once = () => { const { count, bad } = lies(); return inside && !vitre.root.querySelector(inside)?.checkVisibility() ? inside + ' never opened' : count < wanted ? 'only ' + count : bad; };
        // A slow machine may still be on its way there.
        await until(() => Array.isArray(seen[name] = once()), 4000);
      };
      const isThere = box => box?.checkVisibility({ visibilityProperty: true }) && box.getBoundingClientRect().height > 100;
      try {
        gb.selectedTab = home;
        await until(() => doc.documentElement.dataset.vtHome === '', 3000);
        const background = lies().moves(win.innerWidth / 2, win.innerHeight - 40);
        vitre.dock.toggle(); await sleep(700); await look('sidebar', 5); vitre.dock.toggle(); await sleep(500);
        vitre.settingsPage.open('appearance'); await sleep(500); await look('settings', 10); await vitre.settingsPage.close();
        vitre.settingsPage.open('about'); await sleep(300);
        [...vitre.settingsPage.element.querySelectorAll('.vt-st-row')].find(r => r.textContent.startsWith('Welcome')).querySelector('button').click();
        await until(() => vitre.welcome?.isOpen, 5000); await sleep(1200); await look('first page', 3);
        for (const [chapter, wanted] of [['hello', 2], ['look', 10], ['notch', 3], ['edges', 3], ['split', 3], ['notes', 3], ['ready', 5]]) { vitre.welcome.show(chapter); await sleep(600); await look('welcome, ' + chapter, wanted); }
        await vitre.welcome.close(); await until(() => !vitre.welcome, 3000); gb.selectedTab = home; await sleep(300);
        vitre.library.open('history'); await sleep(500); await look('library', 1, '.vt-library'); vitre.library.close(); await sleep(400);
        vitre.launcher.open(); await sleep(500); await look('launcher', 1, '.vt-launcher'); vitre.launcher.close(); await sleep(300);
        vitre.search.open(); await sleep(500); await look('search', 1, '.vt-search'); vitre.search.close(); await sleep(300);
        vitre.pad.open(); await sleep(500); await look('notes', 8, '.vt-pad'); vitre.pad.close(); await sleep(300);
        vitre.split.open(); await sleep(500); await look('split', 1, '.vt-split'); vitre.split.close(); await sleep(300);
        vitre.sidebar.bookmarks.toggle({ from: vitre.root.querySelector('.vt-notch') }); await sleep(500); await look('bookmarks', 1, '.vt-marks'); vitre.sidebar.bookmarks.toggle({ from: vitre.root.querySelector('.vt-notch') }); await sleep(300);
        // Firefox's own boxes lie over the same background (issue #416).
        const free = (name, box) => {
          const r = box?.getBoundingClientRect(), { moves } = lies(), at = [0.04, 0.5, 0.96];
          seen[name] = !r || r.height < 30 ? 'never opened' : at.flatMap(x => at.map(y => [x, y])).filter(([x, y]) => moves(r.left + r.width * x, r.top + r.height * y));
        };
        const layer = doc.getElementById('window-modal-dialog'), WIZARD = 'chrome://browser/content/migration/migration-dialog-window.html';
        const closed = win.gDialogBox.open(WIZARD, { options: {} });
        await until(() => isThere(layer.querySelector('.dialogBox')), 6000); free('box of the window', layer.querySelector('.dialogBox'));
        win.gDialogBox.dialog.close(); await closed;
        const { closedPromise, dialog } = gb.getTabDialogBox(home.linkedBrowser).open(WIZARD, {}, { options: {} });
        await until(() => isThere(dialog._box), 6000); free('box of the tab', dialog._box);
        dialog.close(); await closedPromise;
        const bar = await gb.getFindBar(home); bar.open(); await until(() => bar.getBoundingClientRect().height > 20, 2000); free('find bar', bar); bar.close(true);
        return { background, seen };
      } finally { gb.selectedTab = before; gb.removeTab(home); }`,
    v => [v.background && Object.values(v.seen).every(bad => Array.isArray(bad) && !bad.length), JSON.stringify(v)]);

    // A page runs to the top of the window, so what moves it comes in there (issue #296).
    await check('The top of a page moves the window, and gives the page its top back', `
      const root = doc.documentElement, handle = doc.querySelector('.vt-handle');
      const move = (x, y) => win.synthesizeMouseEvent('mousemove', x, y, {});
      const height = () => handle.getBoundingClientRect().height;
      const gb = win.gBrowser, before = gb.selectedTab;
      const page = gb.addTab('data:text/html,<title>Top</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      gb.selectedTab = page;
      await until(() => !root.hasAttribute('data-vt-home'), 5000);
      win.gBrowser.selectedBrowser.focus();
      const x = Math.round(win.innerWidth / 3);
      move(x, 300); await sleep(600);
      const rest = height();
      move(x, 8); move(x, 1);
      const came = await until(() => root.dataset.vtHandle === 'in', 2000), high = height();
      move(x, 30); await sleep(700);
      const stays = root.dataset.vtHandle === 'in' && root.dataset.vtUrlbar === 'shown';
      move(x, 300);
      const left = await until(() => !root.dataset.vtHandle && !root.dataset.vtUrlbar, 3000);
      const after = height();
      gb.selectedTab = before; gb.removeTab(page);
      return { rest, came, high, stays, left, after };`,
    v => [v.rest > 0 && v.rest <= 12 && v.came && v.high >= 48 && v.stays && v.left && v.after <= 12,
      `${v.rest}px at rest, ${v.high}px when asked for and the address bar with it ${v.stays}, gone again ${v.left}`]);

    // What the checks of the tour use. at(): which chapter and task it is at.
    const TOUR = `
      const { startup } = vitre.host, bubble = () => vitre.welcome?.bubble, root = doc.documentElement;
      const at = () => (vitre.welcome ? vitre.welcome.chapter + ' ' + vitre.welcome.task : 'closed');
      const isAt = (where, ms = 6000) => until(() => at() === where && vitre.welcome.isAsking, ms);
      const isDone = (ms = 9000) => until(() => vitre.welcome?.isDone, ms);
      const pages = () => vitre.model.all().filter(t => /\\/ui\\/pages\\//.test(t.url));
      const openTour = async () => {
        vitre.settingsPage.open('about');
        [...vitre.settingsPage.element.querySelectorAll('.vt-st-row')].find(r => r.textContent.startsWith('Welcome')).querySelector('button').click();
        await isAt('start 0');
        await until(() => doc.activeElement?.matches('.vt-tour-begin'), 5000);
      };
      const begin = () => { root.querySelector('.vt-tour-begin').click(); return isAt('hello 0'); };
      const state = () => JSON.stringify({ tabs: vitre.model.all().map(t => t.id + ' ' + t.notch + ' ' + !!t.split), front: vitre.model.active().id, closed: vitre.host.closedTabs.recent().length, hides: vitre.settings.get('sidebar.autoHide'), side: vitre.settings.get('sidebar.side'), place: vitre.settings.get('notch.place'),
        open: [vitre.settingsPage, vitre.launcher, vitre.pad, vitre.split].map(part => !!part.isOpen), dock: vitre.dock.state, layers: vitre.root.querySelectorAll('.vt-tour, .vt-clutter').length, told: root.hasAttribute('data-vt-welcome') });
      const cleanUp = async () => {
        await vitre.welcome?.close(); await vitre.settingsPage.close();
        for (const tab of pages()) vitre.host.tabs.close(tab.id, { forget: true });
        Services.prefs.clearUserPref('media.volume_scale');
      };
    `;
    // A field that is hidden cannot have the keyboard, and Ctrl+L would be lost (issue #354).
    await check('The address bar can be typed in while the launcher or the settings are still fading', `
      const input = win.gURLBar.inputField, came = {};
      const typesAfter = async (name, open, close) => {
        await open(); await sleep(400);
        const away = close(); await sleep(30);
        doc.getElementById('Browser:OpenLocation').doCommand();
        came[name] = await until(() => doc.activeElement === input, 60);
        await away; await sleep(300);
        came[name] = came[name] && doc.activeElement === input && Number(win.getComputedStyle(win.gURLBar).opacity) > 0.9;
        win.gBrowser.selectedBrowser.focus(); await sleep(300);
      };
      await typesAfter('launcher', () => vitre.launcher.open(), () => vitre.launcher.close());
      await typesAfter('settings', () => vitre.settingsPage.open('about'), () => vitre.settingsPage.close());
      return came;`, v => [v.launcher === true && v.settings === true, JSON.stringify(v)]);

    // In two halves, since it shows every move at the pace it has for people.
    for (const [part, first, last, tasks, wants] of [
      ['at the edges', 'hello', 'sound', 'hello 0, look 0, notch 0, notch 1, notch 2, inside 0, inside 1, edges 0, edges 1, edges 2', { 'notch 1': { pinned: 1, split: 0 }, 'inside 0': { file: 'Sunrise.jpg' } }],
      ['at work', 'sound', 'ready', 'sound 0, sound 1, split 0, split 1, split 2, split 3, notes 0, notes 1, settings 0, settings 1, yours 0', { 'split 1': { pinned: 0, split: 2 } }],
    ]) await check(`The tour can do each thing for someone, and puts away all it opened, ${part}`, `
      ${TOUR}
      const pet = vitre.settings.get('notch.pet'), went = [], saw = {}, result = {};
      vitre.settings.set('notch.pet', 'cat');
      Services.prefs.setStringPref('media.volume_scale', '0.0');
      const before = state();
      try {
        await openTour();
        vitre.welcome.show('${first}');
        while (vitre.welcome.chapter !== '${last}' && went.length < 30) {
          const where = at(), { showBtn, nextBtn } = bubble();
          if (!await isAt(where)) { went.push('not asked for'); break; }
          went.push(where);
          if (showBtn.hidden) nextBtn.click();
          else {
            showBtn.click();
            if (!await isDone(20000)) { went.push('not done'); break; }
            if (where === 'split 1' || where === 'notch 1') saw[where] = { pinned: pages().filter(t => t.notch > 0).length, split: pages().filter(t => t.split).length };
            if (where === 'inside 0') saw[where] = { file: await until(() => vitre.island.perch.querySelector('.vt-tool-files, .vt-tool')?.textContent.match(/Sunrise.jpg/)?.[0], 2000) };
            nextBtn.click();
          }
          await until(() => at() !== where, 3000);
        }
        result.end = vitre.welcome.chapter;
        await vitre.welcome.close();
        result.gone = await until(() => !vitre.welcome, 5000);
        result.same = await until(() => state() === before, 5000) || state() + ' was ' + before;
      } finally { await cleanUp(); vitre.settings.set('notch.pet', pet); }
      return { ...result, saw: JSON.stringify(saw), went: went.join(', ') };`,
      v => [v.went === tasks && v.saw === JSON.stringify(wants) && v.end === last && v.gone && v.same === true, JSON.stringify(v)], 90000);

    await check('The tour leaves time to read, and shows what can be changed without keeping any of it', `
      ${TOUR}
      const { settings } = vitre, stored = () => JSON.stringify(Services.prefs.getChildList('vitre.').filter(name => !/state|schemaVersion/.test(name)).sort().map(name => [name, Services.prefs.getPrefType(name) === Services.prefs.PREF_STRING ? Services.prefs.getStringPref(name) : 0]));
      const move = x => win.synthesizeMouseEvent('mousemove', x, 300, {}), part = () => Number(bubble().nextBtn.style.getPropertyValue('--vt-part'));
      const packs = settings.get('appearance.iconPack'), accent = settings.get('appearance.accent'), result = {}, before = stored();
      const own = () => vitre.host.downloads.recent(5).then(files => files.some(f => f.name === 'Sunrise.jpg'));
      try {
        await openTour(); vitre.welcome.show('edges'); await isAt('edges 0');
        bubble().showBtn.click(); await isDone();
        await until(() => part() > 0.05, 4000);
        for (let i = 0; i < 4; i++) { move(500 + i); await sleep(100); }
        const held = part();
        for (let i = 0; i < 6; i++) { move(510 + i); await sleep(100); }
        result.waits = part() === held;
        result.goesOn = await until(() => at() === 'edges 1', 12000);
        vitre.welcome.show('inside'); await isAt('inside 0');
        const { island } = vitre, middle = el => { const box = el.getBoundingClientRect(); return box.top + box.height / 2; };
        result.ring = await until(() => island.notch.querySelector('.vt-island-ring') && island.notch.querySelector('.vt-island-part'), 5000).then(Boolean);
        result.file = await own();
        // Reached without a pointer over it, the notch opens where it is, with the file in its middle.
        result.isDone = await until(() => island.state === 'done', 8000);
        await sleep(600);
        const at0 = middle(island.notch);
        island.reach(true);
        await until(() => island.state === 'peek', 3000); await sleep(900);
        result.off = Math.round(Math.abs(middle(island.notch.querySelector('[data-widget="downloads"]')) - at0));
        vitre.welcome.show('yours'); await isAt('yours 0');
        result.scene = settings.get('sidebar.keepNotch') && vitre.dock.state === 'docked';
        result.plays = await until(() => settings.get('appearance.accent') !== accent, 5000) && stored() === before;
        const parts = [...bubble().el.querySelectorAll('.vt-tour-part')];
        parts.find(el => el.textContent === 'Icons').click();
        result.stops = settings.get('appearance.accent') === accent;
        [...bubble().el.querySelectorAll('.vt-tour-controls > [data-on] label')].find(el => el.textContent === 'Filled').click();
        result.picks = settings.get('appearance.iconPack');
        await sleep(2500);
        result.stays = settings.get('appearance.accent') === accent && at() === 'yours 0';
        settings.set('appearance.iconPack', packs);
        await vitre.welcome.close();
        result.kept = stored() === before && !settings.get('sidebar.keepNotch') && vitre.dock.state === 'hidden';
      } finally { settings.set('appearance.iconPack', packs); await cleanUp(); }
      return result;`,
      v => [v.waits && v.goesOn && v.ring && !v.file && v.isDone && v.off < 30 && v.scene && v.plays && v.stops && v.picks === 'filled' && v.stays && v.kept, JSON.stringify(v)], 60000);

    await check('The tour sees what is done with the mouse and the keys, and nothing lies over it', `
      ${TOUR}
      const move = (x, y) => win.synthesizeMouseEvent('mousemove', x, y, {});
      const key = (key, code, held = {}) => { const target = doc.activeElement ?? root; for (const type of ['keydown', 'keyup']) target.dispatchEvent(new win.KeyboardEvent(type, { key, code, bubbles: true, cancelable: true, ...held })); };
      const middle = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
      const lies = () => { const r = bubble().el.getBoundingClientRect(); return [0.1, 0.5, 0.9].every(x => [0.1, 0.5, 0.9].every(y => bubble().el.contains(doc.elementFromPoint(r.left + r.width * x, r.top + r.height * y)))); };
      const gb = win.gBrowser, front = gb.selectedTab, done = [], result = {};
      const home = gb.addTab('about:blank', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      gb.selectedTab = home;
      await until(() => root.dataset.vtHome === '', 3000);
      const saw = async where => done.push(await isDone() ? where : where + ' not seen');
      Services.prefs.setStringPref('media.volume_scale', '0.0');
      try {
        await openTour();
        result.starts = win.getComputedStyle(win.gURLBar).visibility === 'hidden' && await begin(); await sleep(700);
        result.free = lies() && win.getComputedStyle(win.gURLBar).visibility === 'hidden';
        for (let y = 20; y < 120; y += 36) for (let x = 20; x < win.innerWidth; x += 40) { move(x, y); if (x % 200 === 20) await sleep(10); }
        await saw('sweep'); vitre.welcome.show('notch'); await isAt('notch 0');
        // The notch opens for a pointer that comes to it, not for one that was there.
        move(500, 300); await sleep(300); move(...middle(vitre.island.notch)); move(middle(vitre.island.notch)[0] + 1, middle(vitre.island.notch)[1]);
        await saw('point'); move(500, 300); bubble().nextBtn.click(); await isAt('notch 1');
        key('n', 'KeyN', { altKey: true });
        await saw('pin'); vitre.welcome.show('edges'); await isAt('edges 0');
        key('b', 'KeyB', { ctrlKey: true });
        await saw('tabs'); bubble().nextBtn.click(); await isAt('edges 1'); await sleep(300);
        result.hides = vitre.settings.get('sidebar.autoHide');
        key('q', 'KeyQ', { altKey: true });
        await saw('jump'); vitre.welcome.show('split'); await isAt('split 0'); await sleep(400);
        key('s', 'KeyS', { altKey: true });
        await isAt('split 1'); await sleep(300);
        result.offers = vitre.split.list.querySelector('.vt-on')?.textContent.trim();
        key('Enter', 'Enter');
        await saw('beside'); bubble().nextBtn.click(); await isAt('split 2'); bubble().showBtn.click(); await isDone(); bubble().nextBtn.click(); await isAt('split 3');
        key('ArrowRight', 'ArrowRight', { altKey: true }); await sleep(300); key('ArrowLeft', 'ArrowLeft', { altKey: true });
        await saw('move');
        // Put away in the middle of it: the task before is asked for again.
        vitre.welcome.show('split'); await isAt('split 0'); bubble().showBtn.click(); await isAt('split 1'); vitre.split.close(); result.back = await isAt('split 0');
        bubble().title.focus(); key('Escape', 'Escape');
        result.gone = await until(() => !vitre.welcome && !pages().length, 5000);
      } finally { await cleanUp(); gb.selectedTab = front; gb.removeTab(home); }
      return { ...result, done: done.join(', ') };`,
      v => [v.starts && v.free && v.done === 'sweep, point, pin, tabs, jump, beside, move' && v.hides && v.offers?.startsWith('Night') && v.back && v.gone, JSON.stringify(v)], 60000);

    // Someone new does not press as one who knows (issue #390): one key after the other, on the
    // screen, with another page in front, or at a button that has just changed.
    await check('The tour takes its keys however they are pressed, and keeps to what it speaks of', `
      ${TOUR}
      const press = (key, code, held = {}) => { const target = doc.activeElement ?? root; for (const type of ['keydown', 'keyup']) target.dispatchEvent(new win.KeyboardEvent(type, { key, code, bubbles: true, cancelable: true, ...held })); };
      const tap = text => [...bubble().el.querySelectorAll('.vt-cap')].find(el => el.textContent === text).click();
      const gb = win.gBrowser, front = gb.selectedTab, count = gb.tabs.length, result = {};
      const overlaps = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      Services.prefs.setStringPref('media.volume_scale', '0.0');
      try {
        await openTour(); await begin();
        vitre.welcome.show('notch'); await isAt('notch 0'); bubble().showBtn.click(); await isDone();
        // Another page comes in front while it is read, as a press on the plus does.
        win.BrowserCommands.openTab();
        await sleep(300);
        bubble().nextBtn.click(); bubble().nextBtn.click();
        result.once = await isAt('notch 1');
        result.page = /day\.html/.test(vitre.model.active().url);
        // As a keyboard with AltGr has it, and a page in front that has the keys.
        press('AltGraph', 'AltRight', { modifierAltGraph: true }); press('n', 'KeyN', { modifierAltGraph: true });
        result.altGr = await isDone(3000);
        vitre.welcome.show('edges'); await isAt('edges 0');
        press('Control', 'ControlLeft', { ctrlKey: true }); await sleep(500); press('b', 'KeyB');
        result.apart = await isDone(3000);
        vitre.welcome.show('notes'); await isAt('notes 0');
        press('p', 'KeyP'); await sleep(100);
        result.missing = [...bubble().el.querySelectorAll('.vt-cap[data-wanted]')].map(el => el.textContent).join();
        await until(() => !bubble().el.querySelector('.vt-cap[data-wanted]'), 5000);
        tap('Alt'); await sleep(150); tap('P');
        result.onScreen = await isDone(3000) && vitre.pad.isOpen; await sleep(900);
        result.keepsOff = win.innerWidth < 1000 || !overlaps(bubble().el.getBoundingClientRect(), vitre.pad.el.getBoundingClientRect());
        // Heard or not, it says so and goes on.
        const { tones } = vitre.welcome, sound = () => bubble().el.querySelector('.vt-tour-sound'), was = tones.isOn;
        sound().click();
        result.hushes = tones.isOn !== was;
        sound().click();
      } finally {
        await cleanUp(); gb.selectedTab = front;
        while (gb.tabs.length > count) { gb.removeTab(gb.tabs[gb.tabs.length - 1]); await sleep(50); }
      }
      return result;`,
      v => [v.once && v.page && v.altGr && v.apart && v.missing === 'Alt' && v.onScreen && v.keepsOff && v.hushes, JSON.stringify(v)], 60000);

    await check('The tour ends with what is worth doing once, which does nothing unless it is pressed', `
      ${TOUR}
      const result = {}, reopens = startup.reopens, press = text => [...bubble().el.querySelectorAll('button')].find(el => el.textContent === text).click();
      // Never for real: that is a setting of the computer.
      let asked = 0;
      startup.makeDefault = async () => { asked++; return true; };
      try {
        await openTour();
        vitre.welcome.show('look'); await isAt('look 0');
        result.look = bubble().el.querySelector('.vt-st-preset[aria-pressed="true"]')?.dataset.preset;
        bubble().leaveBtn.click();
        result.end = await isAt('ready 0') && at();
        await until(() => !bubble().el.querySelector('.vt-st-btn')?.disabled, 3000);
        result.before = asked === 0 && startup.reopens === reopens;
        press('Make default');
        result.isDefault = await until(() => /is your default browser/.test(bubble().el.textContent), 3000) && asked === 1;
        bubble().el.querySelector('.vt-st-switch').click();
        result.reopens = startup.reopens !== reopens;
        press('Start browsing');
        result.gone = await until(() => !vitre.welcome, 5000);
      } finally {
        delete startup.makeDefault;
        startup.setReopens(reopens);
        await cleanUp();
      }
      return result;`,
      v => [!!v.look && v.end === 'ready 0' && v.before && v.isDefault && v.reopens && v.gone, JSON.stringify(v)]);

    await check('Keys go to a dialog over the window, not to what is behind it, and it is in the middle', `
      const key = (el, init) => el.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
      const result = {};
      vitre.settingsPage.open('about');
      try {
        [...win.vitre.settingsPage.element.querySelectorAll('.vt-st-row')].find(row => row.dataset.search?.startsWith('from another browser')).querySelector('.vt-st-btn').click();
        const box = await until(() => win.gDialogBox.isOpen && doc.querySelector('#window-modal-dialog .vt-dialog-box'), 10000);
        const frame = box.querySelector('.dialogFrame');
        await until(() => box.getBoundingClientRect().height > 100, 10000);
        const r = box.getBoundingClientRect();
        Object.assign(result, { left: Math.round(r.left), right: Math.round(win.innerWidth - r.right), top: Math.round(r.top) });
        key(frame, { key: ' ', code: 'Space', altKey: true });
        await sleep(200);
        result.launcher = vitre.launcher.isOpen;
        key(frame, { key: 'Escape', code: 'Escape', keyCode: 27 });
        result.closed = await until(() => !win.gDialogBox.isOpen, 3000);
        result.settings = vitre.settingsPage.isOpen;
      } finally {
        win.gDialogBox.dialog?.close();
        await until(() => !win.gDialogBox.isOpen, 5000);
        await vitre.settingsPage.close();
      }
      result.after = await until(() => !vitre.hotkeys.suspended, 2000);
      return result;`,
      v => [v.closed && v.settings && !v.launcher && Math.abs(v.left - v.right) < 3 && v.top > 60 && v.after, `Escape closes it ${v.closed} and not the settings ${v.settings}, launcher opened ${v.launcher}, ${v.left} px left, ${v.right} px right, ${v.top} px above, shortcuts back ${v.after}`]);

    // A small Firefox made up here, where the one of this computer would be looked for. Its bookmarks
    // are still in the file beside the store, as they are while Firefox is open.
    const madeFirefox = `
      const { Sqlite } = ChromeUtils.importESModule('resource://gre/modules/Sqlite.sys.mjs');
      const lock = ${readFileSync(new URL('../test/fixtures/firefox-logins.json', import.meta.url), 'utf8')};
      const bytes = base64 => Uint8Array.from(win.atob(base64), c => c.charCodeAt(0));
      const folder = Services.prefs.getStringPref('vitre.import.firefoxFolder'), at = PathUtils.join(folder, 'Profiles', 'ab.default');
      const store = async (name, ...lines) => {
        const db = await Sqlite.openConnection({ path: PathUtils.join(at, name) });
        for (const [sql, values] of lines) await db.execute(sql, values);
        return db;
      };
      await IOUtils.makeDirectory(at, { createAncestors: true });
      await IOUtils.writeUTF8(PathUtils.join(folder, 'profiles.ini'), '[Profile0]\\nName=default\\nIsRelative=1\\nPath=Profiles/ab.default\\n');
      const [name, password] = Object.values(lock.values), now = Date.now() * 1000;
      await IOUtils.writeJSON(PathUtils.join(at, 'logins.json'), { logins: [{ hostname: 'https://shop.example', formSubmitURL: 'https://shop.example', httpRealm: null, usernameField: '', passwordField: '', encryptedUsername: name, encryptedPassword: password }] });
      await (await store('key4.db', ['CREATE TABLE metaData (id, item1, item2)'], ['CREATE TABLE nssPrivate (a11, a100, a102)'],
        ["INSERT INTO metaData VALUES ('password', :a, NULL)", { a: bytes(lock.salt) }],
        ['INSERT INTO nssPrivate VALUES (:a, :b, :c)', { a: bytes(lock.key.locked), b: Uint8Array.of(0, 0, 0, 31), c: bytes(lock.key.id) }])).close();
      await (await store('formhistory.sqlite', ['CREATE TABLE moz_formhistory (fieldname, value, timesUsed, firstUsed, lastUsed)'], ["INSERT INTO moz_formhistory VALUES ('city', 'Lahore', 3, " + now + ', ' + now + ')'])).close();
      const open = await store('places.sqlite', ['PRAGMA journal_mode = WAL'],
        ['CREATE TABLE moz_places (id INTEGER PRIMARY KEY, url, title, hidden)'], ['CREATE TABLE moz_bookmarks (id INTEGER PRIMARY KEY, type, fk, parent, position, title, dateAdded, guid)'], ['CREATE TABLE moz_historyvisits (place_id, visit_date, visit_type)'],
        ["INSERT INTO moz_places VALUES (1, 'https://garden.example/', 'Garden', 0), (2, 'https://bread.example/', 'Bread', 0)"],
        ["INSERT INTO moz_bookmarks VALUES (1, 2, NULL, 0, 0, '', 0, 'root________'), (3, 2, NULL, 1, 1, 'toolbar', 0, 'toolbar_____'), (10, 2, NULL, 3, 0, 'Kitchen', 0, 'aaaaaaaaaaaa'), (11, 1, 2, 10, 0, 'Bread', " + now + ", 'bbbbbbbbbbbb')"],
        ['INSERT INTO moz_historyvisits VALUES (1, ' + (now - 1000) + ', 1), (1, ' + (now - 5000000) + ', 2)']);`;

    await check('Bookmarks, history, passwords and form entries come over from Firefox while it is open, and only once', `
      ${madeFirefox}
      const { OtherFirefoxMigrator } = ChromeUtils.importESModule('chrome://${opts.built ? 'browser/content/vitre' : 'vitre/content'}/hosts/firefox/OtherFirefoxMigrator.sys.mjs');
      const { PlacesUtils } = ChromeUtils.importESModule('resource://gre/modules/PlacesUtils.sys.mjs'), { FormHistory } = ChromeUtils.importESModule('resource://gre/modules/FormHistory.sys.mjs');
      const { MigrationUtils } = ChromeUtils.importESModule('resource:///modules/MigrationUtils.sys.mjs'), counted = MigrationUtils.getImportedCount('bookmarks');
      const result = {}, bread = async () => { const found = []; await PlacesUtils.bookmarks.fetch({ url: 'https://bread.example/' }, b => found.push(b)); return found; };
      const logins = () => Services.logins.searchLoginsAsync({ origin: 'https://shop.example' });
      try {
        for (let round = 0; round < 2; round++) for (const { migrate } of await new OtherFirefoxMigrator().getResources(null)) result.done = await new Promise(migrate) && result.done !== false;
        const marks = await bread(), parent = marks.length ? await PlacesUtils.bookmarks.fetch(marks[0].parentGuid) : null;
        const page = await PlacesUtils.history.fetch('https://garden.example/', { includeVisits: true });
        Object.assign(result, {
          marks: marks.length, counted: MigrationUtils.getImportedCount('bookmarks') - counted, where: parent?.title + ' in ' + parent?.parentGuid, page: page?.title + ', ' + page?.visits.length + ' visits',
          logins: (await logins()).map(l => l.username + ': ' + l.password).join(), entries: (await FormHistory.search(['value', 'timesUsed'], { fieldname: 'city' })).map(e => e.value + ' ' + e.timesUsed).join(),
          left: (await IOUtils.getChildren(PathUtils.profileDir)).filter(p => PathUtils.filename(p).startsWith('import')).length,
        });
        if (parent) await PlacesUtils.bookmarks.remove(parent.guid);
      } finally {
        for (const l of await logins()) await Services.logins.removeLoginAsync(l);
        await FormHistory.update([{ op: 'remove', fieldname: 'city' }]);
        await PlacesUtils.history.remove(['https://garden.example/', 'https://bread.example/']);
        await open.close();
        await IOUtils.remove(folder, { recursive: true });
      }
      return result;`,
      v => [v.done && v.marks === 1 && (!opts.built || v.counted === 1) && v.where === 'Kitchen in toolbar_____' && v.page === 'Garden, 2 visits' && v.logins === 'robin: correct horse' && v.entries === 'Lahore 3' && v.left === 0,
        `all done ${v.done}, ${v.marks} bookmark, counted as ${v.counted}, in ${v.where}, ${v.page}, ${v.logins}, ${v.entries}, copies left ${v.left}`]);

    if (opts.built) await check('The import dialog lists that Firefox, and grows with what it shows', `
      ${madeFirefox}
      const result = {};
      try {
        vitre.settingsPage.open('about');
        [...vitre.settingsPage.element.querySelectorAll('.vt-st-btn')].find(b => b.textContent.startsWith('Import')).click();
        const frame = await until(() => win.gDialogBox.dialog?.frameContentWindow?.document.querySelector('migration-wizard')?.ownerDocument.defaultView, 10000);
        const root = frame.document.querySelector('migration-wizard').openOrClosedShadowRoot;
        const row = await until(() => root.querySelector('panel-item[key="firefox"]'), 20000);
        row.click();
        const whole = () => frame.document.scrollingElement.scrollHeight <= frame.innerHeight + 1;
        const height = () => win.gDialogBox.dialog._box.getBoundingClientRect().height;
        await until(() => height() > 150 && whole(), 5000);
        const before = height();
        root.querySelector('details').open = true;
        result.grown = await until(() => height() > before + 80 && whole(), 3000);
        Object.assign(result, { before, after: height(), name: row.displayName, kinds: [...row.resourceTypes].sort().join() });
      } finally {
        win.gDialogBox.dialog?.close();
        await until(() => !win.gDialogBox.isOpen, 5000);
        await vitre.settingsPage.close();
        await open.close();
        await IOUtils.remove(folder, { recursive: true });
      }
      return result;`,
      v => [v.grown && v.name === 'Firefox' && v.kinds === 'BOOKMARKS,FORMDATA,HISTORY,PASSWORDS', `${v.name}: ${v.kinds}; ${Math.round(v.before)} px, then ${Math.round(v.after)}`]);

    if (opts.built) await check('The extensions of a Firefox come over, and are on after a last yes', `
      ${madeFirefox}
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'), { MigrationUtils } = ChromeUtils.importESModule('resource:///modules/MigrationUtils.sys.mjs');
      const { OtherFirefoxMigrator } = ChromeUtils.importESModule('chrome://browser/content/vitre/hosts/firefox/OtherFirefoxMigrator.sys.mjs');
      const id = '${ADD_ON}', own = { type: 'extension', location: 'app-profile', active: true, updateURL: null }, prefs = Services.prefs, { host, notice } = vitre;
      const offered = async () => (await new OtherFirefoxMigrator().getResources(null)).find(r => r.type === MigrationUtils.resourceTypes.EXTENSIONS);
      const add_on = async () => await AddonManager.getAddonByID(id), result = {};
      try {
        result.none = !(await offered());
        await IOUtils.writeJSON(PathUtils.join(at, 'extensions.json'), { addons: [{ ...own, id }, { ...own, id: 'gone@vitre.test' }, { ...own, id: 'off@vitre.test', active: false },
          { ...own, id: 'elsewhere@vitre.test', updateURL: 'https://elsewhere.example/' }, { ...own, id: 'part@vitre.test', location: 'app-builtin-addons' }, { ...own, id: 'look@vitre.test', type: 'theme' }] });
        const zip = Cc['@mozilla.org/zipwriter;1'].createInstance(Ci.nsIZipWriter), file = Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile), text = Cc['@mozilla.org/io/string-input-stream;1'].createInstance(Ci.nsIStringInputStream);
        file.initWithPath(PathUtils.join(PathUtils.profileDir, 'add-on.xpi'));
        text.setByteStringData(JSON.stringify({ manifest_version: 2, name: 'Brought', version: '1.0', browser_specific_settings: { gecko: { id } } }));
        zip.open(file, 0x02 | 0x08 | 0x20);
        zip.addEntryStream('manifest.json', Date.now() * 1000, 0, text, false);
        zip.close();
        prefs.setStringPref('extensions.getAddons.get.url', '${site}add-ons?ids=%IDS%');
        prefs.setBoolPref('xpinstall.signatures.required', false);
        prefs.setBoolPref('extensions.install.requireBuiltInCerts', false);
        const { migrate } = await offered();
        const [done, { importedExtensions, totalExtensions }] = await new Promise(ok => migrate((...said) => ok(said)));
        Object.assign(result, { done, said: importedExtensions.length + ' of ' + totalExtensions.length, waits: !(await add_on()) });
        result.notice = await until(() => notice.isOpen && notice.text.textContent, 4000);
        notice.action.click();
        await until(() => !host.extensionAsks.list.length && host.extensions.list().some(x => x.id === id), 8000);
        result.on = (await add_on())?.isActive;
        await new Promise((await offered()).migrate);   // what is here is not asked for again
      } finally {
        for (const name of ['extensions.getAddons.get.url', 'xpinstall.signatures.required', 'extensions.install.requireBuiltInCerts']) prefs.clearUserPref(name);
        await (await add_on())?.uninstall();
        await open.close();
        await IOUtils.remove(folder, { recursive: true });
      }
      return result;`,
      v => [v.none && v.done && v.said === '1 of 2' && v.waits && v.notice === '1 extension is ready to be added' && v.on && askedFor.join(' then ') === `${ADD_ON},gone@vitre.test then gone@vitre.test`,
        `offered without any ${!v.none}, ${v.said}, waits ${v.waits}, "${v.notice}", on ${v.on}, asked for ${askedFor.join(' then ')}`]);

    await check('A link dragged to the edge brings the sidebar out, and opens where it is let go', `
      const { dock, sidebar, model, host } = vitre, before = model.list().map(t => t.id);
      const data = new win.DataTransfer();
      for (const [type, text] of [['text/x-moz-url', '${site}dropped\\nDropped'], ['text/uri-list', '${site}dropped'], ['text/plain', '${site}dropped']]) data.setData(type, text);
      const send = (type, el, x, y) => { const e = new win.DragEvent(type, { bubbles: true, cancelable: true, view: win, dataTransfer: data, clientX: x, clientY: y }); el.dispatchEvent(e); return e.defaultPrevented; };
      const page = win.gBrowser.selectedBrowser, y = win.innerHeight - 90, result = {}, hides = vitre.settings.get('sidebar.autoHide');
      vitre.settings.set('sidebar.autoHide', true);
      const one = host.tabs.open({ url: '${site}one', background: true }), two = host.tabs.open({ url: '${site}two', background: true });
      try {
        await until(() => dock.state === 'hidden', 3000);
        send('dragover', page, 300, y); send('dragover', page, 0, y);
        result.out = await until(() => dock.state === 'peek', 2000);
        const row = await until(() => sidebar.rowFor(two), 3000); await sleep(700);
        const r = row.getBoundingClientRect();
        result.takes = send('dragover', row, r.x + 30, r.y + 4);
        result.line = !sidebar.indicator.hidden;
        send('drop', row, r.x + 30, r.y + 4);
        const added = await until(() => model.list().find(t => !before.includes(t.id) && t.id !== one && t.id !== two), 5000);
        const order = () => model.list().map(t => t.id);
        result.between = !!added && await until(() => order().indexOf(added.id) === order().indexOf(one) + 1 && order().indexOf(two) === order().indexOf(one) + 2, 3000);
        result.opens = !!added && await until(() => model.get(added.id)?.url.endsWith('/dropped'), 8000);
        result.quiet = !model.get(added.id).active && sidebar.indicator.hidden;
        send('dragover', page, 900, 300);
        result.away = await until(() => dock.state === 'hidden', 4000);
      } finally {
        for (const t of model.list()) if (!before.includes(t.id)) host.tabs.close(t.id);
        vitre.settings.set('sidebar.autoHide', hides);
      }
      return result;`,
      v => [v.out && v.takes && v.line && v.between && v.opens && v.quiet && v.away, `sidebar comes out ${v.out}, takes it ${v.takes}, shows where ${v.line}, lands between ${v.between}, opens ${v.opens} in the background ${v.quiet}, sidebar goes ${v.away}`]);

    // Whatever listens to something that outlives the window has to stop, or the window stays in
    // memory for good, and all of Vitre in it (issue #283).
    await check('A window that was closed is let go', `
      const { windowManager } = ChromeUtils.importESModule('chrome://remote/content/shared/WindowManager.sys.mjs');
      const memory = Cc['@mozilla.org/memory-reporter-manager;1'].getService(Ci.nsIMemoryReporterManager), closed = [];
      windowManager.stopTracking();   // the remote control these checks go through keeps windows itself
      try {
        for (const options of [{}, { private: true }]) {
          let opened = win.OpenBrowserWindow(options);
          await until(() => opened.vitre?.launcher && opened.gBrowserInit?.delayedStartupFinished, 15000);
          opened.vitre.settingsPage.open('about');
          opened.vitre.library.open('history');
          await sleep(500);
          closed.push(Cu.getWeakReference(opened));
          const gone = new Promise(ok => opened.addEventListener('unload', () => ok(), { once: true }));
          opened.close();
          await gone;
          opened = null;
        }
        const held = () => closed.filter(ref => { try { return !!ref.get(); } catch { return false; } }).length;
        for (let i = 0; i < 10 && held(); i++) { await sleep(300); await new Promise(ok => memory.minimizeMemoryUsage(ok)); }
        return { held: held(), of: closed.length };
      } finally {
        windowManager.startTracking();
      }`,
    v => [v.of === 2 && v.held === 0, `${v.held} of ${v.of} still in memory`]);

    // A private window (issue #225) says so on every page, and has no containers.
    await check('A private window has a mask in the notch and the sidebar, also beside a timer, and a normal one has not', `
      const signs = v => [!!v.dock.notch.querySelector('.vt-island-mask'), v.sidebar.menuBtn.title.startsWith('Private window'), !!v.host.isPrivate, !v.host.containers].map(Number).join('');
      const here = signs(vitre), opened = win.OpenBrowserWindow({ private: true });
      try {
        await until(() => opened.vitre?.sidebar && opened.gBrowserInit?.delayedStartupFinished, 15000);
        const page = opened.gBrowser.selectedTab = opened.gBrowser.addTrustedTab('data:text/html,<title>Quiet</title>');
        await until(() => page.label === 'Quiet' && opened.vitre.dock.notch.querySelector('.vt-island-mask'), 5000);
        const there = signs(opened.vitre), { notch } = opened.vitre.dock;
        opened.vitre.notchTools.startTimer(290000, { quiet: true });
        const beside = !!await until(() => notch.dataset.island === 'timer' && notch.querySelector('[data-kind="timer"] > .vt-island-mask'), 5000);
        opened.vitre.notchTools.stopQuietTimer();
        return { here, there, beside };
      } finally {
        opened.close();
        await until(() => opened.closed, 5000);
      }`,
      v => [v.here === '0000' && v.there === '1111' && v.beside, JSON.stringify(v)]);

    // Firefox has them in a grey of its own (issue #467).
    await check("The text fields in Firefox's own panels have Vitre's colours, in light and dark", `
      const b = win.gBrowser, { settings } = vitre, had = settings.get('appearance.theme'), seen = {};
      const ours = name => { const el = doc.querySelector('.vitre').appendChild(doc.createElement('i')); el.style.color = 'var(' + name + ')'; const { color } = win.getComputedStyle(el); el.remove(); return color; };
      const field = () => doc.getElementById('tab-group-name'), panel = () => field()?.closest('panel');
      const group = b.addTabGroup([b.addTrustedTab('about:blank')], { isUserTriggered: true, showCreateUI: true });
      try {
        await until(() => panel()?.state === 'open', 5000);
        for (const tone of ['light', 'dark']) {
          settings.set('appearance.theme', tone);
          seen[tone] = !!await until(() => { const is = win.getComputedStyle(field()); return is.backgroundColor === ours('--vt-selected') && is.color === ours('--vt-text'); }, 3000);
        }
      } finally { settings.set('appearance.theme', had); panel()?.hidePopup(); await b.removeTabGroup(group, { animate: false }); }
      return seen;`,
      v => [v.light && v.dark, JSON.stringify(v)]);

    // A page of a site says something with the web's own Notification (issue #332).
    const NOTIFY = `
      const { gBrowser } = win, before = gBrowser.selectedTab, { alerts } = vitre.host, { focus } = Services;
      // A window that was here and is closed again leaves none in front.
      win.focus();
      await until(() => focus.activeWindow === win, 4000);
      const principal = Services.scriptSecurityManager.createContentPrincipalFromOrigin(new URL('${site}').origin);
      Services.perms.addFromPrincipal(principal, 'desktop-notification', Services.perms.ALLOW_ACTION);
      const page = gBrowser.addTrustedTab('${site}notify');
      await until(() => !page.hasAttribute('busy') && page.label.startsWith('Notify'), 8000);
      const say = what => page.linkedBrowser.loadURI(Services.io.newURI('${site}notify#' + what), { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      const heard = what => until(() => page.label.split(' ').includes(what), 4000).then(Boolean);
      const rowIn = (d, title) => [...d.querySelectorAll('.vt-alert')].find(row => row.querySelector('.vt-alert-title').textContent === title);
      const putBack = () => { alerts.quiet(0); gBrowser.selectedTab = before; gBrowser.removeTab(page); Services.perms.removeFromPrincipal(principal, 'desktop-notification'); };`;

    await check('What a site has to say comes out of the notch and goes back into it', `
      ${NOTIFY}
      const result = {}, el = doc.querySelector('.vt-alerts'), focused = doc.activeElement;
      try {
        await quietNotch();
        say('One');
        const one = await until(() => rowIn(doc, 'One'), 4000);
        // The notch grew to tell of the tab that opened behind, and is back at its size by then.
        await until(() => vitre.island.state === 'rest', 5000);
        await sleep(600);
        const box = el.getBoundingClientRect(), notch = vitre.dock.notch.getBoundingClientRect();
        result.said = [...one.querySelectorAll('.vt-alert-text, .vt-alert-source')].map(e => e.textContent).join(' from ');
        result.beside = Math.abs(box.left - notch.right - 8) <= 2 && box.top >= 0 && box.bottom <= win.innerHeight;
        result.focus = doc.activeElement === focused && focus.activeWindow === win;
        say('Two');
        await until(() => rowIn(doc, 'Two'), 4000);
        result.order = [...el.querySelectorAll('.vt-alert-title')].map(e => e.textContent).join(' ');
        rowIn(doc, 'One').querySelector('.vt-alert-main').click();
        result.pressed = await heard('One:click') && await heard('One:close') && !rowIn(doc, 'One');
        rowIn(doc, 'Two').querySelector('[aria-label="Dismiss"]').click();
        result.dismissed = await heard('Two:close') && !page.label.includes('Two:click') && Boolean(await until(() => el.hidden, 3000));
        alerts.quiet(60000);
        say('Three');
        result.quiet = await heard('Three:show') && await heard('Three:close') && el.hidden;
        result.menu = await windowMenuHas('Messages are quiet');
        alerts.quiet(0);
        result.after = !await windowMenuHas('Messages are quiet');
        return result;
      } finally { putBack(); }
      async function windowMenuHas(label) {
        win.synthesizeMouseEvent('contextmenu', win.innerWidth / 2, 3, { button: 2 });
        const menu = await until(() => vitre.root.querySelector('.vt-menu:not([hidden])'), 800), has = Boolean(menu?.textContent.includes(label));
        menu?.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await until(() => !vitre.root.querySelector('.vt-menu:not([hidden])'), 2000);
        return has;
      }`,
      v => [v.said === `To be read from ${new URL(site).host}` && v.order === 'Two One' && ['beside', 'focus', 'pressed', 'dismissed', 'quiet', 'menu', 'after'].every(k => v[k] === true), JSON.stringify(v)]);

    await check('With another app in front it is in a small window at the corner of the screen', `
      ${NOTIFY}
      const cornerOf = () => [...Services.wm.getEnumerator('vitre:alerts')][0], result = {};
      // Any window that is not the browser's stands for the other app.
      const other = win.openDialog('about:blank', '_blank', 'chrome,width=120,height=120');
      try {
        await until(() => focus.activeWindow && focus.activeWindow !== win, 4000);
        // Whoever runs this may have asked the system for quiet, and then it is the system's.
        const { AlertsService } = win.ChromeUtils.importESModule([...doc.scripts].find(s => s.src.endsWith('/firefox/load.js')).src.replace('load.js', 'AlertsService.sys.mjs'));
        if (AlertsService.isHeldBack) return { heldBack: true };
        say('Away');
        // Under Wayland it is the system's, which alone can put it at the corner, or the window's where no
        // system shows it. And there a new window does not have to get to the front.
        if (!AlertsService.hasCorner) {
          await sleep(700);
          const inFront = focus.activeWindow === win;
          return { inFront, here: Boolean(rowIn(doc, 'Away')), corner: Boolean(cornerOf()) };
        }
        const corner = await until(cornerOf, 4000);
        const row = await until(() => rowIn(corner.document, 'Away'), 4000);
        await sleep(700);
        const { screen } = corner, list = corner.document.querySelector('.vt-alerts').getBoundingClientRect();
        result.fits = Math.abs(list.height - corner.innerHeight) <= 1 && Math.abs(list.width - corner.innerWidth) <= 1;
        result.at = [screen.availLeft + screen.availWidth - corner.screenX - corner.outerWidth, screen.availTop + screen.availHeight - corner.screenY - corner.outerHeight].join(' ');
        result.notHere = !rowIn(doc, 'Away');
        row.querySelector('.vt-alert-main').click();
        result.pressed = await heard('Away:click') && await heard('Away:close');
        result.gone = Boolean(await until(() => !cornerOf(), 4000));
        return result;
      } finally { other.close(); win.focus(); await until(() => focus.activeWindow === win, 4000); putBack(); }`,
      v => [v.heldBack || (v.corner === false && (v.here || !v.inFront)) || (v.at === '14 14' && ['fits', 'notHere', 'pressed', 'gone'].every(k => v[k] === true)), JSON.stringify(v)]);

    // Whatever moves the window is a title bar to Windows, which opens its own menu there unless the
    // event's default is prevented (issue #330).
    await check('A right click beside things opens the menu of the window, wherever it can be moved by', `
      const { gBrowser } = win, { sidebar, settings, model, dock } = win.vitre, before = gBrowser.selectedTab, result = {}, tabs = [];
      const kept = Object.fromEntries(['layout.topBar', 'sidebar.autoHide'].map(key => [key, settings.get(key)]));
      let prevented = null;
      const heard = e => { prevented = e.defaultPrevented; };
      win.addEventListener('contextmenu', heard, { mozSystemGroup: true });
      const press = async (x, y) => {
        prevented = null;
        win.synthesizeMouseEvent('contextmenu', x, y, { button: 2 });
        const menu = await until(() => vitre.root.querySelector('.vt-menu:not([hidden])'), 800);
        const labels = [...menu?.querySelectorAll('.vt-menu-item') ?? []].map(i => i.firstElementChild.textContent);
        menu?.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await until(() => !vitre.root.querySelector('.vt-menu:not([hidden])'), 2000);
        const page = [...doc.querySelectorAll('menupopup')].filter(p => p.state === 'open' || p.state === 'showing');
        for (const popup of page) popup.hidePopup();
        return prevented + ' ' + (page.length ? 'and of the page' : labels.length > 4 && labels[0] === 'New tab' && labels.at(-1) === 'Vitre settings');
      };
      const middle = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - Math.min(40, r.height / 2)]; };
      try {
        for (const url of ['chrome://browser/content/blanktab.html', 'about:newtab', '${site}story']) {
          const tab = gBrowser.selectedTab = gBrowser.addTrustedTab(url);
          tabs.push(tab);
          await until(() => tab.linkedBrowser.currentURI.spec === url && !tab.hasAttribute('busy') && doc.documentElement.hasAttribute('data-vt-home') === !url.endsWith('story'), 8000);
          await sleep(200);
          if (url.endsWith('story')) result.strip = await press(win.innerWidth / 2, 3);
          else result[url.includes('blank') ? 'home' : 'homeOutside'] = await press(win.innerWidth / 2, 3) + ' ' + await press(...middle(doc.getElementById('tabbrowser-tabbox')));
        }
        settings.set('sidebar.autoHide', false);
        settings.set('layout.topBar', 'always');
        await until(() => dock.state === 'docked' && doc.querySelector('.vt-topbar'), 4000);
        await sleep(400);
        result.sidebar = await press(...middle(sidebar.middleEl));
        const bar = doc.querySelector('.vt-topbar').getBoundingClientRect();
        result.topBar = await press(bar.left + bar.width * 0.6, bar.top + bar.height / 2);
      } finally {
        win.removeEventListener('contextmenu', heard, { mozSystemGroup: true });
        for (const [key, value] of Object.entries(kept)) settings.set(key, value);
        gBrowser.selectedTab = before;
        for (const tab of tabs) gBrowser.removeTab(tab);
      }
      return result;`,
      v => [Object.keys(v).length === 5 && Object.values(v).every(r => /^true true( true true)?$/.test(r)), `prevented, and with the entries: ${JSON.stringify(v)}`]);

    // The pages of a tab (issue #223), from a right click on Back, and the middle button.
    await check('Back lists the pages of the tab, and the middle button opens one in a new tab', `
      const b = win.gBrowser, before = b.selectedTab, result = {}, principal = Services.scriptSecurityManager.getSystemPrincipal();
      const tab = b.selectedTab = b.addTrustedTab('${site}page1'), made = [tab];
      const at = (page, of = b.selectedBrowser) => until(() => of.currentURI.spec === '${site}' + page && !b.getTabForBrowser(of).hasAttribute('busy'), 5000);
      const press = (label, type, init) => vitre.sidebar.el.querySelector('.vt-pagebtns [aria-label="' + label + '"]').dispatchEvent(new win.MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
      const items = () => [...vitre.root.querySelectorAll('.vt-menu:not([hidden]) .vt-menu-item')];
      try {
        await at('page1');
        for (const page of ['page2', 'page3']) {
          tab.linkedBrowser.fixupAndLoadURIString('${site}' + page, { triggeringPrincipal: principal });
          await at(page);
        }
        // As if something had been clicked on each: a page nobody used is not listed.
        const history = tab.linkedBrowser.browsingContext.sessionHistory;
        for (let i = 0; i < history.count; i++) history.getEntryAtIndex(i).hasUserInteraction = true;
        press('Back', 'contextmenu');
        result.listed = items().map(i => i.title.slice(-5) + (i.getAttribute('aria-checked') === 'true' ? '*' : '')).join(' ');
        items().at(-1)?.click();
        result.twoBack = !!(await at('page1'));
        await until(() => vitre.host.nav.state().canGoForward, 2000);
        const count = b.tabs.length;
        press('Forward', 'auxclick', { button: 1 });
        await until(() => b.tabs.length > count, 3000);
        made.push(...[...b.tabs].slice(-1));
        result.beside = !!(await at('page2', made.at(-1).linkedBrowser)) && tab.linkedBrowser.currentURI.spec.endsWith('page1');
        return result;
      } finally {
        b.selectedTab = before;
        for (const one of new Set(made)) if (one !== before && one.isConnected) b.removeTab(one, { animate: false });
      }`,
      v => [v.listed === 'page3* page2 page1' && v.twoBack && v.beside, JSON.stringify(v)]);

    // Container tabs (issue #221): cookies of their own, a ring in the sidebar, and a new tab whose
    // address can be typed at once.
    await check('A page opens again in a container, with cookies of its own and a ring that says so', `
      const b = win.gBrowser, before = b.selectedTab, { model, host, sidebar } = vitre, at = '${site}container', result = {};
      const page = b.selectedTab = b.addTrustedTab(at);
      const made = [page];
      const said = tab => Services.cookies.getCookiesFromHost('127.0.0.1', tab.linkedBrowser.contentPrincipal.originAttributes).filter(c => c.name === 'who').map(c => c.value).join();
      const keep = (value, attributes) => Services.cookies.add('127.0.0.1', '/', 'who', value, false, false, true, Date.now() + 3600000, attributes, Ci.nsICookie.SAMESITE_LAX, Ci.nsICookie.SCHEME_HTTP);
      const loaded = tab => until(() => tab.linkedBrowser.currentURI.spec === at && !tab.hasAttribute('busy'), 5000);
      try {
        await loaded(page);
        const id = model.active().id, work = host.containers.list[1];
        const copy = host.tabs.openIn(id, work.id);
        made.push(b.selectedTab);
        await until(() => model.active().id === copy, 2000);
        await loaded(b.selectedTab);
        result.container = model.active().container?.name === work.name;
        result.beside = model.list().findIndex(t => t.id === copy) - model.list().findIndex(t => t.id === id);
        keep('usual', page.linkedBrowser.contentPrincipal.originAttributes);
        keep('work', b.selectedTab.linkedBrowser.contentPrincipal.originAttributes);
        result.cookies = [said(page), said(b.selectedTab)].join(' ');
        const row = await until(() => sidebar.rowFor(copy), 2000);
        result.ring = row.dataset.container === work.colour && !sidebar.rowFor(id).dataset.container;
        const count = b.tabs.length;
        sidebar.el.querySelector('.vt-sb-newtab').dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 200 }));
        const entry = [...vitre.root.querySelectorAll('.vt-menu-item')].find(i => i.textContent.endsWith(' ' + work.name));
        entry?.click();
        await until(() => b.tabs.length > count, 2000);
        made.push(b.selectedTab);
        result.typing = !!(await until(() => win.gURLBar.focused, 3000)) && b.selectedTab.getAttribute('usercontextid') === work.id;
        return result;
      } finally {
        for (const tab of made) Services.cookies.removeCookiesWithOriginAttributes(JSON.stringify({ userContextId: tab.userContextId || 0 }), '127.0.0.1');
        b.selectedTab = before;
        for (const tab of new Set(made)) if (tab !== before && tab.isConnected) b.removeTab(tab, { animate: false });
      }`,
      v => [v.container && v.beside === 1 && v.cookies === 'usual work' && v.ring && v.typing, JSON.stringify(v)]);

    // Several tabs at once (issue #220): Firefox keeps what is picked, the sidebar shows it.
    await check('Tabs picked with Ctrl and Shift are closed, brought back and moved together', `
      const b = win.gBrowser, before = b.selectedTab, { model, dock, sidebar } = vitre, was = dock.state, result = {};
      const tabs = [...'abcde'].map(n => b.addTrustedTab('data:text/html,<title>Pick ' + n + '</title>'));
      const names = list => list.filter(t => t.title.startsWith('Pick ')).map(t => t.title.slice(5)).join('');
      const press = (n, keys = {}) => sidebar.rowFor(model.list().find(t => t.title === 'Pick ' + n).id).dispatchEvent(new win.MouseEvent('click', { bubbles: true, ...keys }));
      const picked = want => until(() => names(model.picked()) === want, 2000).then(() => names(model.picked()));
      let other = null;
      try {
        if (dock.state !== 'docked') dock.toggle();
        await until(() => names(model.list()) === 'abcde', 5000);
        press('b'); await until(() => names([model.active()]) === 'b');
        press('d', { ctrlKey: true }); result.ctrl = await picked('bd');
        press('c', { shiftKey: true }); result.shift = await picked('cd');
        press('a'); result.plain = await picked('');
        press('b', { ctrlKey: true }); press('d', { ctrlKey: true }); await picked('abd');
        const row = sidebar.rowFor(model.picked()[1].id), at = row.getBoundingClientRect();
        row.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.left + 40, clientY: at.top + 10 }));
        result.menu = [...vitre.root.querySelectorAll('.vt-menu-item')].some(i => i.textContent === 'Close 3 tabs');
        sidebar.menu.close();
        win.BrowserCommands.closeTabOrWindow();
        result.closed = await until(() => names(model.list()) === 'ce', 2000) && 'ce';
        await sleep(400);
        ChromeUtils.importESModule('resource:///modules/sessionstore/SessionWindowUI.sys.mjs').SessionWindowUI.undoCloseTab(win);
        await until(() => names(model.list()).length === 5, 5000);
        result.back = names(model.list());
        press('c'); press('d', { ctrlKey: true }); await picked('cd');
        dock.toggle(); result.hidden = await picked(''); dock.toggle();
        press('c'); press('e', { ctrlKey: true }); await picked('ce');
        const opened = new Promise(done => Services.obs.addObserver(function seen(w) { Services.obs.removeObserver(seen, 'browser-delayed-startup-finished'); done(w); }, 'browser-delayed-startup-finished'));
        model.host.moveToWindow(model.picked()[0].id);
        other = await opened;
        const there = await until(() => { const m = other.vitre?.model; return m && names(m.list()) === 'ce' ? m : null; }, 8000);
        result.moved = names(model.list()) + ' and ' + (there ? names(there.list()) : 'nothing') + ', picked there ' + (there?.picked().length ?? '?');
        return result;
      } finally {
        sidebar.menu?.close();
        other?.close();
        if (dock.state !== was) dock.toggle();
        b.selectedTab = before;
        for (const t of [...b.tabs]) if (t.label.startsWith('Pick ')) b.removeTab(t, { animate: false });
      }`,
    v => [v.ctrl === 'bd' && v.shift === 'cd' && v.plain === '' && v.menu && v.closed === 'ce' && v.back === 'abcde' && v.hidden === '' && v.moved === 'abd and ce, picked there 0', JSON.stringify(v)]);

    await check('A tab dragged out of the window gets one of its own', `
      const { sidebar, model, host, dock } = vitre, windows = () => [...Services.wm.getEnumerator('navigator:browser')], open = windows();
      const id = host.tabs.open({ url: 'data:text/html,<title>Taken out</title>Out', background: true }), peeked = dock.state === 'hidden';
      if (peeked) dock.peek({ focus: true });
      let other = null;
      try {
        await until(() => model.get(id)?.title === 'Taken out', 8000);
        const row = await until(() => sidebar.rowFor(id), 3000); await sleep(600);
        const r = row.getBoundingClientRect(), x = r.x + 40, y = r.y + r.height / 2;
        const send = (type, el, px, py, buttons) => el.dispatchEvent(new win.PointerEvent(type, { bubbles: true, cancelable: true, view: win, pointerId: 1, button: type === 'pointermove' ? -1 : 0, buttons, clientX: px, clientY: py }));
        send('pointerdown', row, x, y, 1);
        for (const px of [x + 20, win.innerWidth / 2, win.innerWidth + 120]) { send('pointermove', row, px, y, 1); await sleep(30); }
        send('pointerup', row, win.innerWidth + 120, y, 0);
        other = await until(() => windows().find(w => !open.includes(w) && w.gBrowser?.selectedBrowser?.contentTitle === 'Taken out'), 15000);
        return { moved: !!other && !model.get(id), kept: model.list().length };
      } finally {
        other?.close();
        await until(() => windows().length === open.length, 5000);
        if (model.get(id)) host.tabs.close(id);
        if (peeked) dock.hide();
      }`,
      v => [v.moved && v.kept > 0, `moved ${v.moved}, ${v.kept} tabs left here`]);

    await check('A panel from the hidden address bar opens beside the notch', `
      const { dock, model, host } = vitre, front = model.active().id, hides = vitre.settings.get('sidebar.autoHide');
      vitre.settings.set('sidebar.autoHide', true);
      const id = host.tabs.open({ url: '${site}marked' });
      const panel = () => doc.getElementById('editBookmarkPanel');
      try {
        await until(() => model.active()?.id === id && !model.active().loading && model.active().url.endsWith('/marked'), 8000);
        win.gBrowser.selectedBrowser.focus();
        await until(() => !vitre.addressBar.shown && dock.state === 'hidden', 4000);
        dock.peek({ focus: true }); await sleep(600); dock.hide();   // still on its way when the hint comes
        const placed = p => { const r = p.getBoundingClientRect(), n = dock.notch.getBoundingClientRect(); return { from: p.anchorNode?.className, gap: Math.round(r.left - n.right), below: Math.round(r.top - n.top) }; };   // a shadow's room of 18 px included
        const result = {}, hint = () => doc.getElementById('confirmation-hint');
        win.ConfirmationHint.show(doc.getElementById('PanelUI-menu-button'), 'confirmation-hint-password-saved');
        if (await until(() => hint()?.state === 'open', 8000)) result.hint = placed(hint());
        hint()?.hidePopup();
        // The first press saves the page, the second opens the editor.
        for (let n = 0; n < 2; n++) await win.PlacesCommandHook.bookmarkPage();
        if (await until(() => panel()?.state === 'open', 8000)) result.editor = placed(panel());
        return { ...result, shown: vitre.addressBar.shown };
      } finally {
        panel()?.hidePopup();
        await until(() => panel()?.state !== 'open', 3000);
        await win.PlacesUtils.bookmarks.fetch({ url: '${site}marked' }).then(b => b && win.PlacesUtils.bookmarks.remove(b));
        host.tabs.close(id); host.tabs.activate(front);
        vitre.settings.set('sidebar.autoHide', hides);
      }`,
      v => [[v.hint, v.editor].every(p => p?.from === 'vt-panel-place' && Math.abs(p.gap) < 30 && Math.abs(p.below) < 60) && !v.shown, `the hint ${JSON.stringify(v.hint)}, the editor ${JSON.stringify(v.editor)}, bar shown ${v.shown}`]);

    await check('The tab menu copies, mutes and closes tabs, and moves one to a new window', `
      const { host, model, sidebar } = win.vitre, tabs = host.tabs, before = model.list().map(t => t.id);
      const page = n => 'data:text/html,<title>Menu ' + n + '</title>' + n;
      const press = async (id, label) => {
        const row = await until(() => sidebar.rowFor(id), 3000), r = row.getBoundingClientRect();
        row.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 20, clientY: r.y + 5 }));
        const item = [...doc.querySelectorAll('#vitre-root .vt-menu-item')].find(el => el.firstElementChild.textContent === label);
        if (!item) throw new Error('no ' + label + ' in the menu');
        item.click();
      };
      const windows = () => [...Services.wm.getEnumerator('navigator:browser')], open = windows();
      const result = {};
      const one = tabs.open({ url: page(1), background: true }), two = tabs.open({ url: page(2), background: true });
      let other = null;
      try {
        await until(() => model.get(two)?.title === 'Menu 2' && model.get(one)?.title === 'Menu 1', 8000);
        await press(one, 'Duplicate');
        const list = () => model.list().filter(t => !before.includes(t.id));
        result.copy = await until(() => { const names = list().map(t => t.title).join(); return names === 'Menu 1,Menu 1,Menu 2' && names; }, 8000);
        tabs.setMuted(two, true); await until(() => model.get(two).muted, 2000);
        await press(two, 'Unmute');
        result.unmuted = await until(() => !model.get(two).muted, 2000);
        await press(two, 'Move to a new window');
        other = await until(() => windows().find(w => !open.includes(w) && w.gBrowser?.selectedBrowser?.contentTitle === 'Menu 2'), 15000);
        result.moved = !!other && !model.get(two);
      } finally {
        other?.close();
        await until(() => windows().length === open.length, 5000);
        for (const t of model.list()) if (!before.includes(t.id)) tabs.close(t.id);
      }
      return result;`,
      v => [!!v.copy && v.unmuted && v.moved, `copied ${v.copy}, unmuted ${v.unmuted}, moved ${v.moved}`]);

    // The menu at the foot of the sidebar has what a toolbar would (issue #151). History and
    // downloads open over the page (issue #158), from there and from Firefox's own commands.
    await check('History and downloads open over the page', `
      const { sidebar, library } = win.vitre, tabs = win.gBrowser.tabs.length;
      const result = { opened: [] };
      const say = async () => { await until(() => library.isOpen && !library.el.hidden, 3000); result.opened.push(library.view); library.close(); };
      try {
        for (const label of ['History', 'Downloads']) {
          sidebar.menuBtn.click();
          const items = [...doc.querySelectorAll('#vitre-root .vt-menu-item')];
          result.labels = items.map(el => el.firstElementChild.textContent);
          items.find(el => el.firstElementChild.textContent === label)?.click();
          await say();
        }
        win.PlacesCommandHook.showPlacesOrganizer('History'); await say();
        win.BrowserCommands.downloadsUI(); await say();
        result.tabs = win.gBrowser.tabs.length - tabs;
        result.windows = [...Services.wm.getEnumerator('Places:Organizer')].length;
      } finally { library.close(); }
      return result;`,
      v => [v.opened.join() === 'history,downloads,history,downloads' && !v.tabs && !v.windows && ['New window', 'New private window', 'Reopen closed tab', 'Passwords', 'Print\u2026'].every(l => v.labels.includes(l)) && !v.labels.includes('Tab launcher'),
        `opened ${v.opened.join(', ')}, ${v.tabs} new tabs, ${v.windows} library windows; the menu has ${v.labels.join(', ')}`]);

    // What was closed is listed there too, and comes back with its past (issue #231).
    await check('Closed tabs are listed, and one comes back where it was with the pages behind it', `
      const { gBrowser, SessionStore } = win, { library } = win.vitre, result = {}, before = gBrowser.selectedTab;
      const load = async (browser, path) => { browser.fixupAndLoadURIString('${site}' + path, { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }); await until(() => browser.currentURI.spec.endsWith(path) && !browser.webProgress.isLoadingDocument, 8000); };
      const rows = () => [...library.bodyEl.querySelectorAll('.vt-list-row')], find = text => rows().find(r => r.textContent.includes(text));
      const open = path => { const tab = gBrowser.addTrustedTab('about:blank', { index: gBrowser.tabs.length }); gBrowser.selectedTab = tab; return load(tab.linkedBrowser, path).then(() => tab); };
      let back = null;      // nobody touches these pages, and Firefox's Back may leave such out
      try {
        while (SessionStore.getClosedTabCountForWindow(win)) SessionStore.forgetClosedTab(win, 0);
        const first = await open('closed-one');
        await load(first.linkedBrowser, 'closed-two');
        const other = await open('closed-three'), place = first._tPos;
        await sleep(300);
        gBrowser.selectedTab = before;
        gBrowser.removeTab(first); gBrowser.removeTab(other);
        await library.open('closed');
        await until(() => find('closed-two') && find('closed-three'), 4000);
        result.rows = rows().length;
        find('closed-three').querySelector('.vt-tool-icon').click();
        await until(() => !find('closed-three'), 3000);
        result.removed = !find('closed-three') && rows().length === result.rows - 1;
        find('closed-two').querySelector('.vt-list-name').dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, clientX: 500, clientY: 300 }));
        [...doc.querySelectorAll('#vitre-root .vt-menu-item')].find(e => e.textContent === 'Reopen')?.click();
        await until(() => { back = gBrowser.selectedTab; return back !== before && back.linkedBrowser.currentURI.spec.endsWith('closed-two') && back.linkedBrowser.canGoBackIgnoringUserInteraction; }, 6000);
        Object.assign(result, { there: back.linkedBrowser.currentURI.spec.endsWith('closed-two'), past: back.linkedBrowser.canGoBackIgnoringUserInteraction, place: back._tPos === place, away: !library.isOpen, left: SessionStore.getClosedTabCountForWindow(win) });
      } finally {
        library.close();
        gBrowser.selectedTab = before;
        if (back && back !== before) gBrowser.removeTab(back);
      }
      return result;`,
      v => [v.rows >= 2 && v.removed && v.there && v.past && v.place && v.away && !v.left, JSON.stringify(v)]);

    await check('History is read by day, searched and cleared', `
      const { library } = win.vitre, { history } = win.PlacesUtils, HOUR = 3600e3, now = Date.now(), result = {};
      const at = (path, hours) => ({ url: 'https://vitre-library.example/' + path, title: 'Library ' + path, visits: hours.map(h => ({ date: new Date(now - h * HOUR), transition: history.TRANSITIONS.LINK })) });
      const names = () => [...library.bodyEl.querySelectorAll('.vt-list-name')].map(e => e.textContent).filter(t => t.startsWith('Library '));
      const find = async text => { library.searchEl.value = text; library.searchEl.dispatchEvent(new win.Event('input')); await sleep(400); };
      try {
        await history.insertMany([at('one', [30, 54]), at('two', [31]), ...Array.from({ length: 90 }, (_, i) => at('many-' + i, [80 + i / 60]))]);
        await library.open('history');
        result.first = names().filter(n => !n.includes('many')).join();
        library.bodyEl.scrollTop = 1e6;
        await until(() => { library.bodyEl.scrollTop = 1e6; return names().includes('Library many-89'); }, 5000);
        result.all = names().filter(n => n.includes('many')).length;
        await find('library many-4');
        result.found = names().length;
        library.bodyEl.querySelector('.vt-list-row .vt-tool-icon').click();
        await until(() => names().length === result.found - 1, 3000);
        result.removed = result.found - names().length;
        await find('library one');
        library.bodyEl.querySelector('.vt-list-row').dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, clientX: 500, clientY: 300 }));
        [...doc.querySelectorAll('.vt-menu-item')].find(e => e.textContent.startsWith('Remove all of'))?.click();
        result.left = true;
        for (let i = 0; i < 40 && result.left; i++) { await sleep(100); result.left = !!(await history.fetch('https://vitre-library.example/two')); }
        await find('library');
        result.leftShown = names().length;
      } finally {
        library.close();
        await history.removeByFilter({ host: 'vitre-library.example' });
      }
      result.empty = library.bodyEl.querySelectorAll('.vt-list-row').length;
      return result;`,
      v => [v.first === 'Library one,Library two,Library one' && v.all === 90 && v.found === 11 && v.removed === 1 && !v.left && v.leftShown === 0,
        `by day ${v.first}, ${v.all} of 90 after scrolling, ${v.found} found, ${v.removed} removed, site left ${v.left}, still shown ${v.leftShown}`]);

    await check('What is silent again leaves the notch, and nothing in it moves but the icon under the pointer', `
      const { model, island, dock } = win.vitre, gb = win.gBrowser, before = gb.selectedTab, notch = island.notch;
      const move = (x, y) => win.synthesizeMouseEvent('mousemove', x, y, {});
      const items = () => [...notch.querySelectorAll('.vt-island-body:not(.vt-island-leaving) > *')];
      const middle = el => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      const tab = gb.addTab('data:text/html,<title>Song</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      const sound = on => { tab.toggleAttribute('soundplaying', on); gb._tabAttrModified(tab, ['soundplaying']); };
      // Resting on what plays would open its card, so the pointer goes on to another icon.
      const open = async () => {
        move(700, 300); await sleep(600);
        move(...middle(notch)); await until(() => island.state === 'peek', 3000);
        for (let i = 0; i < 12; i++) { move(...middle(notch.querySelector('[data-act="new"]'))); await sleep(60); }
      };
      try {
        await until(() => model.all().some(t => t.title === 'Song'), 5000);
        const id = model.all().find(t => t.title === 'Song').id, shown = () => items().some(el => el.dataset.tab === id);
        dock.hide(); await until(() => dock.state === 'hidden', 3000);
        sound(true); await quietNotch(); await open();
        const heard = shown();
        sound(false); await sleep(300);
        const held = shown();
        await open();
        const after = shown(), list = items(), rest = list.map(middle);
        let moved = 0;
        for (const el of list) {
          move(...middle(el)); await sleep(250);
          list.forEach((other, i) => { const at = middle(other); moved = Math.max(moved, Math.abs(at[0] - rest[i][0]), Math.abs(at[1] - rest[i][1])); });
        }
        return { heard, held, after, moved, items: list.length };
      } finally { gb.selectedTab = before; gb.removeTab(tab); move(700, 300); }`,
    v => [v.heard && v.held && !v.after && v.items > 3 && v.moved < 0.6, JSON.stringify(v)]);
    // The button that was pressed has the focus then, which kept the card open (issue #354).
    await check('A card of the notch goes when the pointer leaves it, also after a press in it', `
      const { model, island, dock } = win.vitre, gb = win.gBrowser, before = gb.selectedTab;
      const mouse = (type, x, y) => win.synthesizeMouseEvent(type, x, y, { button: 0, clickCount: type === 'mousemove' ? 0 : 1 });
      const middle = el => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      const tab = gb.addTab('data:text/html,<title>Card</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      try {
        await until(() => model.all().some(t => t.title === 'Card'), 5000);
        const id = model.all().find(t => t.title === 'Card').id, item = () => island.notch.querySelector('.vt-island-body:not(.vt-island-leaving) [data-tab="' + id + '"]');
        dock.hide(); await until(() => dock.state === 'hidden', 3000);
        mouse('mousemove', 700, 300);
        tab.toggleAttribute('soundplaying', true); gb._tabAttrModified(tab, ['soundplaying']); await quietNotch(); await until(item, 3000);
        const card = island.cardEl, isOpen = () => !card.hidden && card.checkVisibility();
        for (let i = 0; i < 20 && !isOpen(); i++) { if (item()) mouse('mousemove', ...middle(item())); await sleep(100); }
        const opened = isOpen(); await sleep(600);
        const button = [...card.querySelectorAll('button')].find(el => /Pin to the notch/.test(el.textContent)) ?? card.querySelector('button');
        mouse('mousemove', ...middle(button)); mouse('mousedown', ...middle(button)); mouse('mouseup', ...middle(button)); await sleep(300);
        const pressed = card.contains(doc.activeElement);
        mouse('mousemove', 700, 300);
        return { opened, pressed, gone: await until(() => !isOpen(), 3000) };
      } finally { island.closeCard(); gb.selectedTab = before; gb.removeTab(tab); mouse('mousemove', 700, 300); }`,
      v => [v.opened && v.pressed && v.gone, JSON.stringify(v)]);
    await check('A card folds into the notch from where it is, also when the notch made way for the pointer', `
      const { host: { tabs }, model, island, dock } = win.vitre, { notch, cardEl: card } = island, gb = win.gBrowser, front = gb.selectedTab;
      const names = ['Up', 'Mid', 'Low'], made = names.map(name => gb.addTab('data:text/html,<title>' + name + '</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }));
      const move = (x, y) => win.synthesizeMouseEvent('mousemove', x, y, {}), middle = el => { const r = el.getBoundingClientRect(); return r.top + r.height / 2; };
      const away = async () => { dock.hide(); move(700, 300); await until(() => island.state === 'rest', 4000); await quietNotch(); await sleep(700); };
      const result = {};
      try {
        await until(() => names.every(name => model.all().some(t => t.title === name)), 8000);
        for (const tab of made) tabs.setNotch(tabs.idOf(tab), true);
        // The pin under the pointer stays there, so the notch opens further down or further up.
        for (const at of [0, 2]) {
          await away();
          const rest = middle(notch), r = notch.querySelectorAll('.vt-island-body:not(.vt-island-leaving) .vt-island-pin')[at].getBoundingClientRect();
          move(r.left + r.width / 2, r.top + r.height / 2);
          await until(() => island.state === 'peek', 3000); await sleep(900);
          const aside = Math.round(middle(notch) - rest);
          const button = notch.querySelector('[data-widget="timer"]').getBoundingClientRect();
          move(r.left + r.width / 2, button.top + button.height / 2); await sleep(200);
          island.openCard('timer', button); await sleep(900);
          const open = card.hidden ? NaN : middle(card); island.closeCard();
          const jump = Math.round(middle(notch) - open);
          await away();
          result[at] = { aside, jump, back: Math.round(middle(notch) - rest) };
        }
      } finally { island.closeCard(); gb.selectedTab = front; for (const tab of made) gb.removeTab(tab); move(700, 300); }
      return result;`,
      v => [Object.values(v).length === 2 && Object.values(v).every(({ aside, jump, back }) => Math.abs(aside) > 20 && Math.abs(jump) <= 2 && Math.abs(back) <= 2), JSON.stringify(v)]);
    await check('Pinned tabs are in sight on the notch at rest, tell of news, take a click and stay under the pointer as it opens', `
      const { model, island, dock, host, settings } = win.vitre, gb = win.gBrowser, before = gb.selectedTab, notch = island.notch;
      const move = (x, y) => win.synthesizeMouseEvent('mousemove', x, y, {});
      const middle = el => { const r = el.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      const pins = () => [...notch.querySelectorAll('.vt-island-body:not(.vt-island-leaving) .vt-island-pin')];
      const has = selector => pins().map(el => !!el.querySelector(selector) || el.matches(selector)).join();
      const away = async () => { dock.hide(); move(700, 300); await until(() => island.state === 'rest', 4000); await quietNotch(); await sleep(500); };
      const tabs = ['Post', 'Room', 'List'].map(title => gb.addTab('data:text/html,<title>' + title + '</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }));
      try {
        await until(() => ['Post', 'Room', 'List'].every(title => model.all().some(t => t.title === title)), 8000);
        await away();
        const bare = pins().length, tall = notch.offsetHeight;
        for (const tab of tabs) host.tabs.setNotch(host.tabs.idOf(tab), true);
        await away();
        const names = pins().map(el => el.title).join(), grown = notch.offsetHeight - tall;
        tabs[1].setAttribute('label', '(3) Room'); gb._tabAttrModified(tabs[1], ['label']);
        const news = await until(() => has('.vt-island-news') === 'false,true,false', 2000);
        // One press, before the notch has opened.
        pins()[1].dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 1 }));
        const there = await until(() => gb.selectedTab === tabs[1], 2000), sidebar = dock.state;
        await away();
        const marks = has('.vt-on') + ' ' + has('.vt-island-news');
        const [x, y] = middle(pins()[2]), id = pins()[2].dataset.tab;
        move(x, y); await until(() => island.state === 'peek', 3000); await sleep(1200);
        const under = doc.elementFromPoint(x, y)?.closest('[data-tab]')?.dataset.tab === id, twice = pins().length;
        await away();
        // Sound from a tab that is there already needs no second icon.
        const sound = on => { tabs[2].toggleAttribute('soundplaying', on); gb._tabAttrModified(tabs[2], ['soundplaying']); };
        const icons = () => notch.querySelectorAll('.vt-island-body:not(.vt-island-leaving) .vt-tile').length;
        host.tabs.setNotch(id, false); sound(true);
        await until(() => island.state === 'playing', 3000); await sleep(100);
        const apart = pins().length + '+' + (icons() - pins().length);
        host.tabs.setNotch(id, true); await sleep(200);
        const together = pins().length + '+' + (icons() - pins().length);
        sound(false); await until(() => island.state === 'rest', 25000);
        settings.set('notch.pins', false);
        const off = await until(() => pins().length === 0 && notch.dataset.island === 'rest', 2000);
        return { bare, names, grown, news, there, sidebar, marks, under, twice, apart, together, off, lens: !!notch.querySelector('.vt-island-lens') };
      } finally { settings.reset('notch.pins'); gb.selectedTab = before; for (const tab of tabs) gb.removeTab(tab); move(700, 300); }`,
    v => [v.bare === 0 && v.names === 'Post,Room,List' && v.grown > 40 && v.news && v.there && v.sidebar === 'hidden' && v.marks === 'false,true,false false,false,false' && v.under && v.twice === 0 && v.apart === '2+1' && v.together === '3+0' && v.off && !v.lens, JSON.stringify(v)]);

    await check('A pinned tab goes into a split itself and back to its place, and a copy is not in the notch', `
      const { host: { tabs }, model } = win.vitre, gb = win.gBrowser, front = gb.selectedTab;
      const names = ['One', 'Two', 'Three'], made = names.map(name => gb.addTab('data:text/html,<title>' + name + '</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }));
      const id = name => model.all().find(t => t.title === name)?.id;
      const count = name => gb.tabs.filter(t => t.label === name).length, inNotch = () => model.all().filter(t => t.notch > 0).length;
      const pins = () => gb.tabs.filter(t => t.pinned).map(t => t.label).join();
      let copy = null;
      try {
        await until(() => names.every(id), 5000);
        for (const name of ['One', 'Two']) tabs.pin(id(name), true);
        tabs.setNotch(id('One'), true);
        const pinned = pins();
        tabs.split(id('Three'), id('One')); await sleep(500);
        const split = made[0].splitview === made[2].splitview && !!made[0].splitview, one = count('One'), notch = inNotch();
        tabs.endSplit(id('One')); await until(() => made[0].pinned, 3000);
        const back = pins() === pinned && !made[0].splitview;
        const copied = tabs.duplicate(id('One'));
        copy = gb.tabs.find(t => tabs.idOf(t) === copied);
        // The copy has its title at once, loses it while its page loads, and gets it again.
        const copies = await until(() => count('One') === 2, 5000) ? 2 : count('One'); await sleep(300);
        return { split, one, notch, back, copies, after: inNotch() };
      } finally { gb.selectedTab = front; for (const t of [...made, copy]) if (t) gb.removeTab(t); }`,
    v => [v.split && v.one === 1 && v.notch === 1 && v.back && v.copies === 2 && v.after === 1, JSON.stringify(v)]);
    await check('The tick of a finished download goes by itself', `
      const { island } = win.vitre, { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
      const target = PathUtils.join(PathUtils.tempDir, 'vitre-smoke-tick.txt'), list = await Downloads.getList(Downloads.PUBLIC);
      win.synthesizeMouseEvent('mousemove', 700, 300, {});
      await quietNotch();
      const file = await Downloads.createDownload({ source: { url: 'data:text/plain,tick' }, target });
      try {
        await list.add(file); await file.start();
        const came = await until(() => island.state === 'done', 3000), at = win.performance.now();
        const went = await until(() => island.state !== 'done', 8000);
        return { came: !!came, went: !!went, seconds: Math.round((win.performance.now() - at) / 100) / 10 };
      } finally { await list.remove(file); await IOUtils.remove(target, { ignoreAbsent: true }); }`,
    v => [v.came && v.went && v.seconds > 4 && v.seconds < 6.5, `came ${v.came}, gone after ${v.seconds} s`]);
    await check('Rows make room for a tab that is dragged, and the switch turns that off', `
      const { model, dock, settings, sidebar } = win.vitre, gb = win.gBrowser, front = gb.selectedTab, listed = sidebar.listEl;
      const names = ['Moved', 'Passed', 'Under'], made = names.map(name => gb.addTab('data:text/html,<title>' + name + '</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }));
      const row = name => [...listed.querySelectorAll('.vt-tab')].find(el => el.textContent.includes(name)), top = name => Math.round(row(name).getBoundingClientRect().top);
      const send = (type, x, y) => win.synthesizeMouseEvent(type, x, y, { button: 0, buttons: type === 'mouseup' ? 0 : 1, clickCount: type === 'mousemove' ? 0 : 1 });
      const order = () => [...listed.querySelectorAll('.vt-tab')].map(el => names.find(n => el.textContent.includes(n))).filter(Boolean).join();
      const slot = sidebar.el.querySelector('.vt-drop-slot'), was = dock.state;
      const drag = async () => {
        const r = row('Moved').getBoundingClientRect(), x = r.x + 60, y = r.y + 18, step = top('Passed') - top('Moved');
        const rest = [top('Passed'), top('Under')];
        send('mousedown', x, y); send('mousemove', x, y + 10); send('mousemove', x + 4, y + step); await sleep(700);
        const seen = { passed: rest[0] - top('Passed') === step, under: top('Under') === rest[1], gap: !slot.hidden && Math.abs(slot.getBoundingClientRect().top - rest[0]) < 2, line: !sidebar.indicator.hidden, held: !!sidebar.el.querySelector('.vt-held') };
        send('mouseup', x + 4, y + step); await sleep(900);
        return { ...seen, order: order(), clean: !sidebar.el.querySelector('.vt-held, .vt-dragging, .vt-landing, .vt-parting') && slot.hidden && !row('Passed').style.translate };
      };
      try {
        await until(() => names.every(row), 5000);
        if (was === 'hidden') dock.toggle();
        await until(() => row('Moved').getBoundingClientRect().left > 0 && !sidebar.el.getAnimations().length, 4000);
        const on = await drag();
        settings.set('motion.tabs', false);
        gb.moveTabTo(made[0], { tabIndex: made[1]._tPos }); await sleep(300);
        const start = order(), off = await drag();
        return { on, start, off };
      } finally { settings.reset('motion.tabs'); gb.selectedTab = front; for (const t of made) gb.removeTab(t); if (was === 'hidden' && dock.state !== 'hidden') dock.toggle(); }`,
    v => [v.on.passed && v.on.under && v.on.gap && !v.on.line && v.on.held && v.on.order === 'Passed,Moved,Under' && v.on.clean
      && v.start === 'Moved,Passed,Under' && !v.off.passed && !v.off.gap && v.off.line && v.off.held && v.off.order === 'Passed,Moved,Under' && v.off.clean, JSON.stringify(v)]);
    await check('Tiles glide to their places, and going to another tab does not', `
      const { host: { tabs }, model, settings } = win.vitre, gb = win.gBrowser, front = gb.selectedTab;
      const names = ['Left', 'Right'], made = names.map(name => gb.addTab('data:text/html,<title>' + name + '</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() }));
      const id = name => model.all().find(t => t.title === name)?.id, page = i => doc.getElementById(made[i].linkedPanel).querySelector('.browserContainer');
      const moving = async go => { go(); await new Promise(r => win.requestAnimationFrame(() => win.requestAnimationFrame(r))); const seen = made.map((_, i) => page(i).getAnimations().filter(a => a.playState === 'running').length > 0); await sleep(1100); return seen.join(); };
      const at = i => Math.round(page(i).getBoundingClientRect().left);
      try {
        await until(() => names.every(id), 5000);
        const switched = await moving(() => { gb.selectedTab = made[0]; });
        const joined = await moving(() => tabs.split(id('Left'), id('Right')));
        const before = [at(0), at(1)], swapped = await moving(() => tabs.moveTile(id('Left'), 'right')), after = [at(1), at(0)];
        // Held still at the beginning of a move, both are seen where they come from, the one in use (Right) on top.
        const panels = gb.tabpanels, seenAt = share => {   // the pages there, the one on top first
          const r = panels.getBoundingClientRect(), under = doc.elementsFromPoint(r.left + r.width * share, r.top + r.height * 0.7);
          return [...new Set(under.map(el => made.findIndex((_, i) => page(i).contains(el))))].filter(i => i >= 0).join('');
        };
        tabs.moveTile(id('Left'), 'left'); await new Promise(r => win.requestAnimationFrame(() => win.requestAnimationFrame(r)));
        const held = panels.getAnimations({ subtree: true }).filter(a => a.playState === 'running');
        for (const a of held) { a.pause(); a.currentTime = 1; }
        const passing = [seenAt(0.25), seenAt(0.75)]; for (const a of held) a.currentTime = 90;
        const middle = seenAt(0.45); for (const a of held) a.finish(); await sleep(200); const left = panels.hasAttribute('data-vt-gliding');
        settings.set('motion.tabs', false);
        const off = await moving(() => tabs.moveTile(id('Left'), 'right'));
        return { switched, joined, swapped, places: before.join() === after.join(), passing: passing.join(), middle, left, off };
      } finally { settings.reset('motion.tabs'); gb.selectedTab = front; for (const t of made) gb.removeTab(t); }`,
    v => [v.switched === 'false,false' && v.joined === 'true,true' && v.swapped === 'true,true' && v.places && v.passing === '1,0' && v.middle === '10' && !v.left && v.off === 'false,false', JSON.stringify(v)]);
    // The clipboard is the person's, so what would be put there is caught.
    await check('A picture of a page flies into the notch, which says that it was copied', `
      const { island, settings } = win.vitre, gb = win.gBrowser, front = gb.selectedTab;
      const { ScreenshotsUtils } = ChromeUtils.importESModule('moz-src:///browser/components/screenshots/ScreenshotsUtils.sys.mjs');
      const { BrowserUtils } = ChromeUtils.importESModule('resource://gre/modules/BrowserUtils.sys.mjs');
      const copy = BrowserUtils.copyImageToClipboard, root = doc.getElementById('vitre-root'), flown = [], result = { copied: 0 };
      BrowserUtils.copyImageToClipboard = bytes => { if (bytes.byteLength > 100) result.copied++; };
      const watch = new win.MutationObserver(list => { for (const { addedNodes } of list) for (const el of addedNodes) if (el.className === 'vt-flight') flown.push(['left', 'top', 'width', 'height'].map(side => parseInt(el.style[side])).join(' ')); });
      watch.observe(root, { childList: true });
      const tab = gb.selectedTab = gb.addTab('data:text/html,<title>Shot</title><body style="height:3000px;background:teal">', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      const take = async () => {
        ScreenshotsUtils.start(tab.linkedBrowser, 'ContextMenu');
        await until(() => doc.getElementById('tab-notification-deck')?.querySelector('screenshots-buttons') ?? doc.querySelector('screenshots-buttons'), 3000); await sleep(300);
        await ScreenshotsUtils.copyScreenshotFromRegion({ left: 300, top: 100, right: 700, bottom: 400, width: 400, height: 300, devicePixelRatio: win.devicePixelRatio }, tab.linkedBrowser);
        ScreenshotsUtils.exit(tab.linkedBrowser);
      };
      try {
        await until(() => tab.label === 'Shot' && !tab.hasAttribute('busy'), 5000); await sleep(300);
        win.synthesizeMouseEvent('mousemove', 900, 500, {}); await quietNotch();
        await take();
        result.said = !!(await until(() => island.state === 'copied', 3000));
        result.gone = !root.querySelector('.vt-flight');
        result.over = !!(await until(() => island.state !== 'copied', 5000));
        settings.set('motion.screenshots', false);
        await take();
        result.still = !!(await until(() => island.state === 'copied', 1000));
        const at = tab.linkedBrowser.getBoundingClientRect();
        result.flown = flown.join('; ') === [at.left + 300, at.top + 100, 400, 300].map(Math.trunc).join(' ');
        await until(() => island.state !== 'copied', 5000);
      } finally { BrowserUtils.copyImageToClipboard = copy; settings.reset('motion.screenshots'); watch.disconnect(); gb.selectedTab = front; gb.removeTab(tab); }
      return result;`,
    v => [v.copied === 2 && v.said && v.gone && v.over && v.still && v.flown, JSON.stringify(v)]);
    // A saved picture is a download too, and flies as the picture only.
    await check('A download flies into the notch as it starts, and its switch turns that off', `
      const { settings } = win.vitre, { prefs } = Services, gb = win.gBrowser, front = gb.selectedTab, root = doc.getElementById('vitre-root'), result = {};
      const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs');
      const { ScreenshotsUtils } = ChromeUtils.importESModule('moz-src:///browser/components/screenshots/ScreenshotsUtils.sys.mjs');
      const list = await Downloads.getList(Downloads.PUBLIC), had = new Set(await list.getAll()), folder = await IOUtils.createUniqueDirectory(PathUtils.tempDir, 'vitre-downloads');
      const looks = [], watch = new win.MutationObserver(all => { for (const { addedNodes } of all) for (const el of addedNodes) if (el.className === 'vt-flight') looks.push(el.dataset.look); });
      const flown = async run => { looks.length = 0; await run(); await sleep(1200); return [...looks, root.querySelector('.vt-flight') ? 'still there' : ''].join(' ').trim(); };
      const load = name => async () => {
        const download = await Downloads.createDownload({ source: 'data:text/plain,hello', target: PathUtils.join(folder, name) });
        await list.add(download); await download.start();
      };
      watch.observe(root, { childList: true });
      prefs.setIntPref('browser.download.folderList', 2); prefs.setStringPref('browser.download.dir', folder);
      const tab = gb.selectedTab = gb.addTab('data:text/html,<title>Saved</title><body style="background:teal">', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      try {
        await until(() => tab.label === 'Saved' && !tab.hasAttribute('busy'), 5000); await quietNotch();
        result.file = await flown(load('paper.txt'));
        result.picture = await flown(async () => {
          ScreenshotsUtils.start(tab.linkedBrowser, 'ContextMenu'); await sleep(500);
          await ScreenshotsUtils.downloadScreenshotFromRegion('Saved', { left: 300, top: 100, right: 700, bottom: 400, width: 400, height: 300, devicePixelRatio: win.devicePixelRatio }, tab.linkedBrowser);
          ScreenshotsUtils.exit(tab.linkedBrowser);
        });
        settings.set('motion.downloads', false);
        result.off = await flown(load('other.txt'));
        result.saved = (await IOUtils.getChildren(folder)).length;
      } finally {
        settings.reset('motion.downloads'); watch.disconnect(); gb.selectedTab = front; gb.removeTab(tab);
        for (const pref of ['browser.download.folderList', 'browser.download.dir']) prefs.clearUserPref(pref);
        for (const download of await list.getAll()) if (!had.has(download)) await list.remove(download);
        await IOUtils.remove(folder, { recursive: true });
      }
      return result;`,
    v => [v.file === 'file' && v.picture === 'picture' && v.off === '' && v.saved === 3, JSON.stringify(v)]);
    // The download manager (issue #363).
    await check('A file on its way says how fast it is, waits when it is told to, and lands in the list', `${DOWNLOADS}
      try {
        const file = await start('${site}slow', 'Film.mp4');
        await library.open('downloads');
        const row = () => rows().find(r => r.textContent.includes('Film')), press = label => row().querySelector('[title="' + label + '"]').click();
        const line = () => row()?.querySelector('.vt-list-line').textContent ?? '', percent = () => parseInt(row().querySelector('.vt-list-aside').textContent);
        result.speed = !!await until(() => /^[\\d.]+ [KM]B\\/s \\u00b7 .+ left|almost/.test(line()), 6000) && line();
        const drawn = row().querySelector('.vt-speed-line');
        result.shape = !!drawn && win.getComputedStyle(drawn).d.length > 200;
        press('Open when it is done'); await sleep(300); result.opens = file.launchWhenSucceeded; press('Open when it is done'); await sleep(300);
        result.pressed = row().querySelector('[title="Open when it is done"]').getAttribute('aria-pressed');
        const button = row().querySelector('[title="Pause"]'); button.focus(); button.click();
        await until(() => row().dataset.state === 'paused', 4000);
        const at = percent(); await sleep(700);
        Object.assign(result, { paused: line().startsWith('Paused') && percent() === at && at > 0 && at < 100, sameButton: button.isConnected && button.title === 'Go on' && doc.activeElement === button });
        press('Go on');
        await until(() => file.succeeded, 12000);
        result.landed = !!await until(() => row().dataset.state === 'landed' && row().closest('.vt-dl-coming'), 3000) && line();
        result.listed = !!await until(() => row().dataset.state === 'done' && !row().closest('.vt-dl-coming'), 5000);
        result.size = (await IOUtils.stat(file.target.path)).size;
      } finally { await over(); }
      return result;`,
    v => [v.speed && v.shape && v.opens && v.pressed === 'false' && v.paused && v.sameButton && /^Done/.test(v.landed) && v.listed && v.size === SLOW_FILE, JSON.stringify(v)], 60000);
    await check('Downloads are picked by kind, a picture shows itself, and a file is deleted for good', `${DOWNLOADS}
      try {
        const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), pen = Object.assign(canvas, { width: 300, height: 100 }).getContext('2d');
        pen.fillStyle = '#00f'; pen.fillRect(0, 0, 300, 100); pen.fillStyle = '#f00'; pen.fillRect(100, 0, 100, 100);
        const picture = await start(canvas.toDataURL(), 'Square.png'), held = await start('data:text/plain,b', 'Held back.exe');
        await start('data:text/plain,a', 'Paper.txt'); await start('data:text/plain,not a picture', 'Broken.jpg');
        await picture.whenSucceeded(); await held.whenSucceeded();
        Object.assign(held, { succeeded: false, hasBlockedData: true, error: { becauseBlockedByReputationCheck: true, reputationCheckVerdict: 'Uncommon' } }); held._notifyChange();
        await library.open('downloads');
        const row = name => rows().find(r => r.textContent.includes(name)), listed = () => rows().map(r => r.querySelector('.vt-list-name').textContent).filter(n => names.includes(n)).sort().join();
        // The first one reads the whole history of downloads.
        const kind = async (n, want) => { library.el.querySelectorAll('.vt-kind')[n].click(); await until(() => listed() === want, 6000); return listed(); };
        const shown = await until(() => row('Square')?.querySelector('canvas'), 8000), at = (x, y) => [...shown.getContext('2d').getImageData(x, y, 1, 1).data].join();
        result.picture = shown && [shown.width, shown.height, at(3, 42), at(80, 42)].join(' ');
        result.broken = !row('Broken').querySelector('canvas') && !!row('Broken').querySelector('.vt-list-tile svg');
        result.held = row('Held back').querySelector('[title="Decide about it"]') && row('Held back').querySelector('.vt-list-line').textContent;
        result.kinds = [await kind(1, 'Broken.jpg,Square.png'), await kind(4, 'Paper.txt'), await kind(3, ''), await kind(0, 'Broken.jpg,Held back.exe,Paper.txt,Square.png')].join(' | ');
        row('Square').querySelector('.vt-list-name').dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, clientX: 500, clientY: 300 }));
        const entry = text => [...doc.querySelectorAll('.vt-menu-item')].find(e => e.textContent.startsWith(text));
        result.menu = [...doc.querySelectorAll('.vt-menu-item')].map(e => e.textContent).join();
        entry('Delete the file').click(); await sleep(100);
        result.asks = await IOUtils.exists(picture.target.path) && !!entry('No, keep it');
        entry('Yes, delete it').click();
        result.gone = !!await until(() => !row('Square'), 4000) && !await IOUtils.exists(picture.target.path);
        const { asks, name } = library.el.querySelector('.vt-folder') ? { asks: library.el.querySelector('.vt-folder input'), name: library.el.querySelector('.vt-folder-name') } : {};
        result.folder = folder.endsWith(name.textContent) && / free$/.test(library.el.querySelector('.vt-folder-room').textContent);
        asks.click(); result.asked = !Services.prefs.getBoolPref('browser.download.useDownloadDir'); asks.click(); result.notAsked = Services.prefs.getBoolPref('browser.download.useDownloadDir');
      } finally { Services.prefs.clearUserPref('browser.download.useDownloadDir'); await over(); }
      return result;`,
    v => [v.picture === '84 84 255,0,0,255 255,0,0,255' && v.broken && /^Blocked/.test(v.held) && v.kinds === 'Broken.jpg,Square.png | Paper.txt |  | Broken.jpg,Held back.exe,Paper.txt,Square.png' && v.asks && v.gone && v.folder && v.asked && v.notAsked, JSON.stringify(v)], 60000);
    await check('A file is dragged out of the list as a file, and the list gets out of its way', `${DOWNLOADS}
      const send = (type, el, data) => { const e = new win.DragEvent(type, { bubbles: true, cancelable: true, view: win, dataTransfer: data }); el.dispatchEvent(e); return !e.defaultPrevented; };
      try {
        await (await start('data:text/plain,hello', 'Paper.txt')).whenSucceeded(); await start('${site}slow', 'Film.mp4');
        const row = name => rows().find(r => r.textContent.includes(name)), data = new win.DataTransfer(), page = win.gBrowser.selectedBrowser;
        await library.open('downloads'); await until(() => row('Paper') && row('Film'), 4000);
        result.draggable = [row('Paper').draggable, row('Film').draggable].join();
        result.took = send('dragstart', row('Paper'), data);
        const file = data.mozGetDataAt('application/x-moz-file', 0);
        Object.assign(result, { file: file?.leafName, copies: data.effectAllowed });
        send('dragover', row('Paper'), data); result.stays = !library.el.hasAttribute('data-vt-away');
        send('dragover', page, data); result.away = !!await until(() => win.getComputedStyle(library.el).visibility === 'hidden', 3000);
        data.dropEffect = 'none'; send('dragend', row('Paper'), data); result.back = library.isOpen && !library.el.hasAttribute('data-vt-away');
        send('dragstart', row('Paper'), data); send('dragover', page, data); data.dropEffect = 'copy'; send('dragend', row('Paper'), data);
        result.closed = !library.isOpen;
      } finally { await over(); }
      return result;`,
    v => [v.draggable === 'true,false' && v.took && v.file === 'Paper.txt' && v.copies === 'copy' && v.stays && v.away && v.back && v.closed, JSON.stringify(v)], 60000);
    await check('A new tab is called Home, an empty list says so, and found words have the accent', `
      const { model, library, settings } = win.vitre, gb = win.gBrowser, front = gb.selectedTab, result = {};
      const word = () => Services.prefs.getStringPref('ui.textSelectAttentionBackground', ''), had = settings.get('appearance.accent');
      const tab = gb.selectedTab = gb.addTab('about:blank', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
      try {
        result.home = !!(await until(() => model.active()?.title === 'Home', 3000));
        library.open('downloads'); await until(() => library.isOpen, 2000);
        library.searchEl.value = 'nothing is called this'; library.searchEl.dispatchEvent(new win.Event('input', { bubbles: true }));
        const note = await until(() => [...library.el.querySelectorAll('.vt-empty:not([hidden])')].find(el => el.textContent.includes('nothing is called this')), 3000);
        result.empty = !!note?.querySelector('.vt-svg');
        library.close();
        settings.set('appearance.accent', '#ff9f0a'); const orange = word();
        settings.set('appearance.accent', ''); result.words = [orange, word()].join('|');
      } finally { settings.set('appearance.accent', had); gb.selectedTab = front; gb.removeTab(tab); }
      return result;`,
    v => [v.home && v.empty && v.words === '#ff9f0a|#1d1d1f', JSON.stringify(v)]);
    // The pet (issue #120) stands on whatever the notch is, and sleeps at no cost.
    await check('The pet stands on the notch, eats, and can be another one', `
      const { pet, island, settings, dock } = win.vitre, had = settings.get('notch.pet'), result = {};
      const feet = () => Math.round(pet.el.getBoundingClientRect().bottom - island.perch.getBoundingClientRect().top);
      try {
        dock.hide(); await until(() => dock.state === 'hidden', 3000);
        settings.set('notch.pet', 'cat'); await sleep(300);
        result.rest = feet();
        result.wish = [];     // is what it wishes for on the side away from the window's edge
        for (const side of ['right', 'left']) {
          settings.set('sidebar.side', side); await sleep(300);
          pet.wishEl.hidden = false;
          const r = pet.wishEl.getBoundingClientRect(), body = pet.el.querySelector('.vt-pet-walker').getBoundingClientRect();
          result.wish.push(r.width > 0 && (side === 'right' ? r.right < body.right && r.left < body.left : r.left > body.left && r.right > body.right));
          pet.wishEl.hidden = true;
        }
        island.openCard('downloads'); await sleep(900);
        result.card = feet();
        island.closeCard(); await sleep(900);
        pet.el.click();
        result.fed = !pet.hungry;
        await until(() => pet.el.querySelector('.vt-pet-heart'), 4000);
        result.heart = !!pet.el.querySelector('.vt-pet-heart');
        await until(() => !pet.el.querySelector('.vt-pet-heart, .vt-pet-food'), 4000);
        // Stroked in a hurry, out to the window's edge: hearts come one by one, and the notch does
        // not open and carry the pet off (issue #352).
        const r = pet.el.getBoundingClientRect();
        result.petted = 0; result.moved = 0;
        for (let i = 0; i < 16; i++) {
          win.synthesizeMouseEvent('mousemove', i % 2 ? 2 : r.right - 4, r.y + 20, {}); await sleep(60);
          result.petted = Math.max(result.petted, pet.el.querySelectorAll('.vt-pet-heart').length);
          result.moved = Math.max(result.moved, Math.abs(pet.el.getBoundingClientRect().top - r.top));
        }
        pet.el.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 10, clientY: r.y + 10 }));
        [...doc.querySelectorAll('#vitre-root .vt-menu-item')].find(e => e.textContent === 'Fox')?.click();
        result.other = settings.get('notch.pet');
        settings.set('notch.pet', 'none'); await sleep(100);
        result.gone = pet.el.hidden && !pet.awake;
      } finally { island.closeCard(); settings.reset('sidebar.side'); settings.set('notch.pet', had); }
      return result;`,
      v => [v.rest === 2 && v.card === 2 && v.wish.every(Boolean) && v.fed && v.heart && v.petted === 1 && v.moved < 1 && v.other === 'fox' && v.gone,
        `feet ${v.rest} px into the notch, ${v.card} into a card, its wish away from the edge on the right ${v.wish[0]} and left ${v.wish[1]}, fed ${v.fed}, heart ${v.heart}, ${v.petted} at a time when stroked, taken away by ${v.moved} px, then a ${v.other}, gone when turned off ${v.gone}`]);

    await check('A pet learns a trick on the day it is stroked, shows it once, and does it in the settings', `
      const { pet, settings, settingsPage, dock } = win.vitre, { prefs } = win.vitre.host, had = settings.get('notch.pet'), grown = prefs.get('state.petGrowth'), result = {};
      try {
        dock.hide(); await until(() => dock.state === 'hidden', 3000);
        prefs.set('state.petGrowth', {});
        settings.set('notch.pet', 'none'); settings.set('notch.pet', 'dog'); await sleep(200);
        result.before = pet.tricks.length;
        await pet.caress();
        result.after = pet.tricks.join();
        result.says = await until(() => pet.sayEl.textContent, 5000);
        result.moves = !!await until(() => pet.el.querySelector('.vt-pet-body').getAnimations().length, 2000);
        result.ends = !!await until(() => !pet.el.querySelector('.vt-pet-body').getAnimations().length && pet.sayEl.textContent === '', 9000);
        result.shown = prefs.get('state.petGrowth').dog.shown;
        settingsPage.open('notch');
        const row = settingsPage.element.querySelector('.vt-pet-tricks'), buttons = () => [...row.querySelectorAll('button')].map(b => b.textContent).join();
        result.row = row.textContent;
        prefs.set('state.petGrowth', { dog: { day: '', cared: false, grown: 40, shown: 5 } });
        settings.set('notch.pet', 'cat'); settings.set('notch.pet', 'dog');
        result.all = buttons();
        row.querySelectorAll('button')[2].click();
        result.drops = settingsPage.element.querySelectorAll('.vt-pet-stage .vt-pet-prop').length;
        result.clean = !!await until(() => !settingsPage.element.querySelector('.vt-pet-stage .vt-pet-prop'), 4000);
      } finally { await settingsPage.close(); prefs.set('state.petGrowth', grown); settings.set('notch.pet', had); }
      return result;`,
      v => [v.before === 0 && v.after === 'spin' && v.says === 'New trick: Spin' && v.moves && v.ends && v.shown === 1 && v.row === 'SpinMore with time' && v.all === 'Spin,Catch,Shake,Roll over,Somersault' && v.drops === 6 && v.clean, JSON.stringify(v)]);

    // The pad (issue #112): a window from the notch that keeps what is drawn and written.
    await check('Notes opens from the notch, takes ink and words, and keeps them', `
      const { pad, island, dock } = win.vitre, result = {};
      const press = (type, [x, y]) => { const r = pad.sheet.el.getBoundingClientRect(), k = pad.sheet.scale; win.synthesizeMouseEvent(type, r.x + x * k, r.y + y * k, { button: 0, buttons: type === 'mouseup' ? 0 : 1, clickCount: type === 'mousemove' ? 0 : 1 }); };
      const draw = points => { press('mousedown', points[0]); for (const p of points.slice(1)) press('mousemove', p); press('mouseup', points.at(-1)); };
      const inked = (x, y) => { const c = pad.sheet.canvases[0], k = c.width / 800; return c.getContext('2d').getImageData(Math.round(x * k) - 2, Math.round(y * k) - 2, 5, 5).data.some((v, i) => i % 4 === 3 && v > 100); };
      try {
        dock.hide(); await until(() => dock.state === 'hidden', 3000);
        const at = dock.notch.getBoundingClientRect();
        win.synthesizeMouseEvent('mousemove', at.x + at.width / 2, at.y + at.height / 2, {});
        await until(() => dock.notch.querySelector('[data-widget="note"]'), 3000);
        dock.notch.querySelector('[data-widget="note"]')?.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 1 }));
        await until(() => pad.isOpen && pad.sheet.canvases[0].width > 0, 3000); await sleep(500);
        result.card = dock.notch.dataset.island === 'card';
        pad.kit.pick('marker');
        draw(Array.from({ length: 21 }, (_, i) => [100 + i * 20, 200]));
        result.ink = inked(300, 200);
        pad.kit.pick('eraser');
        draw([[300, 150], [300, 200], [300, 250]]);
        result.cut = !inked(300, 200) && inked(200, 200) && inked(400, 200);
        pad.kit.pick('text');
        draw([[100, 400], [100, 400]]);
        const area = pad.sheet.el.querySelector('textarea');
        if (area) area.value = 'Solve for x';
        pad.kit.pick('pen');
        await pad.close(); await pad.open(); await until(() => inked(200, 200), 3000);
        result.again = pad.sheet.pad.items.map(i => i.text ?? i.kind).join();
        result.sharp = inked(200, 200);
        const box = pad.el.getBoundingClientRect();
        result.inside = box.x >= 0 && box.y >= 0 && box.right <= win.innerWidth && box.bottom <= win.innerHeight;
      } finally { if (pad.isOpen) { pad.sheet.pad.change([]); await pad.close(); } }
      result.gone = pad.el.hidden && pad.sheet.canvases[0].width === 0;
      return result;`,
      v => [!v.card && v.ink && v.cut && v.again === 'stroke,stroke,Solve for x' && v.sharp && v.inside && v.gone,
        `ink ${v.ink}, cut by the eraser ${v.cut}, open again with ${v.again} drawn ${v.sharp}, inside the window ${v.inside}, lets go of its canvases ${v.gone}`]);

    // What friends could not find in the settings (issue #353).
    await check('The notch is dragged to its place in the settings, with lines, and a hand shows it can be', `
      const { settings, settingsPage, sidebar, dock } = vitre, result = {}, keys = ['notch.place', 'notch.gap', 'sidebar.side'];
      const go = (type, x, y) => win.synthesizeMouseEvent(type, x, y, {});
      try {
        const gear = sidebar.el.querySelector('.vt-sb-settings');
        gear.click();
        result.gear = settingsPage.isOpen;
        settingsPage.show('notch');
        const picture = settingsPage.element.querySelector('.vt-st-edgerow .vt-st-edge'), notch = picture.querySelector('.vt-st-notch');
        result.hand = await until(() => notch.hasAttribute('data-shown'), 2000);
        const box = picture.getBoundingClientRect(), own = notch.getBoundingClientRect(), x = own.x + own.width / 2, y = own.y + own.height / 2;
        go('mousemove', x, y); go('mousedown', x, y);
        go('mousemove', x, box.y + box.height * 0.3);
        result.lines = [...doc.querySelectorAll('.vt-guides[data-on]')].map(el => el.querySelector('.vt-guide-across').textContent);
        result.handGone = !notch.hasAttribute('data-shown');
        result.place = settings.get('notch.place');
        go('mousemove', box.right - own.width / 2 - 14, box.y + box.height * 0.3);
        const gap = settings.get('notch.gap');
        result.right = settings.get('sidebar.side') + (Math.abs(gap - 14) <= 1);
        result.real = !!await until(() => {
          const real = dock.notch.getBoundingClientRect();
          return Math.round(win.innerWidth - real.right) === gap && Math.abs((real.y + real.height / 2) / win.innerHeight - 0.3) < 0.01;
        }, 3000);
        go('mouseup', box.right - own.width / 2 - 14, box.y + box.height * 0.3);
        await sleep(600);
        result.after = doc.querySelectorAll('.vt-guides[data-on]').length;
        settingsPage.element.querySelector('.vt-st-edgefoot > button').click();
        result.back = keys.every(key => settings.isDefault(key));
      } finally { for (const key of keys) settings.reset(key); await settingsPage.close(); await sleep(300); }
      return result;`,
      v => [v.gear && v.hand && v.lines.join() === '30 %,30 %' && v.handGone && v.place === 30 && v.right === 'righttrue' && v.real && v.after === 0 && v.back, JSON.stringify(v)]);

    await check('The notch can stay beside the sidebar', `
      const { settings, dock, sidebar, pet } = vitre, was = settings.get('sidebar.autoHide'), result = {};
      const at = el => el.getBoundingClientRect();
      try {
        settings.set('sidebar.autoHide', false); await sleep(700);
        result.usual = win.getComputedStyle(dock.notch).opacity + dock.showsNotch;
        settings.set('sidebar.keepNotch', true); await sleep(300);
        const panel = at(sidebar.el), notch = at(dock.notch);
        result.beside = Math.round(notch.x - panel.right);
        result.kept = win.getComputedStyle(dock.notch).opacity + dock.showsNotch + dock.notch.hasAttribute('inert');
        settings.set('sidebar.side', 'right'); await sleep(300);
        result.right = Math.round(at(sidebar.el).x - at(dock.notch).right);
        settings.reset('sidebar.side'); settings.set('sidebar.autoHide', true); await sleep(900);
        result.alone = Math.round(at(dock.notch).x);
      } finally { settings.reset('sidebar.side'); settings.reset('sidebar.keepNotch'); settings.set('sidebar.autoHide', was); await sleep(300); }
      return result;`,
      v => [v.usual === '0false' && v.kept === '1truefalse' && v.beside >= 10 && v.beside === v.right && v.alone === 10, JSON.stringify(v)]);

    await check('The light of a loading page keeps to the edge of the notch, whatever its shape', `
      const { gBrowser } = win, { settings, dock, model } = vitre, was = settings.get('sidebar.autoHide'), before = gBrowser.selectedTab, keys = ['notch.roundness', 'notch.thickness', 'sidebar.notchSize'], result = {};
      settings.set('sidebar.autoHide', true);
      const tab = gBrowser.selectedTab = gBrowser.addTrustedTab('${site}endless');
      // How far a point lies inside a box with round corners.
      const inside = ({ x, y }, { w, h, r }) => {
        const dx = Math.abs(x - w / 2) - (w / 2 - r), dy = Math.abs(y - h / 2) - (h / 2 - r);
        return r - Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - Math.min(Math.max(dx, dy), 0);
      };
      try {
        for (const [round, thick, size] of [[100, 100, 'small'], [100, 150, 'small'], [60, 120, 'medium'], [20, 150, 'large'], [20, 80, 'small']]) {
          settings.set(keys[0], round); settings.set(keys[1], thick); settings.set(keys[2], size);
          const light = await until(() => dock.notch.querySelector('.vt-island-body:not(.vt-island-leaving) .vt-island-fill'), 5000);
          await sleep(650);
          const { width: w, height: h } = light.ownerSVGElement.getBoundingClientRect(), all = light.getTotalLength();
          const box = { w, h, r: Math.min(w / 2, parseFloat(win.getComputedStyle(dock.notch).borderTopLeftRadius)) };
          const depths = Array.from({ length: 120 }, (_, i) => inside(light.getPointAtLength(all * i / 120), box));
          result[round + '/' + thick] = Math.max(...depths.map(depth => Math.abs(depth - 1.5))).toFixed(2);
        }
      } finally { for (const key of keys) settings.reset(key); settings.set('sidebar.autoHide', was); gBrowser.selectedTab = before; gBrowser.removeTab(tab, { animate: false }); await sleep(300); }
      return result;`,
      v => [Object.values(v).length === 5 && Object.values(v).every(off => off < 0.3), 'off by px: ' + JSON.stringify(v)]);

    await check('The clock is digits or hands, and nothing of Vitre lies under the address bar', `
      const { settings, island, dock } = vitre, result = {}, was = settings.get('sidebar.autoHide');
      try {
        settings.set('sidebar.autoHide', true); await quietNotch();
        const clock = () => dock.notch.querySelector('.vt-island-body:not(.vt-island-leaving) .vt-island-clock');
        result.digits = clock().querySelectorAll('svg').length + ' ' + /^\\d\\d\\d\\d$/.test(clock().textContent);
        settings.set('notch.clockFace', 'hands'); await sleep(500);
        result.hands = clock().querySelectorAll('svg').length + ' ' + /^\\d\\d:\\d\\d$/.test(clock().textContent) + ' ' + clock().querySelector('.vt-hands-minute').getAttribute('transform').startsWith('rotate(' + new Date().getMinutes() * 6 + ' ');
        settings.reset('notch.clockFace');
        // A card that opens over the bar of a start page cuts its place out of it.
        settings.set('sidebar.keepNotch', true); settings.set('sidebar.autoHide', false);
        vitre.host.tabs.open({ url: 'about:newtab' }); await until(() => vitre.addressBar.home, 5000); await sleep(700);
        island.openCard('timer'); await sleep(900);
        const card = island.cardEl.getBoundingClientRect(), bar = vitre.addressBar.bar.getBoundingClientRect();
        result.over = card.right > bar.x && card.bottom > bar.y && card.y < bar.bottom;
        const x = Math.max(card.x, bar.x) + 20, y = Math.max(card.y, bar.y) + 10;
        result.top = !!doc.elementFromPoint(x, y)?.closest('.vt-island-card');
      } finally {
        island.closeCard(); settings.reset('notch.clockFace'); settings.reset('sidebar.keepNotch'); settings.set('sidebar.autoHide', was);
        if (vitre.addressBar.home) win.gBrowser.removeCurrentTab(); await sleep(400);
      }
      return result;`,
      v => [v.digits === '4 true' && v.hands === '1 true true' && v.over && v.top, JSON.stringify(v)]);

    // The plain pointer (issue #352): it takes hold of things and of the paper, and draws nothing.
    await check('The pad has a pointer that picks up and moves, and draws nothing', `
      const { pad } = win.vitre, result = {};
      await pad.open(); await sleep(400);
      const { sheet, kit } = pad, had = kit.tool, bare = sheet.pad.items;
      const go = async (type, x, y) => { const r = result.box; win.synthesizeMouseEvent(type, r.x + x, r.y + y, {}); await sleep(30); };
      const drag = async (x, y, toX, toY) => { result.box = sheet.el.getBoundingClientRect(); await go('mousemove', x, y); await go('mousedown', x, y); await go('mousemove', (x + toX) / 2, (y + toY) / 2); await go('mousemove', toX, toY); await go('mouseup', toX, toY); };
      try {
        const word = sheet.textItem({ text: 'Take me', x: 60, y: 60 });
        sheet.pad.change([word]);
        kit.pick('point'); pad.el.style.height = '420px'; await sleep(200);
        result.cursor = win.getComputedStyle(sheet.el).cursor;
        await drag(300, 280, 300, 200);
        result.scrolled = Math.round(sheet.scrolled); sheet.scrolled = 0;
        await drag(70 * sheet.scale, 70 * sheet.scale, 170 * sheet.scale, 120 * sheet.scale);
        const [item] = sheet.pad.items;
        result.moved = [item.x - 60, item.y - 60].map(Math.round);
        result.items = sheet.pad.items.length;
        await drag(item.x * sheet.scale + 10, item.y * sheet.scale + 8, item.x * sheet.scale + 10, item.y * sheet.scale + 8);
        result.writes = sheet.isWriting;
      } finally { pad.el.style.height = ''; sheet.endWriting(); kit.pick(had); sheet.pad.change(bare); await pad.close(); }
      return result;`,
      v => [v.cursor === 'default' && v.scrolled === 80 && Math.abs(v.moved[0] - 100) <= 1 && Math.abs(v.moved[1] - 50) <= 1 && v.items === 1 && v.writes, `cursor ${v.cursor}, paper moved ${v.scrolled} px, a word moved ${v.moved}, ${v.items} thing on the page, a second press writes ${v.writes}`]);

    // Firefox writes down where a tab has been every 15 seconds; a crash can come before that (issue #466).
    await check('A page that crashes right after it loaded is still in its tab, with the way back', `
      const b = win.gBrowser, was = b.selectedTab, tab = b.addTrustedTab('${site}first'), browser = tab.linkedBrowser;
      const at = path => until(() => browser.currentURI.spec.endsWith(path) && !tab.hasAttribute('busy') && browser.contentTitle, 10000);
      const way = () => JSON.parse(win.SessionStore.getTabState(tab)).entries.map(e => e.url.split('/').pop()).join(', ');
      try {
        await at('/first');
        browser.fixupAndLoadURIString('${site}second', { triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}) });
        await at('/second');
        const title = browser.contentTitle;
        Cc['@mozilla.org/processtools-service;1'].getService(Ci.nsIProcessToolsService).kill(browser.frameLoader.remoteTab.osPid);
        await until(() => tab.hasAttribute('pending'), 10000);
        const kept = way();
        b.selectedTab = tab;
        // It says what happened first, so that a page that always crashes does not go round in circles.
        const again = await until(() => browser.contentDocument?.querySelector('main button'), 10000);
        again?.click();
        const back = !!await until(() => browser.isRemoteBrowser && !tab.hasAttribute('busy') && browser.contentTitle === title, 10000);
        return { kept, asked: !!again, back, title, goesBack: browser.browsingContext.sessionHistory?.index === 1 };
      } finally { b.selectedTab = was; b.removeTab(tab); }`,
      v => [v.kept === 'first, second' && v.back && v.goesBack, `kept "${v.kept}", said so ${v.asked}, "${v.title}" is back: ${v.back}, goes back: ${v.goesBack}`]);

    // Every shortcut comes in the way a keyboard sends it, past Windows and what it keeps for itself
    // (issue #351). Made up inside the browser, as elsewhere here, a key always arrives.
    if (process.platform === 'win32' && !opts.headless) await check('Every shortcut arrives from the keyboard', `
      const { hotkeys, settings } = vitre, was = hotkeys.handleKeyDown, came = new Set();
      const { comboFromEvent } = await import('chrome://browser/content/vitre/core/hotkeys.mjs').catch(() => import('chrome://vitre/content/core/hotkeys.mjs'));
      const MODS = { Shift: 0x100, Ctrl: 0x400, Alt: 0x1000 }, KEYS = { Tab: 0x000f0009, Space: 0x00390020, ArrowLeft: 0xe04b0025, ArrowRight: 0xe04d0027, ',': 0xbc };
      const all = Object.keys(settings.schema).filter(key => key.startsWith('hotkeys.')).map(key => settings.get(key)).filter(Boolean);
      hotkeys.handleKeyDown = e => { came.add(comboFromEvent(e, 'win')); e.preventDefault(); e.stopPropagation(); return true; };
      try {
        for (const combo of all) {
          const parts = combo.split('+').map(p => (p === 'Mod' ? 'Ctrl' : p)), key = parts.pop();
          const sign = key.length === 1 && !parts.includes('Ctrl') ? key.toLowerCase() : '';
          win.windowUtils.sendNativeKeyEvent(0x409, KEYS[key] ?? key.charCodeAt(0), parts.reduce((sum, p) => sum | MODS[p], 0), sign, sign);
        }
        await until(() => all.every(combo => came.has(combo.replace('Ctrl', 'Mod'))), 3000);
      } finally { hotkeys.handleKeyDown = was; }
      return { all: all.length, missing: all.filter(combo => !came.has(combo.replace('Ctrl', 'Mod'))) };`,
      v => [v.all > 10 && !v.missing.length, `${v.all} pressed, missing: ${v.missing.join(', ') || 'none'}`]);

    // The search launcher opens on its shortcut, lists the open tabs, and Escape closes it.
    if (ours('Ctrl+Shift+F opens the search launcher')) await keys([{ type: 'keyDown', value: '\uE009' }, { type: 'keyDown', value: '\uE008' }, { type: 'keyDown', value: 'f' },
      { type: 'keyUp', value: 'f' }, { type: 'keyUp', value: '\uE008' }, { type: 'keyUp', value: '\uE009' }]);
    const searchState = `
      const sr = win.vitre.search;
      return { open: sr.isOpen, focused: !!sr.input && doc.activeElement === sr.input, items: sr.items.length,
        visible: !!sr.panel && sr.panel.getBoundingClientRect().height > 0 };`;
    const searchOpen = await check('Ctrl+Shift+F opens the search launcher', `await sleep(400);${searchState}`,
      v => [v.open && v.focused && v.visible && v.items > 0, `open ${v.open}, focused ${v.focused}, visible ${v.visible}, ${v.items} results`]);
    await shot('search');
    if (searchOpen) {
      await keys([{ type: 'keyDown', value: '\uE00C' }, { type: 'keyUp', value: '\uE00C' }]);
      await always('Escape closes the search launcher', `await sleep(500);${searchState}`,
        v => [!v.open && !v.focused, `open ${v.open}, focused ${v.focused}`]);
    }

    // A sign in front of the words keeps to one group, with pages that are open too (issue #117).
    await check('A * in the search finds only bookmarks, also one that is open', `
      const search = vitre.search;
      const { bookmarks } = win.PlacesUtils;
      const mark = await bookmarks.insert({ parentGuid: bookmarks.menuGuid, title: 'Quince and glass', url: '${site}' });
      const tab = win.gBrowser.addTrustedTab('${site}');
      await until(() => tab.linkedBrowser.currentURI.spec.startsWith('${site}'), 5000);
      const ask = async text => {
        search.input.value = text;
        search.input.dispatchEvent(new win.Event('input'));
        await sleep(400);
        return search.items.map(i => i.kind + ' ' + i.title).join(', ');
      };
      try {
        search.open();
        const marks = await ask('*quince'), sign = search.bar.dataset.scope;
        const tabs = await ask('%quince');
        const none = await ask('');
        return { marks, sign, tabs, plain: !search.bar.dataset.scope && none.includes('tab ') };
      } finally {
        await search.close();
        win.gBrowser.removeTab(tab);
        await bookmarks.remove(mark);
      }`,
      v => [v.marks === 'bookmark Quince and glass' && v.sign === 'bookmarks' && v.tabs === '' && v.plain,
        `* finds "${v.marks}" under the sign ${v.sign}, % finds "${v.tabs}", no sign goes back to the tabs ${v.plain}`]);

    // "The latest news from Pakistan and the weather today in full", in Urdu (issue #201).
    await check('A long title that reads from right to left is cut at its end, not at its beginning', `
      const b = win.gBrowser, before = b.selectedTab, title = 'پاکستان کی تازہ ترین خبریں اور آج کے موسم کی مکمل تفصیلات';
      const tab = b.addTrustedTab('data:text/html;charset=utf-8,' + encodeURIComponent('<title>' + title + '</title>'));
      try {
        await until(() => vitre.model.list().some(t => t.title === title), 5000);
        await sleep(100);
        const el = [...vitre.sidebar.listEl.querySelectorAll('.vt-tab-title')].find(x => x.textContent === title);
        const { left, right } = el.getBoundingClientRect();
        const shows = at => { const r = doc.createRange(); r.setStart(el.firstChild, at); r.setEnd(el.firstChild, at + 1); const c = r.getBoundingClientRect(); return c.left >= left - 1 && c.right <= right + 1; };
        return { first: shows(0), last: shows(title.length - 1), way: win.getComputedStyle(el).direction };
      } finally {
        b.selectedTab = before;
        b.removeTab(tab);
      }`,
      v => [v.first && !v.last && v.way === 'rtl', JSON.stringify(v)]);

    // Several pages at once, moved and closed again (issue #49): four, or the two a Firefox
    // without Vitre's engine patches can hold.
    await check('What asks for the other side of a split is where that will be, also beside a sidebar that stays', `
      const b = win.gBrowser, before = b.selectedTab, hides = vitre.settings.get('sidebar.autoHide');
      const added = [1, 2].map(n => b.addTrustedTab('data:text/html,<title>Side ' + n + '</title>'));
      const box = el => { const r = el.getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom].map(Math.round).join(); };
      const asked = [], given = [];
      try {
        b.selectedTab = added[0];
        for (const hide of [true, false]) {
          vitre.settings.set('sidebar.autoHide', hide); await sleep(600);
          await vitre.split.open(); await sleep(400);
          asked.push(box(doc.querySelector('.vt-split-ask')));
          vitre.split.close({ restore: false });
          vitre.host.tabs.split(vitre.host.tabs.idOf(added[0]), vitre.host.tabs.idOf(added[1])); await sleep(700);
          given.push(box(doc.getElementById(added[1].linkedPanel)));
          vitre.host.tabs.endSplit(vitre.host.tabs.idOf(added[0])); await sleep(300);
        }
      } finally {
        vitre.settings.set('sidebar.autoHide', hides);
        b.selectedTab = before;
        for (const tab of added) b.removeTab(tab);
      }
      return { asked, given };`,
      v => [v.asked.join(' ') === v.given.join(' '), JSON.stringify(v)]);

    await check('A split window holds its tiles, moves them and closes down to one page', `
      const b = win.gBrowser, tabs = vitre.host.tabs;
      const before = b.selectedTab;
      const added = [1, 2, 3, 4].map(n => b.addTrustedTab('data:text/html,<title>Tile ' + n + '</title>'));
      const idOf = tab => vitre.model.list()[[...b.tabs].filter(t => !t.hidden).indexOf(tab)].id;
      const order = () => (b.activeSplitView?.tabs ?? []).map(t => added.indexOf(t) + 1).join('');
      b.selectedTab = added[0];
      const { most } = tabs.splitOf(idOf(added[0]));
      const used = added.slice(0, most);
      for (const tab of used.slice(1)) { tabs.split(idOf(added[0]), idOf(tab)); await sleep(60); }
      const full = order();
      const places = new Set(used.map(t => { const r = doc.getElementById(t.linkedPanel).getBoundingClientRect(); return Math.round(r.left) + ',' + Math.round(r.top); })).size;
      tabs.moveTile(idOf(used.at(-1)), most === 4 ? 'up' : 'left');
      const moved = order();
      b.selectedTab = before;
      await sleep(60);
      const left = doc.getElementById('tabbrowser-tabbox').dataset.vtTiles ?? '';
      b.selectedTab = added[1];
      b.removeTab(added[1]);
      await sleep(60);
      const closed = order();
      b.selectedTab = before;
      for (const tab of [added[0], added[2], added[3]]) b.removeTab(tab);
      await sleep(60);
      return { most, full, places, moved, left, closed, splits: b.splitViews.length };`,
      v => {
        const want = v.most === 4 ? { full: '1234', moved: '4231', closed: '431' } : { full: '12', moved: '21', closed: '' };
        return [v.places === v.most && v.left === '' && v.splits === 0 && Object.entries(want).every(([k, x]) => v[k] === x), JSON.stringify(v)];
      });

    await check('Home in a split shows the background, and the side under the pointer is the one in use', `
      const b = win.gBrowser, tabs = vitre.host.tabs, before = b.selectedTab, open = vitre.dock.state !== 'hidden', result = {};
      const page = b.addTrustedTab('data:text/html,<title>Side</title><body style="background: white">'), idOf = tab => tabs.idOf(tab);
      const panel = tab => doc.getElementById(tab.linkedPanel), shown = tab => win.getComputedStyle(panel(tab).querySelector('.browserStack')).opacity;
      // The home a window starts with, which unlike a new tab's is in this process.
      const home = b.addTrustedTab('chrome://browser/content/blanktab.html');
      // A real pointer is heard inside a document of this process, as Home's, and else on the browser
      // that shows the page. synthesizeMouseEvent always does the second, so each is told directly.
      const point = async tab => {
        const browser = tab.linkedBrowser, r = panel(tab).getBoundingClientRect();
        const target = browser.isRemoteBrowser ? browser : browser.contentDocument.documentElement;
        const { PointerEvent } = target.ownerDocument.defaultView;
        // Where it is in the window as well as on the screen, or the sidebar takes it to be at the edge.
        for (const x of [0.6, 0.65, 0.7]) {
          const clientX = r.left + r.width * x, clientY = r.top + r.height * 0.85;
          target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, composed: true, clientX, clientY, screenX: win.mozInnerScreenX + clientX, screenY: win.mozInnerScreenY + clientY }));
          await sleep(30);
        }
        return !!await until(() => b.selectedTab === tab, 2000);
      };
      try {
        if (open) { vitre.dock.toggle(); await sleep(600); }
        b.selectedTab = page; await sleep(500);
        tabs.split(idOf(page), idOf(home));
        await until(() => panel(home).hasAttribute('data-vt-at-home'), 3000); await sleep(500);
        result.home = [shown(home), shown(page)].join();
        result.pointed = [await point(page), await point(home), await point(page), await point(home)].join();
        b.selectedBrowser.fixupAndLoadURIString('data:text/html,<title>Opened</title>', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
        result.opened = !!await until(() => home.label === 'Opened' && shown(home) === '1', 4000);
      } finally {
        b.selectedTab = before;
        for (const tab of [page, home]) b.removeTab(tab, { animate: false });
        if (open) { vitre.dock.toggle(); await sleep(500); }
      }
      return result;`,
    v => [v.home === '0,1' && v.pointed === 'true,true,true,true' && v.opened, JSON.stringify(v)]);

    // Two quick ways to a tile (issue #50): a tab dragged onto the page, and Shift in the launcher.
    await check('A tab dragged onto the page, or picked with Shift, becomes a tile', `
      const b = win.gBrowser, { dock, launcher, sidebar } = vitre, before = b.selectedTab, wasOpen = dock.state !== 'hidden', result = {};
      const [front, dragged, picked] = [1, 2, 3].map(n => b.addTrustedTab('data:text/html,<title>Drop ' + n + '</title>'));
      const names = () => (b.activeSplitView?.tabs ?? []).map(t => [front, dragged, picked].indexOf(t) + 1).join('');
      const drop = () => doc.querySelector('.vt-tile-drop');
      const mouse = (type, x, y) => win.synthesizeMouseEvent(type, x, y, { button: 0, buttons: type === 'mouseup' ? 0 : 1, clickCount: 1 });
      try {
        b.selectedTab = front;
        if (!wasOpen) dock.toggle();
        await sleep(700);
        const row = await until(() => [...doc.querySelectorAll('.vt-sidebar .vt-tab')].find(el => el.textContent.includes('Drop 2')), 4000);
        row.scrollIntoView({ block: 'nearest' });
        const from = row.getBoundingClientRect(), page = doc.getElementById('tabbrowser-tabbox').getBoundingClientRect(), side = sidebar.el.getBoundingClientRect();
        const x = from.left + 60, y = from.top + from.height / 2, midway = page.top + page.height / 2;
        mouse('mousemove', x, y); mouse('mousedown', x, y); mouse('mousemove', x + 20, y);
        mouse('mousemove', side.right + 30, midway);
        result.shown = !!await until(drop, 2000);
        mouse('mousemove', x, y);
        result.away = !!await until(() => !drop(), 2000);
        mouse('mousemove', side.right + 30, midway);
        await until(drop, 2000);
        mouse('mouseup', side.right + 30, midway);
        result.left = await until(() => names() === '21' && !drop() && '21', 3000) || names();
        b.selectedTab = front;
        dock.hide();
        const { most } = vitre.host.tabs.splitOf(vitre.model.active().id);
        await launcher.open();
        launcher.input.value = 'Drop 3';
        launcher.input.dispatchEvent(new win.Event('input'));
        launcher.input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
        const want = most > 2 ? '213' : '23';
        result.picked = !!await until(() => names() === want, 3000) || names();
      } finally {
        await launcher.close({ animate: false });
        b.selectedTab = before;
        for (const t of [front, dragged, picked]) b.removeTab(t, { animate: false });
        if (!wasOpen) dock.toggle();
        await sleep(400);
      }
      return result;`,
      v => [v.shown && v.away && v.left === '21' && v.picked === true, `the place shows ${v.shown}, goes away over the sidebar ${v.away}, on the left: ${v.left}, with Shift: ${v.picked}`]);

    // What the notch has at rest and open is one thing on the move (issue #148).
    await check('The clock rides the foot of the notch as it opens, turns round and closes', `
      const { dock, settings } = vitre, notch = dock.notch, was = settings.get('notch.clock'), docked = dock.state === 'docked';
      const dateNow = win.Date.now, clockNow = () => dateNow.call(win.Date);
      const point = (x, y) => win.synthesizeMouseEvent('mousemove', x, y, {});
      let frames = 0, worst = 0, faint = 1, missing = 0, tall = 0;
      const watch = async ms => {
        for (const end = win.performance.now() + ms; win.performance.now() < end;) {
          await new Promise(done => win.requestAnimationFrame(done));
          const clocks = [...notch.querySelectorAll('.vt-island-clock')].filter(el => win.getComputedStyle(el).visibility === 'visible');
          frames++;
          if (clocks.length !== 1) { missing++; continue; }
          const pill = notch.getBoundingClientRect(), r = clocks[0].getBoundingClientRect();
          tall = Math.max(tall, pill.height);
          worst = Math.max(worst, r.bottom - pill.bottom, pill.top - r.top);
          for (let el = clocks[0]; el !== notch; el = el.parentElement) faint = Math.min(faint, Number(win.getComputedStyle(el).opacity));
        }
      };
      try {
        if (docked) dock.toggle();
        settings.set('notch.clock', true);
        point(700, 600);
        await until(() => notch.dataset.island === 'rest', 4000);
        await sleep(900);
        const r = notch.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        const time = () => [...notch.querySelectorAll('.vt-island-body:not(.vt-island-leaving) .vt-island-clock > span')].map(el => el.textContent).join(':');
        const early = time();
        point(x, y); await watch(150);            // opening, and the minute goes by halfway
        win.Date.now = () => clockNow() + 60000;
        vitre.island.render();
        const told = time() !== early;
        await watch(150);
        point(700, 600); await watch(460);        // changes its mind once it is open
        point(x, y); await watch(700);
        point(700, 600); await watch(1300);
        return { frames, missing, told, worst: Math.round(worst * 10) / 10, faint, grew: tall > r.height * 2, rest: notch.dataset.island };
      } finally {
        win.Date.now = dateNow;
        vitre.island.render();
        settings.set('notch.clock', was);
        if (docked) dock.toggle();
        await sleep(400);
      }`,
      v => [v.frames > 20 && !v.missing && v.told && v.worst <= 1 && v.faint === 1 && v.grew && v.rest === 'rest', `${v.frames} frames, ${v.missing} without it, ${v.worst} px outside at most, faintest ${v.faint}, opened ${v.grew}, then ${v.rest}`]);

    await check('The launcher\'s cards open first and get their pictures after', `
      const { launcher, settings } = vitre, b = win.gBrowser, was = b.selectedTab;
      const added = [1, 2, 3].map(n => b.addTrustedTab('data:text/html,<title>Card ' + n + '</title><body style="background:teal">'));
      const cards = () => [...doc.querySelectorAll('.vt-ln-item:not([data-home])')];   // home needs no picture
      const drawn = () => cards().filter(el => el.dataset.picture === 'drawn' && el.querySelector('canvas')).length;
      const allDone = () => cards().length > 0 && cards().every(el => ['drawn', 'none'].includes(el.dataset.picture));
      try {
        await until(() => added.every(tab => !tab.hasAttribute('busy') && tab.label.startsWith('Card')), 6000);
        settings.set('launcher.layout', 'cards');
        launcher.open();
        const early = cards().filter(el => el.dataset.picture).length;
        await until(allDone, 6000);
        const opened = { done: allDone(), drawn: drawn() };
        launcher.close();
        await until(() => !launcher.isOpen, 2000);
        await sleep(400);
        settings.set('launcher.layout', 'list');
        launcher.open();
        await sleep(400);
        settings.set('launcher.layout', 'cards');   // another look while it is open
        await sleep(200);
        if (!launcher.isOpen) launcher.open();
        await until(allDone, 6000);
        return { early, opened, switched: { done: allDone(), drawn: drawn() } };
      } finally {
        launcher.close();
        settings.reset('launcher.layout');
        b.selectedTab = was;
        for (const tab of added) b.removeTab(tab, { animate: false });
        await sleep(400);
      }`,
      v => [v.early === 0 && v.opened.done && v.opened.drawn >= 3 && v.switched.done && v.switched.drawn >= 3, `${v.early} begun at once, ${v.opened.drawn} drawn after, ${v.switched.drawn} after a change of look`]);

    await check('A page that fills the screen has all of it, and what was there comes back', `
      const { dock, root } = vitre, docked = dock.state === 'docked', browser = win.gBrowser.selectedBrowser;
      const filled = on => until(() => doc.documentElement.hasAttribute('inDOMFullscreen') === on && root.hasAttribute('data-vt-page-fills') === on, 5000);
      const size = () => { const r = win.gBrowser.selectedBrowser.getBoundingClientRect(); return [r.left, r.top, win.innerWidth - r.right, win.innerHeight - r.bottom].map(Math.round).join(' '); };
      const seen = () => [...root.querySelectorAll('.vt-notch, .vt-sidebar, .vt-pet, .vt-topstrip, .vt-cornerstrip')].filter(el => el.getClientRects().length).length;
      let tab = null;
      try {
        tab = win.gBrowser.addTab('${site}', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(), inBackground: false });
        win.gBrowser.selectedTab = tab;
        await until(() => tab.linkedBrowser.currentURI.spec === '${site}' && !tab.hasAttribute('busy'), 8000);
        if (!docked) dock.toggle();
        await sleep(600);
        const before = size();
        tab.linkedBrowser.focus();
        await sleep(200);
        tab.linkedBrowser.messageManager.loadFrameScript('data:,content.document.notifyUserGestureActivation(); content.document.body.requestFullscreen();', false);
        const went = await filled(true);
        await sleep(300);
        const during = { size: size(), seen: seen() };
        win.synthesizeMouseEvent('mousemove', 300, 300, {});
        win.synthesizeMouseEvent('mousemove', 0, 300, {});
        await sleep(500);
        during.state = dock.state;
        win.FullScreen.exitDomFullScreen();
        await filled(false);
        await sleep(600);
        return { went: !!went, during, before, after: size(), state: dock.state, seen: seen() };
      } finally {
        if (doc.fullscreenElement) win.FullScreen.exitDomFullScreen();
        if (tab) win.gBrowser.removeTab(tab, { animate: false });
        if ((dock.state === 'docked') !== docked) dock.toggle();
        await sleep(500);
      }`,
      v => [v.went && v.during.size === '0 0 0 0' && v.during.seen === 0 && v.before === v.after && v.before !== '0 0 0 0' && v.state === 'docked' && v.seen > 0,
        `filled ${v.went}: page ${v.during.size} from the edges with ${v.during.seen} of Vitre's parts; before ${v.before}, after ${v.after}, ${v.seen} parts back`]);

    // The top bar (issue #51): nothing of it while it is off, room for it above the page when it is
    // always there, and over the page from the top edge when it hides.
    await check('The top bar is only there when asked for, and shows what is chosen', `
      const root = vitre.root, page = doc.getElementById('tabbrowser-tabbox');
      const top = () => Math.round(page.getBoundingClientRect().top);
      const has = selector => !!vitre.topBar?.el.querySelector(selector);
      const result = { off: !vitre.topBar && !root.querySelector('.vt-topbar') && !('vtTopbar' in root.dataset), was: top() };
      try {
        vitre.settings.set('layout.topBar', 'always');
        await sleep(200);
        const bar = vitre.topBar.el;
        result.room = top() > result.was && top() >= Math.round(bar.getBoundingClientRect().bottom);
        result.title = bar.querySelector('.vt-bar-title').hidden === !!vitre.model.home();
        result.count = parseInt(bar.querySelector('.vt-bar-count').textContent) === vitre.model.list().length;
        result.first = has('.vt-winbtns') && !has('[title="Search"]');
        vitre.pad.open();
        await sleep(400);
        result.clear = vitre.root.querySelector('.vt-pad').getBoundingClientRect().top >= bar.getBoundingClientRect().bottom;
        await vitre.pad.close();
        vitre.settingsPage.open(); vitre.settingsPage.show('layout');
        await sleep(400);
        const row = vitre.settingsPage.element.querySelector('.vt-st-barchips');
        row.querySelector('[data-item="search"] input').click();
        const chip = row.querySelector('[data-item="clock"]'), first = row.firstElementChild;
        const at = el => { const r = el.getBoundingClientRect(); return { clientX: r.x + 4, clientY: r.y + r.height / 2 }; };
        const point = (el, type, where) => el.dispatchEvent(new win.PointerEvent(type, { bubbles: true, button: 0, buttons: 1, ...where }));
        point(chip, 'pointerdown', at(chip));
        point(first, 'pointermove', at(first));
        point(first, 'pointerup', at(first));
        result.shown = has('[title="Search"]');
        result.dragged = vitre.settings.get('layout.topBarItems').startsWith('clock ') && row.firstElementChild === chip && has('[data-side="left"] > time');
        await vitre.settingsPage.close();
        vitre.settings.set('layout.topBar', 'auto hide');
        result.away = bar.hidden && top() === result.was;
        const move = y => page.dispatchEvent(new win.PointerEvent('pointermove', { bubbles: true, clientX: 400, clientY: y }));
        move(60); move(0);
        result.reached = await until(() => !bar.hidden, 1000);
        move(300);
        result.left = await until(() => bar.hidden, 3000);
      } finally {
        await vitre.settingsPage.close();
        for (const key of ['layout.topBar', 'layout.topBarItems']) vitre.settings.reset(key);
      }
      result.gone = !vitre.topBar && !root.querySelector('.vt-topbar') && !('vtTopbar' in root.dataset) && top() === result.was;
      delete result.was;
      return result;`,
    v => { const not = Object.keys(v).filter(k => !v[k]); return [!not.length, not.length ? `not: ${not.join(', ')}` : 'made, filled, reordered by a drag, hidden and gone again']; });

    await check('The notch goes where it is dragged in the settings, and opens inside the window', `
      const { dock, settings, settingsPage } = vitre, notch = dock.notch, docked = dock.state === 'docked';
      const mouse = (type, x, y) => win.synthesizeMouseEvent(type, x, y, { button: 0, buttons: type === 'mouseup' ? 0 : 1, clickCount: 1 });
      const openAt = async () => {
        await until(() => notch.dataset.island === 'rest', 4000);
        const r = notch.getBoundingClientRect(), middle = r.top + r.height / 2;
        win.synthesizeMouseEvent('mousemove', r.left + r.width / 2, middle, {});
        await until(() => notch.dataset.island === 'peek', 3000);
        await sleep(900);
        const o = notch.getBoundingClientRect();
        win.synthesizeMouseEvent('mousemove', 700, 400, {});
        await sleep(700);
        return { at: Math.round(middle / win.innerHeight * 100), inside: o.height > r.height * 2 && o.top >= 0 && o.bottom <= win.innerHeight, seen: [r.height, o.top, o.bottom, win.innerHeight].map(Math.round).join(' ') };
      };
      try {
        if (docked) dock.toggle();
        settingsPage.open(); settingsPage.show('notch');
        await sleep(500);
        const knob = doc.querySelector('.vt-st-edgerow .vt-st-notch'), edge = doc.querySelector('.vt-st-edgerow .vt-st-edge').getBoundingClientRect(), k = knob.getBoundingClientRect();
        const x = k.left + k.width / 2, y = k.top + k.height / 2;
        mouse('mousemove', x, y); mouse('mousedown', x, y); mouse('mousemove', x, y - 10); mouse('mousemove', x + 5, edge.top + edge.height * 0.8); mouse('mouseup', x + 5, edge.top + edge.height * 0.8);
        const dragged = [settings.get('notch.place'), settings.get('notch.gap')].join(' ');
        settingsPage.close();
        await sleep(500);
        const low = await openAt();
        settings.set('notch.place', 12);
        const high = await openAt();
        return { dragged, low, high };
      } finally {
        settingsPage.close();
        settings.reset('notch.place'); settings.reset('notch.gap');
        if (docked) dock.toggle();
        await sleep(400);
      }`,
      v => [v.dragged === '80 15' && v.low.at === 80 && v.low.inside && v.high.at === 12 && v.high.inside, `dragged to ${v.dragged}; low at ${v.low.at} inside ${v.low.inside}, high at ${v.high.at} inside ${v.high.inside}; at rest so tall, open from, to, window: ${v.low.seen}; ${v.high.seen}`]);

    // The reader is an address of its own to Firefox, not to the person reading (issue #235).
    await check('Reader view keeps the site, and the star saves the page', `
      const b = win.gBrowser, before = b.selectedTab, { sidebar } = vitre, url = '${site}story', button = doc.getElementById('reader-mode-button');
      const look = () => sidebar.addressEl.textContent + ' ' + !sidebar.starBtn.hidden, saved = () => win.PlacesUtils.bookmarks.fetch({ url }), result = {};
      const tab = b.selectedTab = b.addTrustedTab(url);
      try {
        await until(() => !button.hidden && vitre.model.active()?.title === 'Story', 8000);
        const page = look();
        button.click();
        await until(() => tab.linkedBrowser.currentURI.spec.startsWith('about:reader') && !tab.linkedBrowser.webProgress.isLoadingDocument, 8000);
        await until(() => look() === page, 3000);
        Object.assign(result, { reader: tab.linkedBrowser.currentURI.spec.startsWith('about:reader'), page, now: look() });
        sidebar.starBtn.click();
        for (let i = 0; i < 40 && !result.saved; i++) { await sleep(100); result.saved = !!await saved(); }
      } finally {
        const mark = await saved();
        if (mark) await win.PlacesUtils.bookmarks.remove(mark.guid);
        b.selectedTab = before;
        b.removeTab(tab, { animate: false });
      }
      return result;`,
      v => [v.reader && v.page.endsWith('true') && v.now === v.page && (v.saved || !opts.built), JSON.stringify(v)]);   // the star needs a patch

    // Firefox's settings and error pages follow the theme and the accent (issue #186).
    await check('Firefox\'s own pages follow the theme and the accent, and websites cannot read it', `
      const b = win.gBrowser, before = b.selectedTab, { settings } = vitre, was = ['appearance.theme', 'appearance.accent'].map(k => [k, settings.get(k)]);
      const page = b.addTrustedTab('about:preferences'), site = b.addTrustedTab('data:text/html,<iframe></iframe><title>Site</title>');
      const inPage = () => { const w = page.linkedBrowser.contentWindow; return w?.document?.documentElement && w.location.href.startsWith('about:pref') ? w : null; };
      const look = () => { const w = inPage(); if (!w) return ''; const s = w.getComputedStyle(w.document.documentElement); return [w.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light', s.getPropertyValue('--color-accent-primary').trim()].join(' '); };
      // What the site finds in an empty frame of its own.
      const readFrame = () => new Promise(done => {
        const mm = site.linkedBrowser.messageManager;
        mm.addMessageListener('VitreSmoke:Frame', function got({ data }) { mm.removeMessageListener('VitreSmoke:Frame', got); done(data); });
        mm.loadFrameScript('data:,' + encodeURIComponent("const f = content.document.querySelector('iframe').contentWindow; sendAsyncMessage('VitreSmoke:Frame', f.location.href + ' ' + f.getComputedStyle(f.document.documentElement).getPropertyValue('--vt-accent'));"), false);
      });
      try {
        b.selectedTab = page;
        settings.set('appearance.accent', '#ff2d55'); settings.set('appearance.theme', 'dark');
        const dark = await until(() => look() === 'dark #ff2d55', 8000);
        settings.set('appearance.theme', 'light'); settings.set('appearance.accent', '#30d158');
        const light = await until(() => look() === 'light #30d158', 4000);
        const told = Services.prefs.getIntPref('browser.theme.content-theme'), tools = Services.appinfo.chromeColorSchemeIsDark ? 'dark' : 'light';
        const frame = await readFrame();
        return { dark: !!dark, light: !!light, now: look(), told, tools, frame };
      } finally {
        for (const [k, value] of was) settings.set(k, value);
        b.selectedTab = before;
        for (const t of [page, site]) b.removeTab(t, { animate: false });
      }`,
      v => [v.dark && v.light && v.told === 1 && v.tools === 'light' && v.frame === 'about:blank ', `dark ${v.dark}, light ${v.light} (${v.now}), websites are told ${v.told}, the developer tools are ${v.tools}, a website's empty frame reads "${v.frame}"`]);

    await check('The notch shows a tab that was opened behind the page, and a click goes there', `
      const b = win.gBrowser, before = b.selectedTab, was = vitre.settings.get('sidebar.autoHide');
      vitre.settings.set('sidebar.autoHide', true);
      const page = b.addTrustedTab('${site}story'), notch = vitre.dock.notch, opened = [];
      const open = () => { opened.push(b.addTrustedTab('${site}form', { inBackground: true, ownerTab: page })); };
      try {
        b.selectedTab = page;
        await until(() => vitre.dock.state === 'hidden' && !vitre.model.active()?.loading, 8000);
        await sleep(400);
        const quiet = await quietNotch();   // from the tabs of the checks before
        open();
        const one = await until(() => notch.dataset.island === 'opened', 3000), title = await until(() => /^Form was opened/.test(notch.title) && notch.title, 5000);
        open();
        const two = await until(() => notch.querySelector('.vt-island-added')?.textContent === '2', 3000);
        const r = notch.getBoundingClientRect();
        notch.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: r.x + 5, clientY: r.y + 5 }));
        const there = await until(() => b.selectedTab === opened[1], 3000);
        const gone = await until(() => notch.dataset.island !== 'opened', 3000);
        // Resting on it without a click opens the column well before the sign would go by itself.
        vitre.island.reach(false);
        b.selectedTab = page;
        await sleep(600);
        open();
        await until(() => notch.dataset.island === 'opened', 3000);
        const since = Date.now();
        vitre.island.reach(true);
        await sleep(300);
        const stays = notch.dataset.island === 'opened';
        const opens = await until(() => notch.dataset.island === 'peek', 3000) && Date.now() - since < 1800;
        vitre.island.reach(false);
        return { stays, opens, quiet: !!quiet, one: !!one, title, two: !!two, there: !!there, gone: !!gone };
      } finally {
        vitre.settings.set('sidebar.autoHide', was);
        b.selectedTab = before;
        for (const tab of [page, ...opened]) b.removeTab(tab, { animate: false });
      }`,
      v => [v.stays && v.opens && v.quiet && v.one && v.title && v.two && v.there && v.gone, JSON.stringify(v)]);

    await check('Windows of the browser\'s settings have the ground of their frame, and a chosen row the soft accent', `
      const b = win.gBrowser, before = b.selectedTab, tab = b.addTrustedTab('about:preferences#privacy');
      const windows = ['chrome://pippki/content/device_manager.xhtml', 'chrome://browser/content/sanitize_v2.xhtml', 'chrome://browser/content/preferences/dialogs/languages.xhtml'];
      const colour = (el, name) => el.ownerDocument.defaultView.getComputedStyle(el)[name], wrong = [];
      try {
        b.selectedTab = tab;
        const page = () => tab.linkedBrowser.contentWindow;
        if (!await until(() => page()?.document.getElementById('dialogTemplate') && page().gSubDialog, 6000)) return ['the settings did not open'];
        await sleep(400);
        for (const url of windows) {
          const name = url.split('/').pop();
          page().gSubDialog.open(url, undefined, { mode: 'clearSiteData' });
          const inside = () => page().gSubDialog._topDialog?._frame.contentDocument?.documentElement;
          if (!await until(() => inside()?.ownerDocument.URL === url && (({ visibility, opacity }) => visibility === 'inherit' && !opacity)(page().gSubDialog._topDialog._overlay.style), 5000)) { wrong.push(name + ' did not open'); continue; }
          const root = inside(), probe = root.appendChild(root.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'i'));
          probe.style.cssText = 'background-color: var(--color-accent-primary-selected); color: var(--vt-accent-soft)';
          if (colour(root, 'backgroundColor') !== colour(page().gSubDialog._topDialog._box, 'backgroundColor')) wrong.push(name + ' ground ' + colour(root, 'backgroundColor') + ' in ' + colour(page().gSubDialog._topDialog._box, 'backgroundColor'));
          if (colour(probe, 'backgroundColor') !== colour(probe, 'color')) wrong.push(name + ' row ' + colour(probe, 'backgroundColor'));
          page().gSubDialog._topDialog.close();
          await until(() => !page().gSubDialog._topDialog, 2000);
        }
        return wrong;
      } finally {
        b.selectedTab = before;
        b.removeTab(tab, { animate: false });
      }`,
      v => [!v.length, v.join('; ') || 'three windows']);

    await check('Settings lead to the browser\'s own shortcuts, with a key to press in every row that does something', `
      // From a page, as an empty tab would become the page itself.
      const b = win.gBrowser, before = b.selectedTab, from = b.addTrustedTab('data:text/html,<title>From here</title>');
      await until(() => from.label === 'From here', 3000);
      b.selectedTab = from;
      vitre.settingsPage.open('shortcuts');
      doc.querySelector('.vt-st-page[data-page="shortcuts"] .vt-st-btn').click();
      const there = await until(() => b.selectedBrowser.currentURI.spec === 'about:keyboard' && b.selectedTab, 5000);
      if (!there) return { page: b.selectedBrowser.currentURI.spec };
      const mm = there.linkedBrowser.messageManager;
      const look = () => {
        const doc = content.document, seen = [...doc.querySelectorAll('tr.key')].filter(row => row.getClientRects().length);
        const over = row => { const [keys, button] = [row.children[1], row.querySelector('.change')].map(el => el.getBoundingClientRect()); return Math.abs(keys.x - button.x) < 2 && Math.abs(keys.width - button.width) < 2 && button.height > 24; };
        sendAsyncMessage('vt:keys', { rows: seen.length, off: seen.filter(row => !over(row)).map(row => row.dataset.id),
          idle: ['toggleSidebarKb', 'viewBookmarksToolbarKb', 'key_addTabSplitView'].filter(id => seen.some(row => row.dataset.id === id)) });
      };
      let page = null;
      mm.addMessageListener('vt:keys', m => { page = m.data; });
      try {
        for (let i = 0; i < 20 && !(page?.rows && !page.off.length); i++) {
          await sleep(250);
          mm.loadFrameScript('data:,' + encodeURIComponent('(' + look + ')()'), false);
        }
        return { ...page, settings: vitre.settingsPage.isOpen, name: vitre.model.active().title };
      } finally {
        b.selectedTab = before;
        for (const tab of [there, from]) b.removeTab(tab, { animate: false });
      }`,
      v => [v.rows > 50 && !v.off.length && !v.idle.length && !v.settings, JSON.stringify(v)]);

    await check('The page that counts blocked trackers offers nothing, and follows the accent', `
      const b = win.gBrowser, before = b.selectedTab, tab = b.addTrustedTab('about:protections'), mm = tab.linkedBrowser.messageManager;
      const look = () => {
        const doc = content.document, seen = e => e.getClientRects().length > 0;
        const probe = doc.body?.appendChild(doc.createElement('i'));
        if (!probe) { sendAsyncMessage('vt:protections', {}); return; }
        probe.style.color = 'var(--vt-accent-text)';
        const link = doc.querySelector('.tab-content a');
        sendAsyncMessage('vt:protections', {
          counts: [...doc.querySelectorAll('#graph-wrapper')].some(seen),
          offers: [...doc.querySelectorAll('.lockwise-card, .monitor-card, .vpn-card, .vpn-banner, #mobile-hanger')].filter(seen).map(e => e.id || e.className),
          accent: !!link && content.getComputedStyle(link).color === content.getComputedStyle(probe).color,
        });
        probe.remove();
      };
      let page = null;
      mm.addMessageListener('vt:protections', m => { page = m.data; });
      try {
        b.selectedTab = tab;
        for (let i = 0; i < 20 && !(page?.counts && page.accent); i++) {
          await sleep(300);
          mm.loadFrameScript('data:,' + encodeURIComponent('(' + look + ')()'), false);
        }
        await sleep(400);
        return page;
      } finally {
        b.selectedTab = before;
        b.removeTab(tab, { animate: false });
      }`,
      v => [v?.counts && v.accent && !v.offers.length, JSON.stringify(v)]);

    // It takes a patch too (issue #248).
    if (opts.built) await check('A search carries no code of Mozilla\'s partners', `
      const { SearchService } = ChromeUtils.importESModule('moz-src:///toolkit/components/search/SearchService.sys.mjs');
      const engines = await SearchService.getAppProvidedEngines(), asked = {};
      for (const engine of engines) {
        for (const type of [null, 'application/x-suggestions+json']) {
          const url = engine.getSubmission('kitten', type)?.uri.spec;
          if (url) (asked[engine.name] ??= []).push(url);
        }
      }
      return asked;`,
      v => {
        const all = Object.values(v).flat(), codes = all.filter(url => /[?&](channel|form|pc|t|tt|campid|mkevt|sourceid|utm_\w+)=|firefox-|[=_-]moz/i.test(url));
        return [all.length > 5 && all.every(url => url.includes('kitten')) && !codes.length, codes.join(' ') || all.slice(0, 5).join(' ')];
      });

    // Only Vitre's build leaves them out (it takes a patch). Any other Firefox tells whether it still
    // calls them so, and a new one that does not is noticed (issue #243).
    await check('Firefox\'s settings leave out what does nothing in Vitre, and the rest can be searched', `
      const b = win.gBrowser, before = b.selectedTab, tab = b.addTrustedTab('about:preferences'), page = () => tab.linkedBrowser.contentWindow;
      const found = name => page().document.querySelector(name), seen = e => !!e?.getClientRects().length;
      const search = async words => {
        const input = page().gSearchResultsPane.searchInput, done = new Promise(r => page().addEventListener('PreferencesSearchCompleted', r, { once: true }));
        input.value = words;
        input.dispatchEvent(new (page().Event)('input', { bubbles: true }));
        await Promise.race([done, sleep(4000)]);
        return seen(found('#no-results-message')) ? 'nothing' : 'something';
      };
      try {
        b.selectedTab = tab;
        await until(() => page()?.gSearchResultsPane?.searchInput?.updateComplete, 8000);
        // First of all, as only pages that were open before could be found once.
        const searched = {};
        for (const words of ['cookies', 'zoom', 'vertical tabs', 'firefox labs']) searched[words] = await search(words);
        const there = new Set(), names = ${JSON.stringify(LEFT_OUT_THERE)};
        const ways = ['#category-experimental', '#category-about-firefox', '#helpButton'].filter(name => seen(found(name)));
        for (const button of page().document.querySelectorAll('moz-page-nav-button[view]')) {
          await page().gotoPref(button.getAttribute('view')).catch(() => {});     // without the patch some are for a home page Vitre has not
          await sleep(150);
          for (const name of names) if (${!!opts.built} ? seen(found(name)) : found(name)) there.add(name);
        }
        return { names, there: [...there], ways, found: searched };
      } finally {
        b.selectedTab = before;
        b.removeTab(tab, { animate: false });
      }`,
      v => {
        const wrong = opts.built ? v.there : v.names.filter(name => !v.there.includes(name));
        const found = Object.entries(v.found).map(([words, what]) => `"${words}" ${what}`).join(', ');
        return [v.names.length > 10 && !wrong.length && (!opts.built || (!v.ways.length && found === '"cookies" something, "zoom" something, "vertical tabs" nothing, "firefox labs" nothing')),
          `${v.names.length} left out, ${opts.built ? 'still seen' : 'not called that'}: ${wrong.join(', ') || 'none'}, ways to pages that are left out: ${v.ways.join(', ') || 'none'}, a search finds for ${found}`];
      });

    // What Vitre ships, as the profile of these checks has some of it off by itself.
    if (opts.built) await check('Mozilla cannot change Vitre from afar', `
      const shipped = Services.prefs.getDefaultBranch(''), { ExperimentAPI } = ChromeUtils.importESModule('resource://nimbus/ExperimentAPI.sys.mjs');
      const on = ['extensions.systemAddon.update.enabled', 'nimbus.rollouts.enabled', 'app.shield.optoutstudies.enabled', 'app.normandy.enabled'].filter(name => shipped.getBoolPref(name));
      return ExperimentAPI.enabled ? [...on, 'experiments'] : on;`,
      on => [!on.length, `ways in that are on: ${on.join(', ') || 'none'}`]);

    if (opts.built) await check('The extensions page leads to the settings by the name they have in Vitre', `
      const b = win.gBrowser, before = b.selectedTab, tab = b.addTrustedTab('about:addons');
      const way = () => tab.linkedBrowser.contentDocument?.querySelector('#preferencesButton')?.textContent.trim();
      try {
        b.selectedTab = tab;
        return { name: await until(way, 8000) };
      } finally {
        b.selectedTab = before;
        b.removeTab(tab);
      }`,
      v => [v.name === 'Browser settings', `called "${v.name}"`]);

    await check('A theme made for Firefox changes nothing in Vitre, and can be found again', `
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const put = async id => (await AddonManager.getAddonByID(id + '@mozilla.org')).enable();
      const b = win.gBrowser, before = b.selectedTab, tab = b.addTrustedTab('about:addons'), way = () => tab.linkedBrowser.contentDocument?.querySelector('#category-theme');
      const shown = () => way().getClientRects().length > 0, dark = () => win.matchMedia('(prefers-color-scheme: dark)').matches;
      try {
        b.selectedTab = tab;
        await until(way, 8000);
        const atFirst = shown(), was = dark(), changed = [];
        let found = true;
        for (const look of ['light', 'dark']) {
          await put('firefox-compact-' + look);
          await sleep(300);
          if (dark() !== was) changed.push(look);
          found &&= shown();
        }
        return { atFirst, changed, found };
      } finally {
        await put('default-theme');
        b.selectedTab = before;
        b.removeTab(tab, { animate: false });
      }`,
      v => [!v.atFirst && !v.changed.length && v.found, `themes that changed it: ${v.changed.join(', ') || 'none'}, the list of themes is there without one: ${v.atFirst}, with one: ${v.found}`]);

    // Words in a site's colours need the site's colours behind them (issue #239).
    await check('What a form opens is in the accent, and a site\'s own list keeps its colours', `
      const b = win.gBrowser, before = b.selectedTab, { settings } = vitre, was = ['appearance.theme', 'appearance.accent'].map(k => [k, settings.get(k)]);
      const tab = b.addTrustedTab('${site}form');
      const open = async (id, popup) => {
        tab.linkedBrowser.focus();                    // without it the page may not open a picker
        tab.linkedBrowser.messageManager.loadFrameScript('data:,' + encodeURIComponent("content.document.notifyUserGestureActivation(); const field = content.document.getElementById('" + id + "'); field.focus(); field.showPicker();"), false);
        const shown = await until(() => { const p = doc.getElementById(popup); return p?.state === 'open' && p; }, 8000);
        if (!shown) throw new Error(popup + ' did not open');
        return shown;
      };
      const close = async p => { p.hidePopup(); await until(() => p.state === 'closed', 4000); };
      const rows = p => [...p.querySelectorAll('menuitem')].map(r => { const s = win.getComputedStyle(r); return s.color + ' on ' + s.backgroundColor; });
      try {
        settings.set('appearance.accent', '#ff2d55'); settings.set('appearance.theme', 'dark');
        b.selectedTab = tab;
        await until(() => tab.linkedBrowser.contentTitle === 'Form' && !tab.hasAttribute('busy') && !b._switcher, 8000);
        const calendar = await open('day', 'DateTimePickerPanel'), inside = calendar.querySelector('iframe').contentWindow;
        const chosen = () => inside.document.querySelector('td.selection');
        const day = await until(() => chosen() && inside.getComputedStyle(chosen()).backgroundColor === 'rgb(255, 45, 85)', 6000), body = inside.getComputedStyle(inside.document.body).backgroundColor;
        await close(calendar);
        const plain = await open('plain', 'ContentSelectDropdownPopup'), off = rows(plain)[2], scheme = win.getComputedStyle(plain).colorScheme;
        await close(plain);
        const coloured = await open('coloured', 'ContentSelectDropdownPopup'), lit = rows(coloured);
        await close(coloured);
        const offered = await open('town', 'PopupAutoComplete'), { backgroundColor, borderTopWidth } = win.getComputedStyle(offered.querySelector('richlistbox'));
        await close(offered);
        return { day: !!day, body, off, scheme, lit, over: backgroundColor + ' ' + borderTopWidth };
      } finally {
        for (const [k, value] of was) settings.set(k, value);
        b.selectedTab = before;
        b.removeTab(tab, { animate: false });
      }`,
      v => [v.day && v.body === 'rgba(0, 0, 0, 0)' && v.over === 'rgba(0, 0, 0, 0) 0px' && v.off.endsWith('on rgba(0, 0, 0, 0)') && v.scheme === 'dark' && v.lit.every(row => row.startsWith('rgb(17, 17, 17)')) && v.lit[0] !== v.lit[1],
        `the chosen day in the accent ${v.day} on ${v.body}, a choice that is off ${v.off} in a ${v.scheme} list, a site's rows ${v.lit.join(', ')}, over the glass of a list under a field ${v.over}`]);

    await check('A tooltip is of the glass that menus are of, and as large as its words', `
      const style = el => win.getComputedStyle(el), tip = doc.createXULElement('tooltip');
      tip.textContent = 'What this does';
      doc.getElementById('mainPopupSet').append(tip);
      try {
        tip.openPopupAtScreen(win.mozInnerScreenX + 200, win.mozInnerScreenY + 200, false);
        const opened = !!await until(() => tip.state === 'open', 4000), { width, height } = tip.getBoundingClientRect();
        const menu = doc.getElementById('contentAreaContextMenu').shadowRoot.querySelector('[part~="content"]');
        return { opened, isGlass: style(tip).backgroundImage === style(menu).backgroundImage, image: style(tip).backgroundImage.slice(0, 40), width, height, cut: tip.scrollWidth > tip.clientWidth };
      } finally { tip.remove(); }`,
      v => [v.opened && v.isGlass && v.image !== 'none' && v.width > 60 && v.width < 160 && v.height > 20 && v.height < 40 && !v.cut, JSON.stringify(v)]);

    // Firefox alone counts the margin that a list has for its shadow as part of the list: this needs a patch.
    if (opts.built) await check('A click on a field reaches it where the shadow of its open list lies', `
      const b = win.gBrowser, before = b.selectedTab, tab = b.addTrustedTab('${site}suggest'), page = tab.linkedBrowser;
      const pressed = [];
      page.messageManager.addMessageListener('vt:pressed', m => pressed.push(m.data));
      const list = doc.getElementById('PopupAutoComplete');
      const press = (x, y) => { for (const type of ['mousemove', 'mousedown', 'mouseup']) win.synthesizeMouseEvent(type, x, y, { button: 0, buttons: type === 'mousedown' ? 1 : 0, clickCount: 1 }); };
      try {
        b.selectedTab = tab;
        await until(() => page.contentTitle === 'Suggest' && !tab.hasAttribute('busy') && !b._switcher, 8000);
        page.focus();
        page.messageManager.loadFrameScript('data:,' + encodeURIComponent("content.addEventListener('mousedown', e => sendAsyncMessage('vt:pressed', e.target.id), true)"), false);
        const at = page.getBoundingClientRect(), [x, y] = [at.x + 340, at.y + 220];          // the field: 300, 200, 200 by 40
        press(x, y);
        await until(() => pressed.length, 3000);
        page.messageManager.loadFrameScript('data:,' + encodeURIComponent("content.document.notifyUserGestureActivation(); content.document.getElementById('field').showPicker()"), false);
        const open = await until(() => list.state === 'open', 5000);
        // On Linux the list has no such margin: there the field only has to stay free.
        const margin = parseFloat(win.getComputedStyle(list).marginTop), shadow = Services.appinfo.OS !== 'Linux';
        pressed.length = 0;
        press(x, y + 14);
        await until(() => pressed.length, 1500);
        const still = list.state;
        press(at.x + 510, y + 14);
        await until(() => pressed.length > 1, 1500);
        return { open: !!open, still, margin, shadow, pressed };
      } finally {
        if (list.state !== 'closed') list.hidePopup();
        b.selectedTab = before;
        b.removeTab(tab, { animate: false });
      }`,
      v => [v.open && (v.margin < -14 || !v.shadow) && v.pressed.join() === 'field,beside', JSON.stringify(v)]);

    // The parts that draw profiles, with some that are made up: Firefox has none in a profile that was
    // given on the command line, as this one is (issue #285).
    await check('Profiles: the panes are gone through with the keys, one is made, changed and deleted', `
      const from = [...doc.querySelectorAll('link')].find(l => l.href.endsWith('/ui/glass.css')).href.replace('ui/glass.css', '');
      const { ProfileChooser } = await win.ChromeUtils.importESModule(from + 'ui/profile-chooser.mjs', { global: 'current' });
      const all = ['Ada aurora cat', 'Bo tide fox', 'Cy rose none'].map((p, i) => { const [name, light, pet] = p.split(' '); return { id: i + 1, name, look: { light, pet, picture: '' }, known: true, current: false, last: i === 1, photo: null }; });
      const opened = [], names = () => all.map(p => p.name).join();
      const profiles = {
        asks: true, async setAsks(on) { this.asks = on; }, async read() { return [...all]; }, async open(id) { opened.push(id); },
        async create({ name, look }) { all.push({ ...all[0], id: 9, name, look, last: false }); return 9; },
        async update(id, change) { Object.assign(all.find(p => p.id === id), { name: change.name, look: change.look }); },
        async remove(id) { if (id === 1) throw Object.assign(new Error('open'), { reason: 'Close it first' }); all.splice(all.findIndex(p => p.id === id), 1); },
      };
      const el = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
      el.style.cssText = 'position: absolute; inset: 0; pointer-events: auto';
      vitre.root.append(el);
      const q = s => el.querySelector(s), key = (target, k) => target.dispatchEvent(new win.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      const type = (field, text) => { field.value = text; field.dispatchEvent(new win.Event('input')); };
      const on = () => q('[data-on] .vt-pane-name').textContent, edit = name => q('[aria-label="Edit ' + name + '"]').click(), closed = () => until(() => q('.vt-profile-veil').hidden, 3000);
      const result = {};
      try {
        const chooser = new ProfileChooser({ root: el, profiles, files: vitre.host.files, motion: vitre.motion });
        await chooser.show();
        result.first = on() + (doc.activeElement.ariaLabel === 'Bo');
        const went = ['ArrowRight', 'ArrowRight', 'ArrowLeft'].map(k => { key(doc.activeElement, k); return on(); });
        result.keys = went.join();
        key(doc.activeElement, 'ArrowLeft');
        result.awake = [...el.querySelectorAll('.vt-chooser-one')].filter(one => one.querySelector('.vt-pane-pose')?.style.backgroundPosition.startsWith('0%')).map(one => one.querySelector('.vt-pane-name').textContent).join();
        edit('Ada');
        type(q('#vt-profile-name'), '  Ada   Two ');
        q('[data-value="ember"]').click(); q('[data-value="frog"]').click();
        q('.vt-tool-primary').click();
        await closed();
        result.changed = [all[0].name, all[0].look.light, all[0].look.pet].join(' ');
        edit('Ada Two');
        q('.vt-profile-delete').click();
        key(doc.activeElement, 'Escape');
        result.stayed = !!q('#vt-profile-name') && names();
        q('.vt-profile-delete').click();
        q('.vt-profile-gone').click();
        result.refused = await until(() => q('.vt-profile-note').textContent, 2000);
        key(doc.activeElement, 'Escape'); key(doc.activeElement, 'Escape');
        await closed();
        edit('Cy'); q('.vt-profile-delete').click(); q('.vt-profile-gone').click();
        await closed();
        result.left = names();
        q('.vt-chooser-foot button').click();
        result.free = q('.vt-profile-light[aria-pressed="true"]').dataset.value + ' ' + q('.vt-profile-pet[aria-pressed="true"]').dataset.value + ' ' + q('.vt-profile-box .vt-tool-primary').disabled;
        type(q('#vt-profile-name'), 'New');
        key(q('#vt-profile-name'), 'Enter');
        result.opened = await until(() => opened.length && opened.join(), 4000);
      } finally { el.remove(); }
      return result;`,
      v => [v.first === 'Botrue' && v.keys === 'Cy,Ada,Cy' && v.awake === 'Bo' && v.changed === 'Ada Two ember frog' && v.stayed === 'Ada Two,Bo,Cy' && v.refused === 'Close it first' && v.left === 'Ada Two,Bo' && v.free === 'aurora cat true' && v.opened === '9', JSON.stringify(v)]);

    // With the picture and the sound that Firefox makes up for its own tests.
    await check('A tab that uses the camera shows it, and the notch can stop it', `
      const { island, model } = vitre, b = win.gBrowser, before = b.selectedTab, fake = ['media.navigator.streams.fake', 'media.navigator.permission.fake'];
      for (const pref of fake) Services.prefs.setBoolPref(pref, true);
      const tab = b.addTrustedTab('${site}call'), page = tab.linkedBrowser;
      const lights = () => [...island.notch.querySelectorAll('.vt-island-body:not(.vt-island-leaving) .vt-island-lights > span')].map(el => el.dataset.use).join();
      const inPage = script => page.messageManager.loadFrameScript('data:,' + encodeURIComponent(script), false);
      try {
        b.selectedTab = tab;
        await until(() => page.contentTitle === 'Call' && !tab.hasAttribute('busy') && !b._switcher, 8000);
        win.focus();                                  // Firefox asks in the window in front only, and a check before may have closed that
        page.focus();
        inPage("content.document.notifyUserGestureActivation(); content.document.getElementById('start').click();");
        const ask = await until(() => doc.querySelector('#notification-popup popupnotification')?.button, 8000);
        const quiet = lights();
        await until(() => { if (!tab.hasAttribute('sharing')) ask.click(); return tab.hasAttribute('sharing'); }, 8000);
        const on = await until(() => lights(), 4000), uses = model.active().sharing, title = island.notch.title;
        const row = [...vitre.sidebar.el.querySelectorAll('.vt-tab')].find(el => el.classList.contains('vt-active'));
        const sign = row.querySelector('.vt-tab-state').dataset.use, said = row.getAttribute('aria-label');
        inPage("for (const t of content.wrappedJSObject.stream.getTracks()) t.enabled = false;");
        const off = await until(() => model.active().sharing === 'paused' && !lights() && 'paused', 6000);
        inPage("for (const t of content.wrappedJSObject.stream.getTracks()) t.enabled = true;");
        await until(() => lights(), 6000);
        island.openCard('use', undefined, { tab: model.active().id });
        const card = island.cardEl.textContent;
        island.cardEl.querySelector('[data-tool="stop"]').click();
        const ended = await until(() => page.contentTitle === 'Ended' && !model.active().sharing && !lights() && 'ended', 6000);
        return { asked: !!ask, quiet, on, uses, title, sign, said, off, card, ended };
      } finally {
        for (const pref of fake) Services.prefs.clearUserPref(pref);
        island.closeCard();
        b.selectedTab = before;
        b.removeTab(tab, { animate: false });
      }`,
      v => [v.asked && !v.quiet && v.on === 'camera' && v.uses === 'camera microphone' && /Camera and microphone in use/.test(v.title) && v.sign === 'camera' && /in use/.test(v.said) && v.off === 'paused' && /Camera and microphone in use/.test(v.card) && v.ended === 'ended',
        `light "${v.on}" for ${v.uses}, "${v.title}", in the row ${v.sign}; all off: ${v.off}; after Stop: ${v.ended}`]);

    // The two that are windows, not pages, and follow a change while they are open (issue #219).
    await check('Page info and the bookmarks library follow the theme and the accent', `
      const { settings } = vitre, was = ['appearance.theme', 'appearance.accent'].map(k => [k, settings.get(k)]);
      const open = { info: 'Browser:page-info', library: 'Places:Organizer' }, find = type => Services.wm.getMostRecentWindow(type);
      const look = type => { const w = find(type); if (w?.document.readyState !== 'complete') return ''; const s = w.getComputedStyle(w.document.documentElement); return s.colorScheme + ' ' + s.accentColor; };
      const both = (scheme, accent) => until(() => Object.values(open).every(type => look(type) === scheme + ' ' + accent), 8000);
      try {
        settings.set('appearance.accent', '#ff2d55'); settings.set('appearance.theme', 'dark');
        win.BrowserCommands.pageInfo(null, 'securityTab');
        win.PlacesCommandHook.showPlacesOrganizer('AllBookmarks');
        const dark = await both('dark', 'rgb(255, 45, 85)');
        settings.set('appearance.theme', 'light'); settings.set('appearance.accent', '#30d158');
        const light = await both('light', 'rgb(48, 209, 88)');
        const info = find(open.info), style = selector => info.getComputedStyle(info.document.querySelector(selector));
        return { dark: !!dark, light: !!light, now: Object.values(open).map(look).join(', '), pictures: style('#viewGroup .radio-icon').display, chosen: style('#viewGroup > radio[selected]').backgroundColor !== style('#viewGroup > radio:not([selected])').backgroundColor };
      } finally {
        for (const type of Object.values(open)) find(type)?.close();
        for (const [k, value] of was) settings.set(k, value);
      }`,
    v => [v.dark && v.light && v.pictures === 'none' && v.chosen, `dark ${v.dark}, light ${v.light} (${v.now}), pictures over the tabs ${v.pictures}, the chosen one stands out ${v.chosen}`]);

    // Spaces (issue #164): a set of tabs each, the others hidden, and a swipe over the sidebar
    // or going to one of its tabs switches.
    await check('A press right after the settings or the search closes goes to the page', `
      const under = () => doc.elementFromPoint(win.innerWidth - 40, win.innerHeight - 40), covered = {};
      for (const [name, sheet] of [['settings', vitre.settingsPage], ['search', vitre.search]]) {
        sheet.open();
        await until(() => vitre.root.contains(under()));
        const open = vitre.root.contains(under()), closed = sheet.close();
        covered[name] = [open, vitre.root.contains(under())];
        await closed;
      }
      return covered;`,
    v => [Object.values(v).every(([open, after]) => open && !after), `covered while open, right after: ${JSON.stringify(v)}`]);

    await check('Each part of the window takes colours of its own, and says when text is hard to read', `
      const key = (part, role) => 'appearance.colours.' + part + '.' + role;
      const token = (el, name) => win.getComputedStyle(el).getPropertyValue(name).trim();
      const before = token(vitre.sidebar.el, '--vt-text');
      vitre.settingsPage.open('appearance');
      await until(() => doc.querySelector('.vt-st-more[data-panel="colours"]'));
      doc.querySelector('.vt-st-more[data-panel="colours"]').click();
      const panel = vitre.colourPanel.el, press = selector => panel.querySelector(selector).click();
      await until(() => vitre.colourPanel.isOpen);
      press('[role="group"][aria-label="Glass"] [data-colour="#1f2a44"]');
      const sidebar = { glass: token(vitre.sidebar.el, '--vt-glass-rgb'), text: token(vitre.sidebar.el, '--vt-text') };
      const others = token(vitre.island.notch, '--vt-glass-rgb') !== '31 42 68' && token(panel, '--vt-glass-rgb') !== '31 42 68';
      press('.vt-cp-part[data-part="windows"]');
      press('[role="group"][aria-label="Glass"] [data-colour="#f3eee3"]');
      press('[role="group"][aria-label="Text"] [data-colour="#f4e7cf"]');
      const windows = { glass: token(panel, '--vt-glass-rgb'), text: token(panel, '--vt-text'), bar: token(doc.getElementById('urlbar'), '--vt-glass-rgb') };
      const fix = [...panel.querySelectorAll('.vt-cp-foot button')].find(button => button.textContent === 'Fix');
      const warned = !fix.hidden && panel.querySelector('.vt-cp-note').textContent;
      fix.click();
      const fixed = fix.hidden && token(panel, '--vt-text');
      vitre.colourPanel.toggle(doc.querySelector('.vt-st-more[data-panel="colours"]'));
      vitre.settingsPage.close();
      for (const part of ['sidebar', 'windows']) for (const role of ['glass', 'text']) vitre.settings.reset(key(part, role));
      return { sidebar, others, windows, warned, fixed, back: token(vitre.sidebar.el, '--vt-text') === before && !vitre.root.hasAttribute('data-vt-own') };`,
    v => [v.sidebar.glass === '31 42 68' && v.sidebar.text === '#ffffff' && v.others
      && v.windows.glass === '243 238 227' && v.windows.bar === '243 238 227' && v.windows.text === '#f4e7cf'
      && /hard to read/.test(v.warned) && v.fixed === '#1d1d1f' && v.back, JSON.stringify(v)]);

    await check('Icons come from the chosen pack, from your own SVG and, for a site, from what you gave it', `
      const drawn = name => doc.querySelector('.vt-sidebar [data-icon="' + name + '"]').innerHTML;
      const files = vitre.host.files, { openSvg } = files, settings = vitre.settings;
      const outline = drawn('plus');
      try {
        vitre.settingsPage.open('appearance');
        await until(() => doc.querySelector('.vt-st-more[data-panel="icons"]'));
        const button = doc.querySelector('.vt-st-more[data-panel="icons"]');
        button.click();
        await until(() => vitre.iconPanel.isOpen);
        const press = selector => vitre.iconPanel.el.querySelector(selector).click();
        press('input[value="filled"]');
        await until(() => drawn('plus') !== outline);
        const filled = drawn('plus') !== outline;
        files.openSvg = async () => '<svg viewBox="0 0 24 24"><rect width="20" height="20"/></svg>';
        press('[data-name="plus"]');
        await until(() => /<rect/.test(drawn('plus')));
        const own = /<rect/.test(drawn('plus')), saved = Object.keys(vitre.icons.toFile().icons).join();
        press('[data-name="plus"]');
        press('input[value="outline"]');
        await until(() => drawn('plus') === outline);
        vitre.iconPanel.toggle(button);
        vitre.settingsPage.close();

        const tab = win.gBrowser.addTrustedTab('${site}');
        const row = () => [...vitre.sidebar.el.querySelectorAll('.vt-tab')].find(el => el.dataset.id === vitre.model.list().find(t => t.url.startsWith('${site}'))?.id);
        await until(() => row(), 5000);
        const img = row().querySelector('.vt-tab-icon'), before = img.src;
        row().dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 60, clientY: 90 }));
        [...doc.querySelectorAll('.vt-menu-item')].find(el => el.textContent.startsWith('Icon for this site')).click();
        await until(() => vitre.picturePicker.isOpen);
        vitre.picturePicker.el.querySelector('[data-value="🦊"]').click();
        const given = decodeURIComponent(img.src).includes('🦊') && !img.classList.contains('vt-glyph') && !vitre.picturePicker.isOpen;
        for (const [name] of vitre.icons.sites) vitre.icons.giveSite(name, null);
        const back = img.src === before;
        win.gBrowser.removeTab(tab);
        return { filled, own, saved, put: drawn('plus') === outline, given, back };
      } finally { files.openSvg = openSvg; settings.reset('appearance.iconPack'); }`,
    v => [v.filled && v.own && v.saved === 'plus' && v.put && v.given && v.back, JSON.stringify(v)]);

    await check('Spaces keep their tabs apart, and a swipe in the sidebar switches', `
      const b = win.gBrowser, spaces = vitre.host.spaces, before = b.selectedTab;
      const names = () => vitre.model.list().map(t => t.title).filter(t => /^In /.test(t)).join(', ');
      const add = n => b.addTrustedTab('data:text/html,<title>In ' + n + '</title>');
      const first = spaces.current;
      const a = add('one');
      await until(() => names() === 'In one', 4000);
      const second = spaces.add('Second');
      const c = add('two');
      await until(() => names() === 'In two', 4000);
      const there = names(), start = b.selectedTab.label;
      // A quick swipe that fades out, first over the page and then over the sidebar.
      const swipe = el => { for (const d of [-8, -20, -30, -30, -20, -10, -5, -2]) el.dispatchEvent(new win.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: d })); };
      swipe(b.selectedBrowser);
      const page = spaces.current === second;
      swipe(vitre.sidebar.listEl);
      const back = spaces.current === first && names() === 'In one' && b.selectedTab === before;
      b.selectedTab = c;
      const followed = spaces.current === second;
      const away = add('three');
      await until(() => names() === 'In two, In three', 4000);
      b.discardBrowser(away, true);
      const unloaded = away.hasAttribute('pending');
      const tabs = b.tabs.length;
      spaces.remove(second);
      const joined = names(), left = spaces.list.length, gone = tabs - b.tabs.length;
      b.selectedTab = before;
      for (const tab of [...b.tabs]) if (tab === a || tab === c || tab === away || (tab !== before && tab.label === start && tab.isEmpty)) b.removeTab(tab);
      return { there, page, back, followed, unloaded, joined, left, gone };`,
      v => [v.there === 'In two' && v.page && v.back && v.followed && v.unloaded && v.joined === 'In one, In two, In three' && v.left === 1 && v.gone === 1, JSON.stringify(v)]);

    const launcherOpen = await check('Launcher opens', `
      await vitre.launcher.open();
      await until(() => vitre.launcher.ready, 3000);
      await sleep(500);
      const el = vitre.launcher.element;
      return { open: vitre.launcher.isOpen, ready: vitre.launcher.ready, shown: !!el && !el.hidden, items: vitre.launcher.items.length };`,
    v => [v.open && v.ready && v.shown, `isOpen ${v.open}, ready ${v.ready}, visible ${v.shown}, ${v.items} items`]);
    await shot('launcher-open');
    if (launcherOpen) {
      await always('Launcher closes', `
        await vitre.launcher.close();
        const el = vitre.launcher.element;
        return { open: vitre.launcher.isOpen, hidden: !el || el.hidden };`,
      v => [!v.open && v.hidden, `isOpen ${v.open}, hidden ${v.hidden}`]);
    }

    await check('Settings open on a tile for each page, drawn as it is set, and lead there and back', `
      const { settings, settingsPage } = vitre, tile = id => doc.querySelector('[data-tile="' + id + '"]');
      const shown = el => !!el && el.getBoundingClientRect().width > 0;
      const picture = id => tile(id).firstElementChild.innerHTML;
      try {
        settingsPage.open();
        await until(() => shown(tile('tabs')));
        const tiles = [...doc.querySelectorAll('[data-tile]')].filter(shown).length, list = shown(doc.querySelector('.vt-st-navitem'));
        const before = picture('tabs');
        settings.set('launcher.layout', 'cards');
        await until(() => picture('tabs') !== before);
        const live = picture('tabs') !== before;
        tile('tabs').click();
        const page = settingsPage.page, row = shown(doc.querySelector('.vt-st-row[data-key="launcher.layout"]'));
        const away = !shown(tile('tabs')) && shown(doc.querySelector('.vt-st-navitem'));
        doc.querySelector('.vt-st-brand').click();
        const back = shown(tile('tabs')) && doc.activeElement === tile('tabs');
        settingsPage.search.value = 'pet';
        settingsPage.search.dispatchEvent(new win.Event('input'));
        const found = shown(doc.querySelector('.vt-st-pets[data-key="notch.pet"]')) && !shown(tile('tabs'));
        return { tiles, list, live, page, row, away, back, found };
      } finally { settings.reset('launcher.layout'); await settingsPage.close(); }`,
    v => [v.tiles === 8 && !v.list && v.live && v.page === 'tabs' && v.row && v.away && v.back && v.found, JSON.stringify(v)]);

    const settingsOpen = await check('Settings page opens', `
      vitre.settingsPage.open();
      await sleep(500);
      const el = vitre.settingsPage.element;
      return { open: vitre.settingsPage.isOpen, shown: !!el && !el.hidden && el.isConnected };`,
    v => [v.open && v.shown, `isOpen ${v.open}, visible ${v.shown}`]);
    await shot('settings-open');
    if (settingsOpen) {
      await always('Settings page closes', `
        await vitre.settingsPage.close();
        const el = vitre.settingsPage.element;
        return { open: vitre.settingsPage.isOpen, hidden: !el || el.hidden };`,
      v => [!v.open && v.hidden, `isOpen ${v.open}, hidden ${v.hidden}`]);
    }

    // Awkward places (issue #201): a small window, a site's popup, a page made by another page, and
    // windows that open over each other.
    await check('A small window holds the settings, the switcher and the open notch', `
      const size = [win.outerWidth, win.outerHeight];
      const added = [1, 2, 3, 4, 5, 6, 7, 8].map(n => win.gBrowser.addTrustedTab('data:text/html,<title>Small ' + n + '</title>', { inBackground: true }));
      const box = el => el.getBoundingClientRect();
      const inside = el => { const r = box(el); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= win.innerWidth + 1 && r.bottom <= win.innerHeight + 1; };
      try {
        win.resizeTo(500, 420);
        await until(() => win.innerWidth <= 510, 3000);
        const width = win.innerWidth;
        vitre.settingsPage.open('notch');
        await sleep(400);
        const rows = [...vitre.settingsPage.element.querySelectorAll('.vt-st-row')].filter(r => box(r).height > 0);
        const under = rows.filter(row => {
          const text = row.querySelector('.vt-st-text'), control = row.querySelector('.vt-st-control');
          if (!text || !control) return false;
          const a = box(text), b = box(control);
          return a.width < 100 || (a.right > b.left + 1 && b.right > a.left + 1 && a.bottom > b.top + 1 && b.bottom > a.top + 1);
        }).length;
        await vitre.settingsPage.close();
        vitre.switcher.press(false);
        await sleep(500);
        const cards = [...doc.querySelectorAll('.vt-switcher .vt-sw-card')];
        const switcher = cards.length >= 3 && cards.every(inside);
        vitre.switcher.cancel();
        for (const t of vitre.model.list().slice(0, 5)) vitre.host.tabs.setNotch(t.id, true);
        await quietNotch();
        vitre.island.reach(true);
        await sleep(700);
        const column = vitre.dock.notch.getBoundingClientRect().height > 150 && inside(vitre.dock.notch);
        vitre.island.reach(false);
        return { width, rows: rows.length, under, cards: cards.length, switcher, column };
      } finally {
        for (const t of vitre.model.all()) if (t.notch) vitre.host.tabs.setNotch(t.id, false);
        for (const t of added) win.gBrowser.removeTab(t, { animate: false });
        win.resizeTo(...size);
        await sleep(300);
      }`,
    v => [v.width <= 510 && v.rows > 4 && !v.under && v.switcher && v.column,
      `${v.width} px wide: ${v.under} of ${v.rows} settings under their control, ${v.cards} cards ${v.switcher ? 'inside' : 'outside'}, notch ${v.column ? 'inside' : 'outside'}`]);

    // The address bar is in Firefox's top layer (issue #213). What is at a point tells what is in front.
    // With the bar out of sight nothing else says how far a page is zoomed (issue #216).
    await check('A page that is zoomed says how far, at the notch and in the sidebar', `
      const before = win.gBrowser.selectedTab, tab = win.gBrowser.addTrustedTab('${site}zoom');
      const { island, sidebar, dock } = vitre, notch = dock.notch, text = el => el?.querySelector('.vt-island-part')?.textContent;
      const says = percent => until(() => island.state === 'zoom' && text(notch) === percent, 4000);
      try {
        win.gBrowser.selectedTab = tab;
        await until(() => tab.linkedBrowser.currentURI.spec.endsWith('/zoom') && !tab.hasAttribute('busy'), 8000);
        await sleep(300);
        const quiet = island.state !== 'zoom' && sidebar.zoomBtn.hidden;
        await win.FullZoom.enlarge();
        const first = await says('110%');
        await win.FullZoom.enlarge();
        const second = await says('120%');
        notch.dispatchEvent(new win.PointerEvent('pointerenter', { clientY: 200 }));
        await sleep(200);
        notch.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: 1 }));
        const back = await says('100%') && win.ZoomManager.zoom === 1;
        notch.dispatchEvent(new win.PointerEvent('pointerleave'));
        await until(() => island.state !== 'zoom', 5000);
        const goes = island.state !== 'zoom';
        await win.FullZoom.enlarge();
        dock.peek({ focus: true });
        const shown = await until(() => !sidebar.zoomBtn.hidden && sidebar.zoomBtn.textContent === '110%' && sidebar.zoomBtn.getClientRects().length > 0, 4000);
        sidebar.zoomBtn.click();
        const cleared = await until(() => sidebar.zoomBtn.hidden && win.ZoomManager.zoom === 1, 4000);
        return { quiet, first, second, back, goes, shown, cleared };
      } finally {
        dock.hide();
        win.FullZoom.reset();
        win.gBrowser.selectedTab = before;
        win.gBrowser.removeTab(tab, { animate: false });
      }`,
    v => [Object.values(v).every(Boolean), Object.entries(v).map(([k, on]) => `${k} ${on}`).join(', ')]);

    // Asked for the way Firefox does it, of an extension made on the spot (issue #279).
    await check('A permission that an update of an extension asks for is said, and can be given', `
      const { AddonManager, AMBrowserExtensionsImport: imports } = win.ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const { host, sidebar, dock, notice, root } = vitre, UI = win.ExtensionsUI, id = 'asks@vitre.test', dir = await win.IOUtils.createUniqueDirectory(win.PathUtils.tempDir, 'vitre-asks');
      const file = win.Cc['@mozilla.org/file/local;1'].createInstance(win.Ci.nsIFile); file.initWithPath(dir);
      const before = win.gBrowser.selectedTab, tab = win.gBrowser.addTrustedTab('${site}asks'), waits = () => root.hasAttribute('data-vt-extension-asks');
      const real = Object.getOwnPropertyDescriptor(imports, 'canCompleteOrCancelInstalls'), realIds = Object.getOwnPropertyDescriptor(imports, 'importedAddonIDs'), add = imports.completeInstalls;
      let addon = null;
      try {
        await win.IOUtils.writeJSON(win.PathUtils.join(dir, 'manifest.json'), { manifest_version: 2, name: 'Asks', version: '1.0', browser_specific_settings: { gecko: { id } } });
        win.gBrowser.selectedTab = tab;
        addon = await AddonManager.installTemporaryAddon(file);
        const result = { quiet: !waits() && !host.extensionAsks.list.length };
        const answer = new Promise((resolve, reject) => {
          const wrappedJSObject = { addon, permissions: { permissions: ['tabs'], origins: [], data_collection: [] }, install: { addon, existingAddon: addon }, resolve: () => resolve('given'), reject: () => resolve('refused') };
          Services.obs.notifyObservers({ wrappedJSObject }, 'webextension-update-permission-prompt');
        });
        result.said = await until(() => waits() && notice.isOpen && notice.text.textContent === 'Asks wants a new permission', 4000);
        dock.peek({ focus: true });
        await until(() => dock.state === 'peek', 2000);
        sidebar.el.querySelector('.vt-sb-extensions').click();
        const entry = await until(() => sidebar.menu?.isOpen && [...sidebar.menu.element.querySelectorAll('.vt-menu-item')].find(el => el.textContent === 'Asks wants a new permission'), 2000);
        result.listed = !!entry;
        entry?.click();
        const prompt = await until(() => doc.querySelector('#notification-popup [id="addon-webext-permissions-notification"]')?.button, 8000);
        result.asked = !!prompt;
        await sleep(600);   // the button waits a moment, so that no click meant for the page gives it
        prompt?.click();
        result.given = await Promise.race([answer, sleep(4000)]) === 'given';
        result.over = await until(() => !waits() && !notice.isOpen && !host.extensionAsks.list.length, 4000);
        // Those brought from another browser: said, and added with one press.
        let added = false;
        Object.defineProperty(imports, 'canCompleteOrCancelInstalls', { configurable: true, get: () => !added });
        Object.defineProperty(imports, 'importedAddonIDs', { configurable: true, get: () => (added ? [] : ['one@vitre.test', 'two@vitre.test']) });
        imports.completeInstalls = () => { added = true; Services.obs.notifyObservers(null, 'webextension-imported-addons-complete'); };
        Services.obs.notifyObservers(null, 'webextension-imported-addons-pending');
        result.brought = await until(() => notice.isOpen && notice.text.textContent === '2 extensions are ready to be added', 4000);
        notice.action.click();
        result.added = added && await until(() => !waits() && !notice.isOpen, 4000);
        return result;
      } finally {
        if (real) Object.defineProperty(imports, 'canCompleteOrCancelInstalls', real);
        if (realIds) Object.defineProperty(imports, 'importedAddonIDs', realIds);
        imports.completeInstalls = add;
        dock.hide();
        await addon?.uninstall();
        win.gBrowser.selectedTab = before;
        for (const t of [...win.gBrowser.tabs]) if (t === tab || t.linkedBrowser.currentURI.spec === 'about:addons') win.gBrowser.removeTab(t, { animate: false });
        await win.IOUtils.remove(dir, { recursive: true });
      }`,
    v => [Object.values(v).every(Boolean), Object.entries(v).map(([k, on]) => `${k} ${on}`).join(', ')]);

    // An extension that has only a panel beside the page, made on the spot (issue #217).
    await check('A panel of an extension opens from the notch, on the side the sidebar is not on', `
      const { AddonManager } = win.ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const { host, dock, settings } = vitre, id = 'panel@vitre.test', dir = await win.IOUtils.createUniqueDirectory(win.PathUtils.tempDir, 'vitre-panel');
      const file = win.Cc['@mozilla.org/file/local;1'].createInstance(win.Ci.nsIFile); file.initWithPath(dir);
      const box = el => el.getBoundingClientRect(), panel = doc.getElementById('sidebar-box'), page = win.gBrowser.tabbox, side = settings.get('sidebar.side');
      const before = win.gBrowser.selectedTab, tab = win.gBrowser.addTrustedTab('${site}panel');
      let addon = null;
      try {
        await win.IOUtils.writeJSON(win.PathUtils.join(dir, 'manifest.json'), { manifest_version: 2, name: 'Panel', version: '1.0', browser_specific_settings: { gecko: { id } }, sidebar_action: { default_panel: 'p.html', open_at_install: false } });
        await win.IOUtils.writeUTF8(win.PathUtils.join(dir, 'p.html'), '<!doctype html><title>Panel</title>Panel');
        win.gBrowser.selectedTab = tab;
        addon = await AddonManager.installTemporaryAddon(file);
        const listed = await until(() => host.extensions.list().find(x => x.id === id)?.hasPanel, 8000);
        host.extensions.run(id, dock.notch);
        const free = () => box(panel).width > 100 && (settings.get('sidebar.side') === 'left' ? box(panel).left >= box(page).right : box(panel).right <= box(page).left);
        const result = { listed, right: await until(free, 8000) };
        settings.set('sidebar.autoHide', false);
        result.docked = await until(() => dock.state === 'docked' && free() && box(vitre.sidebar.el).right < box(page).left, 4000);
        settings.set('sidebar.side', 'right');
        result.left = await until(() => free() && box(panel).left < 20, 4000);
        settings.set('sidebar.autoHide', true);
        doc.documentElement.toggleAttribute('inDOMFullscreen', true);
        result.gone = await until(() => box(page).left === 0 && box(page).right === win.innerWidth, 4000);
        doc.documentElement.removeAttribute('inDOMFullscreen');
        host.extensions.togglePanel(id);
        result.closed = await until(() => box(panel).width === 0 && !doc.documentElement.hasAttribute('data-vt-side-panel'), 4000);
        return result;
      } finally {
        doc.documentElement.removeAttribute('inDOMFullscreen');
        settings.set('sidebar.autoHide', true);
        settings.set('sidebar.side', side);
        await addon?.uninstall();
        win.gBrowser.selectedTab = before;
        win.gBrowser.removeTab(tab, { animate: false });
        await win.IOUtils.remove(dir, { recursive: true });
      }`,
    v => [Object.values(v).every(Boolean), Object.entries(v).map(([k, on]) => `${k} ${on}`).join(', ')]);

    await check('The sidebar and a menu are in front of the address bar at home', `
      const size = [win.outerWidth, win.outerHeight], bar = doc.getElementById('urlbar'), side = vitre.settings.get('sidebar.side');
      const before = win.gBrowser.selectedTab, tab = win.gBrowser.addTrustedTab('about:newtab');
      const box = el => el.getBoundingClientRect();
      const inFront = el => {
        const a = box(el), b = box(bar), x = Math.max(a.left, b.left), right = Math.min(a.right, b.right), y = Math.max(a.top, b.top), below = Math.min(a.bottom, b.bottom);
        return right - x > 4 && below - y > 4 ? !!doc.elementFromPoint((x + right) / 2, (y + below) / 2)?.closest('#' + (el.id ||= 'vt-smoke-front')) : null;
      };
      try {
        win.gBrowser.selectedTab = tab;
        win.resizeTo(900, 640);
        await until(() => win.innerWidth <= 910 && doc.documentElement.hasAttribute('data-vt-home'), 5000);
        vitre.dock.peek({ focus: true });   // and there the focus stays: the sidebar goes when it leaves
        const sidebar = await until(() => inFront(vitre.sidebar.el), 4000);
        const at = [win.innerWidth, vitre.dock.state, doc.activeElement?.className || doc.activeElement?.id, doc.hasFocus()].join(' ') + ' ' + [vitre.sidebar.el, bar].map(el => { const b = box(el); return [b.left, b.right].map(Math.round).join('-'); }).join(' ');
        vitre.sidebar.menuBtn.click();
        const menu = await until(() => inFront(vitre.sidebar.menu.element), 4000);
        vitre.sidebar.menu.close();
        const clear = [];
        for (const where of ['left', 'right']) {
          vitre.settings.set('sidebar.side', where);
          vitre.settings.set('sidebar.autoHide', false);
          await until(() => vitre.dock.state === 'docked' && inFront(vitre.sidebar.el) === null, 4000);
          const b = box(bar);
          clear.push(inFront(vitre.sidebar.el) === null && b.left >= 0 && b.right <= win.innerWidth && b.width > 300);
        }
        vitre.settings.set('sidebar.autoHide', true);
        await until(() => !bar.style.getPropertyValue('--vt-bar-cut'), 4000);
        return { sidebar, at, menu, clear, whole: !bar.style.getPropertyValue('--vt-bar-cut') };
      } finally {
        vitre.settings.set('sidebar.autoHide', true);
        vitre.settings.set('sidebar.side', side);
        win.gBrowser.selectedTab = before;
        win.gBrowser.removeTab(tab, { animate: false });
        win.resizeTo(...size);
        await sleep(300);
      }`,
    v => [v.sidebar && v.menu && v.clear.every(Boolean) && v.whole,
      `sidebar ${v.sidebar} (${v.at}), menu ${v.menu}, bar beside a sidebar that stays: left ${v.clear[0]}, right ${v.clear[1]}, whole again ${v.whole}`]);

    // Firefox writes these as defaults once it knows the country (issue #214).
    await check('No adverts and no trends in the address bar, and the About box is ours', `
      const load = file => { for (const from of ['moz-src:///browser/components/urlbar/', 'resource:///modules/']) try { return ChromeUtils.importESModule(from + file); } catch {} throw new Error('no ' + file); };
      const { UrlbarPrefs } = load('UrlbarPrefs.sys.mjs'), defaults = Services.prefs.getDefaultBranch('browser.urlbar.');
      const adverts = ['quicksuggest.enabled', 'suggest.quicksuggest.all', 'suggest.quicksuggest.sponsored'];
      for (const name of adverts) defaults.setBoolPref(name, true);
      const on = [...adverts, 'trending.featureGate', 'groupLabels.enabled'].filter(name => UrlbarPrefs.get(name));
      const { AboutNewTab } = ChromeUtils.importESModule('resource:///modules/AboutNewTab.sys.mjs');
      const given = (AboutNewTab.getTopSites() ?? []).filter(site => site?.isDefault || site?.sponsored_position).map(site => site.url);
      win.openAboutDialog();
      const about = await until(() => vitre.settingsPage.isOpen && vitre.settingsPage.element.querySelector('.vt-st-version, [data-page="about"]'), 4000);
      await vitre.settingsPage.close();
      // Only an open menu has a look to ask for.
      const help = doc.getElementById('menu_HelpPopup'), seen = el => win.getComputedStyle(el).display !== 'none';
      doc.getElementById('helpMenu').openMenu(true);
      await until(() => help.state === 'open' && seen(doc.getElementById('aboutName')), 4000);
      const entries = help.state === 'open' ? ['menu_openHelp', 'help_reportBrokenSite', 'feedbackPage', 'helpSwitchDevice'].filter(id => doc.getElementById(id) && seen(doc.getElementById(id))) : ['menu shut'];
      help.hidePopup();
      return { on, given, about: !!about, entries };`,
    v => [!v.on.length && !v.given.length && v.about && !v.entries.length,
      `on: ${v.on.join(', ') || 'none'}, sites given: ${v.given.length}, about ${v.about}, menu entries left: ${v.entries.join(', ') || 'none'}`]);

    await check('A popup shows its address and leaves the rest of Vitre out', `
      const opened = win.openDialog('chrome://browser/content/browser.xhtml', '_blank', 'chrome,dialog=no,resizable,location,width=480,height=420', '${site}');
      try {
        await until(() => opened.vitre?.model && opened.gBrowser?.currentURI.spec === '${site}', 10000);
        await sleep(400);
        const d = opened.document, seen = el => !!el && opened.getComputedStyle(el).display !== 'none' && opened.getComputedStyle(el).visibility !== 'hidden';
        const bar = d.getElementById('urlbar').getBoundingClientRect();
        return { single: opened.vitre.host.window.single, bar: bar.height > 0 && bar.top >= 0 && opened.getComputedStyle(d.getElementById('urlbar')).opacity === '1',
          page: Math.round(opened.gBrowser.selectedBrowser.getBoundingClientRect().top), notch: seen(d.querySelector('.vt-notch')), aside: opened.vitre.dock.aside };
      } finally { opened.close(); win.focus(); }`,
    v => [v.single && v.bar && v.page > 20 && !v.notch && v.aside, `one page ${v.single}, address ${v.bar}, page from ${v.page} px, notch ${v.notch}, sidebar aside ${v.aside}`]);

    // Until a page has drawn something there was Firefox's grey, in private windows a purple, and for a
    // frame of every link's new tab the home page.
    await check('Home stays until the page it was left for has come, and a new tab of a link never shows it', `
      const g = win.gBrowser, root = doc.documentElement, before = g.selectedTab, seen = [], bar = doc.getElementById('urlbar-input');
      const watch = new win.MutationObserver(() => seen.push(root.dataset.vtHome ?? 'page'));
      const shown = ['temporary', 'permanent'].map(mode => {
        const was = root.getAttribute('privatebrowsingmode');
        root.setAttribute('privatebrowsingmode', mode);
        const { backgroundImage } = win.getComputedStyle(before.linkedBrowser.closest('.browserContainer'));
        if (was === null) root.removeAttribute('privatebrowsingmode'); else root.setAttribute('privatebrowsingmode', was);
        return backgroundImage;
      });
      const made = [], result = { shown };
      try {
        win.BrowserCommands.openTab(); made.push(g.selectedTab);
        await until(() => vitre.model.home() && root.dataset.vtHome === '');
        watch.observe(root, { attributeFilter: ['data-vt-home'] });
        g.selectedBrowser.fixupAndLoadURIString('${site}late', { triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal() });
        await until(() => root.dataset.vtHome === 'leaving');
        g.selectedBrowser.focus();
        result.hasKeys = doc.activeElement === g.selectedBrowser;
        result.inTheMiddle = root.dataset.vtAddressbarAt === 'home' && root.dataset.vtUrlbar !== 'away';
        result.clear = win.getComputedStyle(g.selectedBrowser.closest('.browserStack')).opacity;
        await until(() => g.selectedTab.label === 'Late');
        result.left = [...new Set(seen)];
        seen.length = 0;
        made.push(g.addTrustedTab('${site}late', { ownerTab: before })); g.selectedTab = made[1];
        await until(() => g.selectedTab.label === 'Late');
        win.openTrustedLinkIn('${site}late', 'tab'); made.push(g.selectedTab);
        await until(() => g.selectedTab.label === 'Late');
        g.selectedBrowser.messageManager.loadFrameScript('data:,' + encodeURIComponent("content.document.notifyUserGestureActivation(); content.document.body.innerHTML = '<a target=_blank href=/late>Late</a>'; content.document.querySelector('a').click();"), false);
        await until(() => g.selectedTab !== made[2] && g.selectedTab.label === 'Late'); made.push(g.selectedTab);
        result.links = seen;
        return result;
      } finally {
        watch.disconnect();
        g.selectedTab = before;
        for (const tab of made) if (tab.isConnected) g.removeTab(tab, { animate: false });
      }`,
    v => [v.shown.every(image => image === 'none') && v.hasKeys && v.inTheMiddle && v.clear === '0' && v.left.filter(Boolean).join() === 'leaving,page' && !v.links.length, JSON.stringify(v)]);

    await check('A blank tab a site writes into is a page, and an empty one is home', `
      const gb = win.gBrowser, before = gb.selectedTab;
      const home = () => doc.documentElement.hasAttribute('data-vt-home');
      const count = gb.tabs.length;
      Services.prefs.setBoolPref('dom.disable_open_during_load', false);
      gb.selectedTab = gb.addTrustedTab('${site}receipt');
      try {
        await until(() => gb.tabs.length === count + 2 && gb.selectedTab.label === 'Receipt' && vitre.model.active()?.title === 'Receipt', 8000);
        const active = vitre.model.active(), written = { url: active.url, mark: active.written, home: home() };
        const empty = gb.addTrustedTab('about:blank');
        gb.selectedTab = empty;
        await until(home, 4000);
        const plain = { mark: !!vitre.model.active()?.written, home: home() };
        return { written, plain };
      } finally {
        Services.prefs.clearUserPref('dom.disable_open_during_load');
        gb.selectedTab = before;
        while (gb.tabs.length > count) gb.removeTab(gb.tabs[gb.tabs.length - 1], { animate: false });
      }`,
    v => [v.written.url === 'about:blank' && v.written.mark && !v.written.home && !v.plain.mark && v.plain.home, `written ${JSON.stringify(v.written)}, empty ${JSON.stringify(v.plain)}`]);

    await check('Keys go to the page when windows opened over each other are closed', `
      const gb = win.gBrowser, before = gb.selectedTab;
      const tab = gb.addTrustedTab('data:text/html,<title>Keys</title>');
      try {
        gb.selectedTab = tab;
        await sleep(300);
        gb.selectedBrowser.focus();
        vitre.launcher.open();
        await sleep(300);
        const field = doc.activeElement?.className ?? '';
        vitre.split.open(vitre.model.active().id);
        await sleep(200);
        const asked = !!doc.querySelector('.vt-split:not([hidden])');
        await vitre.launcher.close();
        doc.querySelector('.vt-split .vt-marks-search').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await sleep(300);
        return { field, asked, focus: doc.activeElement === gb.selectedBrowser, on: doc.activeElement?.localName };
      } finally { gb.selectedTab = before; gb.removeTab(tab, { animate: false }); }`,
    v => [v.field.includes('vt-ln') && v.asked && v.focus, `launcher field ${v.field}, picker ${v.asked}, then on ${v.on}`]);

    // Alt begins most shortcuts, so it leaves the menu bar where it is. F10 is there for it.
    const menuBar = `await sleep(400); const m = doc.getElementById('toolbar-menubar'), r = m.getBoundingClientRect();
      const item = doc.getElementById('file-menu').getBoundingClientRect();
      return { shown: r.height > 0, height: Math.round(r.height), centred: Math.abs((r.top + r.bottom) - (item.top + item.bottom)) <= 3, wide: r.width > win.innerWidth / 2 };`;
    if (ours('Alt leaves Firefox\'s menu bar away')) for (const list of [['\uE00A'], ['\uE00A', 'f']]) await keys([...list.map(value => ({ type: 'keyDown', value })), ...list.toReversed().map(value => ({ type: 'keyUp', value }))]);
    await check('Alt leaves Firefox\'s menu bar away', menuBar, v => [!v.shown, `height ${v.height}`]);
    if (ours('F10 brings in Firefox\'s menu bar')) await keys([{ type: 'keyDown', value: '\uE03A' }, { type: 'keyUp', value: '\uE03A' }]);
    await check('F10 brings in Firefox\'s menu bar', menuBar, v => [v.shown && v.centred && !v.wide, `height ${v.height}, menus in its middle ${v.centred}, as wide as they are ${!v.wide}`]);
    if (ours('F10 brings in Firefox\'s menu bar')) await keys([{ type: 'keyDown', value: '\uE00C' }, { type: 'keyUp', value: '\uE00C' }]);
    // A build that is not Mozilla's closes and opens itself with these, for those who work on it (issue #441).
    const stays = 'Ctrl+Alt+R does not start the browser again';
    if (opts.built && ours(stays)) await keys([{ type: 'keyDown', value: '\uE009' }, { type: 'keyDown', value: '\uE00A' }, { type: 'keyDown', value: 'r' }, { type: 'keyUp', value: 'r' }, { type: 'keyUp', value: '\uE00A' }, { type: 'keyUp', value: '\uE009' }]);
    if (opts.built) await check(stays, `
      await sleep(1000);
      const gone = ['key_quickRestart', 'menu_FileRestartItem', 'cmd_quickRestart'].filter(id => doc.getElementById(id));
      return { gone, quits: Services.startup.shuttingDown };`,
    v => [!v.gone.length && !v.quits, v.gone.length ? `still there: ${v.gone.join(', ')}` : 'neither its key nor its entry in the File menu is there']);

    const pastNotch = 'Tab goes on from the notch, which is no stop under the open sidebar';
    if (ours(pastNotch)) {
      await client.run(`${PRELUDE} vitre.settings.set('sidebar.autoHide', true); await sleep(700); vitre.dock.notch.focus();`);
      await keys([{ type: 'keyDown', value: '\uE004' }, { type: 'keyUp', value: '\uE004' }]);
    }
    await check(pastNotch, `
      await sleep(200);
      const { notch } = vitre.dock, stuck = notch.matches(':focus'), on = doc.activeElement?.id || doc.activeElement?.localName;
      vitre.settings.set('sidebar.autoHide', false);
      await sleep(100);
      const under = notch.inert;
      vitre.settings.reset('sidebar.autoHide');
      win.gBrowser.selectedBrowser.focus();
      await sleep(700);
      return { stuck, on, under, back: !notch.inert };`,
    v => [!v.stuck && v.under && v.back, `then on ${v.on}, inert under the sidebar ${v.under}, back after it ${v.back}`]);

    // The release check itself is off in test profiles, so the notice is shown directly.
    const noticeShown = await check('Release notice shows', `
      vitre.notice.show('release', { text: 'Vitre 999.0.0 is out', action: 'See release', run() {}, later: () => vitre.updates.dismiss('999.0.0') });
      await sleep(100);
      const el = vitre.notice.el;
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.right - 12, r.top + r.height / 2);
      return { shown: vitre.notice.isOpen && r.width > 0, text: el.textContent, hit: !!hit && el.contains(hit),
        inside: r.right <= innerWidth && r.bottom <= innerHeight };`,
    v => [v.shown && v.hit && v.inside && v.text.includes('999.0.0'), `visible ${v.shown}, clickable ${v.hit}, in window ${v.inside}, "${v.text}"`]);
    await shot('release-notice');
    if (noticeShown) {
      await always('Release notice Later hides it for that release', `
        vitre.notice.close.click();
        const dismissed = vitre.host.prefs.get('state.updateDismissed');
        vitre.host.prefs.set('state.updateDismissed', undefined);
        return { hidden: !vitre.notice.isOpen, dismissed };`,
      v => [v.hidden && v.dismissed === '999.0.0', `hidden ${v.hidden}, remembered ${v.dismissed}`]);
    }
    await check('An update is in the notice and on the page About, from the offer to the restart', `
      const { UpdateRun } = await ChromeUtils.importESModule('chrome://${opts.built ? 'browser/content/vitre' : 'vitre/content'}/core/update-run.mjs', { global: 'current' });
      const { sayUpdate } = await ChromeUtils.importESModule('chrome://${opts.built ? 'browser/content/vitre' : 'vitre/content'}/ui/update-notice.mjs', { global: 'current' });
      const { updateRow } = await ChromeUtils.importESModule('chrome://${opts.built ? 'browser/content/vitre' : 'vitre/content'}/ui/update-row.mjs', { global: 'current' });
      let part, arrived;
      const updates = new UpdateRun({ update: { get: (file, { onPart }) => { part = onPart; return new Promise(resolve => { arrived = resolve; }); }, run: async () => false } });
      const row = updateRow({ updates, checker: vitre.updates, version: '1.0.0', showPage() {} }), stop = sayUpdate({ updates, notice: vitre.notice, showPage() {}, dismiss() {} });
      const said = () => [vitre.notice.text.textContent, vitre.notice.action.textContent, row.el.querySelector('button').textContent, vitre.notice.bar.hidden ? '' : vitre.notice.bar.getAttribute('aria-valuenow')].join(', ');
      const all = [];
      updates.offer({ version: '999.0.0', url: '', installer: {} }); all.push(said());
      vitre.notice.action.click(); part(0.42); all.push(said());
      arrived('file'); await sleep(50); all.push(said());
      stop(); row.dispose(); vitre.notice.hide('release');
      return { all, about: vitre.settingsPage.body.querySelector('[data-page=about] .vt-st-label').textContent };`,
    v => [v.all.join(' | ') === 'Vitre 999.0.0 is out, Update, Update,  | Downloading Vitre 999.0.0, Stop, Stop, 42 | Vitre 999.0.0 is ready, Restart now, Restart now, ' && v.about.startsWith('Vitre 1'), `${v.all.join(' | ')}; About begins with "${v.about}"`]);
    await shot('end');
  }

  // Errors only. console.error() calls from chrome code are kept by the console API
  // storage rather than the console service, so both are read.
  let errors = [];
  await always('No errors from chrome://vitre/ in the browser console', `
    const out = [];
    for (const m of Services.console.getMessageArray() ?? []) {
      if (m instanceof Ci.nsIScriptError) {
        if (m.flags & (Ci.nsIScriptError.warningFlag | Ci.nsIScriptError.infoFlag)) continue;
        let stack = '';
        try { stack = m.stack ? String(m.stack) : ''; } catch {}
        out.push({ kind: 'script', error: true, source: m.sourceName, line: m.lineNumber, message: m.errorMessage, stack });
      } else if (m.logLevel === Ci.nsIConsoleMessage.error) {
        out.push({ kind: 'message', error: true, source: '', message: m.message, stack: '' });
      }
    }
    try {
      const storage = Cc['@mozilla.org/consoleAPI-storage;1'].getService(Ci.nsIConsoleAPIStorage);
      for (const e of storage.getEvents()) {
        if (e.level !== 'error') continue;
        const text = (e.arguments ?? []).map(a => { try { return a && a.message ? a.message + (a.stack ? ' ' + a.stack : '') : String(a); } catch { return '?'; } }).join(' ');
        out.push({ kind: 'console', error: true, source: e.filename, line: e.lineNumber, message: text, stack: (e.stacktrace ?? []).map(f => f.filename + ':' + f.lineNumber).join(' ') });
      }
    } catch {}
    return out;`,
  list => {
    errors = list;
    const ours = vitreErrors(list);
    for (const e of ours) console.log(`      ${e.source}:${e.line ?? ''} ${e.message}`);
    return [ours.length === 0, `${ours.length} from Vitre, ${list.length - ours.length} other errors`];
  });
  if (opts.shots) writeFileSync(join(opts.shots, 'console-errors.json'), JSON.stringify(errors, null, 2) + '\n');

  // The last ones, as they take the browser away under the others' feet.
  await afterACrash();
  if (process.platform === 'win32' && !opts.headless) await displayOff();
  await firstStarts();
}

// Issues #201 and #333.
async function afterACrash() {
  const comesBack = 'After the browser was stopped in the middle Vitre shows what was open, with a game, and Enter brings back every tab, pin and space';
  const fell = 'A tab that crashed says so, keeps its name, and loads again';
  const mine = ours(comesBack) || (opts.only.length && ours(fell));
  turn++;
  if (!mine) return;
  done++;
  let told = null;
  const SHOWN = `const shown = () => vitre.model.all().filter(t => t.url.includes('/kept')).map(t => t.url.split('/kept')[1] + (t.pinned ? ' pinned' : '') + (t.away ? ' away' : '')).join(', ');
    const page = () => win.gBrowser.selectedBrowser.contentDocument;`;
  const before = await client.run(`${PRELUDE}${SHOWN}
    const store = name => ChromeUtils.importESModule('resource:///modules/sessionstore/' + name + '.sys.mjs')[name];
    const b = win.gBrowser, open = n => b.addTrustedTab('${site}kept' + n);
    b.pinTab(open(1)); open(2);
    vitre.host.spaces.add('Kept');
    open(3); b.selectedTab = open(4);
    await until(() => shown() === '1 pinned, 2 away, 3, 4' && [...b.tabs].every(t => !t.hasAttribute('busy')), 10000);
    // Firefox does both every fifteen seconds.
    await store('TabStateFlusher').flushWindow(win);
    await store('SessionSaver').run();
    return shown();`);
  await stopFirefox({ crash: true });
  await startFirefox(`user_pref("browser.sessionstore.resume_from_crash", true);\nuser_pref("vitre.crashNotes", "${site}crash-note");`);
  await always(comesBack, `${SHOWN}
    const strip = await until(() => win.vitre?.model && page()?.querySelector('.vt-run'), 15000);
    const key = (type, name) => page().activeElement.dispatchEvent(new (page().defaultView.KeyboardEvent)(type, { key: name, bubbles: true, cancelable: true }));
    const listed = [...page().querySelectorAll('.vt-cb-tab')].length, notches = () => page().querySelectorAll('.vt-run-notch').length;
    const waits = !notches() && page().activeElement === strip;
    key('keydown', ' '); key('keyup', ' ');
    // Without another press the pet runs into the first notch.
    const ran = !!await until(notches, 8000) && !!await until(() => strip.textContent.includes('Once more?'), 8000);
    // Whoever wants to tells us of it. The first answer is that it did not arrive.
    const line = page().querySelector('.vt-cb-report'), button = line.querySelector('button'), said = line.textContent;
    button.click();
    const failed = !!await until(() => button.textContent === 'Try again', 8000);
    button.click();
    const sent = !!await until(() => !line.querySelector('button') && line.textContent.startsWith('Sent.'), 8000);
    key('keydown', 'Enter');
    await until(() => shown() === '${before}', 15000);
    return { said, failed, sent, listed, waits, ran, back: shown(), space: vitre.host.spaces.list.map(s => s.name).join(', '), tabs: win.gBrowser.tabs.length };`,
  v => (told = v) && [before === '1 pinned, 2 away, 3, 4' && v.listed >= 4 && v.listed === v.tabs && v.waits && v.ran && v.back === before && v.space.endsWith('Kept'),
    `open before it: ${before}; listed ${v.listed}, waits ${v.waits}, a run to its end ${v.ran}; after it: ${v.back}, ${v.tabs} in all; spaces ${v.space}`], 60000);
  if (told) await always('A note that Vitre crashed goes out by a press only, and says what stood beside the button', `return '';`, () => {
    const all = crashNotes.map(({ note }) => JSON.parse(note)), [note] = all;
    const plain = crashNotes.every(n => n.method === 'POST' && n.type === 'application/json' && !n.cookie && !n.from);
    return [told.failed && told.sent && all.length === 2 && JSON.stringify(all[0]) === JSON.stringify(all[1]) && plain && Object.keys(note).join() === 'version,system,graphics,tabs,again' && note.tabs === told.listed
      && [note.system, note.graphics, `${note.tabs} tabs`].every(words => told.said.includes(words)), `"${told.said}"; refused first ${told.failed}, then sent ${told.sent}; ${crashNotes.length} arrived: ${crashNotes[0]?.note}`];
  });
  if (opts.built) await always(fell, `${SHOWN}
    const browser = win.gBrowser.selectedBrowser, name = () => vitre.model.active().title;
    await until(() => browser.isRemoteBrowser && !vitre.model.active().loading, 10000);
    const was = name();
    Cc['@mozilla.org/processtools-service;1'].getService(Ci.nsIProcessToolsService).kill(browser.frameLoader.remoteTab.osPid);
    const again = await until(() => page()?.querySelector('main button'), 10000);
    const says = page().querySelector('h1').textContent, named = await until(() => name() === was, 3000);
    again.click();
    const loaded = await until(() => browser.isRemoteBrowser && !vitre.model.active().loading && name() === was, 10000);
    return { was, says, named: !!named, loaded: !!loaded, now: name() };`,
  v => [v.was && v.says === 'This tab fell over' && v.named && v.loaded, `${v.was}: "${v.says}", its name kept ${v.named}, loaded again ${v.loaded}, now ${v.now}`]);
}

// The display goes off and comes back, told the way Windows tells it: a message to the browser's own
// hidden window. It needs Firefox's tracking of covered windows, which its remote control turns off.
const DISPLAY = `const { ctypes } = ChromeUtils.importESModule('resource://gre/modules/ctypes.sys.mjs');
  const user32 = ctypes.open('user32.dll'), handle = ctypes.voidptr_t, abi = ctypes.winapi_abi, text = ctypes.char16_t.ptr;
  const Setting = new ctypes.StructType('POWERBROADCAST_SETTING', [{ guid: ctypes.uint8_t.array(16) }, { length: ctypes.uint32_t }, { state: ctypes.uint32_t }]);
  const FindWindowEx = user32.declare('FindWindowExW', abi, handle, handle, handle, text, text);
  const GetWindowThreadProcessId = user32.declare('GetWindowThreadProcessId', abi, ctypes.uint32_t, handle, ctypes.uint32_t.ptr);
  const SendMessage = user32.declare('SendMessageW', abi, ctypes.intptr_t, handle, ctypes.uint32_t, ctypes.uintptr_t, Setting.ptr);
  const WM_POWERBROADCAST = 0x218, PBT_POWERSETTINGCHANGE = 0x8013;
  const GUID_SESSION_DISPLAY_STATUS = [0x0E, 0xC2, 0x84, 0x2B, 0x23, 0xAD, 0xDF, 0x4D, 0x93, 0xDB, 0x05, 0xFF, 0xBD, 0x7E, 0xFC, 0xA5];
  const display = on => {
    for (let found = FindWindowEx(null, null, null, 'WinEventWindow'); !found.isNull(); found = FindWindowEx(null, found, null, 'WinEventWindow')) {
      const owner = ctypes.uint32_t(0);
      GetWindowThreadProcessId(found, owner.address());
      if (owner.value !== Services.appinfo.processID) continue;      // another browser's
      const setting = new Setting();
      GUID_SESSION_DISPLAY_STATUS.forEach((byte, i) => { setting.guid[i] = byte; });
      setting.length = 4;
      setting.state = on ? 1 : 0;
      SendMessage(found, WM_POWERBROADCAST, PBT_POWERSETTINGCHANGE, setting.address());
    }
  };`;

// A page that counts the pictures it draws and the seconds its sound has played, in its title.
const MOVING = `data:text/html,${encodeURIComponent(`<!doctype html><audio loop></audio><script>
  const rate = 8000, wav = new DataView(new ArrayBuffer(44 + rate * 2)), audio = document.querySelector('audio');
  const word = (at, letters) => [...letters].forEach((letter, i) => wav.setUint8(at + i, letter.charCodeAt(0)));
  word(0, 'RIFF'); wav.setUint32(4, 36 + rate * 2, true); word(8, 'WAVEfmt '); wav.setUint32(16, 16, true); wav.setUint16(20, 1, true); wav.setUint16(22, 1, true);
  wav.setUint32(24, rate, true); wav.setUint32(28, rate * 2, true); wav.setUint16(32, 2, true); wav.setUint16(34, 16, true); word(36, 'data'); wav.setUint32(40, rate * 2, true);
  for (let i = 0; i < rate; i++) wav.setInt16(44 + i * 2, Math.sin(i / 3) * 9000, true);
  audio.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })); audio.play();
  let drawn = 0, played = 0, at = 0;
  const draw = () => { drawn++; requestAnimationFrame(draw); };
  draw();
  setInterval(() => { if (audio.currentTime !== at) played += 0.25; at = audio.currentTime; document.title = JSON.stringify({ drawn, played, seen: document.visibilityState }); }, 250);
</script>`)}`;

async function displayOff() {
  const name = 'A page stops drawing while the display is off, its sound plays on, and it draws again after';
  const mine = ours(name);
  turn++;
  if (!mine) return;
  done++;
  await stopFirefox();
  removeProfile();
  profile = newProfile();
  if (!opts.built) installUi(profile);
  await startFirefox('user_pref("media.autoplay.default", 0);\nuser_pref("media.volume_scale", "0.0");', { quiet: false });
  await always(name, `await until(() => win.vitre, 15000);
    await win.vitre.ready;
    ${DISPLAY}
    win.gBrowser.selectedTab = win.gBrowser.addTrustedTab(${JSON.stringify(MOVING)});
    const browser = win.gBrowser.selectedBrowser;
    const says = () => { try { return JSON.parse(browser.contentTitle); } catch { return { drawn: 0, played: 0 }; } };
    const during = async ms => { const was = says(); await sleep(ms); const now = says(); return { drawn: now.drawn - was.drawn, played: now.played - was.played, seen: now.seen }; };
    await until(() => says().played > 0.5, 10000);
    const before = await during(1500);
    let off, back;
    try { display(false); await sleep(700); off = await during(2500); } finally { display(true); }
    await until(() => says().seen === 'visible', 5000);
    await sleep(300);
    back = await during(1500);
    return { before, off, back };`,
  v => [v.before.drawn > 20 && v.off.seen === 'hidden' && v.off.drawn <= 6 && v.off.played >= 1.5 && v.back.drawn > 20,
    `drawn ${v.before.drawn} in 1.5 s, then ${v.off.drawn} in 2.5 s with ${v.off.played} s of sound, then ${v.back.drawn}`]);
}

// A new profile as a person has it, started twice (issue #207).
async function firstStarts() {
  const quiet = 'A new user sees the welcome once and no prompt of Firefox\'s, and can open the last tabs on the second start';
  const mine = ours(quiet);
  turn++;
  if (!mine) return;
  done++;
  await stopFirefox();
  removeProfile();
  profile = newProfile();
  if (!opts.built) installUi(profile);
  const SEEN = `await until(() => win.vitre, 15000);
    const { host } = vitre;
    const { BrowserInitState } = ChromeUtils.importESModule('resource:///modules/BrowserGlue.sys.mjs');
    await Promise.race([BrowserInitState.startupIdleTaskPromise, sleep(15000)]);
    // The welcome comes a moment after Vitre is ready, and has to be loaded: on a slow machine that is seconds.
    await vitre.ready;
    const from = win.performance.now();
    if (host.startup.first) await until(() => vitre.welcome?.isOpen, 10000);
    const took = Math.round(win.performance.now() - from);
    await sleep(1500);
    const { ASRouter } = ChromeUtils.importESModule('resource:///modules/asrouter/ASRouter.sys.mjs');
    const seen = [doc.querySelector('#window-modal-dialog')?.open && 'the dialog ' + (win.gDialogBox?.dialog?._frame?.contentWindow?.location.href ?? 'of Firefox'), ...[...doc.querySelectorAll('notification-message')].map(n => n.getAttribute('value')),
      ASRouter.state?.messages?.length && ASRouter.state.messages.length + ' messages'].filter(Boolean).join(', ');
    const { sidebar, model } = vitre, welcome = !!vitre.welcome?.isOpen;`;
  await startFirefox('', { quiet: false });
  const first = await client.run(`${PRELUDE}${SEEN}
    win.OpenBrowserWindow();
    const other = await until(() => [...Services.wm.getEnumerator('navigator:browser')].find(w => w !== win && w.vitre?.settingsPage), 10000);
    await sleep(1500);
    const again = !!other.vitre.welcome;
    other.close();
    const { SessionStore } = ChromeUtils.importESModule('resource:///modules/sessionstore/SessionStore.sys.mjs');
    await until(() => SessionStore.getClosedWindowCount() > 0, 5000);
    // Opened after that: a window closed right before quitting counts as open for Firefox.
    win.gBrowser.addTrustedTab('${site}last');
    await until(() => model.list().some(t => t.url.endsWith('/last') && !t.loading), 8000);
    return { seen, welcome, again, took, isFirst: host.startup.first };`, { timeout: 60000 });
  await stopFirefox();
  await startFirefox('', { quiet: false });
  await always(quiet, `${SEEN}
    const last = () => model.list().some(t => t.url.endsWith('/last'));
    const result = { seen, welcome, before: last() };
    sidebar.menuBtn.click();
    [...doc.querySelectorAll('#vitre-root .vt-menu-item')].find(el => el.textContent === 'Open the tabs from last time')?.click();
    result.after = await until(last, 8000);
    return result;`,
  v => [first.welcome && !first.again && !v.welcome && !first.seen && !v.seen && !v.before && v.after, `the welcome: ${first.welcome} after ${first.took} ms on a start that is ${first.isFirst ? "" : "not "}the first, in a second window ${first.again}, at the next start ${v.welcome}; others on the first start: ${first.seen || 'nothing'}; on the second: ${v.seen || 'nothing'}; the last tab is ${v.after ? 'back when asked for' : 'gone'}`], 60000);
}

let crashed = null;
try {
  await main();
} catch (e) {
  crashed = e;
  record('Smoke test ran to the end', false, e.message.split('\n')[0]);
} finally {
  clearTimeout(watchdog);
  await cleanup();
}

const failed = results.filter(r => !r.ok);
if (opts.shots) {
  const lines = results.map(r => `${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  writeFileSync(join(opts.shots, 'results.txt'), [...lines, ...notes.map(n => `note  ${n}`), ''].join('\n'));
}
if (crashed?.stack) console.error(crashed.stack);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed`);
if (!done) console.error(opts.only.length ? `No check has "${opts.only.join('" or "')}" in its name` : 'No check was done');
process.exit(failed.length || timedOut || !done ? 1 : 0);
