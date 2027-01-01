// Each start as one sees it: looked at many times a second from outside, with nothing that holds on to Vitre.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { checksOf, Person, siteOf, sleep, until } from './person.mjs';

export default async function start({ folder }) {
  const site = await siteOf({ '/': ['text/html', '<!doctype html><title>Kept</title><body style="font: 20px sans-serif; margin: 120px 300px"><h1>Kept</h1>'] });
  const shown = process.env.PEOPLE_PICTURES, p = new Person({ folder }), check = checksOf(p);
  const env = { ...p.env }; for (const name of Object.keys(env)) if (name.startsWith('MOZ_MARIONETTE') || name === 'MOZ_REMOTE_ALLOW_SYSTEM_ACCESS') delete env[name];
  // Pictures as fast as the system gives them. What they show is for a person; here only that it stays open.
  const film = async (name, program = p.program, args = []) => {
    const own = spawn(program, args, { env, stdio: 'ignore' }); let over = null; own.once('exit', (code, signal) => { over = signal ?? code; }); const from = Date.now(), at = [];
    while (Date.now() - from < 7000) { at.push(Date.now() - from); try { p.hand.picture(join(shown, `${name}-${String(at.at(-1)).padStart(5, '0')}.png`)); } catch { /* Between two. */ } await sleep(60); }
    return { stayed: over === null, pictures: at.length };
  };
  await check('The first start, from the press to the welcome', async () => { const seen = await film('start-first'); p.kill(); await sleep(1500); return [seen.stayed, seen]; });

  await check('Tabs are made, and Vitre is closed', async () => { await p.open(); await sleep(1500); await p.visit(`${site}/`, 'Kept'); await p.run('v.host.startup.setReopens(true); await sleep(300);'); const tabs = await p.tabs; await p.close(); return [tabs.length === 2, tabs]; });
  await check('The second start asks nothing and has the tabs again', async () => { const seen = await film('start-second'); p.kill(); await sleep(1500); return [seen.stayed, seen]; });

  // The ad blocker reads its lists anew at each start until it had two quiet minutes to write them down ready
  // to use, and holds every page back meanwhile. Who used Vitre a little longer does not wait for it.
  await check('After a longer use the page is there soon', async () => { await p.open(); await sleep(170000); const tabs = await p.tabs; await p.close(); const seen = await film('start-later'); p.kill(); await sleep(1500); return [seen.stayed, { ...seen, tabs }]; });

  await check('A second copy of Vitre, in another folder, finds the same tabs', async () => {
    const other = new Person({ folder }); other.home = p.home; for (const [k, v] of Object.entries(p.env)) other.env[k] = v; await other.open(); await sleep(3000); const seen = { tabs: await other.tabs, profiles: await other.run('return PathUtils.profileDir.split("/").slice(-3).join("/");') }; other.see('second-copy');
    if (!seen.tabs.some(t => t.startsWith(site))) { await other.run(`const b = [...document.querySelectorAll('button')].find(x => x.checkVisibility() && /back|open/i.test(x.textContent)); return b?.textContent;`); await other.findWindow(); await other.hand.press('Return'); await until(async () => (await other.tabs).some(t => t.startsWith(site)), 8000); seen.after = await other.tabs; }
    await other.close(); return [(seen.after ?? seen.tabs).some(t => t.startsWith(site)), seen];
  });

  await check('The window has the name and the sign of Vitre for the system', async () => {
    await p.open(); await sleep(2500); const seen = { title: await p.run('return document.title;'), app: await p.run('return [Services.appinfo.name, Services.appinfo.remotingName ?? ""];') }; p.see('name'); await p.close(); return [/Vitre/.test(seen.app[0]), seen];
  });
  p.leave();
}
