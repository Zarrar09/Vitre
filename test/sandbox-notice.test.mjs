import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemoryPrefs } from '../src/core/host.mjs';
import { missingSandbox } from '../src/hosts/firefox/sandbox.mjs';
import { saySandbox } from '../src/ui/sandbox-notice.mjs';

const winWith = ({ os = 'Linux', name = 'Vitre', spaces = false, packaged = false }) => ({
  Services: { appinfo: { OS: os, name }, sysinfo: { getPropertyAsBool: key => ({ hasUserNamespaces: spaces, isPackagedApp: packaged })[key] } },
});

test('only a Linux that holds something back is spoken of', () => {
  assert.match(missingSandbox(winWith({})).guide, /docs\/linux\.md#/);
  for (const fine of [{ spaces: true }, { packaged: true }, { os: 'WINNT' }, { name: 'Firefox' }]) assert.equal(missingSandbox(winWith(fine)), null, JSON.stringify(fine));
});

test('it is said until somebody answered, and then no more', () => {
  for (const answer of ['run', 'later']) {
    const prefs = new MemoryPrefs(), shown = [], opened = [];
    const say = missing => saySandbox({ missing, prefs, notice: { show: (id, notice) => shown.push(notice) }, showPage: url => opened.push(url) });
    say(null);
    assert.equal(shown.length, 0);
    say({ guide: 'page' });
    say({ guide: 'page' });
    assert.equal(shown.length, 2, 'a start without an answer says it again');
    shown[0][answer]();
    say({ guide: 'page' });
    assert.equal(shown.length, 2);
    assert.deepEqual(opened, answer === 'run' ? ['page'] : []);
  }
});
