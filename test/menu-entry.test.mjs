import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyIn, mayRemove, mayWrite, menuEntry } from '../src/core/menu-entry.mjs';
import { FirefoxMenuEntry } from '../src/hosts/firefox/menu-entry.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';

const of = (program, build = '20270101000000') => menuEntry({ id: 'vitre', name: 'Vitre', about: 'A browser', program, icon: '/a/icon.png', build });
const line = (entry, key) => entry.split('\n').find(l => l.startsWith(`${key}=`)).slice(key.length + 1);

test('an entry names the program, its windows and the links it opens', () => {
  const entry = of('/home/ada/vitre/vitre');
  assert.ok(entry.startsWith('[Desktop Entry]\n'));
  assert.equal(line(entry, 'Exec'), '/home/ada/vitre/vitre %u', 'no quotes, which xdg-open would take for a part of the name');
  assert.equal(line(entry, 'StartupWMClass'), 'vitre');
  assert.match(line(entry, 'MimeType'), /x-scheme-handler\/https;/);
  assert.match(entry, /\[Desktop Action private\]\nName=.+\nExec=\/home\/ada\/vitre\/vitre --private-window\n$/);
});

test('a path with signs of its own stays one word', () => {
  const odd = '/home/a "b"/50% $x\\y/vitre', entry = of(odd);
  // First the quotes of the command, then the backslashes of the file.
  assert.equal(line(entry, 'Exec'), 'env "/home/a \\\\"b\\\\"/50%% \\\\$x\\\\\\\\y/vitre" %u', 'GLib finds no program with a % in its path');
  assert.equal(line(of('/home/Zo\u00eb M/vitre'), 'Exec'), '"/home/Zo\u00eb M/vitre" %u');
  assert.equal(copyIn(entry).program, odd);
  assert.equal(entry.split('\n').length, of('/a').split('\n').length, 'and no line more');
});

test('who may write the entry', () => {
  const mine = { program: '/new/vitre', build: '20270201000000' }, other = of('/old/vitre'), later = of('/old/vitre', '20270301000000');
  assert.equal(mayWrite({ mine, there: null, exists: false }), true, 'there is none');
  assert.equal(mayWrite({ mine, there: null, exists: false, removed: true }), false, 'somebody took it away');
  assert.equal(mayWrite({ mine, there: '[Desktop Entry]\nExec=something', exists: true }), false, 'one that is not ours');
  assert.equal(mayWrite({ mine, there: other, exists: true }), true, 'a newer Vitre takes over');
  assert.equal(mayWrite({ mine, there: later, exists: true }), false, 'an older one does not');
  assert.equal(mayWrite({ mine, there: later, exists: false }), true, 'unless the newer one is gone');
  assert.equal(mayWrite({ mine, there: of('/new/vitre', '20270301000000'), exists: true }), true, 'its own one always');
});

test('whose entry makes way for the one of a package', () => {
  const mine = { program: '/opt/vitre/vitre', build: '20270201000000' };
  assert.equal(mayRemove({ mine, there: null, exists: false }), false);
  assert.equal(mayRemove({ mine, there: '[Desktop Entry]\nExec=something', exists: true }), false, 'one that is not ours stays');
  assert.equal(mayRemove({ mine, there: of('/old/vitre'), exists: true }), true);
  assert.equal(mayRemove({ mine, there: of('/old/vitre', '20270301000000'), exists: true }), false, 'a newer copy is still in use');
  assert.equal(mayRemove({ mine, there: of('/old/vitre', '20270301000000'), exists: false }), true);
});

function computer({ os = 'Linux', name = 'Vitre', writable = true, program = '/home/ada/vitre/vitre', data = '', build = '20270101000000', files = new Map() } = {}) {
  const places = { GreD: { path: program.replace(/\/[^/]+$/, ''), isWritable: () => writable }, Home: { path: '/home/ada' } };
  const win = {
    Ci: {}, PathUtils: { join: (...parts) => parts.join('/'), parent: path => path.replace(/\/[^/]+$/, '') },
    Services: { appinfo: { OS: os, name, appBuildID: build }, dirsvc: { get: key => places[key] }, env: { get: () => data } },
    IOUtils: { exists: async path => files.has(path), remove: async path => { files.delete(path); }, readUTF8: async path => files.get(path), makeDirectory: async () => {}, writeUTF8: async (path, text) => { files.set(path, text); } },
  };
  files.set(program, '');
  return { win, files };
}
const PLACE = '/home/ada/.local/share/applications/vitre.desktop';

test('Vitre writes its entry once, and for this user', async () => {
  const { win, files } = computer(), entry = new FirefoxMenuEntry(win, new MemoryPrefs());
  assert.equal(FirefoxMenuEntry.supportedBy(win), true);
  assert.equal(await entry.write(), true);
  assert.match(files.get(PLACE), /Icon=\/home\/ada\/vitre\/browser\/chrome\/icons\/default\/default128\.png/);
  win.IOUtils.writeUTF8 = async () => assert.fail('it is there already');
  assert.equal(await entry.write(), true);
});

test('an entry somebody took away comes back only when asked for', async () => {
  const { win, files } = computer(), entry = new FirefoxMenuEntry(win, new MemoryPrefs());
  await entry.write();
  files.delete(PLACE);
  assert.equal(await entry.write(), false);
  assert.equal(files.has(PLACE), false);
  assert.equal(await entry.write({ asked: true }), true);
  assert.equal(files.has(PLACE), true);
});

test('a system may keep its entries elsewhere, and only in a whole path', async () => {
  for (const [data, place] of [['/data', '/data/applications/vitre.desktop'], ['data', PLACE]]) {
    const { win, files } = computer({ data });
    await new FirefoxMenuEntry(win, new MemoryPrefs()).write();
    assert.ok(files.has(place), place);
  }
});

test('a package has an entry of its own, which an older one of the user would hide', async () => {
  const { win, files } = computer({ writable: false, program: '/opt/vitre/vitre' }), entry = new FirefoxMenuEntry(win, new MemoryPrefs());
  assert.equal(await entry.write(), true);
  assert.equal(files.has(PLACE), false, 'none is written');
  files.set(PLACE, of('/home/ada/vitre/vitre', '20260101000000'));
  assert.equal(await entry.write(), true);
  assert.equal(files.has(PLACE), false);
});

test('not in Firefox, and not elsewhere than on Linux', () => {
  for (const other of [{ os: 'WINNT' }, { name: 'Firefox' }]) assert.equal(FirefoxMenuEntry.supportedBy(computer(other).win), false, JSON.stringify(other));
});
