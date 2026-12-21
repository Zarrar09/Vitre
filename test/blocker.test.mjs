import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wireBlocker, actionWidgetId, BLOCKER_ID } from '../src/hosts/firefox/blocker.mjs';

test('the widget id is the one Firefox gives an extension\'s toolbar button', () => {
  assert.equal(actionWidgetId(BLOCKER_ID), 'ublock0_raymondhill_net-browser-action');
  assert.equal(actionWidgetId('a.b+c@Example.org'), 'a_b_c_example_org-browser-action');
});

// A window with a toolbar button that may or may not be there, and its badge.
function fakeWindow() {
  const observers = [];
  const listeners = new Set();
  const timers = [];
  const button = { disabled: false, attrs: {}, getAttribute(n) { return this.attrs[n] ?? null; } };
  const widget = { id: actionWidgetId(BLOCKER_ID), querySelector: sel => (sel === '.unified-extensions-item-action-button' ? button : null) };
  const win = {
    present: true,
    document: { getElementById: id => (win.present && id === widget.id ? widget : null) },
    MutationObserver: class {
      constructor(cb) { this.cb = cb; this.target = null; observers.push(this); }
      observe(target) { this.target = target; }
      disconnect() { this.target = null; }
    },
    CustomizableUI: { addListener: l => listeners.add(l), removeListener: l => listeners.delete(l) },
    setTimeout: fn => { timers.push(fn); return timers.length; },
    clearTimeout: () => {},
  };
  const badge = text => {
    if (text == null) delete button.attrs.badge; else button.attrs.badge = text;
    for (const o of observers) if (o.target === button) o.cb([]);
  };
  const flush = () => { while (timers.length) timers.shift()(); };
  return { win, button, widget, listeners, badge, flush };
}

test('the shield follows the button\'s badge, and goes when the add-on does', () => {
  const { win, button, widget, listeners, badge, flush } = fakeWindow();
  const states = [];
  const blocker = wireBlocker({ win, sidebar: { setBlocked: s => states.push(s) }, ChromeUtils: null });
  assert.deepEqual(states.at(-1), { count: '' });
  badge('27');
  assert.deepEqual(states.at(-1), { count: '27' });
  badge(null);
  assert.deepEqual(states.at(-1), { count: '' });

  button.disabled = true;
  badge('3');
  assert.equal(states.at(-1), null);
  button.disabled = false;

  // Turned off in about:addons: Firefox destroys the widget, then the button leaves.
  win.present = false;
  for (const l of listeners) l.onWidgetDestroyed(widget.id);
  flush();
  assert.equal(states.at(-1), null);
  // And back.
  win.present = true;
  for (const l of listeners) l.onWidgetAfterDOMChange(widget);
  flush();
  assert.deepEqual(states.at(-1), { count: '3' });

  blocker.dispose();
  assert.equal(listeners.size, 0);
});

test('without the add-on running, opening its panel does nothing', () => {
  const { win } = fakeWindow();
  win.WebExtensionPolicy = { getByID: () => null };
  const blocker = wireBlocker({ win, sidebar: { setBlocked() {} }, ChromeUtils: null });
  assert.equal(blocker.open({}), false);
  blocker.dispose();
});
