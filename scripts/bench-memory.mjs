// Memory benchmark: stock Firefox ESR against Vitre, same pages, same profile shape.
//
//   npm run bench:memory -- --firefox <Firefox ESR install folder> [--wait 60] [--samples 5]
//
// For each run it starts Firefox with a fresh profile and a fixed list of pages, waits for
// them to settle, then samples the memory of the whole process tree several times and keeps
// the median. The Vitre run uses the dev loader and Vitre's prefs. A markdown report is
// written to bench-results/.
//
// What is measured is memory each process does not share with others, so shared libraries
// are not counted once per process: the private working set on Windows (what Task Manager
// shows), proportional set size on Linux. macOS has no cheap equivalent, so it uses RSS.
//
// Each run checks itself: the tree must hold more than the launcher and the browser
// process, Vitre must have started in the Vitre run and not in the stock run, and no
// process of the run may be left once it is closed. Processes are closed by id, never by
// name, so another Firefox using the same install folder is left alone.
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cpus, totalmem, version, release } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { ROOT, ENGINE } from './engine-lib.mjs';
import { firefoxBinary, installLoader, installUi, vitreUserPrefs, QUIET_PREFS, launchArgs } from './dev-profile.mjs';

const PAGES = [
  'https://en.wikipedia.org/wiki/Glass',
  'https://developer.mozilla.org/en-US/docs/Web/CSS/backdrop-filter',
  'https://github.com/mozilla/gecko-dev',
  'https://news.ycombinator.com/',
  'https://www.bbc.com/news',
  'https://www.youtube.com/',
  'https://www.reddit.com/r/firefox/',
  'https://stackoverflow.com/questions',
  'https://www.theverge.com/',
  'https://docs.python.org/3/',
  'https://www.nytimes.com/',
  'https://maps.google.com/',
];

const SAMPLE_GAP_MS = 5000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const METRIC = { win32: 'private working set', linux: 'proportional set size' }[process.platform] ?? 'resident set size';
const MB = 1048576;

// Now as a Windows file time (100 ns units since 1601), the unit of process start times there.
const fileTimeNow = () => (BigInt(Date.now()) + 11644473600000n) * 10000n;

// [{ pid, ppid, bytes, start }] for every process on the machine. On Windows start is when
// the process started, as a file time; elsewhere it is null.
function processes() {
  if (process.platform === 'win32') {
    const out = execFileSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { "$($_.IDProcess),$($_.CreatingProcessID),$($_.WorkingSetPrivate),$($_.ElapsedTime)" }'], { encoding: 'utf8' });
    return out.trim().split(/\r?\n/).map(l => l.trim().split(',')).filter(f => Number(f[0]) > 0)
      .map(([pid, ppid, bytes, start]) => ({ pid: Number(pid), ppid: Number(ppid), bytes: Number(bytes), start: /^\d+$/.test(start) ? BigInt(start) : null }));
  }
  const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' });
  return out.trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)).map(([pid, ppid, rss]) => ({ pid, ppid, bytes: linuxPss(pid) ?? rss * 1024, start: null }));
}

// Proportional set size in bytes, or null where it cannot be read.
function linuxPss(pid) {
  if (process.platform !== 'linux') return null;
  try {
    const m = /^Pss:\s+(\d+) kB/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'));
    return m ? Number(m[1]) * 1024 : null;
  } catch {
    return null;
  }
}

// Windows keeps the id of the process that created each process after that process exits,
// and ids are reused, so a parent id alone can point at an unrelated process. A child must
// also have started after its parent and, if the parent was closed (end), before that.
// Without start times (Linux, macOS) the parent id is trusted: there an orphan is adopted
// by another process and its parent id changes.
function childOf(p, parent) {
  if (p.ppid !== parent.pid || p.pid === parent.pid) return false;
  if (p.start == null || parent.start == null) return true;
  return p.start >= parent.start && (parent.end == null || p.start <= parent.end);
}

