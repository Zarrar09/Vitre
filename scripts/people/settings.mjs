// The settings, page by page with the mouse: everything pressed that can be pressed, and looked at.
import { called, checksOf, Person, sleep, until } from './person.mjs';

const PAGES = ['Appearance', 'Layout', 'Notch', 'Tabs', 'Windows', 'Animations', 'Shortcuts', 'About'];
// On the page that shows: what sticks out of its row, and words that are cut off without the three dots.
const WRONG = `(() => { const out = [], page = [...v.root.querySelectorAll('.vt-st-page')].find(p => p.checkVisibility() && p.getBoundingClientRect().width > 50); if (!page) return ['no page'];
  for (const row of page.querySelectorAll('.vt-st-row')) { const box = row.getBoundingClientRect(); if (!box.height) continue;
    for (const el of row.querySelectorAll('*')) { const r = el.getBoundingClientRect(); if (!r.width || !el.checkVisibility({ opacityProperty: true }) || el.closest('.vt-visually-hidden')) continue;
      if (r.left < box.left - 2 || r.right > box.right + 2) out.push('out of its row: ' + (row.dataset.key ?? row.textContent.slice(0, 30)) + ' ' + el.className); }
    for (const el of row.querySelectorAll('.vt-st-label, .vt-st-help, .vt-st-seg span, button')) if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth && getComputedStyle(el).display !== 'inline') out.push('cut off: ' + el.textContent.slice(0, 40)); }
  return [...new Set(out)].slice(0, 8); })()`;

