// The window itself over pages of every kind: moved by its top, closed by its X, filled by a film, small,
// with somebody's own picture behind it, in the dark, with the ad blocker and an extension from Mozilla.
import { join } from 'node:path';
import { called, checksOf, Person, siteOf, sleep, until } from './person.mjs';

const FILM = `<!doctype html><title>Film</title><body style="background: #222; margin: 0"><video id="film" muted loop controls style="width: 800px; height: 450px; margin: 100px; display: block; background: #a33"></video><script>
  const c = document.createElement('canvas'), g = c.getContext('2d'), parts = []; c.width = 320; c.height = 180; const r = new MediaRecorder(c.captureStream(25)); let n = 0;
  const t = setInterval(() => { g.fillStyle = 'hsl(' + n++ * 6 + ' 70% 50%)'; g.fillRect(0, 0, 320, 180); g.fillStyle = 'white'; g.fillRect(n * 3 % 320, 60, 40, 60); }, 40);
  r.ondataavailable = e => parts.push(e.data); r.onstop = () => { clearInterval(t); film.src = URL.createObjectURL(new Blob(parts, { type: 'video/webm' })); film.play().then(() => document.title = 'Film plays'); }; r.start(); setTimeout(() => r.stop(), 1500);</script>`;

export default async function windowed({ folder }) {
  const site = await siteOf({
    '/': ['text/html', '<!doctype html><title>White</title><body style="background: white; font: 20px sans-serif; margin: 0; height: 3000px"><button id="top" style="position: absolute; left: 0; top: 0; width: 100%; height: 60px" onclick="document.title = \'Pressed\'">At the very top</button><p style="margin: 120px 300px">Words</p>'],
    '/film': ['text/html', FILM], '/ads': ['text/html', '<!doctype html><title>Ads</title><body><h1>News</h1><script src="https://ad.doubleclick.net/adj/news.js" onload="this.dataset.is = \'came\'" onerror="this.dataset.is = \'stopped\'"></script>'],
  });
  const p = new Person({ folder }), { hand } = p, check = checksOf(p); await p.open(); await sleep(1500); await p.findWindow(); await p.visit(`${site}/`, 'White'); await p.stepBack();
  const state = () => p.run('return { state: window.windowState, size: [innerWidth, innerHeight], full: !!window.fullScreen };');
  const buttons = async what => { const [w] = (await state()).size; await hand.move(...p.onScreen([w / 2, 300])); await hand.move(...p.onScreen([w - 60, 2])); await until(() => p.run(`return document.documentElement.dataset.vtControls === 'shown';`), 3000); await sleep(500); await p.clickOn(`[...document.querySelectorAll('#nav-bar .titlebar-button')].find(b => b.matches('${what}') && b.getBoundingClientRect().width > 4)`); };

  await check('A page that runs to the top of the window gets a press there, at once and after the window was moved', async () => {
    const seen = {}; await hand.click(...await p.middleOnPage('#top', [0.3, 0.7])); seen.pressed = !!await until(() => p.run(`return gBrowser.selectedTab.label === 'Pressed';`), 3000); return [seen.pressed, seen];
  });

  await check('Over a page the strip comes in at the top, and the window is moved by it', async () => {
    const seen = {}; await p.run('if (window.windowState === 1) window.restore(); await sleep(700); window.resizeTo(1000, 640); await sleep(1200);'); await p.findWindow(); const was = p.origin, [w] = (await state()).size; await hand.move(...p.onScreen([w / 2, 200])); await hand.move(...p.onScreen([w / 2, 3])); await sleep(900); seen.strip = await p.run(`return document.documentElement.dataset.vtHandle ?? null;`); p.see('strip');
    await hand.drag(p.onScreen([w * 0.12, 24]), p.onScreen([w * 0.12 + 70, 24 + 60])); await sleep(600); await p.findWindow(); seen.moved = [p.origin[0] - was[0], p.origin[1] - was[1]].map(Math.round); p.see('small-window'); return [seen.strip === 'in' && Math.abs(seen.moved[0] - 70) < 14 && Math.abs(seen.moved[1] - 60) < 14, seen];
  });

  await check('In a small window the sidebar, the settings and the search are whole', async () => {
    const seen = {}; await p.run('window.resizeTo(720, 560); await sleep(1200);'); await p.findWindow(); const [w, h] = (await state()).size, inside = s => p.run(`const r = v.root.querySelector(${JSON.stringify(s)})?.getBoundingClientRect(); return !!r && r.width > 20 && r.left >= -1 && r.top >= -1 && r.right <= ${w} + 1 && r.bottom <= ${h} + 1;`);
    await hand.move(...p.onScreen([300, 60])); await hand.move(...p.onScreen([1, 60])); await sleep(1100); seen.sidebar = await inside('.vt-sidebar'); p.see('small-sidebar'); await hand.move(...p.onScreen([w * 0.7, h * 0.7])); await sleep(1100);
    await hand.press('Control_L', 'comma'); await sleep(1300); seen.settings = await p.run('return v.settingsPage.isOpen;'); p.see('small-settings'); await p.clickOn(called('Close settings')); await sleep(700); await hand.press('Control_L', 'Shift_L', 'f'); await sleep(900); seen.search = await inside('.vt-sr-panel'); p.see('small-search'); await hand.press('Escape'); await sleep(400);
    await hand.press('Alt_L', 'q'); await sleep(1200); seen.launcher = await inside('.vt-ln-panel'); p.see('small-launcher'); await hand.press('Escape'); await sleep(400); await p.run('window.resizeTo(1200, 760); await sleep(900);'); await p.findWindow(); return [Object.values(seen).every(Boolean), seen];
  });

  await check('A film fills the whole screen with nothing of Vitre on it, and comes back', async () => {
    const seen = {}; await p.visit(`${site}/film`, 'Film plays'); await sleep(500); const was = await state(); await hand.click(...await p.middleOnPage('#film', [0.5, 0.4]), { times: 2 }); await until(async () => (await state()).full, 4000); await sleep(4500); seen.full = (await state()).full; p.see('film-full');
    seen.over = await p.run(`const r = gBrowser.selectedBrowser.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width - innerWidth), Math.round(r.height - innerHeight)];`); seen.notch = await p.run(`const n = v.root.querySelector('.vt-notch'); return n.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && getComputedStyle(v.root).display !== 'none' && n.getBoundingClientRect().right > 0;`);
    await hand.press('Escape'); await until(async () => !(await state()).full, 4000); await sleep(900); const now = await state(); seen.back = now.size.join() === was.size.join() || [was.size, now.size]; p.see('film-back'); await p.findWindow(); return [seen.full && seen.over.every(n => Math.abs(n) <= 1) && !seen.notch && seen.back === true, seen];
  });

  await check('The film goes out into a small window of its own', async () => {
    const seen = {}; await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Film plays'); await sleep(400);`); await hand.press('Control_L', 'Shift_L', 'bracketright'); await sleep(2500); seen.out = await p.run(`return !!Services.wm.getMostRecentWindow('Toolkit:PictureInPicture');`); p.see('film-out'); await p.run(`Services.wm.getMostRecentWindow('Toolkit:PictureInPicture')?.close(); await sleep(600);`); return [seen.out, seen];
  });

  await check('Somebody’s own picture is behind everything, in the light and in the dark', async () => {
    await p.run(`const c = new OffscreenCanvas(1600, 1000), g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 1600, 1000); l.addColorStop(0, '#f7c59f'); l.addColorStop(0.5, '#e0607e'); l.addColorStop(1, '#2e294e'); g.fillStyle = l; g.fillRect(0, 0, 1600, 1000); g.fillStyle = '#fff8'; for (let i = 0; i < 40; i++) g.fillRect(i * 97 % 1600, i * 53 % 1000, 60, 60);
      const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer()); await IOUtils.write(${JSON.stringify(join(p.home, 'picture of mine.png'))}, bytes);`);
    const seen = {}; await hand.press('Control_L', 'comma'); await until(() => p.run('return v.settingsPage.isOpen;'), 4000); await sleep(1000); await p.clickOn(`[...v.root.querySelectorAll('.vt-st-tile')].find(t => t.textContent.includes('Appearance'))`); await sleep(900);
    const at = `[...v.root.querySelectorAll('.vt-st-bg')].find(b => /photo/i.test(b.textContent + b.title + b.ariaLabel))`; await p.run(`${at}.scrollIntoView({ block: 'center' }); await sleep(200);`); await p.clickOn(at); await sleep(2500); p.see('photo-dialog'); await hand.press('Control_L', 'l'); await sleep(500); await hand.press('Control_L', 'a'); await hand.type(join(p.home, 'picture of mine.png')); await sleep(700); await hand.press('Return');
    seen.kept = await until(() => p.run(`return v.settings.get('appearance.background') === 'photo' && v.settings.get('appearance.backgroundImage');`), 8000); await sleep(900); p.see('photo-settings'); await p.clickOn(called('Close settings')); await sleep(600); await hand.press('Control_L', 't'); await sleep(1200);
    for (const theme of ['light', 'dark']) { await p.run(`v.settings.set('appearance.theme', '${theme}'); if (v.dock.state !== 'docked') v.dock.toggle(); await sleep(1400);`); p.see(`photo-${theme}`); } await p.run(`v.settings.reset('appearance.theme'); v.dock.toggle(); await sleep(500);`); await p.stepBack();
    return [!!seen.kept, seen];
  });

  await check('The ad blocker stops an advert before it is fetched, and the shield counts it', async () => {
    await p.visit(`${site}/ads`, 'Ads'); const advert = await until(() => p.page(`return document.querySelector('script').dataset.is;`), 15000); await hand.move(...p.onScreen([300, 300])); await hand.move(...p.onScreen([1, 300])); await sleep(1100);
    const counted = await p.run('return v.sidebar.shieldBtn.textContent.trim();'); p.see('adverts'); await p.stepBack(); return [advert === 'stopped' && counted === '1', { advert, counted }];
  });

  await check('An extension is taken from the site of Mozilla, and is there at once', async () => {
    const seen = {}; await p.run(`gBrowser.selectedTab = gBrowser.addTrustedTab('https://addons.mozilla.org/en-US/firefox/addon/darkreader/'); for (let i = 0; i < 400 && !/Dark Reader/.test(gBrowser.selectedTab.label); i++) await sleep(50); await sleep(2500);`); p.see('add-ons-site');
    await hand.click(...await p.middleOnPage('.InstallButtonWrapper a, .AMInstallButton a, a.AMInstallButton-button')); seen.asks = !!await until(() => p.run(`return [...document.querySelectorAll('popupnotification')].find(n => n.checkVisibility())?.id;`), 25000, 300); await sleep(900); p.see('extension-asks'); seen.id = await p.run(`return [...document.querySelectorAll('popupnotification')].find(n => n.checkVisibility())?.id;`);
    await p.clickOn(`[...document.querySelectorAll('popupnotification')].find(n => n.checkVisibility()).button`); const there = () => p.run(`const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs'); return (await AddonManager.getAllAddons()).filter(a => a.type === 'extension' && !a.isBuiltin && !a.hidden).map(a => a.name);`); await until(async () => (await there()).some(n => /Dark Reader/.test(n)), 20000, 300); await sleep(1500); seen.there = await there(); p.see('extension-there'); await hand.press('Escape'); return [seen.asks && seen.there.some(n => /Dark Reader/.test(n)), seen];
  });

  await check('The X closes the window with its first press, over a page', async () => {
    await p.run(`gBrowser.selectedTab = gBrowser.tabs.find(t => t.label === 'Pressed'); await sleep(400); window.onbeforeunload = null;`); await p.findWindow(); await buttons('.titlebar-close'); const code = await Promise.race([p.ended, sleep(10000).then(() => 'still there')]); p.see('closed'); return [code === 0, { code }];
  });
  await p.close(); p.leave();
}
