// Two, three and four pages side by side, opened, moved, used and closed with the mouse and the keys.
import { checksOf, Person, siteOf, sleep, until } from './person.mjs';

const NAMES = ['One', 'Two', 'Three', 'Four', 'Five'], COLOURS = ['#fde3cf', '#d7ecd9', '#d9e4f7', '#f0dcf2', '#f6efc4'];

export default async function tiles({ folder }) {
  const site = await siteOf(Object.fromEntries(NAMES.map((n, i) => [`/${n}`, ['text/html', `<!doctype html><title>${n}</title><body style="background: ${COLOURS[i]}; font: 20px sans-serif; margin: 90px; height: 3000px"><h1>${n}</h1><input id="w">`]])));
  const p = new Person({ folder }), { hand } = p, check = checksOf(p);
  await p.open(); await sleep(1500); await p.findWindow(); for (const n of NAMES) await p.visit(`${site}/${n}`, n); await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'One'); await sleep(400);`); await p.stepBack();
  const order = () => p.run('return (gBrowser.activeSplitView?.tabs ?? []).map(t => t.label);');
  const boxes = () => p.run(`return (gBrowser.activeSplitView?.tabs ?? []).map(t => { const r = document.getElementById(t.linkedPanel).getBoundingClientRect(); return [t.label, Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; });`);
  const middle = async (name, along = [0.5, 0.6]) => { const [, x, y, w, h] = (await boxes()).find(b => b[0] === name); return p.onScreen([x + w * along[0], y + h * along[1]]); };
  const apart = all => all.every(([, x, y, w, h], i) => w > 150 && h > 150 && all.slice(i + 1).every(([, a, b, c, d]) => x + w <= a + 1 || a + c <= x + 1 || y + h <= b + 1 || b + d <= y + 1));
  const sidebar = () => p.run('return v.dock.state;');

  await check('A page comes beside another, and then a third and a fourth, by the key and a click', async () => {
    const seen = {};
    for (const [i, name] of ['Two', 'Three', 'Four'].entries()) {
      await hand.press('Alt_L', 's'); if (!await until(() => p.run(`return !!v.root.querySelector('.vt-split:not([hidden]) .vt-split-ask');`), 4000)) return [false, { ...seen, at: name }]; await sleep(700); p.see(`split-asks-${i + 2}`);
      await p.clickOn(`[...v.root.querySelectorAll('.vt-split-list .vt-list-main')].find(e => e.textContent.includes(${JSON.stringify(name)}))`); await until(async () => (await order()).length === i + 2, 4000); await sleep(900); seen[i + 2] = [await order(), apart(await boxes())]; p.see(`split-${i + 2}`);
    }
    return [seen[4][0].length === 4 && Object.values(seen).every(([, ok]) => ok), seen];
  });

  await check('The page under the mouse is the one in use, and the sidebar stays away', async () => {
    const seen = { sidebar: [] };
    for (const name of ['Four', 'Two', 'Three', 'One']) { await hand.move(...await middle(name)); seen[name] = !!await until(() => p.run(`return gBrowser.selectedTab.label === '${name}';`), 2500); seen.sidebar.push(await sidebar()); }
    return [NAMES.slice(0, 4).every(n => seen[n]) && seen.sidebar.every(s => s === 'hidden'), seen];
  });

  await check('Words go where the press went, and the wheel scrolls that page alone', async () => {
    const seen = {}; await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Two'); await sleep(400);`); await hand.move(...await middle('Two')); await sleep(500); await hand.click(...await p.middleOnPage('#w')); await hand.type('hello'); await sleep(300); seen.typed = await p.page(`return document.querySelector('#w').value;`);
    await hand.move(...await middle('Two')); await hand.wheel(4); await sleep(700); seen.scrolled = await p.page('return scrollY;'); await hand.move(...await middle('Three')); await sleep(700); seen.other = await p.page('return [document.title, scrollY];'); p.see('split-used');
    return [seen.typed === 'hello' && seen.scrolled > 50 && seen.other.join() === 'Three,0', seen];
  });

  await check('Alt and the arrows move a page about, and Alt+W goes on to the next', async () => {
    const seen = { was: await order() }; await hand.move(...await middle('One')); await sleep(600); await hand.press('Alt_L', 'Right'); await sleep(900); seen.right = await order(); await hand.press('Alt_L', 'Down'); await sleep(900); seen.down = await order(); p.see('split-moved');
    const at = await p.run('return gBrowser.selectedTab.label;'); await hand.press('Alt_L', 'w'); await sleep(600); seen.next = [at, await p.run('return gBrowser.selectedTab.label;')]; seen.whole = apart(await boxes());
    return [seen.right.join() !== seen.was.join() && seen.down.join() !== seen.right.join() && seen.next[0] !== seen.next[1] && seen.whole, seen];
  });

  await check('The line between two pages is dragged, and both take their new size', async () => {
    const seen = {}, was = await boxes(), left = was.find(b => b[1] < 200), at = p.onScreen([left[1] + left[3] + 3, left[2] + left[4] / 2]); await hand.drag(at, [at[0] + 140, at[1]]); await sleep(900); const now = await boxes(); p.see('split-sized'); seen.by = now.find(b => b[0] === left[0])[3] - left[3]; seen.whole = apart(now); return [seen.by > 60 && seen.whole, seen];
  });

  await check('Home in a split shows the background, and a page is taken out of it', async () => {
    const seen = {}; await hand.press('Alt_L', 'x'); await sleep(900); seen.three = (await order()).length; await hand.press('Alt_L', 'x'); await sleep(900); seen.two = await order(); p.see('split-after-leaving');
    await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Five'); await sleep(400);`); await hand.press('Control_L', 't'); await sleep(1200); await hand.press('Alt_L', 's'); await sleep(1000); await p.clickOn(`[...v.root.querySelectorAll('.vt-split-list .vt-list-main')].find(e => e.textContent.includes('Five'))`); await sleep(1300); seen.home = await boxes(); p.see('split-with-home'); return [seen.three === 3 && seen.home.length === 2 && apart(seen.home), seen];
  });

  await check('Closing one of two pages gives the other the whole window', async () => {
    await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label !== 'Five' && t.splitview === gBrowser.activeSplitView); await sleep(300);`); await hand.press('Control_L', 'w'); await sleep(1200); const seen = await p.run(`const r = gBrowser.selectedBrowser.getBoundingClientRect(); return { label: gBrowser.selectedTab.label, wide: Math.round(r.width / innerWidth * 100), split: !!gBrowser.activeSplitView };`); p.see('split-over'); return [seen.wide > 95 && !seen.split, seen];
  });
  await p.close(); p.leave();
}
