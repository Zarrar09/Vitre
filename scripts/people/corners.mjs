// The buttons of the window where each kind of desktop has them: three at the right (Ubuntu, KDE), only
// the one that closes (GNOME), and at the left (elementary and who likes it so).
import { join } from 'node:path';
import { checksOf, Person, sleep, until } from './person.mjs';

const LAYOUTS = { 'three at the right': [':minimize,maximize,close', ['min', 'max', 'close']], 'only close': ['appmenu:close', ['close']], 'at the left': ['close,minimize,maximize:', ['close', 'min', 'max']] };

export default async function corners({ folder }) {
  for (const [what, [buttons, wanted]] of Object.entries(LAYOUTS)) {
    const p = new Person({ folder, buttons }), check = checksOf(p); await p.open('about:license'); await sleep(2000);
    await check(`Window buttons, ${what}: they come to their corner, one sign each, and work`, async () => {
      await p.findWindow(); const seen = {}, [w, h] = await p.run('return [innerWidth, innerHeight];'), left = what === 'at the left';
      await p.hand.move(...p.onScreen([w / 2, h / 2])); await p.hand.move(...p.onScreen([left ? 60 : w - 60, 2])); await sleep(1200);
      const there = () => p.run(`return [...document.querySelectorAll('#nav-bar .titlebar-button')].map(b => { const r = b.getBoundingClientRect(), i = b.querySelector('.toolbarbutton-icon')?.getBoundingClientRect(); return { is: ['min', 'max', 'restore', 'close'].find(k => b.classList.contains('titlebar-' + k)), x: Math.round(r.left), w: Math.round(r.width), twice: !!i?.width }; }).filter(b => b.w > 4).sort((a, b) => a.x - b.x);`);
      seen.buttons = await there(); seen.shown = await p.run(`return getComputedStyle(document.querySelector('#nav-bar .titlebar-buttonbox-container')).opacity;`);
      p.hand.picture(join(process.env.PEOPLE_PICTURES, `corner-${what.replace(/ /g, '-')}.png`));
      const closes = seen.buttons.find(b => b.is === 'close'); await p.hand.click(...p.onScreen([closes.x + closes.w / 2, 24])); seen.closed = await Promise.race([p.ended, sleep(10000).then(() => 'still there')]);
      const side = left ? seen.buttons.every(b => b.x < w / 2) : seen.buttons.every(b => b.x > w / 2);
      return [seen.shown === '1' && side && seen.buttons.map(b => b.is).join() === wanted.join() && !seen.buttons.some(b => b.twice) && seen.closed === 0, seen];
    });
    await p.close(); p.leave(); await until(() => false, 500);
  }
}
