// Starts a headless Firefox with a profile of its own, for scripts that have it draw something,
// and takes both away again.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { firefoxBinary, installLoader, installUi, launchArgs, QUIET_PREFS, startBrowser, vitreUserPrefs } from './dev-profile.mjs';
import { Marionette, portInUse } from './marionette.mjs';

// folder: a Firefox or Vitre build. withUi: a Firefox that gets Vitre's interface, as it is in src.
// work(client) gets a connection in the browser's own context.
export async function inHeadlessFirefox({ folder, port, withUi = false }, work) {
  const exe = folder && firefoxBinary(resolve(folder));
  if (!exe) throw new Error('Pass --firefox <folder> with a Firefox or Vitre build in it.');
  if (await portInUse(port)) throw new Error(`Something already listens on port ${port}. Pick another --port.`);
  const profile = mkdtempSync(join(tmpdir(), 'vitre-render-'));
  writeFileSync(join(profile, 'user.js'), `${QUIET_PREFS}\nuser_pref("marionette.port", ${port});\n${withUi ? vitreUserPrefs() : ''}\n`);
  if (withUi) {
    installLoader(resolve(folder));
    installUi(profile);
  }
  const child = startBrowser(exe, launchArgs(profile, ['-marionette', '-remote-allow-system-access', '-headless']), { stdio: 'ignore', env: { ...process.env, MOZ_CRASHREPORTER_DISABLE: '1' } });
  let exited = false;
  child.once('exit', () => { exited = true; });
  let client = null;
  try {
    client = await Marionette.connectRetry(port, { timeout: 120000, alive: () => !exited });
    await client.newSession({});
    await client.setContext('chrome');
    return await work(client);
  } finally {
    if (client) {
      await Promise.race([client.send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => {}), new Promise(r => setTimeout(r, 10000))]);
      await client.close().catch(() => {});
    }
    for (let i = 0; i < 40 && !exited; i++) await new Promise(r => setTimeout(r, 250));
    if (!exited && process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } }
    else if (!exited) child.kill('SIGKILL');
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}
