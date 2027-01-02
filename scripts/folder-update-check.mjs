// Puts a real build of Vitre for Linux over itself, the way its button Update does, and looks at what
// comes back: a new folder in the old place, with the same profile and the same tabs.
//
//   node scripts/folder-update-check.mjs <vitre-….tar.xz> [VERSION]
//
// With a version the archive is that of an older release, and the new one is fetched from GitHub, where the
// newest release has to be that version.
//
// Everything happens in a folder of its own, which is somebody's home for as long as it takes.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { check, newHome, result, until, update } from './update-check-lib.mjs';
import { BEFORE, NEXT } from '../src/hosts/firefox/folder-updater.mjs';
import { FILES } from '../src/core/updates.mjs';

const archive = resolve(process.argv[2]), version = process.argv[3], { home, env, remove } = newHome(), folder = join(home, 'My Vitre');
const before = join(folder, 'only-in-the-old-one');

execFileSync('tar', ['-xf', archive, '-C', home]);
renameSync(join(home, 'vitre'), folder);
writeFileSync(before, '');

// Releases before 1.09 fetched it to where temporary files go.
const { old, now } = await update({ program: join(folder, 'vitre'), env, file: version ? null : archive, name: FILES.linux, into: version ? tmpdir() : home });
check('Vitre can do it by itself in a folder of the user', old?.byItself && old.folder === folder, old?.folder);
check('The new one is in the place of the old one', !existsSync(before));
if (version) check('It is the new version', now?.version === version && old?.version !== version, `${old?.version} became ${now?.version}`);
check('Nothing is left beside it', await until(() => !existsSync(folder + BEFORE) && !existsSync(folder + NEXT), 10000));
const entry = join(home, 'data', 'applications', 'vitre.desktop');
check('The app menu leads to it', existsSync(entry) && readFileSync(entry, 'utf8').includes(folder));
remove();
process.exit(result());
