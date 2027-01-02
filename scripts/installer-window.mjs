// Packs Mozilla's installer into Vitre's own window (engine/installer), with the NSIS that mach
// bootstrap installed. This is the window step of build-engine.mjs. For work on the window it can be
// run alone, on a build that is there, and takes seconds:
//
//   npm run engine:build -- --release --only window
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ENGINE, SRC } from './engine-lib.mjs';
import { builtVersion } from './release.mjs';
import { ICONS } from '../src/ui/icons.mjs';
import { PETS } from '../src/ui/pet-sprites.mjs';
import { POSES, sheetSvg } from '../src/ui/pet-sheet.mjs';

const WINDOW = join(ENGINE, 'installer');
const BRANDING = join(ENGINE, 'branding', 'vitre');

export const makensis = (mozbuild = process.env.MOZBUILD_STATE_PATH ?? join(homedir(), '.mozbuild')) => join(mozbuild, 'nsis', 'makensis.exe');

// The page's own pictures, which are Vitre's: {{cat}} is the sheet of its poses, and any other name is one
// of the icons.
export function pictures() {
  const cat = PETS.cat, icon = shape => `<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">${[shape].flat().map(d => `<path d="${d}"/>`).join('')}</svg>`;
  return {
    ...Object.fromEntries(Object.entries(ICONS).map(([name, shape]) => [name, icon(shape)])),
    cat: sheetSvg(cat.colours, POSES.map(pose => cat[pose])).replace('<svg ', '<svg aria-hidden="true" focusable="false" '),
  };
}

export function fillIn(page, values) {
  return page.replace(/\{\{(\w+)\}\}/g, (all, name) => {
    if (!(name in values)) throw new Error(`The installer's page asks for ${name}, which there is not`);
    return values[name];
  });
}

// What is in a folder: its files with their sizes, and how many kilobytes that is.
export function contents(folder) {
  const files = readdirSync(folder, { recursive: true }).map(path => ({ path, st: statSync(join(folder, path)) }))
    .filter(({ st }) => st.isFile()).map(({ path, st }) => ({ path, size: st.size }));
  return { files, kilobytes: Math.ceil(files.reduce((sum, { size }) => sum + size, 0) / 1024) };
}

// The list that the window goes through at the end, in the letters that NSIS reads.
export const listOf = files => Buffer.from(`\ufeff${files.map(({ size, path }) => `${size}|${path.replaceAll('/', '\\')}\r\n`).join('')}`, 'utf16le');

// When a Vitre was built, as it says itself: 20270101160430.
export function buildOf(ini) {
  const build = /^BuildID=(\d{14})\s*$/m.exec(ini)?.[1];
  if (!build) throw new Error('This Vitre does not say when it was built, and its installer could not tell an older one from a newer one.');
  return build;
}

export function nsisArgs(defines) {
  return ['-V2', '-WX', '-INPUTCHARSET', 'UTF8', ...Object.entries(defines).map(([name, value]) => `-D${name}=${value}`), join(WINDOW, 'window.nsi')];
}

// Windows has four numbers for a version: 1.09 is 1.9.0.0.
export const fileVersion = version => [...version.split('.').map(Number), 0, 0, 0].slice(0, 4).join('.');

// The lines of Mozilla's installer and uninstaller that would send something. Vitre's tell nobody
// (patch 0021, issue #349), and a new Firefox may come with a new way. The stub is not built.
const SENDS = /^\s*(nsJSON::Set\b.*\/http|HttpPostFile::|InetBgDL::|inetc::)/;

export function senders(folder) {
  return readdirSync(folder).filter(name => /\.ns[ih]$/.test(name) && !name.startsWith('stub')).flatMap(name =>
    readFileSync(join(folder, name), 'utf8').split('\n').flatMap((line, i) => (SENDS.test(line) ? [`${name}:${i + 1}`] : [])));
}

// payload: Mozilla's installer. packaged: the folder of what is in it. version: as in 1.09.
// work: a folder of its own for what is made on the way.
// defines: more for the script, as a test build gives them.
export function buildWindow({ payload, packaged, version, out, work, defines = {}, run = spawnSync }) {
  const sending = senders(join(SRC, 'browser', 'installer', 'windows', 'nsis'));
  if (sending.length) throw new Error(`Mozilla's installer would send a report: ${sending.join(', ')}. See engine/patches/0021-installer-tells-nobody.patch.`);
  rmSync(work, { recursive: true, force: true });
  const page = join(work, 'page');
  mkdirSync(work, { recursive: true });
  cpSync(join(WINDOW, 'page'), page, { recursive: true });
  writeFileSync(join(page, 'index.html'), fillIn(readFileSync(join(page, 'index.html'), 'utf8'), pictures()));

  const { files, kilobytes } = contents(packaged), list = join(work, 'files.txt');
  writeFileSync(list, listOf(files));
  const nsis = join(SRC, 'other-licenses', 'nsis');
  const r = run(makensis(), nsisArgs({
    OUT: out, PAYLOAD: payload, PAGE: page, VERSION: version, FILE_VERSION: fileVersion(version), BUILD: buildOf(readFileSync(join(packaged, 'application.ini'), 'utf8')),
    FILES: list, FILE_COUNT: files.length, UNPACKED_KB: kilobytes,
    PLUGINS: join(nsis, 'Plugins'), FRAME: join(nsis, 'nsisui.exe'), ICON: join(BRANDING, 'setup.ico'), ...defines,
  }), { encoding: 'utf8' });
  if (r.error) throw new Error(`NSIS could not start: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`The installer's window could not be made:\n${r.stdout}${r.stderr}`);
}

// Mozilla's installer from the build, with what buildWindow needs to know about it.
export function builtInstaller(dist) {
  const sea = join(dist, 'install', 'sea');
  const name = existsSync(sea) ? readdirSync(sea).find(f => /^vitre-.+\.installer\.exe$/.test(f)) : null;
  if (!name) throw new Error(`No installer in ${sea}. Run the installer step first.`);
  const read = (...path) => readFileSync(join(dist, 'bin', ...path), 'utf8');
  return {
    payload: join(sea, name),
    packaged: join(dist, 'vitre'),
    version: builtVersion(read('browser', 'defaults', 'preferences', 'firefox.js')),
    out: join(dist, 'install', name.replace(/\.installer\.exe$/, '.setup.exe')),
  };
}
