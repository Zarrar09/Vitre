// What a movement costs: how much the browser has to work out before it can draw the next frame.
//
//   npm run bench:motion -- --firefox <Firefox ESR install folder> [--tabs 60] [--only <words>] [--port 2861]
//   npm run bench:motion -- --built --firefox engine/src/obj-vitre/dist/bin
//
// It starts a headless Firefox with Vitre's interface and some tabs, does one thing after the other
// several times, and reads what Firefox's own profiler noted. For each it prints
//
//   longest     the most work in one frame, in ms. A screen with 60 frames a second leaves 16 for it and
//               one with 240 leaves 4, and a slow computer takes several times as long as a fast one
//   styles      all the time spent on finding out what everything looks like, for doing it once, in ms
//   restyled    the most elements that got a new style in one go. A number near that of the whole
//               window, in the first line, tells that something is set on the root that belongs further
//               down (issue #453)
//   at rest     style passes a second once it is over. That should be none
//
// Times differ from run to run and from computer to computer, so compare two versions on the same
// one. The numbers of elements are the same each time. What the graphics card does is not in it.
import { parseArgs } from 'node:util';
import { inHeadlessFirefox } from './headless-firefox.mjs';

const { values: opts } = parseArgs({ options: {
  firefox: { type: 'string' }, built: { type: 'boolean', default: false }, tabs: { type: 'string', default: '60' },
  only: { type: 'string', default: '' }, port: { type: 'string', default: '2861' },
} });

// [name, what is done, what undoes it], in the window: v is Vitre and browser is gBrowser.
const MOVES = [
  ['sidebar over the page', 'v.dock.peek()', 'v.dock.hide()'],
  ['sidebar stays', 'v.dock.toggle()', 'v.dock.toggle()'],
  ['a new tab', 'win.BrowserCommands.openTab()', 'browser.removeTab(browser.selectedTab, { animate: false })'],
  ['another tab', 'browser.selectedTab = browser.tabs[2]', 'browser.selectedTab = browser.tabs[3]'],
  ['tab launcher', 'v.launcher.open()', 'v.launcher.close()'],
  ['search', 'v.search.open()', 'v.search.close()'],
  ['settings', 'v.openSettings()', 'v.settingsPage.close()'],
  ['history', `v.library.open('history')`, 'v.library.close()'],
  ['notes', 'v.pad.open()', 'v.pad.close()'],
  ['address bar', 'win.gURLBar.focus()', 'win.gURLBar.blur()'],
  ['a timer runs', 'v.notchTools.startTimer(600000, { quiet: true })', 'v.notchTools.stopQuietTimer()'],
  ['the window gets smaller', 'win.resizeBy(-120, -80)', 'win.resizeBy(120, 80)'],
  ['two pages side by side', 'v.host.tabs.split(v.model.active().id)', 'browser.removeTab(browser.tabs[browser.tabs.length - 1], { animate: false })'],
];
const ROUNDS = 3, SETTLES_MS = 700, RESTS_MS = 1500;

const SHARED = `const win = Services.wm.getMostRecentWindow('navigator:browser'), v = win.vitre, browser = win.gBrowser;
  const wait = ms => new Promise(done => win.setTimeout(done, ms));`;

const OPEN_TABS = `${SHARED}
  for (let i = 0; i < 100 && !win.vitre; i++) await wait(100);
  for (let i = 1; i < arguments[0]; i++) browser.addTrustedTab('data:text/html,<title>Page ' + i + '</title>');
  await wait(3000);
  const count = el => [...el.children].reduce((n, child) => n + count(child), 1);
  return count(win.document.documentElement);`;

// The frames and the style passes that the profiler noted since it was started.
const NOTED = `const noted = async () => {
    const { markers, stringTable } = (await Services.profiler.getProfileDataAsync()).threads.find(thread => thread.name === 'GeckoMain');
    await Services.profiler.StopProfiler();
    const { name, startTime, endTime, data } = markers.schema;
    const of = kind => markers.data.filter(m => stringTable[m[name]] === kind && m[endTime]).map(m => ({ ms: m[endTime] - m[startTime], styled: m[data]?.elementsStyled ?? 0 }));
    return { frames: of('RefreshDriverTick'), styles: of('Styles') };
  };
  const note = () => Services.profiler.StartProfiler(2000000, 1, ['nostacksampling'], ['GeckoMain']);
  const most = (list, key) => Math.max(0, ...list.map(one => one[key]));
  const sum = (list, key) => list.reduce((n, one) => n + one[key], 0);`;

// The first time something opens it is built, which is its own matter, so that one does not count.
const measure = ([, once, back]) => `${SHARED} ${NOTED}
  ${once}; await wait(${SETTLES_MS}); ${back}; await wait(${SETTLES_MS});
  await note();
  for (let i = 0; i < ${ROUNDS}; i++) { ${once}; await wait(${SETTLES_MS}); if (i < ${ROUNDS} - 1) { ${back}; await wait(${SETTLES_MS}); } }
  const { frames, styles } = await noted();
  await note();
  await wait(${RESTS_MS});
  const rest = await noted();
  ${back}; await wait(${SETTLES_MS});
  return { longest: most(frames, 'ms'), styles: sum(styles, 'ms') / ${ROUNDS}, restyled: most(styles, 'styled'), rest: rest.styles.length / ${RESTS_MS / 1000} };`;

const row = cells => cells.map((cell, i) => (i ? String(cell).padStart(10) : cell.padEnd(26))).join('');

try {
  await inHeadlessFirefox({ folder: opts.firefox, port: Number(opts.port), withUi: !opts.built }, async client => {
    const elements = await client.run(OPEN_TABS, { args: [Number(opts.tabs)], timeout: 60000 });
    console.log(`${opts.tabs} tabs, ${elements} elements in the window\n`);
    console.log(row(['', 'longest', 'styles', 'restyled', 'at rest']));
    for (const move of MOVES.filter(([name]) => name.includes(opts.only))) {
      const { longest, styles, restyled, rest } = await client.run(measure(move), { timeout: 60000 });
      console.log(row([move[0], longest.toFixed(1), styles.toFixed(1), restyled, rest.toFixed(0)]));
    }
  });
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
