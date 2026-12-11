// Dependency free lint for Vitre.
// Checks: JS syntax, trailing whitespace, tab indentation, stray console.log,
// and en or em dashes in prose (house style is plain sentences).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['node_modules', '.git', 'dist', 'bench-results', '.vitre-profile', '.firefox']);
const SKIP_PATHS = ['engine/src', 'engine/cache', 'LICENSE'];
const TEXT = new Set(['.mjs', '.js', '.css', '.html', '.md', '.json', '.yml', '.sh', '']);
const JS = new Set(['.mjs', '.js']);
const DASH = /[\u2013\u2014]/;

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    const rel = relative(ROOT, full).replaceAll('\\', '/');
    if (SKIP_PATHS.some(p => rel === p || rel.startsWith(p + '/'))) continue;
    if (statSync(full).isDirectory()) {
      // A folder with its own .git is a separate checkout, such as a git worktree.
      if (existsSync(join(full, '.git'))) continue;
      yield* walk(full);
    }
    else yield { full, rel };
  }
}

const problems = [];
let files = 0;
for (const { full, rel } of walk(ROOT)) {
  const ext = extname(rel);
  if (!TEXT.has(ext)) continue;
  files++;
  const src = readFileSync(full, 'utf8');
  src.split('\n').forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    if (/[ \t]+$/.test(line) && ext !== '.md') problems.push(`${at} trailing whitespace`);
    if (/^\t/.test(line) && ext !== '' ) problems.push(`${at} tab indentation`);
    if (JS.has(ext) && /\bconsole\.log\(/.test(line) && !rel.startsWith('scripts/') && !/lint-allow/.test(line)) {
      problems.push(`${at} console.log left in source`);
    }
    if (DASH.test(line)) problems.push(`${at} en or em dash, rewrite the sentence`);
  });
  if (JS.has(ext) && !rel.startsWith('engine/')) {
    const r = spawnSync(process.execPath, ['--check', full], { encoding: 'utf8' });
    if (r.status !== 0) problems.push(`${rel} syntax error\n${r.stderr.trim()}`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  console.error(`\n${problems.length} problem(s) in ${files} files`);
  process.exit(1);
}
console.log(`lint ok, ${files} files`);
