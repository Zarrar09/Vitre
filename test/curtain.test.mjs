import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCHEMA } from '../src/core/schema.mjs';
import { drawCurtain, raiseCurtain } from '../src/hosts/firefox/curtain/boot.mjs';

const DRAWN = 'data-vt-curtain';

// A window with only what the curtain uses. saved: Vitre's settings in it. isBarAway: whether the
// address bar hides itself and is not in.
function fakeWindow(saved = {}, { isBarAway = false } = {}) {
  const attributes = new Map(), classes = new Set(), sheets = new Set(), timers = [];
  const el = {
    attributes, dataset: {}, classList: { add: name => classes.add(name) },
    style: { setProperty() {}, removeProperty() {}, getPropertyValue: () => '' },
    setAttribute: (name, value) => attributes.set(name, value), getAttribute: name => attributes.get(name) ?? null, removeAttribute: name => attributes.delete(name), hasAttribute: name => attributes.has(name),
    matches: selector => selector.includes('data-vt-addressbar') && isBarAway,
  };
  globalThis.Services = { prefs: {
    PREF_STRING: 32, addObserver() {}, removeObserver() {},
    getPrefType: name => (name in saved ? 32 : 0), getStringPref: name => JSON.stringify(saved[name]),
  } };
  const body = {}, urlbar = {};
  return { el, body, urlbar, classes, sheets, timers, win: {
    document: { documentElement: el, body, getElementById: id => (id === 'urlbar' ? urlbar : null) },
    windowUtils: { AUTHOR_SHEET: 2, loadSheetUsingURIString: url => sheets.add(url), removeSheetUsingURIString: url => sheets.delete(url) },
    setTimeout: (run, ms) => timers.push({ run, ms }),
  } };
}

test('the curtain is the background from the settings, there at once', () => {
  const { win, el, classes, sheets } = fakeWindow({ 'vitre.appearance.theme': 'light', 'vitre.appearance.background': 'frost' });
  drawCurtain(win);
  assert.ok(el.hasAttribute(DRAWN));
  assert.ok(classes.has('vitre-tokens'));
  assert.equal(el.getAttribute('data-vt-bg'), 'frost');
  assert.equal(el.getAttribute('data-vt-theme'), 'light');
  assert.deepEqual([...sheets].map(url => url.split('/').at(-1)), ['glass.css', 'curtain.css', 'linux-ground.css']);
});

test('without any it is the one the settings start with', () => {
  const { win, el } = fakeWindow();
  drawCurtain(win);
  assert.ok(!el.hasAttribute('data-vt-bg') && !el.hasAttribute('data-vt-theme'));
  assert.equal(SCHEMA['appearance.background'].default, 'vitre');
  assert.equal(SCHEMA['appearance.theme'].default, 'system');
});

test('it goes up once, and what was behind it comes in: the window and the address bar', async () => {
  const { win, el, body, urlbar, sheets } = fakeWindow(), came = [];
  const motion = { animate: async part => { came.push(part); } };
  drawCurtain(win);
  await raiseCurtain(win, motion);
  await raiseCurtain(win, motion);
  assert.ok(!el.hasAttribute(DRAWN));
  assert.deepEqual(came, [body, urlbar]);
  assert.equal(sheets.size, 0, 'and leaves none of its styles');
});

test('an address bar that is away stays away', async () => {
  const { win, body } = fakeWindow({}, { isBarAway: true }), came = [];
  drawCurtain(win);
  await raiseCurtain(win, { animate: async part => { came.push(part); } });
  assert.deepEqual(came, [body]);
});

test('it goes up by itself should Vitre not come', () => {
  const { win, el, timers } = fakeWindow();
  drawCurtain(win);
  assert.equal(timers.length, 1);
  timers[0].run();
  assert.ok(!el.hasAttribute(DRAWN));
});
