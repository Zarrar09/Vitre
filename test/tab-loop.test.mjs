import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepTabIn, stopsIn } from '../src/ui/tab-loop.mjs';

function panelWith(...stops) {
  const doc = { activeElement: null };
  const make = stop => Object.assign({ checkVisibility: () => !stop.away, focus() { doc.activeElement = this; } }, stop);
  const els = stops.map(make);
  const panel = Object.assign(new EventTarget(), { ownerDocument: doc, querySelectorAll: () => els.filter(el => !el.row) });
  const order = [panel, ...els];
  for (const el of order) el.compareDocumentPosition = other => [2, 0, 4][Math.sign(order.indexOf(other) - order.indexOf(el)) + 1];
  // Presses Tab on what has the focus. True when the browser is left to move it.
  const press = init => panel.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Tab', ...init }));
  keepTabIn(panel);
  return { doc, panel, els, press };
}

test('Tab goes from the last stop to the first and back, and is left alone between', () => {
  const { doc, els: [a, b, c], press } = panelWith({ id: 'a' }, { id: 'b' }, { id: 'c' });
  doc.activeElement = c;
  assert.equal(press(), false);
  assert.equal(doc.activeElement, a);
  assert.equal(press({ shiftKey: true }), false);
  assert.equal(doc.activeElement, c);
  doc.activeElement = b;
  assert.equal(press(), true);
  assert.equal(press({ shiftKey: true }), true);
  assert.equal(doc.activeElement, b);
});

test('back from the window itself is its last stop', () => {
  const { doc, panel, els: [, last], press } = panelWith({}, {});
  doc.activeElement = panel;
  assert.equal(press(), true, 'on to the first, which the browser does');
  assert.equal(press({ shiftKey: true }), false);
  assert.equal(doc.activeElement, last);
});

test('from a row that only the arrows lead to, Tab goes on to the stops around it', () => {
  const { doc, els: [a, , row], press } = panelWith({}, {}, { row: true });
  doc.activeElement = row;
  assert.equal(press({ shiftKey: true }), true);
  assert.equal(press(), false);
  assert.equal(doc.activeElement, a);
});

test('a group of radio buttons is one stop, and what is out of sight is none', () => {
  const { doc, els, press } = panelWith({ id: 'gone', away: true },
    { id: 'x', type: 'radio', name: 'g', checked: false }, { id: 'y', type: 'radio', name: 'g', checked: true }, { id: 'end' });
  const [, , chosen, end] = els;
  doc.activeElement = chosen;
  press({ shiftKey: true });
  assert.equal(doc.activeElement, end);
  press();
  assert.equal(doc.activeElement, chosen);
  const none = panelWith({ type: 'radio', name: 'g', checked: false }, { type: 'radio', name: 'g', checked: false });
  assert.equal(stopsIn(none.panel).length, 2, 'none is chosen yet: any of them');
});

test('Ctrl+Tab and an empty window are not its business', () => {
  const { doc, els: [only], press } = panelWith({});
  doc.activeElement = only;
  assert.equal(press({ ctrlKey: true }), true);
  assert.equal(press(), false);
  assert.equal(panelWith().press(), true);
});
