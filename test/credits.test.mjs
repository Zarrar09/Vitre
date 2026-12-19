import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CREDITS } from '../src/core/credits.mjs';

test('every bundled add-on is credited in About with its licence and source', () => {
  const addons = JSON.parse(readFileSync(new URL('../engine/addons.json', import.meta.url), 'utf8'));
  for (const a of addons.addons ?? addons) {
    const c = CREDITS.find(x => x.id === a.id);
    assert.ok(c, `${a.name} ships, so About must name it`);
    assert.ok(c.links.some(l => l.url === a.source), `${a.name}: About links to its source, ${a.source}`);
    assert.ok(c.links.some(l => /licen[cs]e/i.test(l.label)), `${a.name}: About links to its licence`);
  }
});

test('credit links are https or Firefox pages', () => {
  for (const c of CREDITS) for (const l of c.links) assert.match(l.url, /^(https:\/\/|about:)/, `${c.name}: ${l.url}`);
});

test('the Firefox source link is the release Vitre is pinned to', () => {
  const { version } = JSON.parse(readFileSync(new URL('../engine/firefox.json', import.meta.url), 'utf8'));
  const firefox = CREDITS.find(c => c.id === 'firefox');
  assert.ok(firefox.links.some(l => l.url === `https://archive.mozilla.org/pub/firefox/releases/${version}/source/`), `update the link when the pin moves to ${version}`);
});
