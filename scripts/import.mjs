// Copies the Vitre UI, prefs, branding and mozconfigs into the Firefox source tree and
// applies engine patches. Safe to run repeatedly.
//
//   npm run engine:import                    uses engine/src
//   npm run engine:import -- --engine <dir>  any Firefox source tree
//
// Then build:  MOZCONFIG=vitre-mozconfigs/<windows|macos|linux> ./mach build
import { copyFileSync, cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, utimesSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ROOT, ENGINE, SRC } from './engine-lib.mjs';
import { bundledAddons, fetchAddons } from './addons.mjs';
import { builtVersion } from './release.mjs';
// The pref that lists the built-in add-ons allowed in private windows.
import { PRIVATE_ADDONS_PREF } from '../src/hosts/firefox/addons.mjs';
import { pageOverrides } from './page-overrides.mjs';

// What loads Vitre into a browser window, and what the window shows until then, which is not deferred.
export const LOAD_TAG = '<script defer="defer" src="chrome://browser/content/vitre/hosts/firefox/load.js"></script>';
export const CURTAIN_TAG = '<script src="chrome://browser/content/vitre/hosts/firefox/curtain/load.js"></script>';

const BEGIN = '# vitre-begin';
const END = '# vitre-end';

export function replaceBlock(text, block, { begin = BEGIN, end = END, anchor, after = true, file } = {}) {
  const wrapped = `${begin}\n${block}\n${end}`;
  const re = new RegExp(`${escape(begin)}[\\s\\S]*?${escape(end)}`);
  if (re.test(text)) return text.replace(re, wrapped);
  if (!anchor) return `${text.replace(/\n*$/, '\n')}${wrapped}\n`;
  const i = text.indexOf(anchor);
  if (i === -1) throw new Error(`Anchor not found${file ? ` in ${file}` : ''}: ${anchor}`);
  const at = after ? i + anchor.length : i;
  return `${text.slice(0, at)}${after ? '\n' : ''}${wrapped}${after ? '' : '\n'}${text.slice(at)}`;
}

// The bookmarks of a new profile. Firefox's are links to Mozilla's sites; Vitre's has none.
export const FIRST_BOOKMARKS = 'browser/base/content/default-bookmarks.html';
const BOOKMARK_LIST = /<dl><p>[\s\S]*<\/dl>/;
export const hasBookmarkList = html => BOOKMARK_LIST.test(html);
export const withoutBookmarks = html => html.replace(BOOKMARK_LIST, '<dl><p>\n</dl>');

// Installer strings. The unofficial branding Vitre starts from calls the product "Mozilla
// Developer Preview" by mozilla.org. Only these defines change; the rest of branding.nsi
// (layout, colours) stays as Firefox has it, so new defines in a later ESR keep working.
export const INSTALLER_BRANDING = {
  BrandFullNameInternal: 'Vitre',
  BrandFullName: 'Vitre',
  CompanyName: 'Vitre',
  URLInfoAbout: 'https://github.com/Zarrar09/Vitre',
  HelpLink: 'https://github.com/Zarrar09/Vitre/issues',
  URLManualDownload: 'https://github.com/Zarrar09/Vitre/releases',
  URLSystemRequirements: 'https://github.com/Zarrar09/Vitre#readme',
};

// Sets the quoted value of each !define in an NSIS file. Throws when one is missing.
// The icon of the installer wizard. NSIS takes it from the toolkit, not from the branding,
// and the toolkit's is a generic Mozilla one.
export const NSIS_SETUP_ICON = 'toolkit/mozapps/installer/windows/nsis/setup.ico';

export function setNsisDefines(text, values, file = 'branding.nsi') {
  for (const [key, value] of Object.entries(values)) {
    const re = new RegExp(`^(!define\\s+${key}\\s+)"[^"]*"`, 'm');
    if (!re.test(text)) throw new Error(`${file} has no !define ${key}`);
    text = text.replace(re, (_, head) => `${head}"${value}"`);
  }
  return text;
}

// Vitre's version for the installer (engine/patches/0028), after what Firefox's branding defines.
export const withVersion = (nsi, prefs) => `${nsi.trimEnd()}\n\n!define VitreVersion "${builtVersion(prefs)}"\n`;

function escape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function listFiles(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const full = join(dir, d.name);
    return d.isDirectory() ? listFiles(full, base) : [full.slice(base.length + 1).replaceAll('\\', '/')];
  });
}

export const DISTRIBUTION_BUILD = 'browser/app/distribution/moz.build';

