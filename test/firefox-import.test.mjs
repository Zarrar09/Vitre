// Bringing things over from a Firefox on this computer (issue #277): reading its profiles, its
// bookmarks and what it has locked. The locked values are from a profile made up for this test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hex, numberOf, readDer } from '../src/core/der.mjs';
import { loginOpener } from '../src/core/firefox-logins.mjs';
import { profilesIn } from '../src/core/firefox-profiles.mjs';
import { iconsFor } from '../src/core/firefox-icons.mjs';
import { addressesIn, bookmarkTrees } from '../src/core/firefox-bookmarks.mjs';

const bytes = base64 => Uint8Array.from(Buffer.from(base64, 'base64'));

test('DER is read with its lengths and parts', () => {
  const list = readDer(Uint8Array.of(0x30, 6, 0x02, 1, 7, 0x04, 1, 9, 0xff));
  assert.deepEqual([list.parts.length, numberOf(list.parts[0]), hex(list.parts[1].value), list.all.length], [2, 7, '09', 8]);
  const long = readDer(Uint8Array.from([0x04, 0x81, 200, ...Array(200).fill(5)]));
  assert.deepEqual([long.value.length, long.all.length, long.parts], [200, 203, null]);
  for (const cut of [[], [0x30], [0x04, 5, 1], [0x04, 0x80, 1], [0x04, 0x81]]) assert.throws(() => readDer(Uint8Array.from(cut)), /DER/);
});

const made = JSON.parse(readFileSync(new URL('./fixtures/firefox-logins.json', import.meta.url), 'utf8'));
const LOCK = { salt: bytes(made.salt), keys: [{ id: bytes(made.key.id), locked: bytes(made.key.locked) }] };
const LOGINS = Object.entries(made.values);

test('what Firefox has locked is opened, whatever its letters and length', async () => {
  const open = await loginOpener(LOCK);
  for (const [text, locked] of LOGINS) assert.equal(await open(locked), text);
});

test('with a primary password nothing is opened', async () => {
  const { salt, key } = made.withPrimaryPassword;
  assert.equal(await loginOpener({ salt: bytes(salt), keys: [{ id: bytes(key.id), locked: bytes(key.locked) }] }), null);
});

test('a login with an unknown key or another lock says so', async () => {
  const open = await loginOpener({ ...LOCK, keys: [{ ...LOCK.keys[0], id: Uint8Array.of(1) }] });
  await assert.rejects(open(LOGINS[0][1]), /key that is not there/);
  const older = bytes(LOGINS[0][1]);
  older[older.indexOf(0x2a)] = 0x07;
  await assert.rejects((await loginOpener(LOCK))(Buffer.from(older).toString('base64')), /not known/);
});

test('profiles.ini gives the profiles, the one Firefox starts with first', () => {
  const text = `[Install308046B0AF4A39CB]
Default=Profiles/ab.default-release
Locked=1

[Profile2]
Name=Work
IsRelative=0
Path=D:\\Firefox\\work

[Profile1]
Name=default
IsRelative=1
Path=Profiles/old.default
Default=1

[Profile0]
Name=default-release
IsRelative=1
Path=Profiles/ab.default-release
StoreID=1f2e3d

[General]
StartWithLastProfile=1
`;
  const expected = [
    { name: 'default-release', path: 'Profiles/ab.default-release', relative: true, group: '1f2e3d' },
    { name: 'default', path: 'Profiles/old.default', relative: true, group: null },
    { name: 'Work', path: 'D:\\Firefox\\work', relative: false, group: null },
  ];
  assert.deepEqual(profilesIn(text), expected);
  assert.deepEqual(profilesIn(text.replaceAll('\n', '\r\n')), expected);
  assert.deepEqual(profilesIn(''), []);
});

const added = new Date(0);
const row = (id, parent, type, title, url = null, guid = `guid${id}`) => ({ id, parent, type, title, url, guid, added });
const roots = [row(1, 0, 2, '', null, 'root________'), row(2, 1, 2, 'menu', null, 'menu________'), row(3, 1, 2, 'toolbar', null, 'toolbar_____'), row(4, 1, 2, 'tags', null, 'tags________'), row(5, 1, 2, 'unfiled', null, 'unfiled_____')];

test('bookmarks keep their folders, order and tags', () => {
  const trees = bookmarkTrees([
    ...roots,
    row(10, 3, 1, 'Garden', 'https://garden.example/'), row(11, 3, 2, 'Kitchen'),
    row(12, 11, 1, 'Bread', 'https://bread.example/'), row(13, 11, 3, null), row(14, 11, 2, 'Soups'), row(15, 14, 1, 'خوراک', 'https://soup.example/'),
    row(20, 4, 2, 'food'), row(21, 20, 1, null, 'https://bread.example/'),
  ]);
  assert.deepEqual(trees, [{ guid: 'toolbar_____', children: [
    { type: 1, dateAdded: added, title: 'Garden', url: 'https://garden.example/' },
    { type: 2, dateAdded: added, title: 'Kitchen', children: [
      { type: 1, dateAdded: added, title: 'Bread', url: 'https://bread.example/', tags: ['food'] },
      { type: 3, dateAdded: added },
      { type: 2, dateAdded: added, title: 'Soups', children: [{ type: 1, dateAdded: added, title: 'خوراک', url: 'https://soup.example/' }] },
    ] },
  ] }]);
  assert.deepEqual(addressesIn(trees), ['https://garden.example/', 'https://bread.example/', 'https://soup.example/']);
});

test('what is here already, and what Mozilla put there, is left out', () => {
  const rows = [
    ...roots,
    row(6, 2, 2, 'Mozilla Firefox'), row(7, 6, 1, 'Get Help', 'https://support.mozilla.org/products/firefox'),
    row(8, 3, 1, 'Getting Started', 'https://www.mozilla.org/firefox/central/'),
    row(9, 3, 1, 'Most Visited', 'place:sort=8'),
    row(10, 3, 2, 'Kitchen'), row(11, 10, 1, 'Bread', 'https://bread.example/'), row(12, 10, 3, null),
    row(13, 5, 1, 'MDN', 'https://developer.mozilla.org/'),
  ];
  assert.deepEqual(bookmarkTrees(rows, new Set(['https://bread.example/'])), [
    { guid: 'unfiled_____', children: [{ type: 1, dateAdded: added, title: 'MDN', url: 'https://developer.mozilla.org/' }] },
  ]);
  // Someone's own folder of that name stays.
  const own = bookmarkTrees([...roots, row(6, 2, 2, 'Firefox'), row(7, 6, 1, 'A game', 'https://game.example/')]);
  assert.equal(own[0].children[0].title, 'Firefox');
});

test('a page has its own icon in the best size, or that of its site', () => {
  const own = [{ page: 'https://a.example/x', id: 1, width: 16 }, { page: 'https://a.example/x', id: 2, width: 180 }, { page: 'https://a.example/x', id: 3, width: 96 }, { page: 'https://other.example/', id: 4, width: 32 }];
  const shared = [{ icon: 'https://a.example/favicon.ico', id: 5, width: 32 }, { icon: 'https://b.example/favicon.ico', id: 6, width: 16 }, { icon: 'https://b.example/favicon.ico', id: 7, width: 48 }];
  assert.deepEqual([...iconsFor(['https://a.example/x', 'https://b.example/deep/page', 'https://none.example/', 'javascript:void 0'], { own, shared })],
    [['https://a.example/x', 3], ['https://b.example/deep/page', 7]]);
});
