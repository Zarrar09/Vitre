// Memory benchmark: stock Firefox ESR against Vitre, same pages, same profile shape.
//
//   npm run bench:memory -- --firefox <Firefox ESR install folder> [--wait 60] [--samples 5]
//
// For each run it starts Firefox with a fresh profile and a fixed list of pages, waits for
// them to settle, then samples the resident memory of the whole process tree several times
// and keeps the median. The Vitre run uses the dev loader and Vitre's prefs. A markdown
// report is written to bench-results/.
import { mkdirSync, rmSync, writeFileSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { ROOT, ENGINE } from './engine-lib.mjs';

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
const exe = ['firefox.exe', 'firefox', '../MacOS/firefox'].map(f => join(firefoxDir, f)).find(existsSync);
if (!exe) { console.error(`No Firefox binary in ${firefoxDir}`); process.exit(1); }

const sleep = ms => new Promise(r => setTimeout(r, ms));

// [{ pid, ppid, rss }] with rss in bytes.
function processes() {
  if (process.platform === 'win32') {
    const out = execFileSync('powershell', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId),$($_.WorkingSetSize)" }'], { encoding: 'utf8' });
    return out.trim().split(/\r?\n/).map(l => l.split(',').map(Number)).map(([pid, ppid, rss]) => ({ pid, ppid, rss }));
  }
  const out = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,rss='], { encoding: 'utf8' });
  return out.trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)).map(([pid, ppid, rss]) => ({ pid, ppid, rss: rss * 1024 }));
}

function treeRss(rootPid) {
  const all = processes();
  const kids = new Map();
  for (const p of all) kids.set(p.ppid, [...(kids.get(p.ppid) ?? []), p]);
  let total = 0, count = 0;
  const stack = all.filter(p => p.pid === rootPid);
  while (stack.length) {
    const p = stack.pop();
    total += p.rss; count++;
    stack.push(...(kids.get(p.pid) ?? []));
  }
  return { total, count };
}

function median(xs) { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; }

function makeProfile(dir, vitre) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  // Same base for both runs: no first run pages, no session restore prompts.
  let prefs = [
    'user_pref("browser.aboutwelcome.enabled", false);',
    'user_pref("browser.startup.homepage_override.mstone", "ignore");',
    'user_pref("datareporting.policy.firstRunURL", "");',
    'user_pref("browser.shell.checkDefaultBrowser", false);',
  ].join('\n');
  if (vitre) {
    prefs += '\n' + readFileSync(join(ENGINE, 'prefs', 'vitre.js'), 'utf8').replace(/^pref\(/gm, 'user_pref(');
    mkdirSync(join(dir, 'chrome', 'vitre'), { recursive: true });
    writeFileSync(join(dir, 'chrome', 'vitre', 'chrome.manifest'), `content vitre ${pathToFileURL(join(ROOT, 'src')).href}/\n`);
  }
  writeFileSync(join(dir, 'user.js'), prefs + '\n');
}

async function run(label, vitre) {
  const profile = join(ROOT, 'bench-results', `profile-${label}`);
  makeProfile(profile, vitre);
  console.log(`${label}: opening ${PAGES.length} pages, waiting ${waitS}s`);
  const child = spawn(exe, ['-profile', profile, '-no-remote', ...PAGES], { stdio: 'ignore' });
  await sleep(waitS * 1000);
  const values = [];
  let procs = 0;
  for (let i = 0; i < samples; i++) {
    const { total, count } = treeRss(child.pid);
    values.push(total);
    procs = count;
    await sleep(5000);
  }
  child.kill();
  await sleep(3000);
  return { label, mb: median(values) / 1048576, procs };
}

mkdirSync(join(ROOT, 'bench-results'), { recursive: true });
// The loader only acts on profiles with the Vitre manifest, so it can stay installed for both runs.
mkdirSync(join(firefoxDir, 'defaults', 'pref'), { recursive: true });
copyFileSync(join(ENGINE, 'dev', 'config.js'), join(firefoxDir, 'config.js'));
copyFileSync(join(ENGINE, 'dev', 'config-prefs.js'), join(firefoxDir, 'defaults', 'pref', 'config-prefs.js'));

const stock = await run('stock', false);
const vitre = await run('vitre', true);
const saving = (1 - vitre.mb / stock.mb) * 100;
const date = new Date().toISOString().slice(0, 10);
const report = `# Memory benchmark ${date}

| Build | Resident memory | Processes |
| --- | --- | --- |
| Stock Firefox ESR | ${stock.mb.toFixed(0)} MB | ${stock.procs} |
| Vitre | ${vitre.mb.toFixed(0)} MB | ${vitre.procs} |

Vitre used ${saving.toFixed(1)} percent ${saving >= 0 ? 'less' : 'more'} memory with ${PAGES.length} pages open,
median of ${samples} samples taken after ${waitS} seconds. Platform: ${process.platform} ${process.arch}.
`;
const file = join(ROOT, 'bench-results', `memory-${date}.md`);
writeFileSync(file, report);
console.log(`\n${report}\nWritten to ${file}`);
