// An ordinary day: the mouse at the edges, tabs, menus, text that is copied, files, and the window.
import { existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { checksOf, Person, siteOf, sleep, until } from './person.mjs';

const TEXT = ['text/html; charset=utf-8', `<!doctype html><title>Long read</title><style>body { font: 20px sans-serif; margin: 80px 260px } p { margin: 300px 0 }</style>
  <h1 id="word">Something</h1><a id="link" href="/other">Another page</a> <input id="field"> <a id="file" href="/a file">A file</a>${'<p>More to read.</p>'.repeat(20)}`];

export default async function day({ folder }) {
  const site = await siteOf({
    '/': TEXT, '/other': ['text/html', '<!doctype html><title>Other</title><h1>Other</h1>'],
    '/a file': (req, res) => { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="what came.bin"' }); res.end(Buffer.alloc(300000, 7)); },
  });
  const p = new Person({ folder }), { hand } = p, check = checksOf(p), wayland = process.env.PEOPLE_DESKTOP !== 'xfce';
  await p.open();
  await sleep(1500);
  const state = () => p.run('return { size: [innerWidth, innerHeight], state: windowState, full: fullScreen, dock: v.dock.state };');
  const menuOf = id => until(() => p.run(`return document.getElementById('${id}')?.state === 'open';`), 4000);

  await check('The window feels the mouse', async () => { const at = await p.findWindow(); return [Math.abs(at.scale - 1) < 0.05, { ...at, ...await state() }]; });

  await check('An address is typed and opened', async () => {
    // Who types right away needs the window to have the keyboard by itself.
    const keyboard = () => p.run(`return { window: Services.focus.activeWindow === window, in: document.activeElement?.id || document.activeElement?.localName };`);
    const before = await keyboard(); await hand.press('Control_L', 'l'); await sleep(500); await hand.type(`${site.slice(7)}/`); await hand.press('Return');
    const there = await until(async () => (await p.run('return gBrowser.selectedTab.label;')) === 'Long read', 10000);
    return [there, { url: await p.run('return gBrowser.currentURI.spec;'), before, after: await keyboard() }];
  });

  await check('The wheel scrolls a page', async () => {
    const [x, y] = p.onScreen([600, 400]); await hand.move(x, y); await hand.wheel(6); await sleep(700);
    const down = await p.page('return scrollY;'); await hand.wheel(-12); await sleep(900); const up = await p.page('return scrollY;');
    return [down > 100 && up === 0, `${down} down, ${up} after up`];
  });

  await check('A link opens in a new tab from the menu of the page', async () => {
    const before = (await p.tabs).length; await hand.click(...await p.middleOnPage('#link'), { button: 3 });
    const open = await menuOf('contentAreaContextMenu'); await sleep(300); await p.clickOn(`document.getElementById('context-openlinkintab')`);
    const more = await until(async () => (await p.tabs).length === before + 1, 5000), gone = await until(() => p.run(`return document.getElementById('contentAreaContextMenu').state === 'closed';`), 3000);
    return [open && more && gone, { open, more, gone }];
  });

  await check('A menu closes with a press beside it, and the next press arrives', async () => {
    await hand.click(...await p.middleOnPage('#word'), { button: 3 }); const open = await menuOf('contentAreaContextMenu'); await sleep(300);
    await hand.click(...p.onScreen([900, 600])); const gone = await until(() => p.run(`return document.getElementById('contentAreaContextMenu').state === 'closed';`), 3000); await sleep(200);
    await hand.click(...await p.middleOnPage('#field')); await hand.type('abc'); const wrote = await until(async () => (await p.page(`return document.querySelector('#field').value;`)) === 'abc', 3000);
    return [open && gone && wrote, { open, gone, wrote }];
  });

  await check('A word is copied for other programs, and comes back', async () => {
    await hand.click(...await p.middleOnPage('#word', [0.1, 0.5]), { times: 2 }); await sleep(200); await hand.press('Control_L', 'c'); await sleep(500);
    let outside = ''; try { outside = execFileSync(wayland ? 'wl-paste' : 'xclip', wayland ? ['-n'] : ['-o', '-selection', 'clipboard'], { encoding: 'utf8', timeout: 5000 }); } catch (e) { outside = `none: ${e.message.split('\n')[0]}`; }
    await hand.click(...await p.middleOnPage('#field'), { times: 3 }); await hand.press('Control_L', 'v'); await sleep(300); const inside = await p.page(`return document.querySelector('#field').value;`);
    return [outside.trim() === 'Something' && inside.trim() === 'Something', { outside, inside }];
  });

  await check('The mouse at the edge brings the sidebar, and away from it takes it back', async () => {
    const side = await p.run(`return document.documentElement.dataset.vtSide ?? 'left';`), [width, height] = (await state()).size, x = side === 'right' ? width - 1 : 0;
    await hand.move(...p.onScreen([width / 2, height / 2])); await sleep(600); const before = (await state()).dock;
    await hand.move(...p.onScreen([x, height * 0.3])); const open = await until(async () => (await state()).dock !== before, 3000), dock = (await state()).dock; await sleep(600);
    await hand.move(...p.onScreen([width / 2, height / 2])); const back = await until(async () => (await state()).dock === before, 4000);
    return [open && back, { side, before, dock, back }];
  });

  await check('Tabs are chosen and moved with the mouse in the sidebar', async () => {
    for (const path of ['/other?1', '/other?2', '/other?3']) await p.run(`gBrowser.addTrustedTab('${site}${path}');`);
    await p.run(`if (v.dock.state !== 'docked') v.dock.toggle(); await sleep(900);`);
    const row = n => `v.sidebar.el.querySelectorAll('.vt-tab')[${n}]`, order = () => p.run('return gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec.split("/").pop());'), was = await order();
    await p.clickOn(row(2)); const chosen = await until(() => p.run('return gBrowser.selectedTab._tPos === 2;'), 3000);
    await hand.drag(await p.middleOf(row(was.length - 1)), await p.middleOf(row(1), [0.5, 0.2])); await sleep(700);
    const now = await order(); await p.run(`v.dock.toggle(); await sleep(700);`);
    return [chosen && now.join() !== was.join() && now.length === was.length, { chosen, was, now }];
  });

  await check('A file is downloaded to the folder of the system', async () => {
    await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Long read'); await sleep(400);`); await hand.click(...await p.middleOnPage('#file'));
    const file = join(p.downloads, 'what came.bin'), came = await until(() => existsSync(file) && statSync(file).size === 300000, 8000);
    return [came, `${file} ${came}`];
  });

  await check('A page is saved through the dialog of the system', async () => {
    const file = join(p.home, 'saved page.html'); await hand.click(...p.onScreen([900, 620])); await hand.press('Control_L', 's'); await sleep(2500);
    try { hand.picture(join(process.env.PEOPLE_PICTURES, 'save-dialog.png')); } catch { /* only to look at */ }
    await hand.press('Control_L', 'a'); await hand.type(file); await sleep(400); await hand.press('Return');
    const saved = await until(() => existsSync(file) && statSync(file).size > 100, 8000); if (!saved) await hand.press('Escape');
    return [saved, file];
  });

  await check('The print preview opens, shows the page and closes', async () => {
    await hand.press('Control_L', 'p'); const open = await until(() => p.run(`return !!document.querySelector('.printPreviewBrowser, .printSettingsBrowser');`), 10000); await sleep(3000);
    try { hand.picture(join(process.env.PEOPLE_PICTURES, 'print.png')); } catch { /* only to look at */ }
    const sheets = await p.run(`return document.querySelector('.printPreviewBrowser')?.getBoundingClientRect().width ?? 0;`);
    await hand.press('Escape'); const gone = await until(() => p.run(`return !document.querySelector('.printPreviewBrowser, .printSettingsBrowser');`), 5000);
    return [open && sheets > 100 && gone, { open, sheets, gone }];
  });

  await check('The whole screen with F11, and back', async () => {
    const before = await state(); await p.run(`window.heard = []; window.addEventListener('keydown', e => window.heard.push(e.key), true);`); await hand.press('F11'); const full = await until(async () => (await state()).full, 4000); await sleep(1200);
    await hand.press('F11'); const back = await until(async () => !(await state()).full, 4000); await sleep(1000); const after = await state();
    return [full && back && after.size.join() === before.size.join(), { full, before: before.size, after: after.size, keys: await p.run('return window.heard;') }];
  });

  await check('The window is made smaller by its button, moved by its top edge and sized by its corner', async () => {
    const seen = {}, corner = async what => { const [w] = (await state()).size; await hand.move(...p.onScreen([w - 60, 2])); await until(() => p.run(`return document.documentElement.dataset.vtControls === 'shown';`), 3000); await sleep(400); await p.clickOn(`[...document.querySelectorAll('#nav-bar .titlebar-button')].find(b => b.matches('${what}') && b.getBoundingClientRect().width > 4)`); await sleep(1200); };
    if ((await state()).state === 1) await corner('.titlebar-restore, .titlebar-max'); seen.normal = (await state()).state === 3; await p.findWindow();
    // Small, so that no side of it meets the side of the screen, which holds a window back.
    await p.run('window.resizeTo(900, 600); await sleep(1200);'); await p.findWindow();
    const was = p.origin, [w, h] = (await state()).size; await hand.drag(p.onScreen([w / 2, 9]), p.onScreen([w / 2 + 60 / p.scale, 9 + 50 / p.scale])); await sleep(600); await p.findWindow(); seen.moved = [p.origin[0] - was[0], p.origin[1] - was[1]].map(Math.round);
    // A window here is sized from just outside of it, where its shadow is.
    await hand.drag(p.onScreen([w + 4, h + 4]), p.onScreen([w - 136, h - 96])); await sleep(900); const now = (await state()).size; seen.sized = [now[0] - w, now[1] - h]; await p.findWindow();
    await corner('.titlebar-max'); seen.large = (await until(async () => (await state()).state === 1, 4000)) && (await state()).size; await p.findWindow();
    return [seen.normal && Math.abs(seen.moved[0] - 60) < 12 && Math.abs(seen.moved[1] - 50) < 12 && seen.sized[0] < -100 && seen.sized[1] < -60 && seen.large, seen];
  });

  await check('Closing the window ends Vitre, and nothing of it goes on', async () => {
    await hand.press('Control_L', 'Shift_L', 'w'); let code = await Promise.race([p.ended, sleep(12000).then(() => 'still there')]);
    const left = await until(() => { try { return !execFileSync('pgrep', ['-f', p.folder], { encoding: 'utf8' }).trim(); } catch { return true; } }, 6000);
    return [code === 0 && left, { code, left }];
  });
  await p.close(); p.leave();
}
