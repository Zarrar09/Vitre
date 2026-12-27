// Checks the Firefox source tree before and after npm run engine:import, so a Firefox update
// that moves something the import relies on fails with the file and the anchor named.
//
//   node scripts/check-import.mjs anchors [--engine <dir>]   before the import: the places it edits still exist
//   node scripts/check-import.mjs [result] [--engine <dir>]  after the import: its output is in the tree
//
// Without --engine it looks at engine/src. Exits non-zero and lists every problem it found.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, ENGINE, SRC } from './engine-lib.mjs';
import { INSTALLER_BRANDING, NSIS_SETUP_ICON, DISTRIBUTION_BUILD, FIRST_BOOKMARKS, CURTAIN_TAG, LOAD_TAG, hasBookmarkList } from './import.mjs';
import { readAddons } from './addons.mjs';
import { MOZILLA_STUB } from './build-engine.mjs';

const JAR = 'browser/base/jar.mn';
const XHTML = 'browser/base/content/browser.xhtml';
const PREFS = 'browser/app/profile/firefox.js';
const UNOFFICIAL = 'browser/branding/unofficial';
const BRAND = 'browser/branding/vitre';
const NSIS_DEFINE = key => new RegExp(`^!define\\s+${key}\\s+"([^"]*)"`, 'm');

function listFiles(dir, base = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const full = join(dir, d.name);
    return d.isDirectory() ? listFiles(full, base) : [full.slice(base.length + 1).replaceAll('\\', '/')];
  });
}

// The text between a begin and an end marker, or null when the block is missing.
function block(text, begin, end) {
  const i = text.indexOf(begin);
  if (i === -1) return null;
  const j = text.indexOf(end, i);
  return j === -1 ? null : text.slice(i + begin.length, j);
}

function read(engine, rel, problems) {
  const path = join(engine, rel);
  if (!existsSync(path)) {
    problems.push(`${rel}: file not found in ${engine}`);
    return null;
  }
  return readFileSync(path, 'utf8');
}

// What the import needs to find in a clean Firefox tree: the files it edits and the anchors
// it edits them at (see scripts/import.mjs), and the branding it copies.
export function checkAnchors(engine) {
  const problems = [];
  const anchors = [[JAR, 'browser.jar:'], [XHTML, '</head>']];
  for (const [rel, anchor] of anchors) {
    const text = read(engine, rel, problems);
    if (text !== null && !text.includes(anchor)) problems.push(`${rel}: anchor "${anchor}" not found, the import cannot place its block`);
  }
  read(engine, PREFS, problems);
  read(engine, DISTRIBUTION_BUILD, problems);
  const bookmarks = read(engine, FIRST_BOOKMARKS, problems);
  if (bookmarks !== null && !hasBookmarkList(bookmarks)) problems.push(`${FIRST_BOOKMARKS}: no list found, the import empties it`);
  if (!existsSync(join(engine, UNOFFICIAL))) problems.push(`${UNOFFICIAL}: folder not found, the Vitre branding is copied from it`);
  else {
    const nsi = read(engine, `${UNOFFICIAL}/branding.nsi`, problems);
    for (const key of Object.keys(INSTALLER_BRANDING)) {
      if (nsi !== null && !NSIS_DEFINE(key).test(nsi)) problems.push(`${UNOFFICIAL}/branding.nsi: no !define ${key}, the import sets the installer branding there`);
    }
  }
  for (const [rel, why] of [[NSIS_SETUP_ICON, 'the import replaces it with the Vitre icon'], [MOZILLA_STUB, 'the installer step copies it with the Vitre icon']]) {
    if (!existsSync(join(engine, rel))) problems.push(`${rel}: file not found, ${why}`);
  }
  return problems;
}

