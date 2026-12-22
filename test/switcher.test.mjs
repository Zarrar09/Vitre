import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TabCycle, Switcher, VISIBLE, cardsThatFit } from '../src/ui/switcher.mjs';
import { createMockHost } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';
import { Settings } from '../src/core/settings.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

test('the cycle steps forward and back with wrapping', () => {
  const c = new TabCycle(['a', 'b', 'c', 'd']);
  assert.equal(c.current, 'a');
  assert.equal(c.step(1), 'b');
  assert.equal(c.step(1), 'c');
  assert.equal(c.step(-1), 'b');
  c.step(1); c.step(1);
  assert.equal(c.step(1), 'a');
  assert.equal(c.step(-1), 'd');
  assert.equal(new TabCycle([]).step(1), null);
});

test('the cycle keeps its highlight when tabs change', () => {
  const c = new TabCycle(['a', 'b', 'c', 'd']);
  c.step(1); c.step(1);
  c.update(['a', 'b', 'x', 'c']);
  assert.equal(c.current, 'c');
  c.update(['a', 'b']);
  assert.equal(c.current, 'b');
});

test('the visible window follows the highlight', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `t${i}`);
  const c = new TabCycle(ids);
  assert.deepEqual(c.window(7), { start: 0, ids: ids.slice(0, 7) });
  for (let i = 0; i < 6; i++) c.step(1);
  assert.equal(c.window(7).start, 3);
  for (let i = 0; i < 7; i++) c.step(-1);
  assert.equal(c.current, 't11');
  assert.equal(c.window(7).start, 5);
  assert.deepEqual(new TabCycle(['a', 'b']).window(7).ids, ['a', 'b']);
});

test('a narrow window holds fewer cards, and never less than three', () => {
  assert.equal(cardsThatFit(1366), VISIBLE);
  assert.equal(cardsThatFit(3840), VISIBLE);
  for (const width of [500, 640, 760]) {
    const n = cardsThatFit(width);
    assert.ok(n >= 3 && n < VISIBLE && n * 102 + 76 <= width, `${n} cards in ${width}`);
  }
  assert.equal(cardsThatFit(200), 3);
});

function setup() {
  let clock = 1000;
  const host = createMockHost({ platform: 'win', now: () => clock++ });
  const ids = ['one', 'two', 'three', 'four'].map(t => host.tabs.open({ url: `https://${t}.test/`, title: t }));
  const model = new TabModel(host.tabs);
  const settings = new Settings(host.prefs, SCHEMA, { platform: 'win' });
  const timers = [];
  const win = {
    setTimeout: fn => { timers.push(fn); return timers.length; },
    clearTimeout: id => { timers[id - 1] = null; },
    addEventListener() {}, removeEventListener() {},
  };
  const root = { ownerDocument: { defaultView: win } };
  const sw = new Switcher({ model, settings, motion: null, root });
  return { host, ids, model, settings, sw, timers };
}

test('a quick tap flips between the last two tabs with no overlay', () => {
  const { ids, model, sw, timers } = setup();
  assert.equal(model.active().id, ids[3]);
  sw.press(); sw.commit();
  assert.equal(model.active().id, ids[2]);
  assert.equal(sw.isShown, false);
  assert.equal(timers.filter(Boolean).length, 0, 'the show timer is cleared');
  sw.press(); sw.commit();
  assert.equal(model.active().id, ids[3]);
});

test('stepping goes through recently used tabs and Shift reverses', () => {
  const { host, ids, model, sw } = setup();
  host.tabs.activate(ids[0]);
  host.tabs.activate(ids[3]);
  // Recent order is now four, one, three, two.
  sw.press(); sw.press(); sw.press();
  assert.equal(sw.highlighted, ids[1]);
  sw.press(true);
  assert.equal(sw.highlighted, ids[2]);
  sw.commit();
  assert.equal(model.active().id, ids[2]);
  sw.press(true);
  assert.equal(sw.highlighted, ids[1], 'Shift from the start goes to the least recent tab');
  sw.cancel();
  assert.equal(model.active().id, ids[2], 'cancel keeps the current tab');
  assert.equal(sw.isActive, false);
});

test('the setting turns Vitre order off', () => {
  const { settings, sw } = setup();
  assert.equal(sw.enabled, true);
  settings.set('tabs.ctrlTabOrder', 'firefox');
  assert.equal(sw.enabled, false);
});

test('a closed tab leaves the cycle', () => {
  const { host, ids, sw, model } = setup();
  sw.press();
  assert.equal(sw.highlighted, ids[2]);
  host.tabs.close(ids[2]);
  assert.ok(sw.highlighted && sw.highlighted !== ids[2]);
  sw.commit();
  assert.ok(model.active());
});
