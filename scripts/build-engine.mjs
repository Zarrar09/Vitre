// Builds Vitre from the pinned Firefox ESR source: from a fresh clone to a package and,
// on Windows, an installer. Each step runs only after the one before it worked.
//
//   npm run engine:build                        every step
//   npm run engine:build -- --from build        resume at a step
//   npm run engine:build -- --only package      one step
//   npm run engine:build -- --release           optimised for people to install, which takes hours
//   npm run engine:build -- --release --repack  pack a release again after a change to Vitre's own files
//   npm run engine:build -- --mozillabuild D:/mozilla-build   (Windows, default C:/mozilla-build)
//
// Steps: fetch, import, bootstrap, build, package, and on Windows installer and window. The
// installer step makes Mozilla's installer, the window step packs that into Vitre's own window.
// On Windows the build is signed when a certificate is configured (see scripts/sign.mjs).
// On Windows mach runs inside MozillaBuild's shell, which has to be installed first.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { compiledFrom, isStillCompiledFrom, noteCompiled } from './compiled-from.mjs';
import { ENGINE, ROOT, SRC, excessPath, objdir } from './engine-lib.mjs';
import { setExeIcon } from './exe-icon.mjs';
import { buildWindow, builtInstaller } from './installer-window.mjs';
import { signingConfig, binariesToSign, sign } from './sign.mjs';

export const STEPS = ['fetch', 'import', 'bootstrap', 'build', 'package', 'installer', 'window'];
const ON_WINDOWS = new Set(['installer', 'window']);
// For --repack: what is there stays compiled, and only gets the files that go in as they are. It
// keeps its build number too, by which a profile knows whether the interface it has cached is
// still right, so nobody may have the release from before.
export const REPACK = ['import', 'files', 'package', 'installer', 'window'];

export function targetFor(platform = process.platform) {
  return { win32: 'windows', darwin: 'macos', linux: 'linux' }[platform] ?? null;
}

// The steps to run for --from or --only, in order. Throws on unknown names.
export function stepsToRun({ from, only, repack } = {}, platform = process.platform) {
  const here = s => !ON_WINDOWS.has(s) || platform === 'win32', all = STEPS.filter(here);
  for (const name of [from, only]) {
    if (name && !STEPS.includes(name)) throw new Error(`Unknown step ${name}. Steps: ${STEPS.join(', ')}`);
  }
  if ([from, only, repack].filter(Boolean).length > 1) throw new Error('Pass one of --from, --only and --repack.');
  if (repack) return REPACK.filter(here);
  if (only) {
    if (!all.includes(only)) throw new Error(`The ${only} step only runs on Windows.`);
    return [only];
  }
  return from ? all.slice(all.indexOf(from)) : all;
}

export function buildOptions(argv, platform = process.platform) {
  let v;
  try {
    v = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: false,
      options: {
        from: { type: 'string' },
        only: { type: 'string' },
        release: { type: 'boolean', default: false },
        repack: { type: 'boolean', default: false },
        mozillabuild: { type: 'string', default: 'C:/mozilla-build' },
      },
    }).values;
  } catch (e) {
    throw new Error(e.message);
  }
  return { steps: stepsToRun(v, platform), release: v.release, mozillabuild: resolve(v.mozillabuild) };
}

// The mach arguments for each step that runs mach.
export const MACH = {
  bootstrap: ['--no-interactive', 'bootstrap', '--application-choice', 'browser'],
  build: ['build'],
  package: ['package'],
  installer: (distFiles, obj) => installerArgs(distFiles, obj, stubIn(obj)),
};

// Mozilla's self extracting stub carries Firefox's installer icon. The installer step uses a
// copy with Vitre's icon instead. Paths are relative to the source tree.
export const MOZILLA_STUB = 'other-licenses/7zstub/firefox/7zSD.Win32.sfx';
export const stubIn = obj => `${obj}/vitre-7zSD.Win32.sfx`;

// The Windows installer wraps the package zip with setup.exe and the self extracting stub,
// as Mozilla's release automation does. Paths are relative to the source tree.
export function installerArgs(distFiles, obj = objdir(), stub = MOZILLA_STUB) {
  const zip = distFiles.find(f => /^vitre-.+\.win64(-aarch64)?\.zip$/.test(f) && !f.includes('xpt_artifacts'));
  if (!zip) throw new Error('No Vitre package zip in dist. Run the package step first.');
  return [
    'repackage', 'installer',
    '--tag', 'browser/installer/windows/app.tag',
    '--setupexe', `${obj}/browser/installer/windows/instgen/setup.exe`,
    '--package', `${obj}/dist/${zip}`,
    '--package-name', 'vitre',
    '--sfx-stub', stub,
    '-o', `${obj}/dist/install/sea/${zip.replace(/\.zip$/, '.installer.exe')}`,
  ];
}

