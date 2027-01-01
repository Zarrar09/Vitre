import { mkdtempSync, writeFileSync } from 'node:fs'; import { spawn } from 'node:child_process'; import { join } from 'node:path'; import { tmpdir } from 'node:os'; import { Marionette } from './marionette.mjs';
const [dir, out] = process.argv.slice(2), sleep = ms => new Promise(r => setTimeout(r, ms));
for (const [name, extra] of [['first', ''], ['later', 'user_pref("vitre.state.welcomed", "true");\n']]) {
  const profile = mkdtempSync(join(tmpdir(), 'sp-')); writeFileSync(join(profile, 'user.js'), `user_pref("marionette.port", 2829);\nuser_pref("vitre.updates.check", "false");\nuser_pref("security.sandbox.warn_unprivileged_namespaces", false);\n${extra}`);
  const p = spawn(join(dir, 'vitre'), ['-no-remote', '-profile', profile, '-marionette', '-remote-allow-system-access'], { stdio: 'ignore' });
  const c = await Marionette.connectRetry(2829, { timeout: 60000 }); await c.newSession(); await c.setContext('chrome');
  const shot = async n => writeFileSync(join(out, `${name}-${n}.png`), Buffer.from((await c.send('WebDriver:TakeScreenshot', { full: false })).value, 'base64'));
  const says = `const n = document.querySelector('.vt-notice, [class*="notice"]'); return JSON.stringify({ notices: [...document.querySelectorAll('[class*="notice"]')].map(e => e.className + ': ' + e.textContent.trim().slice(0, 90)), tour: !!document.querySelector('.vt-tour'), pages: gBrowser.tabs.length, said: Services.prefs.getStringPref('vitre.state.sandboxSaid', 'no') });`;
  await sleep(6000); await shot(1); console.log(name, await c.run(says));
  if (name === 'later') {
    console.log('press', await c.run(`const b = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Switch it on'); const r = b?.getBoundingClientRect(); if (b) b.click(); await new Promise(r => setTimeout(r, 4000)); return JSON.stringify([r && [r.x, r.y, r.width, r.height].map(Math.round), gBrowser.selectedBrowser.currentURI.spec]);`));
    await shot(2); console.log(name, await c.run(says));
  }
  c.run('Services.startup.quit(Ci.nsIAppStartup.eForceQuit)').catch(() => {}); await new Promise(r => p.once('exit', r)); await sleep(1000);
}
process.exit(0);
