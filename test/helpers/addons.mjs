// Stand-ins for the built-in add-ons, so import tests run without downloading them.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readAddons } from '../../scripts/addons.mjs';

export function fakeAddons() {
  const dir = mkdtempSync(join(tmpdir(), 'vitre-addons-'));
  return readAddons().map(addon => {
    const file = join(dir, `${addon.id}.xpi`);
    writeFileSync(file, `stand-in for ${addon.name}`);
    return { ...addon, file };
  });
}