// addons: the built-in add-ons with their checked files, from bundledAddons() by default.
export function importInto(engine, { log = console.log, addons } = {}) {
  if (!existsSync(join(engine, 'browser', 'base', 'jar.mn'))) throw new Error(`${engine} does not look like a Firefox source tree. Run npm run engine:fetch first.`);
  addons ??= bundledAddons();

  // 1. UI modules into browser/base/content/vitre, listed in jar.mn.
  const dest = join(engine, 'browser', 'base', 'content', 'vitre');
  rmSync(dest, { recursive: true, force: true });
  cpSync(join(ROOT, 'src'), dest, { recursive: true });
  const files = listFiles(dest);
  // Copies keep the source's modified time on Windows. A file edited before the last build
  // would then look older than its built copy, and an incremental build would keep the old
  // one, so the copies are stamped now.
  const now = new Date();
  for (const file of files) utimesSync(join(dest, file), now, now);
  const jarPath = join(engine, 'browser', 'base', 'jar.mn');
  const entries = [...files.map(f => `        content/browser/vitre/${f}  (content/vitre/${f})`), ...pageOverrides('%content/browser/vitre/').map(line => `% ${line}`)].join('\n');
  writeFileSync(jarPath, replaceBlock(readFileSync(jarPath, 'utf8'), entries, { anchor: 'browser.jar:', file: 'browser/base/jar.mn' }));
  log(`ui: ${files.length} files into browser/base/content/vitre`);

  // 2. Load it from browser.xhtml.
  const xhtml = join(engine, 'browser', 'base', 'content', 'browser.xhtml');
  writeFileSync(xhtml, replaceBlock(readFileSync(xhtml, 'utf8'), `${CURTAIN_TAG}\n${LOAD_TAG}`, { begin: '<!-- vitre-begin -->', end: '<!-- vitre-end -->', anchor: '</head>', after: false, file: 'browser/base/content/browser.xhtml' }));
  log('ui: curtain and load script added to browser.xhtml');

  // 3. Default prefs appended to firefox.js.
  const prefsPath = join(engine, 'browser', 'app', 'profile', 'firefox.js');
  const privateIds = addons.filter(a => a.privateBrowsing).map(a => a.id).join(',');
  const prefs = readFileSync(join(ENGINE, 'prefs', 'vitre.js'), 'utf8').trimEnd() +
    `\n\n// Built-in add-ons that also run in private windows (engine/addons.json).\npref("${PRIVATE_ADDONS_PREF}", "${privateIds}");`;
  writeFileSync(prefsPath, replaceBlock(readFileSync(prefsPath, 'utf8'), prefs, { begin: '// vitre-begin', end: '// vitre-end' }));
  log('prefs: merged into browser/app/profile/firefox.js');

  const bookmarks = join(engine, FIRST_BOOKMARKS);
  writeFileSync(bookmarks, withoutBookmarks(readFileSync(bookmarks, 'utf8')));
  log(`bookmarks: none for a new profile, in ${FIRST_BOOKMARKS}`);

  // 4. Branding: unofficial branding with the Vitre overlay on top.
  const brand = join(engine, 'browser', 'branding', 'vitre');
  rmSync(brand, { recursive: true, force: true });
  cpSync(join(engine, 'browser', 'branding', 'unofficial'), brand, { recursive: true });
  cpSync(join(ENGINE, 'branding', 'vitre'), brand, { recursive: true, filter: src => !src.endsWith('README.md') });
  const nsi = join(brand, 'branding.nsi');
  writeFileSync(nsi, withVersion(setNsisDefines(readFileSync(nsi, 'utf8'), INSTALLER_BRANDING, 'browser/branding/vitre/branding.nsi'), prefs));
  mkdirSync(join(engine, NSIS_SETUP_ICON, '..'), { recursive: true });
  copyFileSync(join(ENGINE, 'branding', 'vitre', 'setup.ico'), join(engine, NSIS_SETUP_ICON));
  log('branding: browser/branding/vitre, installer icon');

  // 5. mozconfigs.
  cpSync(join(ENGINE, 'mozconfigs'), join(engine, 'vitre-mozconfigs'), { recursive: true });
  log('mozconfigs: vitre-mozconfigs/');

  // 6. Built-in add-ons into distribution/extensions, which Firefox installs into each new
  //    profile, and never again into one whose user removed them.
  const extensions = join(engine, 'browser', 'app', 'distribution', 'extensions');
  rmSync(extensions, { recursive: true, force: true });
  mkdirSync(extensions, { recursive: true });
  for (const addon of addons) copyFileSync(addon.file, join(extensions, `${addon.id}.xpi`));
  const distribution = join(engine, DISTRIBUTION_BUILD);
  const listed = addons.map(a => `    "extensions/${a.id}.xpi",\n`).join('');
  writeFileSync(distribution, replaceBlock(readFileSync(distribution, 'utf8'), `FINAL_TARGET_FILES.distribution.extensions += [\n${listed}]`));
  log(`add-ons: ${addons.map(a => `${a.name} ${a.version}`).join(', ') || 'none'} into browser/app/distribution/extensions`);

  // 7. Patches, in name order. Git must not see Vitre's own repository around the tree, which
  //    ignores it, or it would leave the patches out. The tree gets none of its own either:
  //    Mozilla's build would ask that one for the date of a commit (issue #228).
  const patches = existsSync(join(ENGINE, 'patches')) ? readdirSync(join(ENGINE, 'patches')).filter(f => f.endsWith('.patch')).sort() : [];
  if (patches.length) {
    const git = (...args) => spawnSync('git', args, { cwd: engine, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(resolve(engine)) } });
    for (const p of patches) {
      const file = join(ENGINE, 'patches', p);
      if (git('apply', '--reverse', '--check', file).status === 0) { log(`patch: ${p} already applied`); continue; }
      const r = git('apply', file);
      if (r.status !== 0) throw new Error(`Patch ${p} failed:\n${r.stderr}`);
      log(`patch: ${p}`);
    }
  }
  return { files: files.length, patches: patches.length };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const i = process.argv.indexOf('--engine');
  const engine = i === -1 ? SRC : process.argv[i + 1];
  mkdirSync(engine, { recursive: true });
  importInto(engine, { addons: await fetchAddons() });
  const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : 'linux';
  console.log(`\nNext: cd ${engine} && MOZCONFIG=vitre-mozconfigs/${os} ./mach build`);
}
