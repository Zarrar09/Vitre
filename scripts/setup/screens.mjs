// Opens Vitre's setup on screens of other sizes, where Windows draws everything larger, and in high
// contrast (issue #348). It changes the screen of the computer, so only on one that is nobody's.
//
//   node scripts/setup/screens.mjs <folder for pictures> <Vitre-setup.exe>
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, result } from '../update-check-lib.mjs';
import { COMPILER, Setup } from './hand.mjs';

if (!process.env.CI) { console.error('This changes the screen. Set CI=1 if that is meant.'); process.exit(2); }

const [pictures, file] = process.argv.slice(2).map(path => resolve(path));
const PROGRAM = join(pictures, 'screen.exe');

// Width, height and percent: what people have, and the ones with the least room for the window. These
// are the largest that Windows offers for each size, which is never so large that the window does not fit.
// GitHub's machine has no screen for 200 percent.
const SCREENS = [[1920, 1080, 100], [1920, 1080, 125], [1920, 1080, 150], [1920, 1080, 175], [1366, 768, 100], [1366, 768, 125], [1280, 720, 100], [1024, 768, 125]];

// What of the page is not all there, and how much of it the window shows.
const LOOK = `var out = [], page = document.documentElement, wide = page.clientWidth, tall = page.clientHeight,
    all = document.querySelectorAll('.controls, .notch, #title, #subtitle, #choose, #choose label, #main, #other, .foot');
  for (var i = 0; i < all.length; i++) {
    var el = all[i], box = el.getBoundingClientRect();
    if (!box.width) continue;
    if (box.left < 0 || box.top < 0 || box.right > wide + 1 || box.bottom > tall + 1) out.push((el.id || el.className || el.tagName) + ' ' + [box.left, box.top, box.right, box.bottom].map(Math.round));
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth) out.push((el.id || el.className || el.tagName) + ' is cut');
  }
  return JSON.stringify({ out: out, page: [wide, tall], drawn: Math.round(screen.deviceXDPI / 96 * 100) });`;

mkdirSync(pictures, { recursive: true });
execFileSync(COMPILER, ['/nologo', '/optimize', `/out:${PROGRAM}`, fileURLToPath(new URL('screen.cs', import.meta.url))]);

async function on(name, screen) {
  const became = execFileSync(PROGRAM, screen.map(String), { encoding: 'utf8' }).trim();
  check(`${name}: the screen is so`, became.startsWith(`${screen[0]}x${screen[1]}, ${screen[2]} percent`), became);
  let setup = null;
  try {
    setup = await Setup.open(file, join(pictures, name.replaceAll(' ', '-')));
    await setup.picture('choose');
    const { window, room } = await setup.place(), look = JSON.parse(await setup.run(LOOK));
    const fits = window[0] >= room[0] && window[1] >= room[1] && window[2] <= room[2] && window[3] <= room[3];
    check(`${name}: all of the window is on the screen, and all of the page in the window`, fits && !look.out.length,
      `the window ${window[2] - window[0]}x${window[3] - window[1]} at ${window[0]},${window[1]} in ${room[2] - room[0]}x${room[3] - room[1]}; the page ${look.page.join('x')} at ${look.drawn} percent${look.out.length ? `; outside: ${look.out.join('; ')}` : ''}`);
  } catch (e) { check(name, false, e.message); } finally { await setup?.close(); }
}

for (const [wide, tall, percent] of SCREENS) await on(`${wide}x${tall} at ${percent}`, [wide, tall, percent]);
await on('high contrast', [1920, 1080, 125, 'contrast']);
execFileSync(PROGRAM, ['1024', '768', '100']);
process.exit(result());
