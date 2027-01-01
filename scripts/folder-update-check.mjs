// Puts a real build of Vitre for Linux over itself, the way its button Update does, and looks at what
// comes back: a new folder in the old place, with the same profile and the same tabs.
//
//   node scripts/folder-update-check.mjs <vitre-….tar.xz>
//
// Everything happens in a folder of its own, which is somebody's home for as long as it takes.
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Marionette } from './marionette.mjs';
import { sha256File } from './engine-lib.mjs';
import { BEFORE, NEXT } from '../src/hosts/firefox/folder-updater.mjs';
import { FILES } from '../src/core/updates.mjs';

const PORT = 2841, TABS = ['about:license', 'about:robots'];
const archive = resolve(process.argv[2]), home = mkdtempSync(join(tmpdir(), 'vitre-update-')), folder = join(home, 'My Vitre');
const before = join(folder, 'only-in-the-old-one');

let failed = 0;
const check = (name, ok, detail = '') => { failed += !ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && `  (${detail})`}`); };
const until = async (fn, ms) => { for (const end = Date.now() + ms; !fn() && Date.now() < end;) await new Promise(r => setTimeout(r, 100)); return fn(); };

execFileSync('tar', ['-xf', archive, '-C', home]);
renameSync(join(home, 'vitre'), folder);
writeFileSync(before, '');
for (const dir of ['run', 'config', 'data']) mkdirSync(join(home, dir), { mode: 0o700 });

const server = createServer((req, res) => createReadStream(archive).pipe(res)).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const file = { url: `http://127.0.0.1:${server.address().port}/${FILES.linux}`, size: statSync(archive).size, sha256: await sha256File(archive) };

// What is set here reaches the new Vitre too, as the old one starts what starts it.
const env = {
  ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), MOZ_HEADLESS: '1',
  MOZ_MARIONETTE: '1', MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1', MOZ_MARIONETTE_PREF_STATE_ACROSS_RESTARTS: JSON.stringify({ 'marionette.port': PORT }),
};
async function connect() {
  const client = await Marionette.connectRetry(PORT, { timeout: 90000 });
  await client.newSession();
  await client.setContext('chrome');
  await client.run('for (let i = 0; i < 400 && !window.vitre; i++) await new Promise(r => setTimeout(r, 25)); if (!window.vitre) throw new Error("no Vitre");');
  return client;
}
const TELL = `return {
  pid: Services.appinfo.processID, folder: Services.dirsvc.get('GreD', Ci.nsIFile).path, profile: PathUtils.profileDir, byItself: !!vitre.host.release.update,
  title: (await PlacesUtils.bookmarks.search('kept'))[0]?.title ?? null, 
  // What a tab that waits to be looked at will load is only known to the session.
  tabs: gBrowser.tabs.map(t => JSON.parse(SessionStore.getTabState(t)).entries.at(-1)?.url ?? '') };`;

const first = spawn(join(folder, 'vitre'), [], { env, stdio: 'ignore' });
let old = null, now = null;
try {
  let client = await connect();
  await client.run(`await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: 'https://kept.example/', title: 'kept' });
    for (const url of arguments[0]) gBrowser.addTrustedTab(url);
    await new Promise(r => setTimeout(r, 2000));`.replace('arguments[0]', JSON.stringify(TABS)));
  old = await client.run(TELL);
  check('Vitre can do it by itself in a folder of the user', old.byItself && old.folder === folder, old.folder);
  const ended = new Promise(r => first.once('exit', r));
  const got = await client.run(`window.file = await vitre.host.release.update.get(${JSON.stringify(file)}); return file;`, { timeout: 60000 });
  check('The new one is fetched', got.endsWith('.tar.xz'), got);
  // It does not answer any more once it closes.
  client.run(`return vitre.host.release.update.run(file, ${JSON.stringify(file)});`, { timeout: 60000 }).catch(e => console.log(`note  ${e.message.split('\n')[0]}`));
  await ended;
  await client.close();
  client = await connect();
  await client.run('await new Promise(r => setTimeout(r, 2500));');
  now = await client.run(TELL);
  check('The new one is in the place of the old one', now.folder === folder && now.pid !== old.pid && !existsSync(before));
  check('Nothing is left beside it', await until(() => !existsSync(folder + BEFORE) && !existsSync(folder + NEXT), 10000));
  check('It opens the same profile', now.profile === old.profile && now.title === 'kept', now.profile);
  check('It opens the same tabs', TABS.every(url => now.tabs.includes(url)), now.tabs.join(' '));
  check('The app menu leads to it', readFileSync(join(home, 'data', 'applications', 'vitre.desktop'), 'utf8').includes(folder));
  client.run('Services.startup.quit(Ci.nsIAppStartup.eForceQuit)').catch(() => {});
} catch (e) {
  check('The update runs to its end', false, e.stack);
} finally {
  await new Promise(r => setTimeout(r, 3000));
  for (const pid of [old?.pid, now?.pid]) { try { if (pid) process.kill(pid); } catch { /* gone, as it should be */ } }
  server.close();
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
process.exit(failed ? 1 : 0);
