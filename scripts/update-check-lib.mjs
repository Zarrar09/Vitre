// What the checks of Vitre's button Update have in common (folder-update-check.mjs, package-check.mjs,
// setup-check.mjs): somebody's home for as long as it takes, a browser in it that is given a bookmark
// and some tabs, and the press of the button.
import { createReadStream, mkdirSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Marionette } from './marionette.mjs';
import { sha256File } from './engine-lib.mjs';

const PORT = 2841, TABS = ['about:license', 'about:robots'];

let failed = 0;
export const check = (name, ok, detail = '') => { failed += !ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && `  (${detail})`}`); };
export const result = () => failed ? 1 : 0;
export const until = async (fn, ms) => { for (const end = Date.now() + ms; !fn() && Date.now() < end;) await new Promise(r => setTimeout(r, 100)); return fn(); };

// Lets the checks talk to a browser, whoever starts it: what is set here reaches the new Vitre too, as the
// old one starts what starts it.
export const BROWSER_ENV = {
  MOZ_HEADLESS: '1', MOZ_MARIONETTE: '1', MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1',
  MOZ_MARIONETTE_PREF_STATE_ACROSS_RESTARTS: JSON.stringify({ 'marionette.port': PORT }),
};

// A home, and what a program started in it gets to know.
export function newHome() {
  const home = mkdtempSync(join(tmpdir(), 'vitre-update-'));
  for (const dir of ['run', 'config', 'data']) mkdirSync(join(home, dir), { mode: 0o700 });
  return {
    home,
    env: { ...process.env, ...BROWSER_ENV, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data') },
    remove: () => rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }),
  };
}

export async function connect() {
  const client = await Marionette.connectRetry(PORT, { timeout: 90000 });
  await client.newSession();
  await client.setContext('chrome');
  await client.run('for (let i = 0; i < 400 && !window.vitre; i++) await new Promise(r => setTimeout(r, 25)); if (!window.vitre) throw new Error("no Vitre");');
  return client;
}

const TELL = `return {
  pid: Services.appinfo.processID, version: vitre.host.release.version, folder: Services.dirsvc.get('GreD', Ci.nsIFile).path, profile: PathUtils.profileDir, byItself: !!vitre.host.release.update,
  title: (await PlacesUtils.bookmarks.search('kept'))[0]?.title ?? null,
  // What a tab that waits to be looked at will load is only known to the session.
  tabs: gBrowser.tabs.map(t => JSON.parse(SessionStore.getTabState(t)).entries.at(-1)?.url ?? '') };`;

// Serves the file as a release would.
async function serve(file, name) {
  const server = createServer((req, res) => createReadStream(file).pipe(res)).listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  return { offer: { url: `http://127.0.0.1:${server.address().port}/${name}`, size: statSync(file).size, sha256: await sha256File(file) }, close: () => server.close() };
}

// What Vitre knows of the newest release on GitHub. An address may ask only 60 times an hour without saying who it
// is, and those that GitHub's own machines share have used that up, so there the token of the run goes along.
const ASK = token => `const plain = window.fetch, token = ${JSON.stringify(token ?? '')};
  if (token) window.fetch = (url, how) => plain.call(window, url, { ...how, headers: { ...how?.headers, Authorization: 'Bearer ' + token } });
  try { return (await vitre.updates.ask())?.installer ?? null; } finally { window.fetch = plain; }`;

// Lets the program update itself with the file, or without one with the newest release on GitHub, and resolves
// to what there was before and after. into: the folder that the new one has to be fetched to. look(client) may
// ask the old one more. Stops both browsers.
export async function update({ program, env, file = null, name, into = env.HOME, look = async () => {} }) {
  const served = file && await serve(file, name);
  const first = spawn(program, [], { env, stdio: 'ignore' });
  let old = null, now = null;
  try {
    let client = await connect();
    await client.run(`await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: 'https://kept.example/', title: 'kept' });
      for (const url of ${JSON.stringify(TABS)}) gBrowser.addTrustedTab(url);
      await new Promise(r => setTimeout(r, 2000));`);
    await look(client);
    old = await client.run(TELL);
    const ended = new Promise(r => first.once('exit', r));
    const offer = JSON.stringify(served?.offer ?? await client.run(ASK(process.env.GH_TOKEN), { timeout: 30000 }));
    if (!served) check('It finds the newest release', offer !== 'null', offer);
    const got = await client.run(`window.file = await vitre.host.release.update.get(${offer}); return file;`, { timeout: 120000 });
    check('The new one is fetched, to where nobody else can write', got.startsWith(into) && got.endsWith(name.replace(/^[^.]+/, '')), got);
    // It does not answer any more once it closes, and then there is nothing to wait for.
    const answered = client.run(`return vitre.host.release.update.run(file, ${offer});`, { timeout: 180000 }).then(stayed => console.log(`note  it stayed: ${stayed}`), e => console.log(`note  ${e.message.split('\n')[0]}`));
    if (!await Promise.race([ended.then(() => true), answered.then(() => new Promise(r => setTimeout(r, 15000)))])) throw new Error('The old one did not close');
    await client.close();
    client = await connect();
    await client.run('await new Promise(r => setTimeout(r, 2500));');
    now = await client.run(TELL);
    check('Another browser runs from the same place', now.folder === old.folder && now.pid !== old.pid, now.folder);
    check('It opens the same profile', now.profile === old.profile && now.title === 'kept', now.profile);
    check('It opens the same tabs', TABS.every(url => now.tabs.includes(url)), now.tabs.join(' '));
    client.run('Services.startup.quit(Ci.nsIAppStartup.eForceQuit)').catch(() => {});
  } catch (e) {
    check('The update runs to its end', false, e.stack);
  } finally {
    await new Promise(r => setTimeout(r, 3000));
    for (const pid of [old?.pid, now?.pid]) { try { if (pid) process.kill(pid); } catch { /* gone, as it should be */ } }
    served?.close();
  }
  return { old, now };
}