// Turns on engine/mozconfigs/release, and keeps the window of its recorded run off the screen.
const RELEASE_ENV = { VITRE_RELEASE: '1', MOZ_HEADLESS: '1' };

// How to start mach with these arguments. On Windows it runs through MozillaBuild's bash,
// with the environment its start-shell.bat sets up, so the login profile puts MozillaBuild's
// Python and tools on the path while keeping the Windows path (for Node and git).
export function machCommand(args, options) {
  return shellCommand('./mach', args, options);
}

export function shellCommand(program, args, { platform = process.platform, mozillabuild = 'C:/mozilla-build', release = false, env = process.env } = {}) {
  const target = targetFor(platform);
  const shared = { ...env, MOZCONFIG: `vitre-mozconfigs/${target}`, ...(release ? RELEASE_ENV : {}) };
  if (platform !== 'win32') return { command: program, args, env: shared };
  const dir = mozillabuild.replaceAll('/', '\\').replace(/\\*$/, '\\');
  return {
    command: join(mozillabuild, 'msys2', 'usr', 'bin', 'bash.exe'),
    args: ['--login', '-c', [program, ...args].map(quote).join(' ')],
    env: { ...shared, MOZILLABUILD: dir, MSYSTEM: 'MSYS', MSYS2_PATH_TYPE: 'inherit', CHERE_INVOKING: '1' },
  };
}

// The files that are not compiled: Vitre's own, prefs and pictures. `mach build faster` does the
// same, but refuses in a release, which it would first have to measure again. The first command
// tells the second about files that are new or gone. On Windows a third makes the uninstaller, which
// is packed with them.
export function filesCommands(obj, { mozbuild = process.env.MOZBUILD_STATE_PATH ?? join(homedir(), '.mozbuild'), ...options } = {}) {
  const windows = (options.platform ?? process.platform) === 'win32';
  const make = windows ? join(mozbuild, 'mozmake', 'mozmake.exe').replaceAll('\\', '/') : 'make';
  return [
    machCommand(['build-backend', '-b', 'FasterMake'], options),
    shellCommand(make, ['-C', `${obj}/faster`, '-j8', '-s'], options),
    ...(windows ? [shellCommand(make, ['-C', `${obj}/browser/installer/windows`, '-s', 'uninstaller'], options)] : []),
  ];
}

function quote(arg) {
  return /^[\w.,/=:-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`;
}

// The Windows resource files that hold branding icons (vitre.exe, private_browsing.exe and
// the desktop launcher, all under browser/app) do not list the icons as dependencies, so
// an incremental build keeps the old icons. These are the ones older than the branding.
export function staleResources(appObjdir, brandingDir) {
  if (!existsSync(appObjdir) || !existsSync(brandingDir)) return [];
  const files = readdirSync(brandingDir, { recursive: true }).map(f => statSync(join(brandingDir, f))).filter(st => st.isFile());
  const newest = Math.max(0, ...files.map(st => st.mtimeMs));
  return readdirSync(appObjdir, { recursive: true })
    .filter(f => f.endsWith('.res'))
    .map(f => join(appObjdir, f))
    .filter(f => statSync(f).mtimeMs < newest);
}

// A release is built twice: once to measure what runs often, in here, and then for good with what
// was measured. Make does not know that the second depends on that, so what an earlier release left
// of it would be linked with a measurement it was not made with, which fails after all the compiling.
export const MEASURED = 'instrumented';

export function leftovers(objdir) {
  if (!existsSync(objdir)) return [];
  return readdirSync(objdir).filter(name => name !== MEASURED).map(name => join(objdir, name));
}

// The add-ons of the build that its package does not have. Firefox's list of what to pack is long,
// and what is not on it is left out without a word (issue #345).
export function unpackedAddons(dist) {
  const inside = folder => {
    const extensions = join(dist, folder, 'distribution', 'extensions');
    return existsSync(extensions) ? readdirSync(extensions) : [];
  };
  const packed = new Set(inside('vitre'));
  return inside('bin').filter(name => !packed.has(name));
}

// Files in dist to give to people. Mozilla's installer is inside Vitre's, and not one of them.
export function artifacts(objdir) {
  const dist = join(objdir, 'dist');
  const found = [];
  for (const dir of [dist, join(dist, 'install')]) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) if (/(?<!\.installer)\.(zip|tar\.\w+|dmg|exe|msi)$/.test(f) && !f.includes('xpt_artifacts')) found.push(join(dir, f));
  }
  return found;
}

function run(label, command, args, options) {
  console.log(`\n== ${label}`);
  const started = Date.now();
  const r = spawnSync(command, args, { stdio: 'inherit', ...options });
  const minutes = ((Date.now() - started) / 60000).toFixed(1);
  if (r.error) throw new Error(`${label} could not start: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`${label} failed with exit code ${r.status} after ${minutes} min`);
  console.log(`== ${label} done in ${minutes} min`);
}

