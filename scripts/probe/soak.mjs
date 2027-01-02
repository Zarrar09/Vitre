// Uses a browser as somebody does for a while, and reads each kind of process once a round.
// node soak.mjs PORT LABEL vitre|stock ROUNDS
import { execFile, spawn } from 'node:child_process'; import { promisify } from 'node:util'; import { mkdirSync, rmSync, writeFileSync } from 'node:fs'; import { join } from 'node:path';
const S = process.env.SW, ROOT = process.cwd().replaceAll('\\\\', '/'), run = promisify(execFile), sleep = ms => new Promise(r => setTimeout(r, ms));
const { Marionette } = await import(`file:///${ROOT}/scripts/marionette.mjs`);
const [, , port, label, kind, rounds, ...extra] = process.argv, isVitre = kind === 'vitre'; let out = ''; const say = s => { out += s + '\n'; writeFileSync(join(S, `${label}.txt`), out); };
const PAGES = ['https://en.wikipedia.org/wiki/Glass', 'https://excalidraw.com/', 'https://github.com/mozilla/gecko-dev', 'https://mozilla.github.io/pdf.js/web/viewer.html'];
const home = join(S, `home-${label}`); rmSync(home, { recursive: true, force: true }); for (const d of ['Roaming', 'Local']) mkdirSync(join(home, 'AppData', d, 'Microsoft'), { recursive: true }); mkdirSync(join(home, 'profile'));
const prefs = { 'marionette.port': +port, 'browser.shell.checkDefaultBrowser': false, 'vitre.updates.check': 'false', 'vitre.welcome.done': 'true', 'datareporting.policy.dataSubmissionPolicyBypassNotification': true, 'media.volume_scale': '0.0', 'security.sandbox.gpu.level': 0, 'browser.startup.homepage_override.mstone': 'ignore', 'startup.homepage_welcome_url': '', 'app.update.disabledForTesting': true, ...Object.fromEntries(extra.map(e => { const [k, v] = e.split('='); return [k, v === 'true' ? true : v === 'false' ? false : /^-?\d+$/.test(v) ? +v : v]; })) };
writeFileSync(join(home, 'profile', 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
const exe = process.env.PROGRAM ?? (isVitre ? `${ROOT}/engine/src/obj-r/dist/vitre/vitre.exe` : `${ROOT}/.firefox/extract/core/firefox.exe`); let gone = false, c;
const child = spawn(exe, ['-profile', join(home, 'profile'), '-marionette', '-remote-allow-system-access', '-no-remote'], { env: { ...process.env, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') }, stdio: 'ignore' }); child.once('exit', () => { gone = true; });
const js = (code, timeout = 90000) => c.run(`const win = Services.wm.getMostRecentWindow('navigator:browser'), v = win.vitre, g = win.gBrowser, sleep = ms => new Promise(r => setTimeout(r, ms)); ${code}`, { timeout });
async function read(name) {
  const k = await js(`const i = await ChromeUtils.requestProcInfo(); return [[i.pid, 'browser'], ...i.children.map(c => [c.pid, c.type === 'webIsolated' || c.type === 'web' ? 'pages' : ['gpu', 'extension', 'privilegedabout'].includes(c.type) ? c.type : 'rest'])];`);
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-File', join(ROOT, 'scripts', 'probe', 'procs.ps1'), k.map(x => x[0]).join(',')]), by = {}, kinds = new Map(k.map(([p, t]) => [String(p), t]));
  let all = 0, card = 0, gpuOwn = 0; for (const line of stdout.trim().split(/\r?\n/)) { const [pid, ws, own, gpu] = line.split(' '); if (kinds.get(pid) === 'gpu') gpuOwn = +own; by[kinds.get(pid)] = (by[kinds.get(pid)] ?? 0) + (+ws || 0); all += +ws || 0; card += +gpu || 0; }
  say(`${String(Math.round((Date.now() - begun) / 1000)).padStart(5)} s ${name.padEnd(9)} all ${all.toFixed(0).padStart(5)}  browser ${(by.browser ?? 0).toFixed(0).padStart(4)}  gpu ${(by.gpu ?? 0).toFixed(0).padStart(4)}  gpu's own ${gpuOwn.toFixed(0).padStart(5)}  card ${card.toFixed(0).padStart(4)}  pages ${(by.pages ?? 0).toFixed(0).padStart(4)}  extension ${(by.extension ?? 0).toFixed(0).padStart(4)}  about ${(by.privilegedabout ?? 0).toFixed(0).padStart(3)}  rest ${(by.rest ?? 0).toFixed(0).padStart(3)}  processes ${k.length}`);
}
let begun = Date.now();
try {
  c = await Marionette.connectRetry(+port, { timeout: 60000, alive: () => !gone }); await c.newSession({}); await c.setContext('chrome');
  await js(`for (let i = 0; i < 300 && ${isVitre} && !win.vitre; i++) await sleep(50); ${isVitre ? "await win.vitre.ready; win.vitre.host.startup.makeDefault = async () => true; win.vitre.welcome?.close?.();" : ''} win.resizeTo(1920, 1040); win.moveTo(0, 0); await sleep(1500);`);
  say(await js('return win.windowUtils.layerManagerType + " " + win.screen.width + "x" + win.screen.height')); begun = Date.now(); await read('empty');
  await js(`const p = Services.scriptSecurityManager.getSystemPrincipal(); win.__tabs = ${JSON.stringify(PAGES)}.map(u => g.addTab(u, { triggeringPrincipal: p })); for (const x of win.__tabs) { g.selectedTab = x; await sleep(5000); }`);
  await read('opened');
  const ACTS = {
    scroll: `for (const x of win.__tabs) { g.selectedTab = x; await sleep(250); for (let j = 0; j < 20; j++) { win.windowUtils.sendWheelEvent(900, 600, 0, j < 14 ? 300 : -400, 0, win.WheelEvent.DOM_DELTA_PIXEL, 0, 0, 0, 0); await sleep(40); } }`,
    split: `for (let i = 0; i < 2; i++) { const a = win.__tabs[i], b = win.__tabs[i + 1]; g.selectedTab = a; await sleep(300); const sp = g.addTabSplitView([a, b]); await sleep(1500); sp.unsplitTabs(); await sleep(1200); }`,
    parts: isVitre ? `for (let i = 0; i < 2; i++) { v.dock.peek({ wait: 400 }); await sleep(500); v.dock.hide(); await sleep(400); v.launcher.open(); await sleep(600); v.launcher.close(); await sleep(400); v.island.reach(true); await sleep(500); v.island.reach(false); await sleep(400); } v.settingsPage.open(); await sleep(900); v.settingsPage.close(); await sleep(400); v.pad.open(); await sleep(900); v.pad.close(); await sleep(400); v.library.open('history'); await sleep(900); v.library.close(); await sleep(400);` : `for (let i = 0; i < 12; i++) { g.selectedTab = win.__tabs[i % 4]; await sleep(700); }`,
    tabs: `const p = Services.scriptSecurityManager.getSystemPrincipal(); for (let i = 0; i < 3; i++) { const x = g.addTab('about:newtab', { triggeringPrincipal: p }); g.selectedTab = x; await sleep(700); g.removeTab(x); await sleep(400); }`,
  };
  for (let r = 1; r <= +rounds; r++) { for (const [name, act] of Object.entries(ACTS)) { try { await js(act); } catch (e) { say(`${name} ERR ${e.message.split('\n')[0]}`); } if (r <= 2) { await sleep(1500); await read(name); } } await sleep(6000); await read(`round ${r}`); }
  await sleep(20000); await read('rested');
} catch (e) { say('ERR ' + e.stack); } finally { say('end'); await c?.send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => {}); for (let i = 0; i < 60 && !gone; i++) await sleep(100); if (!gone) child.kill(); await sleep(1500); try { rmSync(home, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }); } catch {} process.exit(); }
