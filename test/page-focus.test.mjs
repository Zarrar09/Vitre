import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keysToPage } from '../src/ui/page-focus.mjs';

function setup() {
  const frames = [], body = {}, field = {};
  const doc = { body, documentElement: {}, activeElement: field, defaultView: { requestAnimationFrame: fn => frames.push(fn) } };
  const root = Object.assign(new EventTarget(), { ownerDocument: doc });
  let pages = 0;
  const off = keysToPage(root, () => pages++);
  const leave = (to, relatedTarget = null) => {
    doc.activeElement = to;
    root.dispatchEvent(Object.assign(new Event('focusout'), { relatedTarget }));
    for (const fn of frames.splice(0)) fn();
  };
  return { body, field, leave, off, get pages() { return pages; } };
}

test('the page gets the keys when nothing of the window has them', () => {
  const t = setup();
  t.leave(t.body);
  assert.equal(t.pages, 1);
  t.leave(null);
  assert.equal(t.pages, 2);
});

test('a part that hands the focus to another keeps it from the page', () => {
  const t = setup();
  t.leave(t.field, t.field);
  t.leave(t.field);
  assert.equal(t.pages, 0, 'also when it comes back within the frame, or the window is left');
  t.off();
  t.leave(t.body);
  assert.equal(t.pages, 0);
});
