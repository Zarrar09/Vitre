import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryPrefs, MockTabs } from '../src/core/host.mjs';
import { Settings } from '../src/core/settings.mjs';
import { SCHEMA } from '../src/core/schema.mjs';
import { TabModel } from '../src/core/tabs.mjs';
import { NotchTools, TIMER_KEY } from '../src/ui/notch-tools.mjs';
import { timerStart, stopwatchStart, STOPWATCH_OFF } from '../src/core/notch-tools.mjs';

function setup(now = { t: 1_000_000 }) {
  const prefs = new MemoryPrefs();
  const settings = new Settings(prefs, SCHEMA);
  const tabs = new MockTabs();
  const model = new TabModel(tabs);
  const notes = [];
  const tools = new NotchTools({ prefs, settings, model, tabs, now: () => now.t, notify: n => notes.push(n) });
  return { prefs, settings, tabs, model, tools, notes, now };
}

test('the widgets are the ones switched on, in a fixed order', () => {
  const { settings, tools } = setup();
  assert.deepEqual(tools.widgets, ['timer', 'clock', 'note']);
  settings.set('notch.timer', false);
  assert.deepEqual(tools.widgets, ['clock', 'note']);
  tools.dispose();
});

test('a running tool is what the resting island shows, and it says when to redraw', () => {
  const { tools, now, settings } = setup();
  assert.equal(tools.next(null, null), 60000 - (now.t % 60000), 'the clock on the notch moves once a minute');
  settings.set('notch.clock', false);
  assert.equal(tools.activity(), null);
  tools.timer = timerStart(10 * 60000, now.t);
  now.t += 60000;
  assert.deepEqual(tools.activity(), { kind: 'timer', remaining: 9 * 60000, length: 10 * 60000 });
  assert.equal(tools.next(tools.activity(), null), 1000, 'the island shows m:ss, so it redraws as the second changes');
  now.t += 400;
  assert.equal(tools.next(tools.activity(), null), 600, 'and only then');
  tools.timer = timerStart(20 * 3600000, now.t);
  assert.equal(tools.next(tools.activity(), null), 60000, 'past an hour it shows h:mm, so once a minute');
  tools.timer = timerStart(60000, now.t);
  const step = tools.next(tools.activity(), null), onCard = tools.next(tools.activity(), 'timer');
  assert.ok(step > 100 && step < 250, 'the ring of a short one goes on in between, a little at a time');
  assert.ok(onCard >= 40 && onCard < step, 'and the large one on its card more often');
  tools.timer = { end: 0, left: 0, length: 0 };
  tools.watch = stopwatchStart(STOPWATCH_OFF, now.t);
  now.t += 2500;
  assert.equal(tools.activity().kind, 'stopwatch');
  assert.equal(tools.next(tools.activity(), null), 500);
  assert.equal(tools.next(null, null), 0, 'nothing running, nothing to redraw');
  tools.dispose();
});

test('a timer that ends tells the island and notifies once, shared through prefs', async () => {
  const { tools, prefs, notes, now } = setup();
  let changes = 0;
  tools.on(() => changes++);
  now.t = Date.now();
  tools.timer = timerStart(30, now.t);
  await new Promise(r => setTimeout(r, 120));
  now.t = Date.now();
  assert.equal(tools.activity().kind, 'alarm');
  assert.equal(notes.length, 1);
  assert.equal(notes[0].title, 'Timer done');
  assert.equal(notes[0].inNotch, true, 'the notch shows it already');
  assert.equal(prefs.get(TIMER_KEY).notified, true);
  assert.ok(changes > 0);
  tools.dismissAlarm();
  assert.equal(tools.activity(), null);
  assert.equal(prefs.get(TIMER_KEY, null), null, 'dismissing clears it');
  tools.dispose();
});

test('the media widget remembers the tab that played last until it closes', () => {
  const { tabs, tools } = setup();
  const id = tabs.open({ url: 'https://music.test/' });
  assert.equal(tools.mediaTab(), null);
  tabs.patch(id, { audible: true });
  assert.equal(tools.mediaTab()?.id, id);
  tabs.patch(id, { audible: false });
  assert.equal(tools.mediaTab()?.id, id, 'paused media stays');
  tabs.close(id);
  assert.equal(tools.mediaTab(), null);
  tools.dispose();
});

test('a tab\'s volume from the notch starts full, stays between 0 and 1, and is left out where the host cannot', () => {
  const { tabs, tools } = setup();
  const id = tabs.open({ url: 'https://music.example/' }).id;
  assert.equal(tools.volumeOf(id), 1);
  assert.equal(tools.setVolume(id, 0.456), 0.46);
  assert.equal(tabs.volumes[id], 0.46);
  assert.equal(tools.setVolume(id, 1.3), 1);
  assert.equal(tools.setVolume(id, -0.2), 0);
  assert.equal(tools.volumeOf(id), 0);
  tools.dispose();

  const bare = setup();
  Object.defineProperty(bare.tabs, 'canSetVolume', { value: false });
  const other = bare.tabs.open({ url: 'https://music.example/' }).id;
  assert.equal(bare.tools.setVolume(other, 0.5), null);
  assert.equal(bare.tools.volumeOf(other), 1);
  bare.tools.dispose();
});

test('a finished timer clears itself after a minute, and one more minute starts it again (issue #130)', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5_000_000 });
  const prefs = new MemoryPrefs();
  const settings = new Settings(prefs, SCHEMA);
  const tabs = new MockTabs();
  const tools = new NotchTools({ prefs, settings, model: new TabModel(tabs), tabs, now: () => Date.now(), notify: () => {} });
  tools.timer = timerStart(2000, Date.now());
  t.mock.timers.tick(2100);
  assert.equal(tools.activity()?.kind, 'alarm');
  tools.snooze();
  assert.equal(tools.activity()?.kind, 'timer');
  t.mock.timers.tick(60100);
  assert.equal(tools.activity()?.kind, 'alarm');
  t.mock.timers.tick(59000);
  assert.equal(tools.activity()?.kind, 'alarm', 'still there just before the minute is up');
  t.mock.timers.tick(2000);
  assert.equal(tools.activity(), null);
  assert.equal(prefs.get(TIMER_KEY, null), null, 'nothing is left behind for the next start');
  tools.dispose();
});
