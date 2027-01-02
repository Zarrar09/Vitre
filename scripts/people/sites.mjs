// What sites ask of somebody: the camera, a message, an answer, a date, a word from a list. Then the reader,
// a private window, and desktops that are dark or have larger writing.
import { called, checksOf, Person, siteOf, sleep, until } from './person.mjs';

const ASKS = `<!doctype html><title>Asks</title><style>body { font: 18px sans-serif; margin: 120px 260px; } button, select, input { display: block; font: inherit; width: 260px; height: 40px; margin: 0 0 14px; }</style>
  <button id="camera">Call</button><button id="message">Tell me</button><button id="question">Delete it</button>
  <select id="fruit"><option>Apples<option>Bread<option>Cheese</select><input id="day" type="date" value="2026-12-22">
  <input id="town" list="towns" placeholder="Town"><datalist id="towns"><option>Lahore<option>Lisbon<option>London</datalist>
  <script>
    camera.onclick = async () => { window.stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); document.title = 'In a call'; };
    message.onclick = async () => { if (await Notification.requestPermission() !== 'granted') { document.title = 'Refused'; return; }
      const said = new Notification('Dinner is ready', { body: 'Come down when you like.' }); said.onshow = () => { document.title = 'Said'; }; said.onclick = () => { document.title = 'Read'; }; };
    question.onclick = () => { document.title = confirm('Delete the picture of the cat?') ? 'Deleted' : 'Kept'; };
  </script>`;
const STORY = `<!doctype html><html lang="en"><title>Story</title><article><h1>Story</h1>${`<p>${'Long enough to be read, and so the reader offers itself for it. '.repeat(9)}</p>`.repeat(6)}</article>`;
const question = '[...document.querySelectorAll("#notification-popup popupnotification")].find(n => n.checkVisibility())';