// Every process in `all` that descends from one of `roots`. A root may have exited already.
export function descendants(all, roots) {
  const out = [];
  const seen = new Set(roots.map(p => p.pid));
  const stack = [...roots];
  while (stack.length) {
    const parent = stack.pop();
    for (const p of all) {
      if (seen.has(p.pid) || !childOf(p, parent)) continue;
      seen.add(p.pid);
      out.push(p);
      stack.push(p);
    }
  }
  return out;
}

// The running process `pid` and every process it started.
export function processTree(all, pid) {
  const root = all.find(p => p.pid === pid);
  return root ? [root, ...descendants(all, [root])] : [];
}

// The same process: same id and, where known, the same start time.
const same = (a, b) => a.pid === b.pid && (a.start == null || b.start == null || a.start === b.start);

// Vitre's settings write their schema version to the profile prefs when Vitre starts, and
// Firefox saves changed prefs to prefs.js within a second, so the pref shows that Vitre ran
// in a profile even after Firefox was closed by force.
export function vitreRan(prefsJs) {
  return /^user_pref\("vitre\.schemaVersion",/m.test(prefsJs);
}

export function median(xs) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }

// Closes every process of a run by id and returns the ones still running afterwards.
// `known` maps ids to every process seen in the run, so a process whose parent was
// closed first is still found.
async function stop(child, known) {
  if (child.exitCode === null && child.signalCode === null) {
    for (const p of processTree(processes(), child.pid)) known.set(p.pid, p);
  }
  const closed = [];
  for (let round = 0; ; round++) {
    const all = processes();
    const live = all.filter(p => known.has(p.pid) && same(known.get(p.pid), p));
    const left = [...new Map([...live, ...descendants(all, [...live, ...closed])].map(p => [p.pid, p])).values()];
    if (!left.length || round === 4) return left;
    for (const p of left) {
      try { process.kill(p.pid, 'SIGKILL'); } catch { /* already gone */ }
    }
    // A closed process may still start a child for a moment; allow a second for that.
    const end = process.platform === 'win32' ? fileTimeNow() + 10_000_000n : null;
    for (const p of left) {
      const rec = { ...p, end };
      known.set(p.pid, rec);
      closed.push(rec);
    }
    await sleep(2000);
  }
}

function makeProfile(dir, vitre) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // Same base for both runs, so the only difference is Vitre and its prefs.
  let prefs = QUIET_PREFS;
  if (vitre) {
    prefs += '\n' + vitreUserPrefs();
    installUi(dir);
  }
  writeFileSync(join(dir, 'user.js'), prefs + '\n');
}

async function run(exe, label, vitre, { waitS, samples }) {
  const profile = join(ROOT, 'bench-results', `profile-${label}`);
  makeProfile(profile, vitre);
  console.log(`${label}: opening ${PAGES.length} pages, waiting ${waitS}s`);
  const child = spawn(exe, launchArgs(profile, PAGES), { stdio: 'ignore' });
  const known = new Map();
  const taken = [];
  let left;
  try {
    await sleep(waitS * 1000);
    for (let i = 0; i < samples; i++) {
      if (i) await sleep(SAMPLE_GAP_MS);
      const list = processTree(processes(), child.pid);
      for (const p of list) known.set(p.pid, p);
      const bytes = list.reduce((sum, p) => sum + p.bytes, 0);
      taken.push({ bytes, procs: list.length });
      console.log(`  sample ${i + 1}: ${(bytes / MB).toFixed(0)} MB in ${list.length} processes`);
    }
  } finally {
    left = await stop(child, known);
  }
  if (left.length) {
    throw new Error(`${label}: processes ${left.map(p => p.pid).join(', ')} were still running after closing Firefox.`);
  }
  console.log(`  closed Firefox, none of the ${known.size} processes seen in the run are left`);
  const procs = Math.min(...taken.map(t => t.procs));
  if (procs < 3) {
    throw new Error(`${label}: only ${procs} process(es) found under Firefox. The web content processes are missing from the tree; did the launcher exit early?`);
  }
  const prefsFile = join(profile, 'prefs.js');
  const ran = existsSync(prefsFile) && vitreRan(readFileSync(prefsFile, 'utf8'));
  if (ran !== vitre) {
    throw new Error(`${label}: Vitre ${ran ? 'started' : 'did not start'} in this run (vitre.schemaVersion ${ran ? 'found' : 'missing'} in ${prefsFile}). The numbers would not compare what they claim to.`);
  }
  const mb = taken.map(t => t.bytes / MB);
  const mid = [...taken].sort((a, b) => a.bytes - b.bytes)[Math.floor(taken.length / 2)];
  return { label, mb: median(mb), min: Math.min(...mb), max: Math.max(...mb), procs: mid.procs };
}

