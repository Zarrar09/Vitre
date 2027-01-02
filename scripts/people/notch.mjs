// The notch, as somebody uses it all day: a new tab, music, pinned tabs, files, a timer, notes and the pet.
import { called, checksOf, Person, siteOf, sleep, until } from './person.mjs';

// A tone, as a file of sound.
function toneOf(seconds, rate = 8000) {
  const data = Buffer.alloc(seconds * rate * 2), head = Buffer.alloc(44);
  for (let i = 0; i < seconds * rate; i++) data.writeInt16LE(Math.round(6000 * Math.sin(i * 440 * 2 * Math.PI / rate)), i * 2);
  head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}
const RADIO = `<!doctype html><title>Radio</title><body style="font: 20px sans-serif; margin: 120px 300px"><button id="play" style="font: inherit">Play</button><audio id="a" loop src="/tone.wav"></audio><script>
  const songs = ['First song', 'Second song'], session = navigator.mediaSession; let at = 0;
  const tell = () => { document.title = songs[at]; session.metadata = new MediaMetadata({ title: songs[at], artist: 'Somebody' }); }, go = by => () => { at = (at + by) % 2; tell(); };
  play.onclick = () => { a.play(); tell(); }; session.setActionHandler('nexttrack', go(1)); session.setActionHandler('previoustrack', go(1));</script>`;

