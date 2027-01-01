// Vitre among other programs, in a home with a name and folders that are not plain ASCII: its place in
// the app menu, links that come from elsewhere, and what comes back after it was closed.
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { checksOf, Person, siteOf, sleep, until } from './person.mjs';

export default async function links({ folder }) {
  const site = await siteOf({ '/': ['text/html', '<title>First</title>'], '/a b/ü': ['text/html', '<title>From elsewhere</title>'], '/kept': ['text/html', '<title>Kept</title>'] });
  const p = new Person({ folder, name: 'Zoë Müller', apps: "My apps, mine & Zoë's (1)", downloads: 'Téléchargements' }), check = checksOf(p), entry = join(p.home, '.local', 'share', 'applications', 'vitre.desktop');
  const other = (program, ...args) => { try { return execFileSync(program, args, { env: p.env, encoding: 'utf8', timeout: 20000, stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return `failed: ${(e.stderr || e.message).trim()}`; } };
  const opened = (url, ms = 12000) => until(async () => (await p.tabs).includes(url), ms);
  await p.open(`${site}/`);

  await check('It starts from a folder with an odd name, with the page it was given', async () => [await opened(`${site}/`), { tabs: await p.tabs, folder: p.folder }]);
  await check('Its entry in the app menu is a right one', async () => {
    const there = await until(() => existsSync(entry), 15000), says = there ? other('desktop-file-validate', entry) : 'no entry';
    return [there && !/error|failed/.test(says), says || 'nothing to say against it'];
  });
  await check('A link opens by way of the app menu, in the window that is there', async () => {
    const url = `${site}/a%20b/%C3%BC?x=1&y=%25`, says = other('gio', 'launch', entry, url);
    return [await opened(url) && await p.run('return [...Services.wm.getEnumerator("navigator:browser")].length;') === 1, { says, tabs: await p.tabs }];
  });
  await check('It becomes the default browser, and links of other programs come to it', async () => {
    // xdg-mime finds no program in a folder with a space in its name, so GLib is asked, as the settings of a desktop do.
    const made = await p.run('return v.host.startup.makeDefault();'), name = other('gio', 'mime', 'x-scheme-handler/https').split('\n')[0], seen = {};
    for (const [program, ...args] of [['gio', 'open'], ['xdg-open']]) { const url = `${site}/kept?from=${program}`, says = other(program, ...args, url); seen[program] = [await opened(url), says]; }
    return [made && name.includes('vitre.desktop') && seen.gio[0] && seen['xdg-open'][0], { made, name, ...seen }];
  });
  await check('A file of the home opens in it', async () => {
    const file = join(p.home, '.config', 'user-dirs.dirs'); spawn(p.program, [file], { env: p.env, stdio: 'ignore' });
    return [await until(async () => (await p.tabs).some(t => t.startsWith('file:') && t.endsWith('user-dirs.dirs')), 12000), (await p.tabs).at(-1)];
  });
  await check('A second start opens a window of the same Vitre', async () => {
    spawn(p.program, ['--new-window'], { env: p.env, stdio: 'ignore' });
    const two = await until(() => p.run('return [...Services.wm.getEnumerator("navigator:browser")].length === 2;'), 12000);
    await p.run('const all = [...Services.wm.getEnumerator("navigator:browser")]; for (const w of all) if (w !== window) w.close(); await sleep(800);');
    return [two, `two windows ${two}`];
  });
  await check('The app menu opens a window, and a private one on request', async () => {
    const count = n => until(() => p.run(`return [...Services.wm.getEnumerator('navigator:browser')].length === ${n};`), 12000);
    const says = other('gio', 'launch', entry), plain = await count(2); spawn(p.program, ['--private-window'], { env: p.env, stdio: 'ignore' });
    const own = await until(() => p.run('return [...Services.wm.getEnumerator("navigator:browser")].some(w => w.PrivateBrowsingUtils?.isWindowPrivate(w) ?? w.document.documentElement.hasAttribute("privatebrowsingmode"));'), 12000);
    await p.run('const all = [...Services.wm.getEnumerator("navigator:browser")]; for (const w of all) if (w !== window) w.close(); await sleep(800);');
    return [plain && own && await count(1), { plain, own, says }];
  });
  await check('Downloads go to the folder the system names', async () => {
    const to = await p.run(`const { Downloads } = ChromeUtils.importESModule('resource://gre/modules/Downloads.sys.mjs'); return Downloads.getPreferredDownloadsDirectory();`);
    return [to === p.downloads, to];
  });
  await check('After closing, the tabs and a bookmark come back', async () => {
    await p.run(`v.host.startup.setReopens(true); await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: '${site}/kept', title: 'Kept' }); await sleep(500);`);
    // A window that was closed within the last seconds counts as closed together with the browser, and comes back too.
    const was = await p.tabs; await sleep(10000); await p.close(); await sleep(1500); await p.open(); await sleep(3000);
    const now = await p.run('return [...Services.wm.getEnumerator("navigator:browser")].flatMap(w => w.gBrowser.tabs.map(t => JSON.parse(SessionStore.getTabState(t)).entries.at(-1)?.url ?? ""));'), kept = await p.run(`return (await PlacesUtils.bookmarks.search('Kept')).length;`);
    return [kept === 1 && was.every(t => now.includes(t)), { was, now, kept, before: await p.before }];
  });
  await check('The profile lies where the guide says', async () => [existsSync(join(p.profileRoot, 'profiles.ini')), readFileSync(join(p.profileRoot, 'profiles.ini'), 'utf8').split('\n').filter(l => /^Path/.test(l)).join()]);
  await p.close(); p.leave();

  // Desktops that xdg-open does not know by name, such as i3 and Sway, in a home like most have.
  const q = new Person({ folder }), checkToo = checksOf(q); delete q.env.XDG_CURRENT_DESKTOP; delete q.env.KDE_FULL_SESSION; delete q.env.DESKTOP_SESSION;
  await q.open(`${site}/`); await until(() => existsSync(join(q.home, '.local/share/applications/vitre.desktop')), 15000);
  await checkToo('On a desktop nobody knows, links of other programs come to it', async () => {
    const made = await q.run('return v.host.startup.makeDefault();'), url = `${site}/kept?from=i3`; let says = '';
    try { says = execFileSync('bash', ['-x', '/usr/bin/xdg-open', url], { env: q.env, encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { says = (e.stderr || e.message).trim().split('\n').slice(-6).join(' | '); }
    return [made && await until(async () => (await q.tabs).includes(url), 8000), { made, says }];
  });
  await q.close(); q.leave();

  // The desktop's own library reads a % in a path in a way of its own.
  const r = new Person({ folder, apps: '100% mine' }), menu = join(r.home, '.local/share/applications/vitre.desktop');
  await r.open(`${site}/`); await until(() => existsSync(menu), 15000);
  await checksOf(r)('From a folder with a % in its name it opens by way of the app menu too', async () => {
    const url = `${site}/kept?from=menu`; let says = ''; try { execFileSync('gio', ['launch', menu, url], { env: r.env, timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { says = (e.stderr || e.message).toString().trim(); }
    return [await until(async () => (await r.tabs).includes(url), 8000), says];
  });
  await r.close(); r.leave();
}