export default async function settings({ folder }) {
  const p = new Person({ folder }), { hand } = p, check = checksOf(p);
  await p.open(); await sleep(1500); await p.findWindow();
  const shown = name => p.run(`return v.settingsPage.isOpen && [...v.root.querySelectorAll('.vt-st-page')].find(e => e.checkVisibility() && e.getBoundingClientRect().width > 50)?.getAttribute('aria-label') === ${JSON.stringify(name)};`);
  await hand.press('Control_L', 'comma'); if (!await until(() => p.run('return v.settingsPage.isOpen;'), 4000)) await p.run('v.openSettings();'); await sleep(1200); p.see('settings-home');

  for (const name of PAGES) await check(`Settings, ${name}: opens by a click, every choice answers the mouse, nothing sticks out`, async () => {
    const seen = {}; if (name === PAGES[0]) await p.clickOn(`[...v.root.querySelectorAll('.vt-st-tile')].find(t => t.textContent.includes('Appearance'))`); else await p.clickOn(`[...v.root.querySelectorAll('.vt-st-navitem')].find(t => t.textContent.trim() === ${JSON.stringify(name)})`);
    seen.opens = !!await until(() => shown(name), 4000); await sleep(700); p.see(`settings-${name.toLowerCase()}`); seen.wrong = await p.run(`return ${WRONG};`);
    // Each row: one choice that is not the one it has, and then back to what it was.
    const keys = await p.run(`const page = [...v.root.querySelectorAll('.vt-st-page')].find(e => e.checkVisibility() && e.getBoundingClientRect().width > 50); return [...page.querySelectorAll('.vt-st-row[data-key]')].filter(r => r.getBoundingClientRect().height && r.querySelector('.vt-st-seg, .vt-st-switch')).map(r => r.dataset.key);`);
    const deaf = []; seen.pressed = 0;
    for (const key of keys) {
      const row = `v.root.querySelector('.vt-st-row[data-key="${key}"]')`, was = await p.run(`return v.settings.get(${JSON.stringify(key)});`);
      if (!await p.run(`const r = ${row}; if (!r?.getBoundingClientRect().height) return false; r.scrollIntoView({ block: 'center' }); await sleep(120); return true;`)) continue;
      await p.clickOn(`(${row}.querySelector('.vt-st-switch') ?? [...${row}.querySelectorAll('.vt-st-seg')].find(s => !s.querySelector('input').checked))`); seen.pressed++;
      if (!await until(() => p.run(`return v.settings.get(${JSON.stringify(key)}) !== ${JSON.stringify(was)};`), 1500)) deaf.push(key);
      await p.run(`v.settings.set(${JSON.stringify(key)}, ${JSON.stringify(was)}); await sleep(60);`);
      if (!await p.run('return v.settingsPage.isOpen;')) { deaf.push(`${key} closed the settings`); break; }
    }
    return [seen.opens && !seen.wrong.length && !deaf.length, { ...seen, deaf }];
  });

  await check('Every theme, accent and background is put on by a click', async () => {
    const seen = {}; await p.clickOn(`[...v.root.querySelectorAll('.vt-st-navitem')].find(t => t.textContent.trim() === 'Appearance')`); await sleep(600);
    const all = (selector, key) => p.run(`return v.root.querySelectorAll(${JSON.stringify(selector)}).length;`).then(async n => {
      const values = new Set();
      for (let i = 0; i < n; i++) {
        const at = `v.root.querySelectorAll(${JSON.stringify(selector)})[${i}]`; if (await p.run(`const e = ${at}; return !e?.getBoundingClientRect().width || /photo/i.test(e.textContent + e.title + e.ariaLabel);`)) continue;
        await p.run(`${at}.scrollIntoView({ block: 'center' }); await sleep(100);`); await p.clickOn(at); await sleep(350); if (await p.run(`return ${at}?.textContent.trim() === 'Colour';`)) { await sleep(500); await hand.press('Escape'); await sleep(200); } values.add(JSON.stringify(await p.run(`return ${key};`))); p.see(`look-${selector.replace(/\W+/g, '')}-${i}`);
      }
      return values.size;
    });
    seen.presets = await all('.vt-st-preset', `['appearance.sidebarGlass', 'appearance.tint', 'appearance.opacity', 'appearance.transparency'].map(k => v.settings.get(k))`);
    seen.accents = await all('.vt-st-row[data-key="appearance.accent"] .vt-st-swatch', `v.settings.get('appearance.accent')`); seen.backgrounds = await all('.vt-st-bg', `v.settings.get('appearance.background')`);
    for (const theme of ['light', 'dark']) { await p.run(`v.settings.set('appearance.theme', ${JSON.stringify(theme)}); await sleep(900);`); p.see(`settings-in-${theme}`); }
    await p.run(`for (const k of ['appearance.theme', 'appearance.accent', 'appearance.background', 'appearance.sidebarGlass', 'appearance.tint', 'appearance.opacity', 'appearance.transparency']) v.settings.reset(k); await sleep(400);`);
    return [seen.presets >= 3 && seen.accents >= 9 && seen.backgrounds >= 5, seen];
  });

  await check('Corners at every size keep what is in them, in the settings and the sidebar', async () => {
    const seen = {};
    for (const radius of [0, 16, 24]) { await p.run(`v.settings.set('appearance.radius', ${radius}); await sleep(500);`); seen[radius] = await p.run(`return ${WRONG};`); p.see(`corners-${radius}`); }
    await p.run(`v.settings.reset('appearance.radius');`); return [Object.values(seen).every(w => !w.length), seen];
  });

  await check('A new key is taken by pressing it, and it works', async () => {
    const seen = {}; await p.clickOn(`[...v.root.querySelectorAll('.vt-st-navitem')].find(t => t.textContent.trim() === 'Shortcuts')`); await sleep(600); const at = `v.root.querySelector('.vt-st-row[data-key="hotkeys.pad"] .vt-st-hotkey')`;
    await p.run(`${at}.scrollIntoView({ block: 'center' });`); await p.clickOn(at); await sleep(400); await hand.press('Alt_L', 'o'); await sleep(500); seen.key = await p.run(`return v.settings.get('hotkeys.pad');`);
    await p.clickOn(called('Close settings')); seen.shut = !!await until(() => p.run('return !v.settingsPage.isOpen;'), 3000); await sleep(600); await hand.press('Alt_L', 'o'); seen.opens = !!await until(() => p.run('return v.pad.isOpen;'), 3000); await p.run(`v.pad.close(); v.settings.reset('hotkeys.pad');`);
    return [seen.key === 'Alt+O' && seen.shut && seen.opens, seen];
  });

  await check('The search of the settings finds a row, and a press is heard right after they close', async () => {
    const seen = {}; await hand.press('Control_L', 'comma'); await until(() => p.run('return v.settingsPage.isOpen;'), 4000); await sleep(900); await p.clickOn(`v.root.querySelector('.vt-st-search')`); await hand.type('corner'); await sleep(900); p.see('settings-search');
    seen.rows = await p.run(`return [...v.root.querySelectorAll('.vt-st-row')].filter(r => r.checkVisibility() && r.getBoundingClientRect().height > 4).map(r => r.dataset.key ?? r.textContent.slice(0, 20));`);
    await p.clickOn(called('Close settings')); await hand.press('Control_L', 't'); seen.tab = !!await until(() => p.run('return gBrowser.tabs.length > 1;'), 3000); return [seen.rows.includes('appearance.radius') && seen.rows.length < 8 && seen.tab, seen];
  });
  await p.close(); p.leave();
}