export default async function notch({ folder }) {
  const site = await siteOf({
    '/': ['text/html', '<!doctype html><title>Paper</title><body style="font: 20px sans-serif; margin: 120px 300px"><h1>Paper</h1><a id="file" href="/file">A file</a>'],
    '/radio': ['text/html', RADIO], '/tone.wav': ['audio/wav', toneOf(4)],
    '/file': (req, res) => { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="a song.bin"' }); res.end(Buffer.alloc(400000, 7)); },
  });
  const p = new Person({ folder }), { hand } = p, check = checksOf(p);
  await p.open(); await sleep(1500); await p.findWindow();
  const count = () => p.run('return { tabs: gBrowser.tabs.length, windows: [...Services.wm.getEnumerator("navigator:browser")].length, private: PrivateBrowsingUtils.isWindowPrivate(window), home: document.documentElement.hasAttribute("data-vt-home") };');
  const kind = () => p.run(`return v.root.querySelector('.vt-notch .vt-island-body:not(.vt-island-leaving)')?.dataset.kind;`);
  const card = () => p.run(`const c = v.root.querySelector('.vt-island-card'); return c && !c.hidden && c.getBoundingClientRect().width > 20 ? c.textContent.trim().replace(/\\s+/g, ' ').slice(0, 160) || 'empty' : null;`);
  await p.visit(`${site}/`, 'Paper'); await p.stepBack();

  await check('The notch opens under the mouse, and the sidebar does not', async () => {
    await p.pointAt(`v.root.querySelector('.vt-notch')`); await sleep(1800); const now = await kind(), dock = await p.run('return v.dock.state;'); p.see('notch-open'); await p.stepBack();
    return [now === 'peek' && dock === 'hidden' && (await kind()) !== 'peek', { now, dock, after: await kind() }];
  });

  await check('Each place that makes a new tab makes one, and a normal one', async () => {
    const seen = {};
    for (const [name, make] of Object.entries({
      notch: () => p.inNotch('[data-act="new"]'), keys: () => hand.press('Control_L', 't'),
      sidebar: async () => { await p.run('if (v.dock.state !== "docked") v.dock.toggle(); await sleep(900);'); await p.clickOn(called('New tab', 'v.sidebar.el')); },
    })) {
      await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Paper'); await sleep(500);`); const was = await count(); await make(); await sleep(1500); const now = await count();
      seen[name] = [now.tabs - was.tabs, now.windows, now.private, now.home]; p.see(`new-tab-${name}`);
    }
    await p.run('if (v.dock.state === "docked") v.dock.toggle(); await sleep(700);'); await p.stepBack();
    return [Object.values(seen).every(([tabs, windows, secret, home]) => tabs === 1 && windows === 1 && !secret && home), seen];
  });

  await check('Music goes on in the notch, where it is paused, goes on and skips', async () => {
    const seen = {}; await p.visit(`${site}/radio`, 'Radio'); await hand.click(...await p.middleOnPage('#play')); seen.heard = !!await until(() => p.run('return gBrowser.selectedTab.soundPlaying;'), 20000);
    await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Paper');`); await p.stepBack(); await sleep(1200); p.see('music-at-rest');
    const sounds = () => p.run(`return gBrowser.tabs.find(t => /song/.test(t.label))?.soundPlaying ?? false;`), label = () => p.run(`return gBrowser.tabs.find(t => /song/.test(t.label))?.label;`);
    // The mouse that rests on the notch is on the music, whose card opens by that alone.
    await p.pointAt(`v.root.querySelector('.vt-notch')`); seen.card = await until(async () => /song/.test(await card()) && card(), 5000); await sleep(700); p.see('music-card');
    await p.clickOn(called('Pause', `v.root.querySelector('.vt-island-card')`)); seen.paused = !!await until(async () => !await sounds(), 9000);
    await p.clickOn(called('Play', `v.root.querySelector('.vt-island-card')`)); seen.again = !!await until(sounds, 9000);
    await p.clickOn(called('Next', `v.root.querySelector('.vt-island-card')`)); seen.next = !!await until(async () => (await label()) === 'Second song', 4000);
    await p.clickOn(called('Pause', `v.root.querySelector('.vt-island-card')`)); await p.stepBack(); seen.left = !!await until(() => p.run(`return !v.root.querySelector('.vt-notch .vt-island-body:not(.vt-island-leaving) .vt-island-tab');`), 15000); p.see('music-over');
    return [Object.values(seen).every(Boolean), seen];
  });

  await check('A tab is pinned to the notch from its menu, and a click there leads to it', async () => {
    const seen = {}; await p.run('if (v.dock.state !== "docked") v.dock.toggle(); await sleep(900);');
    await p.clickOn(`[...v.sidebar.el.querySelectorAll('.vt-tab')].find(t => /Paper/.test(t.textContent))`, { button: 3 }); await sleep(500); p.see('tab-menu'); await p.clickOn(called('Pin to the notch')); await sleep(500);
    await p.run('v.dock.toggle(); await sleep(700);'); await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label !== 'Paper');`); await p.stepBack(); const before = await count(); p.see('pinned-at-rest');
    await p.inNotch('.vt-island-pin, .vt-island-tab'); seen.there = !!await until(() => p.run(`return gBrowser.selectedTab.label === 'Paper';`), 3000); seen.same = (await count()).tabs === before.tabs; await p.stepBack();
    return [seen.there && seen.same, seen];
  });

  await check('A download is seen in the notch, its tick goes by itself, and the list opens by a click only', async () => {
    const seen = {}, sign = () => p.run(`return v.root.querySelector('[data-widget="downloads"]')?.dataset.download ?? v.root.querySelector('.vt-notch .vt-island-body:not(.vt-island-leaving)')?.dataset.kind;`);
    await hand.click(...await p.middleOnPage('#file')); const states = []; for (const end = Date.now() + 9000; Date.now() < end; await sleep(250)) { const s = await kind(); if (states.at(-1) !== s) states.push(s); } seen.states = states.join(); p.see('download-after');
    await p.inNotch('[data-widget="downloads"]', { press: false }); await sleep(1500); seen.byResting = await card(); await p.stepBack();
    await p.inNotch('[data-widget="downloads"]'); await sleep(900); seen.card = await card(); seen.sign = await sign(); p.see('downloads-card'); await hand.press('Escape'); await p.stepBack(); seen.shut = !await card();
    return [!seen.byResting && /a song/.test(seen.card) && seen.shut, seen];
  });

  await check('A timer runs on the notch, and is stopped in its card', async () => {
    const seen = {}; await p.inNotch('[data-widget="timer"]'); await sleep(900); p.see('timer-card'); await p.clickOn(called('1 min')); await sleep(1500); await p.stepBack(); await sleep(800); p.see('timer-at-rest');
    seen.runs = await p.run('return !!v.notchTools.timer;') && await p.run(`return v.root.querySelector('.vt-notch').textContent.trim();`);
    await p.inNotch('[data-widget="timer"]').catch(() => p.clickOn(`v.root.querySelector('.vt-notch')`)); await sleep(900); p.see('timer-runs'); seen.buttons = await p.run(`return [...v.root.querySelectorAll('.vt-island-card button')].map(b => b.textContent.trim() || b.title);`);
    await p.clickOn(`[...v.root.querySelectorAll('.vt-island-card button')].find(b => /^(Cancel|Stop|Reset|End)/.test(b.textContent.trim() || b.title))`); await sleep(700); seen.after = await p.run(`return [...v.root.querySelectorAll('.vt-island-card button')].map(b => b.textContent.trim() || b.title);`); await hand.press('Escape'); await p.stepBack();
    return [seen.buttons.length && seen.after.join() !== seen.buttons.join(), seen];
  });

  await check('Notes takes ink and words, is moved by its head, and keeps what is in it', async () => {
    const seen = {}, pad = `v.root.querySelector('.vt-pad')`, box = () => p.run(`const r = ${pad}.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round);`);
    await p.inNotch('[data-widget="note"]'); await sleep(1200); p.see('notes-new'); await p.clickOn(called('Pen', pad)); const at = (x, y) => p.middleOf(pad, [x, y]);
    await hand.drag(await at(0.2, 0.45), await at(0.6, 0.55)); await hand.drag(await at(0.6, 0.42), await at(0.3, 0.62)); await sleep(500); p.see('notes-ink');
    await p.clickOn(called('Text', pad)); await hand.click(...await at(0.3, 0.72)); await sleep(300); await hand.type('milk and bread'); await sleep(700); p.see('notes-words'); seen.words = await p.run(`return ${pad}.querySelector('.vt-pad-write')?.value ?? null;`);
    const was = await box(); await hand.drag(await p.middleOf(`${pad}.querySelector('.vt-window-head')`, [0.45, 0.4]), p.onScreen([was[0] + was[2] * 0.45 - 120, was[1] + 80])); await sleep(500); const now = await box(); seen.moved = [now[0] - was[0], now[1] - was[1]];
    await p.clickOn(called('Close', pad)); seen.shut = !!await until(() => p.run('return !v.pad.isOpen;'), 3000); await hand.press('Alt_L', 'p'); seen.back = !!await until(() => p.run('return v.pad.isOpen;'), 3000); await sleep(900); p.see('notes-again'); await p.clickOn(called('Close', pad)); await sleep(600); await p.stepBack();
    return [Math.abs(seen.moved[0]) > 60 && seen.words === 'milk and bread' && seen.shut && seen.back, seen];
  });

  await check('The pet is stroked and fed, and its hearts go away again', async () => {
    const seen = { most: 0 }, hearts = () => p.run(`return v.root.querySelectorAll('.vt-pet-heart').length;`), [x, y] = await p.middleOf(`v.root.querySelector('.vt-pet')`);
    for (let i = 0; i < 14; i++) { await hand.move(x + (i % 2 ? 7 : -7), y, { steps: 5 }); seen.most = Math.max(seen.most, await hearts()); if (i === 9) p.see('pet-stroked'); }
    seen.opened = await kind(); await p.stepBack(); await sleep(3000); seen.left = await hearts(); await hand.click(x, y); await sleep(400); p.see('pet-fed'); await p.stepBack();
    return [seen.most > 0 && seen.most < 12 && seen.left === 0, seen];
  });

  await check('An extension opens from the notch, and a press beside it closes it', async () => {
    const seen = {}; await p.inNotch('[data-widget="extensions"]'); await sleep(900); seen.card = await card(); p.see('extensions-card');
    await p.clickOn(`[...v.root.querySelectorAll('.vt-island-card .vt-list-main')].find(e => /uBlock/.test(e.textContent))`); const open = () => p.run(`return [...document.querySelectorAll('panel')].some(e => e.state === 'open' && e.querySelector('browser'));`);
    seen.open = !!await until(open, 6000); await sleep(1500); p.see('extension-open'); await hand.click(...p.onScreen([1000, 760])); seen.shut = !!await until(async () => !await open(), 4000); await p.stepBack();
    return [/uBlock/.test(seen.card) && seen.open && seen.shut, seen];
  });

  await check('The card of the clock and the bookmarks open from the notch', async () => {
    const seen = {}; await p.inNotch('[data-widget="clock"]'); await sleep(800); seen.clock = await card(); p.see('clock-card'); await hand.press('Escape'); await p.stepBack();
    await p.inNotch('[data-act="bookmarks"]'); await sleep(900); seen.marks = await p.run(`return !v.root.querySelector('.vt-marks')?.hidden;`); p.see('bookmarks-from-notch'); await hand.press('Escape'); await p.stepBack();
    return [seen.clock && seen.marks, seen];
  });
  await p.close(); p.leave();
}
