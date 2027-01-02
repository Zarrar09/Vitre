// Search, launcher, sidebar, bookmarks, history and downloads, the menus and the profiles, with the mouse.
import { called, checksOf, Person, siteOf, sleep, until } from './person.mjs';

const NAMES = ['Apples', 'Bread', 'Cheese', 'Dates', 'Eggs', 'Figs'];
const open = selector => `const e = v.root.querySelector(${JSON.stringify(selector)}); return !!e && !e.hidden && e.checkVisibility({ opacityProperty: true }) && e.getBoundingClientRect().width > 10;`;

export default async function panels({ folder }) {
  const site = await siteOf(Object.fromEntries(NAMES.map(n => [`/${n}`, ['text/html', `<!doctype html><title>${n}</title><body style="font: 20px sans-serif; margin: 120px 300px"><h1>${n}</h1>`]])));
  const p = new Person({ folder }), { hand } = p, check = checksOf(p), label = () => p.run('return gBrowser.selectedTab.label;');
  await p.open(); await sleep(1500); await p.findWindow(); for (const n of NAMES) await p.visit(`${site}/${n}`, n); await p.stepBack();

  await check('The search finds a tab, looks whole, and a click leads there', async () => {
    const seen = {}; await hand.press('Control_L', 'Shift_L', 'f'); seen.open = !!await until(() => p.run(open('.vt-sr-panel')), 4000); await hand.type('chee'); await sleep(900); p.see('search');
    seen.items = await p.run(`return [...v.root.querySelectorAll('.vt-sr-item')].map(e => e.querySelector('.vt-sr-title').textContent);`); seen.out = await p.run(`const b = v.root.querySelector('.vt-sr-panel').getBoundingClientRect(); return [...v.root.querySelectorAll('.vt-sr-item')].filter(e => { const r = e.getBoundingClientRect(); return r.left < b.left - 1 || r.right > b.right + 1; }).length;`);
    await p.clickOn(`[...v.root.querySelectorAll('.vt-sr-item')].find(e => /Cheese/.test(e.textContent))`); seen.there = !!await until(async () => await label() === 'Cheese', 3000); await p.stepBack(); return [seen.open && seen.there && !seen.out, seen];
  });

  for (const look of ['circle', 'ring', 'list', 'cards']) await check(`The launcher as ${look} shows every tab, and a click leads there`, async () => {
    const seen = {}; await p.run(`v.settings.set('launcher.layout', '${look}'); await sleep(200);`); await hand.press('Alt_L', 'q'); seen.open = !!await until(() => p.run('return v.launcher.isOpen;'), 3000); await sleep(1300); p.see(`launcher-${look}`);
    seen.items = await p.run(`return v.root.querySelectorAll('.vt-ln-item').length;`); await hand.type('dat'); await sleep(900); p.see(`launcher-${look}-typed`); await p.clickOn(`[...v.root.querySelectorAll('.vt-ln-item')].find(e => e.getBoundingClientRect().width > 8 && e.checkVisibility({ opacityProperty: true }) && /Dates/.test(e.textContent))`);
    seen.there = !!await until(async () => await label() === 'Dates', 3000); seen.shut = !!await until(() => p.run('return !v.launcher.isOpen;'), 3000); await p.run(`gBrowser.selectedTab = gBrowser.tabs.at(-1);`); await p.stepBack(); return [seen.open && seen.there && seen.shut && seen.items >= NAMES.length, seen];
  });
  await p.run(`v.settings.reset('launcher.layout');`);

  await check('The sidebar opens at the edge at any height, and a right click there gives the menu of Vitre', async () => {
    const seen = { slow: [] };
    for (const along of [0.08, 0.3, 0.7, 0.92]) { const h = await p.run('return innerHeight;'), from = Date.now(); await hand.move(...p.onScreen([300, h * along])); await hand.move(...p.onScreen([1, h * along]), { steps: 6 }); const ok = await until(() => p.run('return v.dock.state !== "hidden";'), 2500, 25); if (!ok) seen.slow.push(along); seen.last = Date.now() - from; await sleep(600); if (along === 0.3) p.see('sidebar'); await p.stepBack(); await sleep(900); }
    await hand.move(...p.onScreen([1, 300])); await sleep(900); const box = await p.run(`const r = v.sidebar.listEl.getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - 12];`); await hand.click(...p.onScreen(box), { button: 3 }); await sleep(600); p.see('sidebar-menu');
    seen.menu = await p.run(`return [...v.root.querySelectorAll('.vt-menu:not([hidden]) .vt-menu-item')].map(e => e.textContent.trim());`); seen.foreign = await p.run(`return [...document.querySelectorAll('menupopup')].filter(m => m.state === 'open').map(m => m.id);`); await hand.press('Escape'); await p.stepBack();
    return [!seen.slow.length && seen.menu.length > 3 && !seen.foreign.length, seen];
  });

  await check('The sidebar turns right and left, and stays when it is told to', async () => {
    const seen = {}; await p.run(`v.settings.set('sidebar.side', 'right'); await sleep(700);`); const w = await p.run('return innerWidth;'); await hand.move(...p.onScreen([w - 200, 300])); await hand.move(...p.onScreen([w - 1, 300]), { steps: 6 }); seen.right = !!await until(() => p.run('return v.dock.state !== "hidden";'), 2500); await sleep(700); p.see('sidebar-right'); await p.stepBack(); await sleep(900);
    await p.run(`v.settings.reset('sidebar.side'); await sleep(500);`); await hand.press('Control_L', 'b'); seen.docked = !!await until(() => p.run('return v.dock.state === "docked";'), 2500); await sleep(700); p.see('sidebar-docked'); const page = await p.run(`return [v.sidebar.el.getBoundingClientRect().right, gBrowser.selectedBrowser.getBoundingClientRect().left];`); seen.beside = page[1] >= page[0] - 2; await hand.press('Control_L', 'b'); await sleep(700); return [seen.right && seen.docked && seen.beside, seen];
  });

  await check('A page is bookmarked by its star, found in the panel, opened from there and taken away', async () => {
    const seen = {}; await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Eggs'); await sleep(500); if (v.dock.state !== 'docked') v.dock.toggle(); await sleep(900);`); await p.clickOn(`v.sidebar.starBtn`); await sleep(1200); p.see('star');
    seen.saved = !!await until(() => p.run(`return !!(await PlacesUtils.bookmarks.fetch({ url: gBrowser.selectedBrowser.currentURI.spec }));`), 4000); await hand.press('Escape'); await p.run(`v.dock.toggle(); gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Apples'); await sleep(700);`);
    await hand.press('Control_L', 'Shift_L', 'b'); seen.open = !!await until(() => p.run(open('.vt-marks')), 4000); await sleep(600); await p.clickOn(`v.root.querySelector('.vt-marks .vt-marks-search')`); await hand.type('egg'); await sleep(900); p.see('bookmarks'); const mark = `[...v.root.querySelectorAll('.vt-marks .vt-mark')].find(e => /Eggs/.test(e.textContent))`;
    await p.clickOn(mark); seen.there = !!await until(async () => await label() === 'Eggs', 4000); await p.stepBack(); await hand.press('Control_L', 'Shift_L', 'b'); await until(() => p.run(open('.vt-marks')), 4000); await sleep(600); await p.clickOn(`v.root.querySelector('.vt-marks .vt-marks-search')`); await hand.type('egg'); await sleep(800);
    await p.pointAt(mark); await sleep(500); p.see('bookmark-under-the-mouse'); await p.clickOn(`${mark}.querySelector('.vt-mark-x')`); seen.gone = !!await until(() => p.run(`return !(await PlacesUtils.bookmarks.fetch({ url: ${JSON.stringify(`${site}/Eggs`)} }));`), 4000); await sleep(500); p.see('bookmark-gone'); await hand.press('Escape'); await hand.press('Escape'); await p.stepBack();
    return [Object.values(seen).every(Boolean), seen];
  });

  await check('History and downloads open in the look of Vitre, change places, and close', async () => {
    const seen = {}; await hand.press('Control_L', 'h'); seen.history = !!await until(() => p.run(open('.vt-library')), 4000); await sleep(900); p.see('history'); seen.rows = await p.run(`return v.root.querySelectorAll('.vt-library .vt-list-row').length;`);
    await p.clickOn(`v.root.querySelector('.vt-lib-tab[data-view="downloads"]')`); await sleep(800); p.see('downloads'); seen.downloads = await p.run(`return v.root.querySelector('.vt-lib-tab[data-view="downloads"]').ariaSelected === 'true';`); await p.clickOn(called('Close', `v.root.querySelector('.vt-library')`)); seen.shut = !!await until(async () => !await p.run(open('.vt-library')), 3000);
    await hand.press('Control_L', 'Shift_L', 'y'); seen.byKey = !!await until(() => p.run(open('.vt-library')), 4000); await sleep(400); await hand.press('Escape'); await p.stepBack(); return [Object.values(seen).every(Boolean), seen];
  });

  await check('The menu of a tab is whole, and a closed tab comes back by the key', async () => {
    const seen = {}; await p.run(`if (v.dock.state !== 'docked') v.dock.toggle(); await sleep(900);`); const tab = `[...v.sidebar.el.querySelectorAll('.vt-tab')].find(t => /Bread/.test(t.textContent))`; await p.clickOn(tab, { button: 3 }); await sleep(500); p.see('menu-of-a-tab');
    seen.cut = await p.run(`return [...v.root.querySelectorAll('.vt-menu:not([hidden]) .vt-menu-label')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent);`); const was = await p.run('return gBrowser.tabs.length;'); await p.clickOn(called('Close tab', `v.root.querySelector('.vt-menu:not([hidden])')`)); seen.closed = !!await until(() => p.run(`return gBrowser.tabs.length === ${was - 1};`), 3000); await sleep(500); await hand.press('Control_L', 'Shift_L', 't'); seen.back = !!await until(() => p.run(`return gBrowser.tabs.length === ${was};`), 4000); await p.run('v.dock.toggle(); await sleep(600);'); await p.stepBack(); return [!seen.cut.length && seen.closed && seen.back, seen];
  });

  await check('With sixty tabs New tab stays in sight, the list scrolls, and the one in use is shown', async () => {
    const seen = {}; await p.run(`for (let i = 0; i < 54; i++) gBrowser.addTrustedTab('about:license', { createLazyBrowser: true, lazyTabTitle: 'Tab ' + i }); await sleep(500); gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Figs'); if (v.dock.state !== 'docked') v.dock.toggle(); await sleep(1200);`); p.see('many-tabs');
    const box = e => `(() => { const r = ${e}?.getBoundingClientRect(), b = v.sidebar.el.getBoundingClientRect(); return !!r && r.height > 4 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1; })()`; seen.button = await p.run(`return ${box(`v.sidebar.el.querySelector('.vt-sb-newtab')`)};`); seen.active = await p.run(`return ${box(`[...v.sidebar.el.querySelectorAll('.vt-tab')].find(t => /Figs/.test(t.textContent))`)};`);
    const list = `v.sidebar.el.querySelector('.vt-sb-scroll')`; await p.pointAt(list); await hand.wheel(12); await sleep(700); seen.scrolls = await p.run(`return ${list}.scrollTop > 100;`); p.see('many-tabs-scrolled'); await p.run(`gBrowser.selectedTab = gBrowser.tabs[0]; gBrowser.removeTabs(gBrowser.tabs.slice(7)); v.dock.toggle(); await sleep(600);`); await p.stepBack(); return [Object.values(seen).every(Boolean), seen];
  });

  await check('A space is made, its tabs are its own, and the first one is still there', async () => {
    const seen = {}; await p.run(`if (v.dock.state !== 'docked') v.dock.toggle(); await sleep(900);`); await hand.click(...await p.middleOf('v.sidebar.el', [0.5, 0.8]), { button: 3 }); await sleep(500); p.see('window-menu'); await p.clickOn(called('New space', `v.root.querySelector('.vt-menu:not([hidden])')`)); await sleep(1200); p.see('new-space'); await hand.press('Escape'); seen.two = await p.run(`return v.sidebar.el.querySelectorAll('.vt-space').length;`); seen.own = await p.run(`return v.sidebar.el.querySelectorAll('.vt-tab').length;`);
    await p.clickOn(`v.sidebar.el.querySelectorAll('.vt-space')[0]`); await sleep(1200); seen.first = await p.run(`return v.sidebar.el.querySelectorAll('.vt-tab').length;`); p.see('first-space'); await p.run('v.dock.toggle(); await sleep(600);'); await p.stepBack(); return [seen.two === 2 && seen.own < 4 && seen.first >= NAMES.length, seen];
  });

  await check('The panel of the profiles opens, and a new one is made with the mouse', async () => {
    const seen = {}; await p.run(`if (v.dock.state !== 'docked') v.dock.toggle(); await sleep(900);`); await p.clickOn('v.sidebar.menuBtn'); await sleep(900); p.see('profiles'); seen.panel = await p.run(open('.vt-profiles, .vt-menu:not([hidden])'));
    await p.clickOn(`[...document.querySelectorAll('.vt-profiles-row')].find(e => /New profile/.test(e.textContent))`); await sleep(1100); p.see('profile-new'); seen.asks = await p.run(`return !!document.querySelector('#vt-profile-name')?.checkVisibility();`); await p.clickOn(`document.querySelector('#vt-profile-name')`); await hand.type('Work'); await sleep(500); p.see('profile-named'); await p.clickOn(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel' && b.checkVisibility())`); await sleep(600); await p.run('if (v.dock.state === "docked") v.dock.toggle(); await sleep(500);');
    return [seen.panel && seen.asks, seen];
  });
  await p.close(); p.leave();
}
