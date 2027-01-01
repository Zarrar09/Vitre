// Bad luck and long days: Vitre is killed in the middle of things, a page crashes, and many tabs stay open.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checksOf, Person, siteOf, sleep, until } from './person.mjs';

const MINUTES = +(process.env.PEOPLE_MINUTES ?? 4);

export default async function lasting({ folder }) {
  const page = (req, res) => { const n = new URL(req.url, 'http://x').searchParams.get('n'); res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>Page ${n}</title><body style="font:18px sans-serif">${Array.from({ length: 400 }, (_, i) => `<p>${n}: line ${i}</p>`).join('')}<canvas width="600" height="400"></canvas><script>document.querySelector('canvas').getContext('2d').fillRect(0, 0, 300, 200)</script>`); };
  const site = await siteOf({ '/p': page }), p = new Person({ folder }), check = checksOf(p), url = n => `${site}/p?n=${n}`;
  const open = async n => p.run(`const t = gBrowser.addTrustedTab('${url(n)}'); for (let i = 0; i < 200 && t.label !== 'Page ${n}'; i++) await sleep(50); return t.label;`);
  const told = () => p.run('return gBrowser.tabs.map(t => JSON.parse(SessionStore.getTabState(t)).entries.at(-1)?.url ?? "");');
  await p.open(); await sleep(1500);

  // After it closed by accident Vitre asks what to bring back, and Enter is everything.
  const asks = () => until(() => p.run('return gBrowser.selectedBrowser.currentURI.spec === "about:sessionrestore" && !gBrowser.selectedTab.hasAttribute("busy");'), 10000);
  const enter = async () => { await p.findWindow(); await p.hand.press('Return'); return until(async () => (await told()).length >= 5, 10000); };
  // Firefox writes the session down every 15 seconds, and learns of what is in a tab as often. What is
  // killed before that finds the page that asks once more, with everything on it.
  const isWritten = () => until(() => p.run(`const at = PathUtils.join(PathUtils.profileDir, 'sessionstore-backups', 'recovery.jsonlz4'); if (!await IOUtils.exists(at)) return false; const open = (await IOUtils.readJSON(at, { decompress: true })).windows.flatMap(w => w.tabs.map(t => t.entries.at(-1)?.url)); return [1, 2, 3, 4, 5].every(n => open.some(url => url?.endsWith('/p?n=' + n)));`), 60000, 500);
  await check('Killed in the middle of things, it asks, and Enter brings back tabs, settings and bookmarks', async () => {
    for (let n = 1; n <= 5; n++) await open(n);
    await p.run(`v.settings.set('appearance.accent', '#e0559a'); await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: '${url(1)}', title: 'Kept' });`);
    const accent = await p.run(`return v.settings.get('appearance.accent');`);
    const from = Date.now(), written = await isWritten(), after = Math.round((Date.now() - from) / 1000);
    await p.kill(); await sleep(1500); await p.open(); const asked = await asks(), before = await p.before; await sleep(1000); p.hand.picture(join(process.env.PEOPLE_PICTURES, 'killed.png')); await enter();
    const now = await told(), kept = await p.run(`return [(await PlacesUtils.bookmarks.search('Kept')).length, v.settings.get('appearance.accent')];`);
    return [asked && [1, 2, 3, 4, 5].every(n => now.includes(url(n))) && kept[0] === 1 && kept[1] === accent, { asked, written, after: `${after} s`, now: now.length, kept, accent, before }];
  });

  await check('Killed three times in a row, it still asks, and has everything', async () => {
    const seen = [];
    for (let i = 0; i < 3; i++) { await sleep(1500); await p.kill(); await sleep(1000); await p.open(); seen.push(!!await asks()); }
    await sleep(1000); await enter(); const now = (await told()).length;
    const safe = await p.run('return Services.appinfo.inSafeMode;'), windows = await p.run('return [...Services.wm.getEnumerator(null)].length;');
    return [seen.every(Boolean) && now >= 5 && !safe && windows === 1, { asked: seen, now, safe, windows }];
  });

  await check('With the tabs from last time switched on, they come back without a question', async () => {
    await p.run('v.host.startup.setReopens(true); await sleep(1000);'); const written = await isWritten(); await p.kill(); await sleep(1000); await p.open();
    const back = await until(async () => { const now = await told(); return [1, 2, 3, 4, 5].every(n => now.includes(url(n))); }, 10000);
    return [written && back, { written, now: (await told()).length, before: await p.before }];
  });

  await check('A page that crashes takes nothing with it', async () => {
    const label = await open(77), pid = await p.run(`gBrowser.selectedTab = gBrowser.tabs.at(-1); await sleep(800); return gBrowser.selectedBrowser.browsingContext.currentWindowGlobal.osPid;`);
    execFileSync('kill', ['-KILL', String(pid)]);   // as the system does when memory runs out
    const down = await until(() => p.run('return gBrowser.selectedTab.hasAttribute("crashed") || gBrowser.selectedBrowser.currentURI.spec.startsWith("about:tabcrashed");'), 8000); await sleep(1500);
    p.hand.picture(join(process.env.PEOPLE_PICTURES, 'page-crashed.png'));
    await p.run('gBrowser.reloadTab(gBrowser.selectedTab);'); const back = await until(() => p.run('return gBrowser.selectedTab.label === "Page 77" && !gBrowser.selectedTab.hasAttribute("crashed");'), 10000);
    return [label === 'Page 77' && down && back, { down, back }];
  });

  await check('A full disk of settings is no end of it: broken files in the profile are left behind', async () => {
    const profile = await p.run('return PathUtils.profileDir;'); await p.close(); await sleep(1000);
    writeFileSync(join(profile, 'sessionstore.jsonlz4'), 'broken'); writeFileSync(join(profile, 'xulstore.json'), '{"broken');
    await p.open(); await sleep(3000);
    return [await p.run('return !!window.vitre && gBrowser.tabs.length > 0;'), `${(await told()).length} tabs`];
  });

  await check(`Thirty tabs, ${MINUTES} minutes of going from one to the other: nothing stops and memory stays level`, async () => {
    for (let n = 100; n < 130; n++) await open(n);
    const mb = () => p.run(`const i = await ChromeUtils.requestProcInfo(); return Math.round([i, ...i.children].reduce((s, c) => s + c.memory, 0) / 2 ** 20);`), at = [], end = Date.now() + MINUTES * 60000; let turns = 0, slow = 0;
    while (Date.now() < end) {
      for (let k = 0; k < 20; k++) {
        const ms = await p.run(`const from = performance.now(), t = gBrowser.tabs[${turns} % gBrowser.tabs.length]; gBrowser.selectedTab = t; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - from;`);
        slow = Math.max(slow, Math.round(ms)); turns++; if (k % 5 === 0) await p.run('v.dock.toggle(); await sleep(350); v.dock.toggle(); await sleep(350);'); else await sleep(120);
      }
      at.push(await mb());
    }
    const q = Math.max(1, at.length >> 2), mean = a => Math.round(a.reduce((s, x) => s + x, 0) / a.length), early = mean(at.slice(q, 2 * q)), late = mean(at.slice(-q)), errors = await p.run(`return Services.console.getMessageArray().map(m => m.message ?? String(m)).filter(m => /chrome:\\/\\/vitre\\//.test(m) && /rror/.test(m)).slice(-3);`);
    return [late < early * 1.15 + 40 && slow < 3000 && !errors.length, { turns, slowest: `${slow} ms`, early: `${early} MB`, late: `${late} MB`, errors }];
  });
  await p.close(); p.leave();
}
