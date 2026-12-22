import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BACKGROUNDS, GLOWS, SCENES, isPicture } from '../src/core/backgrounds.mjs';
import { SCHEMA } from '../src/core/schema.mjs';
import { sceneUrl } from '../src/ui/scenes.mjs';

test('every background that comes with Vitre has its drawing', () => {
  const glass = readFileSync(new URL('../src/ui/glass.css', import.meta.url), 'utf8');
  for (const glow of Object.keys(GLOWS)) assert.ok(glass.includes(`--vt-bg-${glow}:`), glow);
  for (const scene of Object.keys(SCENES)) assert.ok(existsSync(fileURLToPath(sceneUrl(scene))), scene);
});

test('the setting offers them all, and only a picture has an address', () => {
  assert.deepEqual(SCHEMA['appearance.background'].values, BACKGROUNDS);
  assert.deepEqual(BACKGROUNDS.filter(isPicture), [...Object.keys(SCENES), 'photo']);
  for (const kind of [...Object.keys(GLOWS), 'colour', 'photo', 'toString']) assert.equal(sceneUrl(kind), null, kind);
});