async function main() {
  let opts;
  try {
    opts = buildOptions(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  if (!targetFor()) {
    console.error(`There is no Vitre build for ${process.platform}`);
    process.exit(2);
  }
  if (process.platform === 'win32' && opts.steps.some(s => MACH[s]) && !existsSync(join(opts.mozillabuild, 'start-shell.bat'))) {
    console.error(`MozillaBuild is not installed at ${opts.mozillabuild}. Install it from https://wiki.mozilla.org/MozillaBuild or pass --mozillabuild <folder>.`);
    process.exit(2);
  }
  const excess = opts.steps.includes('build') ? excessPath(SRC, opts) : 0;
  if (excess) {
    console.error(`${SRC} is ${excess} characters too long for this build on Windows. Move the repository to a shorter folder, such as C:\\vitre.`);
    process.exit(2);
  }
  console.log(`Steps: ${opts.steps.join(', ')}`);
  let signing = null;
  try {
    if (process.platform === 'win32') signing = signingConfig();
    console.log(signing ? `Signing with ${signing.key[0] === '/f' ? 'the .pfx in VITRE_SIGN_PFX' : 'the certificate in VITRE_SIGN_THUMBPRINT'}` : 'Not signing: no certificate configured');
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  const obj = objdir(opts), objPath = join(SRC, obj);
  if (opts.steps.includes('files') && !isStillCompiledFrom(objPath, ENGINE)) {
    console.error(`What ${obj} was compiled from has changed since, or was never noted. Build it in full, without --repack.`);
    process.exit(2);
  }
  try {
    for (const step of opts.steps) {
      if (step === 'fetch') run('fetch', process.execPath, [join(ROOT, 'scripts', 'fetch-engine.mjs')], { cwd: ROOT });
      else if (step === 'import') run('import', process.execPath, [join(ROOT, 'scripts', 'import.mjs')], { cwd: ROOT });
      else if (step === 'files') {
        for (const { command, args, env } of filesCommands(obj, opts)) run(step, command, args, { cwd: SRC, env });
      } else if (step === 'window') {
        console.log(`\n== ${step}`);
        const built = builtInstaller(join(objPath, 'dist'));
        buildWindow({ ...built, work: join(objPath, 'vitre-installer-window') });
        if (signing) sign([built.out], signing);
      } else {
        const dist = join(objPath, 'dist');
        if (step === 'build') {
          if (opts.release) {
            console.log('Clearing what the last release build left');
            for (const path of leftovers(objPath)) rmSync(path, { recursive: true, force: true });
          }
          for (const res of staleResources(join(objPath, 'browser', 'app'), join(SRC, 'browser', 'branding', 'vitre'))) {
            rmSync(res);
            console.log(`branding changed, rebuilding ${res}`);
          }
        }
        if (step === 'installer') {
          mkdirSync(join(dist, 'install', 'sea'), { recursive: true });
          copyFileSync(join(SRC, MOZILLA_STUB), join(SRC, stubIn(obj)));
          setExeIcon(join(SRC, stubIn(obj)), join(SRC, 'browser', 'branding', 'vitre', 'setup.ico'));
        }
        const machArgs = typeof MACH[step] === 'function' ? MACH[step](readdirSync(dist), obj) : MACH[step];
        if (step === 'package' && signing) {
          const files = binariesToSign(join(dist, 'bin'));
          if (files.length) sign(files, signing);
        }
        if (step === 'installer' && signing) sign([join(objPath, 'browser', 'installer', 'windows', 'instgen', 'setup.exe')], signing);
        const { command, args, env } = machCommand(machArgs, { mozillabuild: opts.mozillabuild, release: opts.release });
        const source = step === 'build' ? compiledFrom(ENGINE) : null;
        run(step, command, args, { cwd: SRC, env });
        if (step === 'build') noteCompiled(objPath, source);
        const missing = step === 'package' ? unpackedAddons(dist) : [];
        if (missing.length) throw new Error(`The package was made without ${missing.join(', ')}. See browser/installer/package-manifest.in.`);
        if (step === 'installer' && signing) sign([join(SRC, machArgs[machArgs.indexOf('-o') + 1])], signing);
      }
    }
  } catch (e) {
    console.error(`\n${e.message}`);
    process.exit(1);
  }
  if (opts.steps.includes('files')) console.log('\nThis has the build number of the release before. If anyone has that one, build in full instead.');
  const files = artifacts(objPath);
  if (files.length) console.log(`\nBuilt:\n${files.map(f => `  ${f}`).join('\n')}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
