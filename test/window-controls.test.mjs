import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WindowControls } from '../src/hosts/firefox/window-controls.mjs';

class El extends EventTarget {
  dataset = {}; children = []; removed = false; signs = {};
  style = { setProperty: (name, value) => { this.signs[name] = value; } };
  ownerDocument = { createElementNS: () => new El() };
  append(el) { this.children.push(el); }
  setAttribute() {}
  remove() { this.removed = true; }
}
const tick = ms => new Promise(r => setTimeout(r, ms));
const setup = () => {
  const root = new El(), target = new El(), controls = new El();
  const buttons = Object.fromEntries(['min', 'max', 'restore', 'close'].map(name => [`.titlebar-${name}`, new El()]));
  controls.querySelector = selector => buttons[selector] ?? null;
  return { root, target, controls, buttons, wc: new WindowControls({ root, target, controls, iconUrl: name => `url(${name})`, leaveMs: 10 }) };
};
const fire = (el, type) => el.dispatchEvent(new Event(type));

test('the window buttons come in at their corner of the top edge and leave after it', async () => {
  const { target, controls, wc } = setup();
  assert.equal(target.dataset.vtControls, undefined, 'out of the way at rest');
  fire(wc.strip, 'pointerenter');
  assert.equal(target.dataset.vtControls, 'shown');
  // From the edge down onto the buttons: they stay.
  fire(wc.strip, 'pointerleave');
  fire(controls, 'pointerenter');
  await tick(25);
  assert.equal(wc.shown, true);
  fire(controls, 'pointerleave');
  await tick(25);
  assert.equal(wc.shown, false);
});

test('each button has one of Vitre\'s icons for a sign', () => {
  const { buttons } = setup();
  assert.deepEqual(Object.values(buttons).map(b => b.signs['--vt-sign']), ['url(minimize)', 'url(maximize)', 'url(restore)', 'url(close)']);
});

test('disposing takes the strip and the mark away', () => {
  const { target, wc } = setup();
  wc.show();
  wc.dispose();
  assert.equal(target.dataset.vtControls, undefined);
  assert.equal(wc.strip.removed, true);
});

// The bug in issue #128: a rule for every toolbar item also matched the hidden address bar's
// container, which then lay over the top of every page.
test('no rule gives the pointer back to every item of the hidden toolbar', () => {
  const css = readFileSync(new URL('../src/hosts/firefox/firefox.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/pointer-events:\s*auto/.test(body) || !selector.includes('#nav-bar')) continue;
    assert.doesNotMatch(selector, /toolbaritem|toolbarbutton|#urlbar-container/, selector.trim());
  }
});
