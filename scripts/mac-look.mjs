// What Vitre looks like in a real window on a Mac: pictures of the whole screen in the states that matter.
import { mkdtempSync, writeFileSync } from 'node:fs'; import { execFileSync } from 'node:child_process'; import { join } from 'node:path'; import { tmpdir } from 'node:os';
import { firefoxBinary, installLoader, installUi, vitreUserPrefs, QUIET_PREFS, launchArgs, startBrowser } from './dev-profile.mjs'; import { Marionette } from './marionette.mjs';
const [, , dir, out] = process.argv, profile = mkdtempSync(join(tmpdir(), 'look-')), sleep = ms => new Promise(r => setTimeout(r, ms));
installLoader(dir); installUi(profile);
writeFileSync(join(profile, 'user.js'), `${vitreUserPrefs()}\n${QUIET_PREFS}\nuser_pref("marionette.port", 2829);\nuser_pref("app.update.auto", false);\n`);
const child = startBrowser(firefoxBinary(dir), launchArgs(profile, ['-marionette', '-remote-allow-system-access']), { stdio: 'ignore' });
const c = await Marionette.connectRetry(2829, { timeout: 90000 }); await c.newSession(); await c.setContext('chrome');
const front = () => { try { execFileSync('osascript', ['-e', 'tell application "System Events" to set frontmost of (first process whose name is "firefox") to true']); } catch (e) { console.log('front', e.message.slice(0, 200)); } };
let n = 0; const shot = async name => { await sleep(900); execFileSync('screencapture', ['-x', join(out, `${String(++n).padStart(2, '0')}-${name}.png`)]); };
const run = async (name, body) => { try { const v = await c.run(`const sleep = ms => new Promise(r => setTimeout(r, ms)), v = window.vitre, root = document.documentElement; ${body}`); console.log(name, JSON.stringify(v)); } catch (e) { console.log(name, 'ERROR', e.message.slice(0, 400)); } await shot(name); };
await sleep(3000); front();
await run('home', `window.moveTo(30, 40); window.resizeTo(960, 620); await sleep(800);
  const box = document.querySelector('#nav-bar .titlebar-buttonbox-container'), inner = document.querySelector('#nav-bar .titlebar-buttonbox'), r = e => { const q = e?.getBoundingClientRect(); return q && [q.x, q.y, q.width, q.height].map(Math.round); };
  return { size: [innerWidth, innerHeight, outerWidth, outerHeight], box: r(box), inner: r(inner), buttons: inner?.children.length, platform: v.host.platform, appearance: getComputedStyle(root).appearance, bg: getComputedStyle(root).backgroundColor, reversed: matchMedia('(-moz-gtk-csd-reversed-placement)').matches, inTitlebar: root.getAttribute('customtitlebar') };`);
await run('controls', `root.dataset.vtControls = 'shown'; await sleep(400); const b = document.querySelector('#nav-bar .titlebar-buttonbox-container'); return getComputedStyle(b).opacity;`);
await run('sidebar', `delete root.dataset.vtControls; v.sidebar.show?.(); v.settings.set('sidebar.autoHide', false); await sleep(700); return root.dataset.vtSidebar;`);
await run('page', `v.settings.set('sidebar.autoHide', true); gBrowser.selectedTab = gBrowser.addTrustedTab('about:license'); await sleep(2500); return gBrowser.currentURI.spec;`);
await run('search', `v.launcher?.open?.(); await sleep(500); return Object.keys(v).join(' ').slice(0, 700);`);
await run('settings', `v.launcher?.close?.(); v.settingsPage.open('shortcuts'); await sleep(900); return [...document.querySelectorAll('kbd')].slice(0, 12).map(k => k.textContent).join(' ');`);
await run('full', `v.settingsPage.close?.(); window.fullScreen = true; await sleep(2500); return { h: innerHeight, w: innerWidth };`);
await run('back', `window.fullScreen = false; await sleep(2500); return innerHeight;`);
c.run(`const b = gBrowser.selectedBrowser, r = b.getBoundingClientRect(); window.windowUtils.sendMouseEvent('contextmenu', r.x + 300, r.y + 250, 2, 1, 0); return 1;`).catch(() => {});
await sleep(2500); await shot('context-menu'); execFileSync('osascript', ['-e', 'tell application "System Events" to key code 53']); await sleep(800);
await run('menu-rows', `const m = document.getElementById('contentAreaContextMenu'); return [...m.children].filter(e => !e.hidden).map(e => e.getAttribute('label') || e.id).join(' | ').slice(0, 900);`);
for (const [name, keys] of [['cmd-l', 'keystroke "l" using command down'], ['cmd-shift-f', 'keystroke "f" using {command down, shift down}'], ['cmd-comma', 'keystroke "," using command down'], ['cmd-t', 'keystroke "t" using command down'], ['cmd-w', 'keystroke "w" using command down'], ['cmd-h', 'keystroke "h" using command down']]) {
  front(); try { execFileSync('osascript', ['-e', `tell application "System Events" to ${keys}`]); } catch (e) { console.log(name, e.message.slice(0, 200)); }
  await sleep(900); await run(name, `return { tabs: gBrowser.tabs.length, url: gBrowser.currentURI.spec, active: document.activeElement?.id || document.activeElement?.localName, open: Object.entries(root.dataset).map(x => x.join('=')).join(' '), windows: [...Services.wm.getEnumerator(null)].map(w => w.location.href.split('/').pop()) };`);
  execFileSync('osascript', ['-e', 'tell application "System Events" to key code 53']); await sleep(500);
}
c.run('Services.startup.quit(Ci.nsIAppStartup.eForceQuit)').catch(() => {}); await sleep(3000); child.kill(); process.exit(0);
