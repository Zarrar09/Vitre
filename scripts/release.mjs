// Collects a Windows release from the local build: the installer and the portable zip under
// release names, with SHA256SUMS, in dist/release/<version>. The version is read from the
// build itself, so the files can never be named after a version that was not built.
//
//   npm run release                       collect, hash and report signatures
//   npm run release -- --linux <archive> --deb <package>
//                                         with the build for Linux, which GitHub makes (release.yml)
//   npm run release -- --publish          also open a draft GitHub release, called Vitre <version>
//
// A draft is invisible to users and to the release notice until it is published on GitHub.
// docs/releasing.md has the whole checklist.
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { ROOT, SRC, objdir } from './engine-lib.mjs';
import { signatureStatus } from './sign.mjs';
import { FILES, parseVersion, titleOf } from '../src/core/updates.mjs';

// "1.09", from the default prefs of a build or from engine/prefs/vitre.js.
export function builtVersion(builtPrefs) {
  const version = /^pref\("vitre\.version",\s*"(.*)"\);/m.exec(builtPrefs)?.[1];
  if (!parseVersion(version)) throw new Error(`Not a release version: ${version}`);
  return version;
}

// Up to 153.9.0-8 Vitre was called by its engine, and each of those copies compares the numbers in the tag
// of the latest release to its own. A tag v1.09 would be older to them for good, so tags go on as they were:
// 1.09 on Firefox 153.9.0 is v153.9.0-9, 1.10 is v153.9.0-10 and 2.00 is v153.9.0-100.
export function tagOf(version, engineVersion) {
  const [major, minor] = parseVersion(version);
  return `v${engineVersion}-${(major - 1) * 100 + minor}`;
}

// What people install is called the same in every release: GitHub's address for a file of the latest release
// (releases/latest/download/<name>) then always leads to the newest one, and the README links to it.
export function releaseNames(version) {
  return { installer: FILES.win, zip: `Vitre-${version}-win64.zip`, linux: FILES.linux, deb: FILES.deb };
}

// The format sha256sum -c reads: hash, two spaces, name.
export function sha256sums(entries) {
  return entries.map(({ name, hash }) => `${hash}  ${name}\n`).join('');
}

export function hashFile(path) {
  return new Promise((done, fail) => {
    const h = createHash('sha256');
    createReadStream(path).on('data', d => h.update(d)).on('error', fail).on('end', () => done(h.digest('hex')));
  });
}

// The installer and zip the build made, for this version of the engine.
export function buildOutputs(dist, engineVersion) {
  const zips = readdirSync(dist).filter(f => f.startsWith(`vitre-${engineVersion}.`) && /\.win64\.zip$/.test(f));
  const install = join(dist, 'install');
  const installers = existsSync(install) ? readdirSync(install).filter(f => f.startsWith(`vitre-${engineVersion}.`) && f.endsWith('.setup.exe')) : [];
  if (zips.length !== 1) throw new Error(`Expected one vitre-${engineVersion} zip in ${dist}, found ${zips.length}. Run npm run engine:build.`);
  if (installers.length !== 1) throw new Error(`Expected one vitre-${engineVersion} installer in ${install}, found ${installers.length}. Run npm run engine:build.`);
  return { zip: join(dist, zips[0]), installer: join(install, installers[0]) };
}

// The version in the archive of a build for Linux.
function engineVersionOf(archive) {
  const r = spawnSync('tar', ['-xOf', basename(archive), 'vitre/application.ini'], { cwd: dirname(resolve(archive)), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${archive} is no build of Vitre for Linux`);
  return /^Version=(.+)$/m.exec(r.stdout)?.[1]?.trim();
}

export function publishArgs(version, tag, files, notesFile, target) {
  return ['release', 'create', tag, ...files, '--draft', '--title', titleOf(version), '--notes-file', notesFile, '--target', target];
}

function git(...args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout.trim();
}

async function main() {
  const { values } = parseArgs({ options: { publish: { type: 'boolean', default: false }, linux: { type: 'string' }, deb: { type: 'string' } } });
  if (!values.linux !== !values.deb) throw new Error('The archive and the package for Linux go together: --linux <archive> --deb <package>');
  const dist = join(SRC, objdir({ release: true }), 'dist');
  const ini = join(dist, 'bin', 'application.ini');
  if (!existsSync(ini)) throw new Error(`No build found in ${dist}. Run npm run engine:build -- --release first.`);
  const iniText = readFileSync(ini, 'utf8');
  const version = builtVersion(readFileSync(join(dist, 'bin', 'browser', 'defaults', 'preferences', 'firefox.js'), 'utf8'));
  const engineVersion = /^Version=(.+)$/m.exec(iniText)[1].trim();
  const outputs = buildOutputs(dist, engineVersion);
  const names = releaseNames(version);
  const wanted = [[outputs.installer, names.installer], [outputs.zip, names.zip]];
  if (values.linux) {
    const its = engineVersionOf(values.linux);
    if (its !== engineVersion) throw new Error(`The build for Linux is ${its}, the one for Windows ${engineVersion}`);
    wanted.push([values.linux, names.linux], [values.deb, names.deb]);
  }

  const out = join(ROOT, 'dist', 'release', version);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const files = wanted.map(([from, name]) => {
    copyFileSync(from, join(out, name));
    return join(out, name);
  });
  const entries = [];
  for (const f of files) entries.push({ name: basename(f), hash: await hashFile(f) });
  writeFileSync(join(out, 'SHA256SUMS'), sha256sums(entries));

  console.log(`Vitre ${version} (Firefox ESR ${engineVersion}) in ${out}`);
  for (const e of entries) console.log(`  ${e.name}  sha256 ${e.hash}`);
  const status = process.platform === 'win32' ? signatureStatus([files[0]])[files[0]] : 'unknown';
  if (status === 'Valid') console.log('  the installer is signed and Windows trusts the signature');
  else if (status === 'NotSigned') console.log('  the installer is NOT signed: Windows will warn about an unknown publisher');
  else console.log(`  installer signature: ${status} (a test certificate shows as UnknownError)`);

  if (!values.publish) return;
  if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('The working tree has changes. Commit them before publishing.');
  const head = git('rev-parse', 'HEAD');
  git('fetch', '-q', 'origin', 'main');
  if (spawnSync('git', ['merge-base', '--is-ancestor', head, 'origin/main'], { cwd: ROOT }).status !== 0) {
    throw new Error('HEAD is not on origin/main. Releases are built from main.');
  }
  const notes = join(out, 'NOTES.md');
  writeFileSync(notes, [
    `${titleOf(version)}, on Firefox ESR ${engineVersion}.`, '',
    'Download the installer, or the zip to run Vitre without installing it.', '',
    status === 'Valid' ? 'The installer is signed.' : 'This build is not signed yet, so Windows warns about an unknown publisher.', '',
    '```', sha256sums(entries).trimEnd(), '```', '',
  ].join('\n'));
  const r = spawnSync('gh', publishArgs(version, tagOf(version, engineVersion), [...files, join(out, 'SHA256SUMS')], notes, head), { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error('gh release create failed');
  console.log('Draft release created. Review it on GitHub and publish it there.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch(e => { console.error(e.message); process.exit(1); });
}
