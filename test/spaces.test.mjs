import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SPACES, firstSpaces, readSpaces, addSpace, renameSpace, removeSpace, neighbourOf, spaceBeside } from '../src/core/spaces.mjs';

const three = () => addSpace(addSpace(firstSpaces()));

test('spaces are added at the end, with an id and a name of their own', () => {
  const s = three();
  assert.deepEqual(s.list, [{ id: 's1', name: 'Space 1' }, { id: 's2', name: 'Space 2' }, { id: 's3', name: 'Space 3' }]);
  assert.equal(s.current, 's1', 'adding does not go there');
  const again = addSpace(removeSpace(s, 's2'));
  assert.deepEqual(again.list.map(x => x.id), ['s1', 's3', 's4'], 'an id is not used twice while a later one is there');
  assert.deepEqual(again.list.map(x => x.name), ['Space 1', 'Space 3', 'Space 4'], 'nor is a name');
  assert.equal(addSpace(s, '  Work\n stuff ').list.at(-1).name, 'Work stuff');
});

test('there is room for a handful', () => {
  let s = firstSpaces();
  for (let i = 0; i < 20; i++) s = addSpace(s);
  assert.equal(s.list.length, MAX_SPACES);
  assert.equal(addSpace(s), s);
});

test('a space can be renamed, but not to nothing', () => {
  const s = renameSpace(three(), 's2', ' School ');
  assert.equal(s.list[1].name, 'School');
  assert.equal(renameSpace(s, 's2', '   '), s);
});

test('removing one goes to its neighbour, and the last one stays', () => {
  const s = { ...three(), current: 's2' };
  assert.equal(neighbourOf(s, 's1'), 's2');
  assert.equal(neighbourOf(s, 's3'), 's2');
  assert.deepEqual(removeSpace(s, 's2'), { list: [s.list[0], s.list[2]], current: 's1' });
  assert.equal(removeSpace(s, 's3').current, 's2');
  assert.deepEqual(removeSpace(firstSpaces(), 's1'), firstSpaces());
  assert.equal(removeSpace(s, 's9'), s);
});

test('the one beside stops at the ends, or goes round', () => {
  const s = three();
  assert.equal(spaceBeside(s, 1), 's2');
  assert.equal(spaceBeside(s, -1), null);
  assert.equal(spaceBeside(s, -1, { round: true }), 's3');
  assert.equal(spaceBeside({ ...s, current: 's3' }, 1, { round: true }), 's1');
  assert.equal(spaceBeside(firstSpaces(), 1, { round: true }), null);
});

test('saved spaces are read back, whatever is in them', () => {
  const s = renameSpace({ ...three(), current: 's3' }, 's2', 'Work');
  assert.deepEqual(readSpaces(JSON.parse(JSON.stringify(s))), s);
  for (const broken of [null, 5, {}, { list: [] }, { list: [null, { id: 7 }, { id: '<b>' }] }]) assert.deepEqual(readSpaces(broken), firstSpaces());
  assert.deepEqual(readSpaces({ list: [{ id: 's4' }, { id: 's4', name: 'twice' }, { id: 's6', name: 9 }], current: 's9' }),
    { list: [{ id: 's4', name: 'Space 1' }, { id: 's6', name: '9' }], current: 's4' });
});
