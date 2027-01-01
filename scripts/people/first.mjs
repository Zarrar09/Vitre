// The first minutes of somebody new: the very first start, without anything that looks on, and then the
// tour, from its first page to its last with the mouse.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { checksOf, Person, sleep, until } from './person.mjs';

export default async function first({ folder }) {
  const shown = process.env.PEOPLE_PICTURES, p = new Person({ folder }), check = checksOf(p);
  await check('The very first start makes a profile and a place in the app menu, and stays open', async () => {
    const env = { ...p.env }; for (const name of Object.keys(env)) if (name.startsWith('MOZ_MARIONETTE') || name === 'MOZ_REMOTE_ALLOW_SYSTEM_ACCESS') delete env[name];
    const own = spawn(p.program, [], { env, stdio: 'ignore' }); let over = null; own.once('exit', (code, signal) => { over = signal ?? code; });
    for (const s of [1, 2, 3, 5, 9]) { await sleep(s === 1 ? 1000 : 1500 * (s > 3 ? 2 : 1)); p.hand.picture(join(shown, `first-${s}.png`)); }
    const entry = await until(() => existsSync(join(p.home, '.local/share/applications/vitre.desktop')), 15000), profiles = existsSync(p.profileRoot) ? readdirSync(p.profileRoot) : [];
    const stayed = over === null; p.kill(); await sleep(1500);
    return [stayed && entry && profiles.includes('profiles.ini'), { stayed, over, entry, profiles }];
  });
  p.leave();

  const q = new Person({ folder }), tries = checksOf(q); await q.open(); await sleep(1500);
  await tries('The tour goes from its first page to its last with the mouse', async () => {
    await q.findWindow(); const seen = [], at = () => q.run('return v.welcome ? v.welcome.chapter : "closed";');
    await q.run('v.openWelcome(); await sleep(1200);');
    for (let i = 0; i < 60; i++) {
      const now = await at(); if (now === 'closed') break;
      if (seen.at(-1) !== now) { seen.push(now); await sleep(1200); q.hand.picture(join(shown, `tour-${String(seen.length).padStart(2, '0')}-${now}.png`)); }
      const goes = `['.vt-tour-next', '.vt-tour-begin', '.vt-tour .vt-tool-primary'].map(s => [...document.querySelectorAll(s)].find(e => { const r = e.getBoundingClientRect(); return r.width > 4 && e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })).find(Boolean)`;
      if (!await q.run(`return !!${goes};`)) { await sleep(400); continue; }
      const step = () => q.run('return v.welcome ? v.welcome.chapter + v.welcome.task : "closed";'), was = await step(); await q.clickOn(goes); await until(async () => await step() !== was, 6000); await sleep(900);
    }
    return [await at() === 'closed' && seen.length > 8, seen];
  });
  await q.close(); q.leave();
}