// The loader may already be installed by the dev loader; then the install folder is left untouched.
function loaderInPlace(firefoxDir) {
  const identical = (src, dest) => existsSync(dest) && readFileSync(src).equals(readFileSync(dest));
  return identical(join(ENGINE, 'dev', 'config.js'), join(firefoxDir, 'config.js')) &&
    identical(join(ENGINE, 'dev', 'config-prefs.js'), join(firefoxDir, 'defaults', 'pref', 'config-prefs.js'));
}

function firefoxVersion(firefoxDir) {
  const ini = join(firefoxDir, 'application.ini');
  return existsSync(ini) ? /^Version=(.+)$/m.exec(readFileSync(ini, 'utf8'))?.[1]?.trim() ?? '' : '';
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, d) => { const i = args.indexOf(name); return i === -1 ? d : args[i + 1]; };
  const firefoxDir = opt('--firefox', process.env.VITRE_FIREFOX);
  const waitS = Number(opt('--wait', 60));
  const samples = Number(opt('--samples', 5));
  if (!firefoxDir) { console.error('Pass --firefox <Firefox ESR install folder>.'); process.exit(1); }
  if (!(waitS >= 0) || !(samples >= 1)) { console.error('--wait must be 0 or more seconds and --samples at least 1.'); process.exit(1); }
  const exe = firefoxBinary(firefoxDir);
  if (!exe) { console.error(`No Firefox binary in ${firefoxDir}`); process.exit(1); }

  mkdirSync(join(ROOT, 'bench-results'), { recursive: true });
  // The loader only acts on profiles with the Vitre manifest, so it can stay installed for both runs.
  if (!loaderInPlace(firefoxDir)) installLoader(firefoxDir);

  const opts = { waitS, samples };
  const stock = await run(exe, 'stock', false, opts);
  const vitre = await run(exe, 'vitre', true, opts);
  const diff = (vitre.mb / stock.mb - 1) * 100;
  // The local date, not the UTC one, so a run late in the evening is not dated the day before.
  const now = new Date();
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const ver = firefoxVersion(firefoxDir);
  const row = (name, r) => `| ${name} | ${r.mb.toFixed(0)} MB | ${r.min.toFixed(0)} to ${r.max.toFixed(0)} MB | ${r.procs} |`;
  const report = `# Memory benchmark ${date}

| Build | Memory (${METRIC}), median | Samples | Processes |
| --- | --- | --- | --- |
${row(`Stock Firefox ESR ${ver}`.trim(), stock)}
${row('Vitre', vitre)}

Vitre used ${Math.abs(diff).toFixed(1)} percent ${diff <= 0 ? 'less' : 'more'} memory than stock Firefox with ${PAGES.length} pages open,
median of ${samples} samples taken ${SAMPLE_GAP_MS / 1000} seconds apart after ${waitS} seconds.
Vitre started in its run and not in the stock run (checked by vitre.schemaVersion in prefs.js).

Machine: ${cpus()[0]?.model.trim() ?? 'unknown CPU'}, ${(totalmem() / 2 ** 30).toFixed(1)} GB usable RAM, ${version()} ${release()} (${process.platform} ${process.arch}).
`;
  const file = join(ROOT, 'bench-results', `memory-${date}.md`);
  writeFileSync(file, report);
  console.log(`\n${report}\nWritten to ${file}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
