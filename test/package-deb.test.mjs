import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { entryOf, filled } from '../scripts/package-deb.mjs';

const PARTS = new URL('../engine/debian/', import.meta.url), part = name => readFileSync(new URL(name, PARTS), 'utf8');

test('a template is filled in, and nothing is forgotten', () => {
  assert.equal(filled('a {{one}} b {{two}}', { one: 1, two: 'x' }), 'a 1 b x');
  assert.throws(() => filled('{{three}}', {}), /three/);
  const control = filled(part('control'), { version: '153.9.0-9', size: 5 });
  assert.match(control, /^Version: 153\.9\.0-9$/m);
  assert.ok(!control.includes('{{') && control.endsWith('\n') && !control.includes('\n\n'));
});

test('everything in the package speaks of the same places', () => {
  const entry = entryOf('20270101000000');
  assert.match(entry, /^Exec="\/opt\/vitre\/vitre" %u$/m);
  assert.match(entry, /^Icon=vitre$/m);
  assert.match(part('apparmor'), /^profile opt-vitre \/opt\/vitre\/\{vitre,vitre-bin\} /m);
  assert.match(part('io.github.zarrar09.vitre.policy'), />\/opt\/vitre\/install-update</);
  const profile = /^profile=(.+)$/m;
  assert.equal(profile.exec(part('postinst'))[1], profile.exec(part('postrm'))[1], 'what is written is also removed');
  for (const name of readdirSync(PARTS)) assert.ok(!part(name).includes('\r'), `${name} has the line ends of Linux`);
});
