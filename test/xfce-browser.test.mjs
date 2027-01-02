import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withXfceChoice, xfceChoice, xfceHelper } from '../src/core/xfce-browser.mjs';
import { FirefoxXfceBrowser } from '../src/hosts/firefox/xfce-browser.mjs';

const APP = { id: 'vitre', name: 'Vitre', program: '/home/ada/My Apps/vitre/vitre', icon: '/a/icon.png' };

test('the file tells XFCE how to start it, with a link and without one', () => {
  const lines = xfceHelper(APP).split('\n');
  assert.ok(lines.includes('X-XFCE-CommandsWithParameter="/home/ada/My Apps/vitre/vitre" "%s"'));
  assert.ok(lines.includes('X-XFCE-Commands="/home/ada/My Apps/vitre/vitre"'));
  assert.ok(lines.includes('Type=X-XFCE-Helper') && lines.includes('X-XFCE-Category=WebBrowser'));
  assert.match(xfceHelper({ ...APP, program: '/a $b/vitre' }), /^X-XFCE-Commands="\/a \\\\\$b\/vitre"$/m, 'a sign of the shell stays one');
});

test('the choice is one line, and the others stay', () => {
  assert.equal(xfceChoice(null), null);
  assert.equal(xfceChoice('TerminalEmulator=xterm\nWebBrowser=firefox\n'), 'firefox');
  assert.equal(withXfceChoice(null, 'vitre'), 'WebBrowser=vitre\n');
  assert.equal(withXfceChoice('TerminalEmulator=xterm', 'vitre'), 'TerminalEmulator=xterm\nWebBrowser=vitre\n');
  assert.equal(withXfceChoice('WebBrowser=firefox\nMailReader=mutt\n', 'vitre'), 'WebBrowser=vitre\nMailReader=mutt\n');
});

function desktop({ name = 'XFCE', os = 'Linux', files = new Map() } = {}) {
  const env = { XDG_CURRENT_DESKTOP: name };
  return { files, win: {
    Ci: {}, PathUtils: { join: (...parts) => parts.join('/'), parent: path => path.replace(/\/[^/]+$/, '') },
    Services: { appinfo: { OS: os }, env: { get: key => env[key] ?? '' }, dirsvc: { get: () => ({ path: '/home/ada' }) } },
    IOUtils: { exists: async path => files.has(path), readUTF8: async path => files.get(path), makeDirectory: async () => {}, writeUTF8: async (path, text) => { files.set(path, text); } },
  } };
}

test('it is the browser of XFCE once it was chosen, and no longer when somebody picks another', async () => {
  const { win, files } = desktop(), browser = new FirefoxXfceBrowser(win, APP), choice = '/home/ada/.config/xfce4/helpers.rc';
  files.set(choice, 'WebBrowser=firefox\n');
  assert.equal(await browser.isChosen(), false);
  await browser.choose();
  assert.equal(await browser.isChosen(), true);
  assert.equal(files.get(choice), 'WebBrowser=vitre\n');
  assert.equal(files.get('/home/ada/.local/share/xfce4/helpers/vitre.desktop'), xfceHelper(APP));
  assert.equal(await new FirefoxXfceBrowser(win, { ...APP, program: '/other/vitre' }).isChosen(), false, 'another copy is not this one');
  files.set(choice, 'WebBrowser=firefox\n');
  assert.equal(await browser.isChosen(), false);
});

test('only on XFCE', () => {
  assert.equal(FirefoxXfceBrowser.supportedBy(desktop().win), true);
  assert.equal(FirefoxXfceBrowser.supportedBy(desktop({ name: 'X-Foo:XFCE' }).win), true);
  for (const other of [{ name: 'GNOME' }, { name: '' }, { os: 'WINNT' }]) assert.equal(FirefoxXfceBrowser.supportedBy(desktop(other).win), false);
});
