// What people do now and then: bring their things from Firefox, look something up in a page, open a PDF, hand a file to a site, drag a link
// to the edge, look behind a page, clear what was kept, and tell that Vitre crashed.
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checksOf, Person, siteOf, sleep, until } from './person.mjs';

const WORDS = `<!doctype html><title>Things</title><style>body { font: 20px sans-serif; margin: 120px 320px } p { margin: 260px 0 }</style>
  <a id="link" href="/other">Another page</a><br><br><input type="file" id="file"><p>A river runs here.</p><p>And the River again.</p><p>No more of it.</p>`;
// The smallest page of a PDF with a word on it. The place of each part is left out, as readers find them.
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 300]/Contents 4 0 R/Resources<</Font<</F 5 0 R>>>>>>endobj
4 0 obj<</Length 42>>stream
BT /F 36 Tf 60 140 Td (Paper on glass) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`;

export default async function things({ folder }) {
  const notes = [];
  const site = await siteOf({
    '/': ['text/html; charset=utf-8', WORDS], '/other': ['text/html', '<!doctype html><title>Other</title><h1>Other</h1>'], '/paper.pdf': ['application/pdf', PDF],
    '/crash': (req, res) => { let text = ''; req.on('data', d => { text += d; }).on('end', () => { notes.push(text); res.writeHead(204).end(); }); },
  });
  const p = new Person({ folder }), { hand } = p, check = checksOf(p), ready = async () => { await sleep(1500); await p.findWindow(); await p.stepBack(); };
  await p.open();

  await check('Bookmarks and history of Firefox come over with a few presses', async () => {
    // A Firefox of this person, made from a Vitre that had them: both keep their places in the same way.
    await p.run(`await PlacesUtils.bookmarks.insert({ parentGuid: PlacesUtils.bookmarks.toolbarGuid, url: 'https://bread.example/', title: 'Bread' }); await PlacesUtils.history.insert({ url: 'https://garden.example/', title: 'Garden', visits: [{ date: new Date() }] });`);
    const profile = await p.run('return PathUtils.profileDir;'), fox = join(p.home, '.mozilla', 'firefox');
    await p.close(); mkdirSync(join(fox, 'ab.default'), { recursive: true }); copyFileSync(join(profile, 'places.sqlite'), join(fox, 'ab.default', 'places.sqlite'));
    writeFileSync(join(fox, 'profiles.ini'), '[Profile0]\nName=default\nIsRelative=1\nPath=ab.default\n');
    for (const own of readdirSync(profile).filter(f => f.startsWith('places.sqlite'))) rmSync(join(profile, own));
    await p.open(); await ready();
    const has = () => p.run(`return [!!(await PlacesUtils.bookmarks.fetch({ url: 'https://bread.example/' })), !!(await PlacesUtils.history.fetch('https://garden.example/'))];`), seen = { before: await has() };
    await p.run(`v.settingsPage.open('about'); await sleep(900);`); await p.clickOn(`[...v.settingsPage.element.querySelectorAll('.vt-st-btn')].find(b => b.textContent.startsWith('Import'))`);
    const wizard = `window.gDialogBox.dialog?.frameContentWindow?.document.querySelector('migration-wizard')?.openOrClosedShadowRoot`, shows = name => until(() => p.run(`return ${wizard}?.querySelector('#wizard-deck')?.getAttribute('selected-view') === 'page-${name}';`), 20000);
    seen.found = !!await shows('selection'); seen.name = await p.run(`return ${wizard}.querySelector('#migrator-name').textContent;`); await sleep(800); p.see('import');
    await p.clickOn(`${wizard}.querySelector('#import')`); seen.done = !!await until(() => p.run(`const b = ${wizard}?.querySelector('[name="page-progress"] .done-button'); return !!b && b.getBoundingClientRect().width > 0 && !b.disabled;`), 30000); await sleep(600); p.see('imported');
    await p.clickOn(`${wizard}.querySelector('[name="page-progress"] .done-button')`); seen.shut = !!await until(() => p.run('return !window.gDialogBox.isOpen;'), 5000); seen.after = await has(); await p.run('await v.settingsPage.close();');
    return [!seen.before.some(Boolean) && seen.found && seen.name === 'Firefox' && seen.done && seen.shut && seen.after.every(Boolean), seen];
  });

  await check('A word is found in the page, and the bar goes away again', async () => {
    const seen = {}; await p.visit(`${site}/`, 'Things'); await p.stepBack(); await hand.press('Control_L', 'f'); await sleep(900); await hand.type('river'); await sleep(900); p.see('find');
    const count = () => p.run(`return gFindBar?._foundMatches?.value ?? '';`); seen.first = await count(); await hand.press('Return'); await sleep(900); seen.second = await count();
    // A notice at the foot of the page leaves the bar free.
    seen.free = await p.run(`const a = gFindBar.getBoundingClientRect(), b = v.root.querySelector('.vt-notice').getBoundingClientRect(); return !b.width || b.bottom <= a.top || b.left >= a.right;`);
    await hand.press('Escape'); seen.gone = !!await until(() => p.run('return gFindBar.hidden;'), 3000); return [/1.*2/.test(seen.first) && /2.*2/.test(seen.second) && seen.free && seen.gone, seen];
  });

  await check('The page is made larger and smaller by the keys', async () => {
    const zoom = () => p.run('return Math.round(ZoomManager.zoom * 100);'), seen = [await zoom()]; await p.stepBack();
    for (const key of ['KP_Add', 'KP_Subtract', 'KP_Subtract', '0']) { await hand.press('Control_L', key); await sleep(600); seen.push(await zoom()); }
    return [seen[1] > 100 && seen[2] === 100 && seen[3] < 100 && seen[4] === 100, seen.join(', ')];
  });

  await check('A site gets a file, chosen in the dialog of the system', async () => {
    const file = join(p.home, 'my photo.txt'); writeFileSync(file, 'hello'); await p.page('scrollTo(0, 0);'); await hand.click(...await p.middleOnPage('#file', [0.15, 0.5])); await sleep(2500); p.see('file-dialog');
    await hand.type(file); await sleep(700); await hand.press('Return'); const got = await until(() => p.page(`return document.querySelector('#file').files[0]?.name;`), 8000); if (!got) await hand.press('Escape'); await sleep(500);
    return [got === 'my photo.txt', got ?? 'nothing'];
  });

  await check('A link dragged to the edge becomes a tab', async () => {
    const was = (await p.tabs).length, [x, y] = await p.middleOnPage('#link'); await hand.move(x, y); await sleep(200); hand.button(1, true); await sleep(200); await hand.move(x - 60, y + 30); await hand.move(...p.onScreen([2, 320]), { steps: 20 }); await sleep(1200);
    const out = await p.run('return v.dock.state;'); await hand.move(...p.onScreen([120, 330]), { steps: 12 }); await sleep(500); p.see('link-held'); hand.button(1, false);
    const there = await until(async () => (await p.tabs).length === was + 1 && (await p.tabs).some(t => t.endsWith('/other')), 4000); await p.stepBack(); return [there, { out, tabs: (await p.tabs).length - was }];
  });

  await check('A PDF opens in the window and is drawn', async () => {
    await p.run(`gBrowser.selectedTab = gBrowser.addTrustedTab('${site}/paper.pdf');`); await sleep(1500);
    const drawn = await until(() => p.page(`const c = document.querySelector('.page canvas'); return c && c.width > 100 && /Paper on glass/.test(document.querySelector('.textLayer')?.textContent ?? '');`).catch(() => false), 12000); await sleep(600); p.see('pdf'); return [drawn, `drawn ${drawn}`];
  });

  await check('The tools for a page and what is known of it open, and close again', async () => {
    const seen = {}; await p.visit(`${site}/`, 'Things'); await p.stepBack(); await hand.press('F12'); const box = `document.querySelector('.devtools-toolbox-bottom-iframe, .devtools-toolbox-side-iframe')`; seen.tools = !!await until(() => p.run(`return !!${box};`), 15000); await sleep(4000); p.see('tools');
    await hand.press('F12'); seen.toolsGone = !!await until(() => p.run(`return !${box};`), 8000); await p.stepBack(); await hand.press('Control_L', 'i');
    const info = `Services.wm.getMostRecentWindow('Browser:page-info')`; seen.info = !!await until(() => p.run(`return ${info}?.document.readyState === 'complete';`), 8000); await sleep(1500); p.see('page-info'); await hand.press('Escape'); seen.infoGone = !!await until(() => p.run(`return !${info};`), 5000);
    return [Object.values(seen).every(Boolean), seen];
  });

  await check('What was kept is cleared through its dialog', async () => {
    const seen = {}, known = () => p.run(`return !!(await PlacesUtils.history.fetch('${site}/'));`); seen.before = await known(); await p.stepBack(); await hand.press('Control_L', 'Shift_L', 'Delete'); seen.open = !!await until(() => p.run('return window.gDialogBox.isOpen;'), 6000); await sleep(1500); p.see('clear');
    const dialog = `window.gDialogBox.dialog?.frameContentWindow?.document.querySelector('dialog')`; await p.clickOn(`${dialog}.getButton('accept')`); seen.shut = !!await until(() => p.run('return !window.gDialogBox.isOpen;'), 10000); seen.after = await until(async () => !await known(), 5000) ? 'gone' : 'there';
    return [seen.before && seen.open && seen.shut && seen.after === 'gone', seen];
  });

  await check('After a crash one press tells so, with what stands beside it and nothing else', async () => {
    const seen = {}; await p.visit(`${site}/other`, 'Other'); await p.run(`Services.prefs.setStringPref('vitre.crashNotes', '${site}/crash'); Services.prefs.savePrefFile(null);`);
    seen.written = !!await until(() => p.run(`const at = PathUtils.join(PathUtils.profileDir, 'sessionstore-backups', 'recovery.jsonlz4'); return await IOUtils.exists(at) && JSON.stringify(await IOUtils.readJSON(at, { decompress: true })).includes('${site}/other');`), 40000, 1000);
    await p.kill(); await sleep(1500); await p.open(); await until(() => p.run('return gBrowser.selectedBrowser.currentURI.spec === "about:sessionrestore" && !gBrowser.selectedTab.hasAttribute("busy");'), 10000); await ready(); p.see('crashed');
    seen.beside = await p.page(`return document.querySelector('.vt-cb-report span')?.textContent;`); seen.sentBefore = notes.length; await hand.click(...await p.middleOnPage('.vt-cb-tell')); await until(() => notes.length, 6000); await sleep(600); p.see('crash-told');
    seen.note = JSON.parse(notes[0] ?? '{}'); const { version, system, graphics, tabs, again } = seen.note; await p.close();
    return [seen.sentBefore === 0 && notes.length === 1 && Object.keys(seen.note).length === 5 && /^1\.\d\d/.test(version) && system && tabs > 0 && again === false && [version, system, graphics].every(t => seen.beside.includes(t)), seen];
  });
  await p.close(); p.leave();
}
