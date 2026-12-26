import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockTabs } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';
import { tabMenu } from '../src/ui/tab-menu.mjs';
import { grouped } from '../src/ui/menu.mjs';

function setup(names = ['one', 'two', 'three']) {
  const tabs = new MockTabs();
  const ids = names.map(title => tabs.open({ url: `https://${title}.example/`, title, background: true }));
  tabs.activate(ids[0]);
  const model = new TabModel(tabs), said = [], opened = [];
  const actions = { splitWith: id => said.push(['split', id]), giveIcon: null, unload: id => said.push(['unload', id]), unloadOthers: id => said.push(['others', id]) };
  const menu = (id, more = {}) => grouped(...tabMenu(model.get(id), { model, tabs, actions, more: items => opened.push(items), ...more })).filter(i => i !== 'separator');
  const labels = (...args) => menu(...args).map(i => i.label);
  const press = (id, label, more) => menu(id, more).find(i => i.label === label).run();
  return { tabs, model, ids, said, opened, menu, labels, press };
}
const SPACES = names => ({ list: names.map((name, i) => ({ id: `s${i}`, name })), current: 's0' });

test('a tab can be copied, silenced and closed around', () => {
  const { tabs, ids, labels, press } = setup();
  assert.ok(!labels(ids[1]).includes('Mute'), 'a silent tab has nothing to mute');
  tabs.patch(ids[1], { audible: true });
  press(ids[1], 'Mute');
  assert.ok(tabs.get(ids[1]).muted && labels(ids[1]).includes('Unmute'));
  press(ids[1], 'Duplicate');
  assert.deepEqual(tabs.list().map(t => t.title), ['one', 'two', 'two', 'three']);
  press(ids[1], 'Close other tabs');
  assert.deepEqual(tabs.list().map(t => t.id), [ids[1]]);
});

test('closing the others leaves the pinned ones, and is not offered when there are no more', () => {
  const { tabs, ids, menu, press } = setup();
  tabs.pin(ids[2], true);
  press(ids[0], 'Close other tabs');
  assert.deepEqual(tabs.list().map(t => t.title), ['three', 'one']);
  assert.ok(menu(ids[0]).find(i => i.label === 'Close other tabs').disabled);
});

test('what a host cannot do is not offered', () => {
  const { model, ids } = setup();
  const bare = { pin() {}, close() {} };
  const labels = grouped(...tabMenu(model.get(ids[1]), { model, tabs: bare, actions: { giveIcon: null }, more() {} })).map(i => i.label ?? i);
  assert.deepEqual(labels, ['Pin tab', 'separator', 'Unload tab', 'Unload other tabs', 'separator', 'Close tab']);
});

test('one place or two to move to are in the menu, more have a list of their own', () => {
  const { tabs, ids, labels, press, opened } = setup();
  const moved = [];
  tabs.moveToWindow = id => moved.push(id);
  assert.ok(labels(ids[1]).includes('Move to a new window'));
  const two = { spaces: SPACES(['Home', 'Work']) };
  tabs.patch(ids[1], { space: 's0' });
  assert.deepEqual(labels(ids[1], two).filter(l => l.startsWith('Move')), ['Move to Work', 'Move to a new window']);
  const many = { spaces: SPACES(['Home', 'Work', 'Play']) };
  assert.deepEqual(labels(ids[1], many).filter(l => l.startsWith('Move')), ['Move to\u2026']);
  press(ids[1], 'Move to\u2026', many);
  assert.deepEqual(opened[0].map(i => i.label), ['Work', 'Play', 'A new window']);
  opened[0][2].run();
  assert.deepEqual(moved, [ids[1]]);
});

test('a pinned tab stays in every space, and the last tab in its window', () => {
  const { tabs, ids, labels } = setup(['one', 'two']);
  tabs.moveToWindow = () => {};
  tabs.pin(ids[1], true);
  assert.deepEqual(labels(ids[1], { spaces: SPACES(['Home', 'Work']) }).filter(l => l.startsWith('Move')), ['Move to a new window']);
  tabs.close(ids[1]);
  assert.ok(!labels(ids[0]).some(l => l.startsWith('Move')));
});

test('groups have a line between them, and none where there is nothing', () => {
  assert.deepEqual(grouped(null, [1, false, 2], [], [null], [3]), [1, 2, 'separator', 3]);
  assert.deepEqual(grouped(undefined, []), []);
});

const CONTAINERS = { list: [{ id: '1', name: 'Personal', colour: '#37adff' }, { id: '2', name: 'Work', colour: '#ff9f00' }], manage() {} };

test('a page can be opened again in another container, or in none', () => {
  const { tabs, ids, opened, labels, press } = setup();
  const into = [], containers = CONTAINERS, places = () => opened.at(-1).filter(i => i && i !== 'separator');
  assert.ok(!labels(ids[0]).includes('Open in a container\u2026'), 'nothing without containers');
  tabs.openIn = (id, container) => into.push([id, container]);
  press(ids[0], 'Open in a container\u2026', { containers });
  assert.deepEqual(places().map(i => i.label), ['Personal', 'Work', 'Manage containers\u2026']);
  places()[1].run();
  tabs.patch(ids[0], { container: containers.list[1] });
  press(ids[0], 'Open in a container\u2026', { containers });
  assert.deepEqual(places().map(i => [i.label, !!i.disabled]), [['Personal', false], ['Work', true], ['No container', false], ['Manage containers\u2026', false]]);
  places()[2].run();
  assert.deepEqual(into, [[ids[0], '2'], [ids[0], null]]);
  tabs.patch(ids[0], { url: 'about:addons' });
  assert.ok(!labels(ids[0], { containers }).includes('Open in a container\u2026'), 'the browser\'s own pages have no cookies');
});

test('a tab that uses the camera can be stopped from its menu, by the names of what it uses (issue #240)', () => {
  const { tabs, ids, labels, press } = setup();
  assert.ok(!labels(ids[1]).some(l => l.startsWith('Stop')));
  tabs.patch(ids[1], { sharing: 'camera microphone' });
  press(ids[1], 'Stop the camera and microphone');
  assert.equal(tabs.get(ids[1]).sharing, '');
});
