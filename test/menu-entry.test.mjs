import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyIn, mayWrite, menuEntry } from '../src/core/menu-entry.mjs';
import { FirefoxMenuEntry } from '../src/hosts/firefox/menu-entry.mjs';
import { MemoryPrefs } from '../src/core/host.mjs';

const of = (program, build = '20270101000000') => menuEntry({ id: 'vitre', name: 'Vitre', about: 'A browser', program, icon: '/a/icon.png', build });
const line = (entry, key) => entry.split('\n').find(l => l.startsWith(`${key}=`)).slice(key.length + 1);

test('an entry names the program, its windows and the links it opens', () => {
  const entry = of('/home/ada/vitre/vitre');
  assert.ok(entry.startsWith('[Desktop Entry]\n'));
  assert.equal(line(entry, 'Exec'), '"/home/ada/vitre/vitre" %u');
  assert.equal(line(entry, 'StartupWMClass'), 'vitre');
  assert.match(line(entry, 'MimeType'), /x-scheme-handler\/https;/);
  assert.match(entry, /\[Desktop Action private\]\nName=.+\nExec="\/home\/ada\/vitre\/vitre" --private-window\n$/);
});

test('a path with signs of its own stays one word', () => {
  const odd = '/home/a "b"/50% $x\\y/vitre', entry = of(odd);
  // First the quotes of the command, then the backslashes of the file.
  assert.equal(line(entry, 'Exec'), '"/home/a \\\\"b\\\\"/50%% \\\\$x\\\\\\\\y/vitre" %u');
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

function computer({ os = 'Linux', name = 'Vitre', writable = true, program = '/home/ada/vitre/vitre', data = '', build = '20270101000000', files = new Map() } = {}) {
  const places = { GreD: { path: program.replace(/\/[^/]+$/, ''), isWritable: () => writable }, XREExeF: { path: program }, Home: { path: '/home/ada' } };
  const win = {
    Ci: {}, PathUtils: { join: (...parts) => parts.join('/'), parent: path => path.replace(/\/[^/]+$/, '') },
    Services: { appinfo: { OS: os, name, appBuildID: build }, dirsvc: { get: key => places[key] }, env: { get: () => data } },
    IOUtils: { exists: async path => files.has(path), readUTF8: async path => files.get(path), makeDirectory: async () => {}, writeUTF8: async (path, text) => { files.set(path, text); } },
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

test('not in Firefox, not elsewhere than on Linux, and not where a package put it', () => {
  for (const other of [{ os: 'WINNT' }, { name: 'Firefox' }, { writable: false }]) assert.equal(FirefoxMenuEntry.supportedBy(computer(other).win), false, JSON.stringify(other));
});
