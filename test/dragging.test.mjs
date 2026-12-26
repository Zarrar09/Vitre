import { test } from 'node:test';
import assert from 'node:assert/strict';
import { edgePush, scrollToShow } from '../src/core/edge-scroll.mjs';
import { MockTabs } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';
import { WindowDrop } from '../src/ui/window-drop.mjs';

test('a list scrolls while something is held near its top or bottom, faster the closer it is', () => {
  const box = { top: 100, bottom: 500 };
  assert.equal(edgePush(300, box), 0);
  assert.ok(edgePush(130, box) < 0 && edgePush(105, box) < edgePush(130, box));
  assert.ok(edgePush(470, box) > 0 && edgePush(495, box) > edgePush(470, box));
  assert.equal(edgePush(900, box), edgePush(1200, box), 'and no faster than that far outside');
});

test('a tab let go well outside the window gets one of its own', () => {
  const tabs = new MockTabs(), model = new TabModel(tabs), moved = [];
  tabs.moveToWindow = (id, at) => moved.push([id, at]);
  const first = tabs.open({ url: 'https://one.example' });
  const drop = new WindowDrop({ win: { innerWidth: 1000, innerHeight: 700, mozInnerScreenX: 50, mozInnerScreenY: 20 }, model, tabs });
  assert.equal(drop.target(1200, 300, model.get(first)), null, 'not the only tab there is');
  tabs.open({ url: 'https://two.example' });
  const tab = model.get(first);
  assert.equal(drop.target(500, 300, tab), null, 'nor one still inside');
  assert.equal(drop.target(-30, 300, tab), null, 'nor one that ran a little over the edge');
  for (const [x, y] of [[-80, 300], [1100, 300], [500, -90], [500, 800]]) assert.deepEqual(drop.target(x, y, tab), { at: { x: x + 50, y: y + 20 } });
  drop.take(tab, drop.target(1100, 300, tab));
  assert.deepEqual(moved, [[first, { x: 1150, y: 320 }]]);
});

test('a split leaves a window as a whole', () => {
  const tabs = new MockTabs(), model = new TabModel(tabs);
  const [a, b] = ['one', 'two'].map(name => tabs.open({ url: `https://${name}.example` }));
  for (const id of [a, b]) tabs.patch(id, { split: 's1' });
  assert.deepEqual(model.othersThan(a), []);
  const c = tabs.open({ url: 'https://three.example' });
  assert.deepEqual(model.othersThan(a).map(t => t.id), [c]);
});

test('a list is scrolled no further than a row needs to be in view', () => {
  const at = (top, scrollTop, clientHeight = 200) => scrollToShow({ top, height: 36 }, { scrollTop, clientHeight }, 24);
  assert.equal(at(80, 0), null, 'in view already');
  assert.equal(at(300, 0), 160, 'below: its end is clear of the lower edge');
  assert.equal(at(100, 160), 76, 'above: its start is clear of the upper one');
  assert.equal(at(0, 160), 0, 'the first one is at the top');
  assert.equal(at(0, 0), null);
  assert.equal(at(300, 0, 60), 288, 'in a low list it is in the middle');
  assert.equal(at(300, 0, 0), null, 'and one that is not shown stays');
});
