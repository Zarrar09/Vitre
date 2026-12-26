import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEFT_OUT, isPageLeftOut, lessOfGroup, lessOfPage } from '../src/hosts/firefox/settings-less.mjs';

const [gone, goneToo] = LEFT_OUT.settings;
const ids = config => (config.items ?? config.options ?? []).flatMap(part => [part.id ?? '-', ...ids(part)]);

test('a page is without the groups that are left out', () => {
  assert.deepEqual(lessOfPage({ l10nId: 'a', groupIds: ['tabs', LEFT_OUT.groups[0]] }), { l10nId: 'a', groupIds: ['tabs'] });
});

test('a setting is taken out of a group that stays, however deep it is', () => {
  const group = lessOfGroup({ items: [{ id: gone }, { id: 'opening', items: [{ id: 'one' }, { id: goneToo }] }] });
  assert.deepEqual(ids(group), ['opening', 'one']);
});

test('a row around nothing but what is left out goes too, and one that was empty before stays', () => {
  const row = (...items) => ({ control: 'moz-box-item', items });
  const group = lessOfGroup({ items: [{ id: 'list', options: [row({ id: 'one' }), row({ id: gone }), row()] }] });
  assert.deepEqual(ids(group), ['list', '-', 'one', '-']);
});

test('Firefox\'s own description of the group is not touched', () => {
  const config = { items: [{ id: gone }, { id: 'one' }] };
  lessOfGroup(config);
  assert.deepEqual(ids(config), [gone, 'one']);
});

test('pages are known by the name Firefox has for them', () => {
  assert.deepEqual(['experimental', 'privacy'].map(isPageLeftOut), [true, false]);
});
