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
import { mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { ROOT } from './engine-lib.mjs';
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

const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(name); return i === -1 ? d : args[i + 1]; };
const firefoxDir = opt('--firefox', process.env.VITRE_FIREFOX);
const waitS = Number(opt('--wait', 60));
const samples = Number(opt('--samples', 5));
if (!firefoxDir) { console.error('Pass --firefox <Firefox ESR install folder>.'); process.exit(1); }
const exe = firefoxBinary(firefoxDir);
if (!exe) { console.error(`No Firefox binary in ${firefoxDir}`); process.exit(1); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
const METRIC = { win32: 'private working set', linux: 'proportional set size' }[process.platform] ?? 'resident set size';

// [{ pid, ppid, bytes }] for every process on the machine.
function processes() {
  if (process.platform === 'win32') {
    const out = execFileSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_PerfRawData_PerfProc_Process | ForEach-Object { "$($_.IDProcess),$($_.CreatingProcessID),$($_.WorkingSetPrivate)" }'], { encoding: 'utf8' });
    return out.trim().split(/\r?\n/).map(l => l.split(',').map(Number)).filter(([pid]) => pid > 0).map(([pid, ppid, bytes]) => ({ pid, ppid, bytes }));
  }
  const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' });
  return out.trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)).map(([pid, ppid, rss]) => ({ pid, ppid, bytes: linuxPss(pid) ?? rss * 1024 }));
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

function tree(rootPid) {
  const all = processes();
  const kids = new Map();
  for (const p of all) kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p]);
  const out = [];
  const stack = all.filter(p => p.pid === rootPid);
  while (stack.length) {
    const p = stack.pop();
    out.push(p);
    stack.push(...(kids.get(p.pid) ?? []).filter(k => k.pid !== p.pid));
  }
  return out;
}

function median(xs) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }

// Closes Firefox and everything it started.
async function stop(child) {
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* already gone */ }
  } else {
    const pids = tree(child.pid).map(p => p.pid);
    child.kill('SIGTERM');
    await sleep(3000);
    for (const pid of pids) { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
  }
  await sleep(2000);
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

async function run(label, vitre) {
  const profile = join(ROOT, 'bench-results', `profile-${label}`);
  makeProfile(profile, vitre);
  console.log(`${label}: opening ${PAGES.length} pages, waiting ${waitS}s`);
  const child = spawn(exe, launchArgs(profile, PAGES), { stdio: 'ignore' });
  await sleep(waitS * 1000);
  const values = [];
  let procs = 0;
  for (let i = 0; i < samples; i++) {
    const list = tree(child.pid);
    values.push(list.reduce((sum, p) => sum + p.bytes, 0));
    procs = list.length;
    await sleep(5000);
  }
  await stop(child);
  if (!procs) throw new Error(`${label}: no Firefox processes were found. Is another Firefox using this install?`);
  return { label, mb: median(values) / 1048576, procs };
}

mkdirSync(join(ROOT, 'bench-results'), { recursive: true });
// The loader only acts on profiles with the Vitre manifest, so it can stay installed for both runs.
installLoader(firefoxDir);

const stock = await run('stock', false);
const vitre = await run('vitre', true);
const saving = (1 - vitre.mb / stock.mb) * 100;
const date = new Date().toISOString().slice(0, 10);
const report = `# Memory benchmark ${date}

| Build | Memory (${METRIC}) | Processes |
| --- | --- | --- |
| Stock Firefox ESR | ${stock.mb.toFixed(0)} MB | ${stock.procs} |
| Vitre | ${vitre.mb.toFixed(0)} MB | ${vitre.procs} |

Vitre used ${saving.toFixed(1)} percent ${saving >= 0 ? 'less' : 'more'} memory with ${PAGES.length} pages open,
median of ${samples} samples taken after ${waitS} seconds. Platform: ${process.platform} ${process.arch}.
`;
const file = join(ROOT, 'bench-results', `memory-${date}.md`);
writeFileSync(file, report);
console.log(`\n${report}\nWritten to ${file}`);
