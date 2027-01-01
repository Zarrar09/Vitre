import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AddressBar } from '../src/ui/addressbar.mjs';
import { Settings } from '../src/core/settings.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';
import { SCHEMA } from '../src/core/schema.mjs';

// Just enough of the DOM for the address bar: events, dataset, contains and focus.
class El extends EventTarget {
  constructor(doc, children = []) {
    super();
    this.ownerDocument = doc;
    this.children = children;
    this.dataset = {};
    this.style = {};
    this.hidden = false;
    this.removed = false;
  }
  contains(el) { return el === this || this.children.some(c => c.contains(el)); }
  append(el) { this.children.push(el); }
  remove() { this.removed = true; }
  setAttribute() {}
  focus() { this.ownerDocument.activeElement = this; this.dispatchEvent(new Event('focus')); }
  blur() {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = null;
    const out = new Event('focusout', { bubbles: true });
    this.dispatchEvent(out);
    this.ownerDocument.bar.dispatchEvent(new Event('focusout'));
  }
  select() {}
}

function setup({ mode, popup = false, busy = false, always = false } = {}) {
  const doc = { activeElement: null, createElementNS: () => new El(doc) };
  const input = new El(doc);
  const bar = new El(doc, [input]);
  doc.bar = bar;
  const root = new El(doc);
  const target = new El(doc);
  const settings = new Settings(new MemoryPrefs(), SCHEMA, { version: 1 });
  if (mode) settings.set('layout.addressBar', mode);
  const state = { popup, busy, left: 0 };
  const ab = new AddressBar({ settings, root, target, bar, input, always, popupOpen: () => state.popup, busy: () => state.busy, leave: () => { state.left++; input.blur(); } });
  return { doc, input, bar, root, target, settings, state, ab };
}

const tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
const key = k => Object.assign(new Event('keydown'), { key: k });

test('auto hide is the default and marks the window', () => {
  const { target, ab, root } = setup();
  assert.equal(target.dataset.vtAddressbar, 'auto');
  assert.equal(target.dataset.vtUrlbar, undefined);
  assert.equal(ab.shown, false);
  assert.equal(root.children.length, 1, 'a top edge strip is added');
  assert.equal(ab.strip.hidden, false);
});

test('focusing the input brings the bar in, losing focus sends it away', async () => {
  const { input, target, ab } = setup();
  input.focus();
  assert.equal(target.dataset.vtUrlbar, 'shown');
  input.blur();
  await tick();
  assert.equal(target.dataset.vtUrlbar, undefined);
  assert.equal(ab.shown, false);
});

test('the bar stays while a panel anchored to it is open', async () => {
  const { input, target, state, ab } = setup({ busy: true });
  input.focus();
  input.blur();
  await tick();
  assert.equal(target.dataset.vtUrlbar, 'shown');
  state.busy = false;
  ab.settle();
  await tick();
  assert.equal(target.dataset.vtUrlbar, undefined);
});

test('Escape closes suggestions first, then the bar, and returns to the page', async () => {
  const { input, target, state } = setup({ popup: true });
  input.focus();
  input.dispatchEvent(key('Escape'));
  await tick();
  assert.equal(target.dataset.vtUrlbar, 'shown');
  assert.equal(state.left, 0);
  state.popup = false;
  input.dispatchEvent(key('Escape'));
  await tick();
  assert.equal(target.dataset.vtUrlbar, undefined);
  assert.equal(state.left, 1);
});

test('the top edge shows the bar on hover and focuses it on click', async () => {
  const { ab, input, target, doc } = setup();
  ab.strip.dispatchEvent(new Event('pointerenter'));
  await tick(200);
  assert.equal(target.dataset.vtUrlbar, 'shown');
  assert.equal(doc.activeElement, null, 'hover does not take focus');
  ab.strip.dispatchEvent(new Event('pointerleave'));
  await tick(500);
  assert.equal(target.dataset.vtUrlbar, undefined);
  ab.strip.dispatchEvent(new Event('click'));
  assert.equal(doc.activeElement, input);
  assert.equal(target.dataset.vtUrlbar, 'shown');
});

test('a short pass over the top edge does nothing', async () => {
  const { ab, target } = setup();
  ab.strip.dispatchEvent(new Event('pointerenter'));
  await tick(40);
  ab.strip.dispatchEvent(new Event('pointerleave'));
  await tick(200);
  assert.equal(target.dataset.vtUrlbar, undefined);
});