// What the import leaves behind.
export function checkResult(engine, { root = ROOT, engineDir = ENGINE } = {}) {
  const problems = [];

  const jar = read(engine, JAR, problems);
  if (jar !== null) {
    const entries = block(jar, '# vitre-begin', '# vitre-end');
    if (entries === null) problems.push(`${JAR}: no "# vitre-begin" ... "# vitre-end" block`);
    else {
      const missing = listFiles(join(root, 'src')).filter(f => !entries.includes(`content/browser/vitre/${f} `));
      if (missing.length) problems.push(`${JAR}: ${missing.length} Vitre file(s) not listed, first is src/${missing[0]}`);
    }
  }

  const xhtml = read(engine, XHTML, problems);
  if (xhtml !== null) {
    const tag = block(xhtml, '<!-- vitre-begin -->', '<!-- vitre-end -->');
    const head = xhtml.indexOf('</head>');
    if (tag === null || !tag.includes(LOAD_TAG)) problems.push(`${XHTML}: the load script tag is missing, expected ${LOAD_TAG}`);
    else if (!tag.includes(CURTAIN_TAG)) problems.push(`${XHTML}: the curtain's script tag is missing, expected ${CURTAIN_TAG}`);
    else if (head !== -1 && xhtml.indexOf(LOAD_TAG) > head) problems.push(`${XHTML}: the load script tag is after </head>`);
  }

  const prefs = read(engine, PREFS, problems);
  if (prefs !== null) {
    const mine = block(prefs, '// vitre-begin', '// vitre-end');
    const expected = readFileSync(join(engineDir, 'prefs', 'vitre.js'), 'utf8').trim();
    if (mine === null) problems.push(`${PREFS}: no "// vitre-begin" ... "// vitre-end" block`);
    else if (!mine.includes(expected)) problems.push(`${PREFS}: the Vitre prefs block does not match engine/prefs/vitre.js`);
  }

  if (/<a /i.test(read(engine, FIRST_BOOKMARKS, problems) ?? '')) problems.push(`${FIRST_BOOKMARKS}: a new profile would start with bookmarks`);

  const distribution = read(engine, DISTRIBUTION_BUILD, problems);
  if (distribution !== null) {
    const listed = block(distribution, '# vitre-begin', '# vitre-end');
    if (listed === null) problems.push(`${DISTRIBUTION_BUILD}: no "# vitre-begin" ... "# vitre-end" block`);
    else {
      for (const addon of readAddons(join(engineDir, 'addons.json'))) {
        const xpi = `extensions/${addon.id}.xpi`;
        if (!listed.includes(`"${xpi}"`)) problems.push(`${DISTRIBUTION_BUILD}: ${addon.name} is not listed`);
        else if (!existsSync(join(engine, 'browser/app/distribution', xpi))) problems.push(`browser/app/distribution/${xpi}: file not found, ${addon.name} would not ship`);
      }
    }
  }

  if (!existsSync(join(engine, BRAND))) problems.push(`${BRAND}: folder not found`);
  else if (!existsSync(join(engine, BRAND, 'configure.sh'))) problems.push(`${BRAND}/configure.sh: file not found`);
  else {
    const nsi = read(engine, `${BRAND}/branding.nsi`, problems);
    for (const [key, value] of Object.entries(INSTALLER_BRANDING)) {
      if (nsi !== null && NSIS_DEFINE(key).exec(nsi)?.[1] !== value) problems.push(`${BRAND}/branding.nsi: ${key} is not "${value}"`);
    }
  }

  const icon = join(engine, NSIS_SETUP_ICON);
  if (!existsSync(icon) || !readFileSync(icon).equals(readFileSync(join(engineDir, 'branding', 'vitre', 'setup.ico')))) {
    problems.push(`${NSIS_SETUP_ICON}: not the Vitre installer icon`);
  }

  return problems;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--engine');
  const engine = at === -1 ? SRC : resolve(args[at + 1] ?? '');
  const mode = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--engine') ?? 'result';
  if (!['anchors', 'result'].includes(mode)) {
    console.error('Usage: node scripts/check-import.mjs [anchors|result] [--engine <dir>]');
    process.exit(2);
  }
  const problems = mode === 'anchors' ? checkAnchors(engine) : checkResult(engine);
  if (problems.length) {
    console.error(problems.map(p => `  ${p}`).join('\n'));
    console.error(`\n${problems.length} problem(s) in ${engine}`);
    process.exit(1);
  }
  console.log(`${mode === 'anchors' ? 'Import anchors are all present' : 'Import result is in place'} in ${engine}`);
}
