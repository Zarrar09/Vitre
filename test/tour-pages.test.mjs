import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockTabs } from '../src/core/host.mjs';
import { TabModel } from '../src/core/tabs.mjs';
import { TourPages } from '../src/ui/tour/pages.mjs';

function setup() {
  const tabs = new MockTabs(), front = tabs.open({ url: 'https://a.example/' }), model = new TabModel(tabs);
  const names = () => model.all().map(t => t.url.split('/').at(-1));
  return { tabs, model, front, names, pages: new TourPages({ tabs, model }) };
}

test('a page of the tour is opened once, and shown again after that', () => {
  const { model, names, pages } = setup();
  const day = pages.show('day'), night = pages.show('night');
  assert.equal(model.active().id, night);
  assert.equal(pages.show('day'), day);
  assert.equal(model.active().id, day);
  assert.deepEqual(names(), ['', 'day.html', 'night.html']);
});

test('they are closed at the end, and the tab from before is in front', () => {
  const { model, front, names, pages } = setup();
  pages.show('day');
  pages.show('night');
  pages.close();
  assert.deepEqual(names(), ['']);
  assert.equal(model.active().id, front);
});

test('one that somebody closed is opened again', () => {
  const { tabs, model, names, pages } = setup();
  tabs.close(pages.show('day'));
  const again = pages.show('day');
  assert.equal(model.active().id, again);
  assert.deepEqual(names(), ['', 'day.html']);
});

test('one that somebody went on from stays, in front if it was', () => {
  const { tabs, model, pages } = setup();
  const day = pages.show('day');
  pages.show('night');
  tabs.patch(day, { url: 'https://b.example/' });
  tabs.activate(day);
  pages.close();
  assert.deepEqual(model.all().map(t => t.url), ['https://a.example/', 'https://b.example/']);
  assert.equal(model.active().id, day);
});

test('with the tab from before gone there is a new one, not an empty window', () => {
  const { tabs, model, front, pages } = setup();
  pages.show('day');
  tabs.close(front);
  pages.close();
  assert.equal(model.all().length, 1);
  assert.ok(!/pages/.test(model.active().url ?? ''));
});