test('always visible keeps the old bar and never hides it', async () => {
  const { input, target, ab, settings } = setup({ mode: 'always' });
  assert.equal(target.dataset.vtAddressbar, 'always');
  assert.equal(ab.strip.hidden, true);
  input.focus();
  input.dispatchEvent(key('Escape'));
  await tick();
  assert.equal(target.dataset.vtUrlbar, undefined);
  assert.equal(ab.shown, true);
  settings.set('layout.addressBar', 'auto hide');
  assert.equal(target.dataset.vtAddressbar, 'auto');
  assert.equal(target.dataset.vtUrlbar, 'shown', 'focused when switched, so it stays in');
});

test('a popup always has its address, whatever the setting', () => {
  const { target, ab, settings } = setup({ mode: 'auto hide', always: true });
  assert.equal(target.dataset.vtAddressbar, 'always');
  settings.set('layout.addressBar', 'always');
  settings.set('layout.addressBar', 'auto hide');
  assert.equal(target.dataset.vtAddressbar, 'always');
  assert.equal(ab.shown, true);
});

test('dispose removes the strip and the marks', () => {
  const { input, target, ab } = setup();
  input.focus();
  ab.dispose();
  assert.equal(ab.strip.removed, true);
  assert.equal(target.dataset.vtUrlbar, undefined);
  assert.equal(target.dataset.vtAddressbar, undefined);
});

test('keyboard only leaves out the top edge, focus still brings the bar in', async () => {
  const { input, target, ab } = setup({ mode: 'keyboard only' });
  assert.equal(target.dataset.vtAddressbar, 'auto');
  assert.equal(ab.strip.hidden, true);
  input.focus();
  assert.equal(target.dataset.vtUrlbar, 'shown');
  input.blur();
  await tick();
  assert.equal(target.dataset.vtUrlbar, undefined);
});

test('the position setting marks where the bar comes in, live', () => {
  const { target, settings, ab } = setup();
  assert.equal(target.dataset.vtAddressbarAt, 'top');
  settings.set('layout.addressBarPosition', 'centre');
  assert.equal(target.dataset.vtAddressbarAt, 'centre');
  ab.dispose();
  assert.equal(target.dataset.vtAddressbarAt, undefined);
});

test('a bar at the bottom moves the edge strip to the bottom', () => {
  const { ab, settings, target } = setup();
  settings.set('layout.addressBarPosition', 'bottom');
  assert.equal(target.dataset.vtAddressbarAt, 'bottom');
  assert.equal(ab.strip.style.bottom, '0');
  assert.equal(ab.strip.style.top, '');
  settings.set('layout.addressBarPosition', 'top');
  assert.equal(ab.strip.style.top, '0');
});

test('home: on a start page the bar stays in, in the middle, until the tab goes elsewhere', async () => {
  const { input, target, settings, ab } = setup();
  settings.set('layout.addressBarPosition', 'bottom');
  ab.setHome(true);
  assert.equal(ab.home, true);
  assert.equal(target.dataset.vtHome, '');
  ab.setHome(true, { isLeaving: true });
  assert.deepEqual([target.dataset.vtHome, ab.home], ['leaving', true], 'the page is not there yet');
  assert.equal(target.dataset.vtUrlbar, 'shown');
  assert.equal(target.dataset.vtAddressbarAt, 'home', 'home is in the middle wherever the bar usually comes in');
  input.focus();
  input.blur();
  await tick();
  assert.equal(target.dataset.vtUrlbar, 'shown', 'losing focus does not send it away');
  input.focus();
  input.dispatchEvent(key('Escape'));
  await tick();
  assert.equal(target.dataset.vtUrlbar, 'shown', 'nor does Escape');
  input.blur();
  ab.setHome(false);
  await tick();
  assert.equal(target.dataset.vtHome, undefined);
  assert.equal(target.dataset.vtUrlbar, 'away', 'leaving home takes the bar away without a fade');
  input.focus();
  assert.equal(target.dataset.vtUrlbar, 'shown', 'and it comes in again where it usually does');
  input.blur();
  await tick();
  assert.equal(target.dataset.vtUrlbar, undefined);
  assert.equal(target.dataset.vtAddressbarAt, 'bottom');
});