export default async function sites({ folder }) {
  const site = await siteOf({ '/': ['text/html', ASKS], '/story': ['text/html', STORY] });
  const p = new Person({ folder }), { hand } = p, check = checksOf(p), title = () => p.run('return gBrowser.selectedTab.label;'), is = (name, ms) => until(async () => await title() === name, ms);
  const press = async id => hand.click(...await p.middleOnPage(`#${id}`));
  await p.open(); await sleep(1500); await p.findWindow();
  // Nobody's camera: Firefox makes the picture itself, and asks as for a real one.
  await p.run(`for (const pref of ['media.navigator.streams.fake', 'media.navigator.permission.fake']) Services.prefs.setBoolPref(pref, true); Services.prefs.setStringPref('media.volume_scale', '0.0');`);
  await p.visit(`${site}/`, 'Asks'); await p.stepBack();

  await check('A site asks for the camera, a press allows it, and the notch shows it for as long as it is on', async () => {
    const seen = {}, lights = () => p.run(`return v.root.querySelectorAll('.vt-notch .vt-island-body:not(.vt-island-leaving) .vt-island-lights > span').length;`);
    await press('camera'); seen.asks = !!await until(() => p.run(`return !!${question};`), 8000); await sleep(900); p.see('camera-asks');
    await p.clickOn(`${question}.button`); seen.call = !!await is('In a call', 8000); await p.stepBack(); seen.on = await until(lights, 4000); p.see('camera-on');
    await p.page('for (const t of window.stream.getTracks()) t.stop();'); seen.off = !!await until(async () => await lights() === 0, 6000); p.see('camera-off');
    return [seen.asks && seen.call && seen.on > 0 && seen.off, seen];
  });

  await check('A site may send messages, its first one comes beside the notch, and a press on it is heard', async () => {
    const seen = {}; await press('message'); seen.asks = !!await until(() => p.run(`return !!${question};`), 8000); await sleep(700); p.see('message-asks');
    await p.clickOn(`${question}.button`); seen.said = !!await is('Said', 8000); await p.stepBack(); seen.words = await until(() => p.run(`return v.root.querySelector('.vt-alert .vt-alert-title')?.textContent;`), 4000); p.see('message');
    await p.clickOn(`v.root.querySelector('.vt-alert-main')`); seen.read = !!await is('Read', 5000); return [seen.asks && seen.said && seen.words === 'Dinner is ready' && seen.read, seen];
  });

  await check('A question of a page is answered with the keyboard, and with the mouse', async () => {
    const seen = {}; await press('question'); await sleep(1500); p.see('question'); await hand.press('Return'); await sleep(900); seen.yes = await title();
    await press('question'); await sleep(1500); await hand.press('Escape'); await sleep(900); seen.no = await title(); return [seen.yes === 'Deleted' && seen.no === 'Kept', seen];
  });

  await check('A list, a date and an offered word of a form are chosen', async () => {
    const seen = {}, value = id => p.page(`return document.getElementById('${id}').value;`), isOpen = id => until(() => p.run(`return document.getElementById('${id}')?.state === 'open';`), 5000);
    await press('fruit'); seen.list = !!await isOpen('ContentSelectDropdownPopup'); await sleep(500); p.see('list'); await hand.press('Down'); await hand.press('Return'); await sleep(600); seen.fruit = await value('fruit');
    await hand.click(...await p.middleOnPage('#day', [0.94, 0.5])); seen.calendar = !!await isOpen('DateTimePickerPanel'); await sleep(900); p.see('calendar'); await hand.press('Escape'); await sleep(500);
    await press('town'); await hand.type('li'); seen.offers = !!await isOpen('PopupAutoComplete'); await sleep(500); p.see('offers'); await hand.press('Down'); await hand.press('Return'); await sleep(500); seen.town = await value('town');
    return [seen.list && seen.fruit === 'Bread' && seen.calendar && seen.offers && seen.town === 'Lisbon', seen];
  });

  await check('A long page opens in the reader, and goes back', async () => {
    const seen = {}, url = () => p.run('return gBrowser.currentURI.spec;'); await p.visit(`${site}/story`, 'Story'); await p.stepBack(); await until(() => p.run(`return !document.getElementById('reader-mode-button').hidden;`), 6000);
    await hand.press('Control_L', 'Alt_L', 'r'); seen.reader = !!await until(async () => (await url()).startsWith('about:reader'), 6000); await sleep(1500); p.see('reader');
    await hand.press('Control_L', 'Alt_L', 'r'); seen.back = !!await until(async () => await url() === `${site}/story`, 6000); return [seen.reader && seen.back, seen];
  });

  await check('A private window says that it is one, keeps nothing, and closes by itself', async () => {
    const seen = {}; await hand.press('Control_L', 'Shift_L', 'p'); const isPrivate = `document.documentElement.hasAttribute('privatebrowsingmode')`;
    seen.open = !!await p.toWindow(isPrivate); await sleep(2000); await p.findWindow(); await p.stepBack(); seen.mask = await p.run(`return !!v.root.querySelector('.vt-notch .vt-island-mask')?.checkVisibility();`); p.see('private');
    await p.visit(`${site}/story?private`, 'Story'); await p.stepBack(); seen.maskOnPage = await p.run(`return !!v.root.querySelector('.vt-notch .vt-island-mask')?.checkVisibility();`); p.see('private-page');
    await sleep(900); seen.kept = await p.run(`return !!await PlacesUtils.history.fetch('${site}/story?private');`); await hand.press('Control_L', 'Shift_L', 'w');
    seen.shut = !!await p.toWindow(`!${isPrivate} && [...Services.wm.getEnumerator('navigator:browser')].length === 1`); await p.findWindow(); return [seen.open && seen.mask && seen.maskOnPage && !seen.kept && seen.shut, seen];
  });
  await p.close(); p.leave();

  const other = async (name, look, test) => {
    const q = new Person({ folder, ...look }); await q.open(); await sleep(2000);
    try { await checksOf(q)(name, async () => { await q.findWindow(); return test(q); }); } finally { await q.close(); q.leave(); }
  };
  const tour = async (q, name) => {
    await q.stepBack(); q.see(`${name}-home`); await q.hand.press('Control_L', 'comma'); await until(() => q.run('return v.settingsPage.isOpen;'), 4000); await sleep(1200); q.see(`${name}-settings`); await q.clickOn(called('Close settings')); await sleep(600);
    await q.visit(`${site}/`, 'Asks'); await q.hand.click(...q.onScreen([620, 420]), { button: 3 }); await sleep(900); q.see(`${name}-menu`); await q.hand.press('Escape'); await sleep(400);
  };

  await other('On a dark desktop Vitre is dark from the start', { isDark: true }, async q => {
    const seen = await q.run(`return { system: matchMedia('(prefers-color-scheme: dark)').matches, theme: v.settings.get('appearance.theme'), text: getComputedStyle(v.root).getPropertyValue('--vt-text') };`); await tour(q, 'dark'); return [seen.system && seen.theme === 'system' && Number(seen.text.match(/\d+/)) > 200, seen];
  });

  await other('With larger writing on the desktop everything still fits', { writing: 1.5 }, async q => {
    await tour(q, 'large'); const seen = await q.run(`const n = v.root.querySelector('.vt-notch').getBoundingClientRect(); return { scale: window.devicePixelRatio, size: [innerWidth, innerHeight], notch: [n.left, n.top, n.width, n.height].map(Math.round) };`);
    const [left, top, width, height] = seen.notch; return [left >= 0 && top >= 0 && left + width <= seen.size[0] && top + height <= seen.size[1], seen];
  });
}
