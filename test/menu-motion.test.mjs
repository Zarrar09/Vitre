import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MenuMotion, nearestIn } from '../src/hosts/firefox/menu-motion.mjs';

const box = { x: 100, y: 200, width: 300, height: 340 };

test('a menu grows from the corner at the pointer, wherever it had to go', () => {
  assert.deepEqual(nearestIn(box, { x: 98, y: 198 }), { x: 0, y: 0 });
  assert.deepEqual(nearestIn(box, { x: 402, y: 198 }), { x: 300, y: 0 });
  assert.deepEqual(nearestIn(box, { x: 402, y: 545 }), { x: 300, y: 340 });
});

test('a submenu grows from the side of its row, and a list from the middle of its field', () => {
  assert.deepEqual(nearestIn(box, { x: 20, y: 260 }), { x: 0, y: 60 });
  assert.deepEqual(nearestIn(box, { x: 250, y: 180 }), { x: 150, y: 0 });
});

// Just enough of a window and a menu to open one.
const opening = ({ moves = true, prevented = false, localName = 'menupopup' } = {}) => {
  const listeners = {}, played = [];
  const win = { mozInnerScreenX: 10, mozInnerScreenY: 20, document: {
    addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: type => { delete listeners[type]; },
  } };
  const drawn = { style: {}, offsetWidth: 264, offsetHeight: 304 };
  const menu = { localName, scrollBox: drawn, getBoundingClientRect: () => box, addEventListener(type, fn) { this.shown = fn; } };
  const parts = new MenuMotion({ win, motion: { play: (...args) => { played.push(args); return moves ? {} : null; } } });
  listeners.popupshowing({ target: menu, defaultPrevented: prevented, triggerEvent: { screenX: 410, screenY: 220 } });
  menu.shown?.();
  return { drawn, played, listeners, parts };
};

test('what is drawn in the menu moves, inside the room for its shadow', () => {
  const { drawn, played } = opening();
  assert.equal(played.length, 1);
  assert.equal(played[0][0], drawn);
  assert.equal(drawn.style.transformOrigin, '264px 0px');
});

test('nothing is measured without motion, and only menus that open are touched', () => {
  assert.equal(opening({ moves: false }).drawn.style.transformOrigin, undefined);
  assert.equal(opening({ prevented: true }).played.length, 0);
  assert.equal(opening({ localName: 'panel' }).played.length, 0);
});

test('it lets go of the window', () => {
  const { parts, listeners } = opening();
  parts.dispose();
  assert.deepEqual(listeners, {});
});
