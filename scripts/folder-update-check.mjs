// Puts a real build of Vitre for Linux over itself, the way its button Update does, and looks at what
// comes back: a new folder in the old place, with the same profile and the same tabs.
//
//   node scripts/folder-update-check.mjs <vitre-….tar.xz>
//
// Everything happens in a folder of its own, which is somebody's home for as long as it takes.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { check, newHome, result, until, update } from './update-check-lib.mjs';
import { BEFORE, NEXT } from '../src/hosts/firefox/folder-updater.mjs';
import { FILES } from '../src/core/updates.mjs';

const archive = resolve(process.argv[2]), { home, env, remove } = newHome(), folder = join(home, 'My Vitre');
const before = join(folder, 'only-in-the-old-one');

execFileSync('tar', ['-xf', archive, '-C', home]);
renameSync(join(home, 'vitre'), folder);
writeFileSync(before, '');

const { old } = await update({ program: join(folder, 'vitre'), env, file: archive, name: FILES.linux });
check('Vitre can do it by itself in a folder of the user', old?.byItself && old.folder === folder, old?.folder);
check('The new one is in the place of the old one', !existsSync(before));
check('Nothing is left beside it', await until(() => !existsSync(folder + BEFORE) && !existsSync(folder + NEXT), 10000));
const entry = join(home, 'data', 'applications', 'vitre.desktop');
check('The app menu leads to it', existsSync(entry) && readFileSync(entry, 'utf8').includes(folder));
remove();
process.exit(result());
