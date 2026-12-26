// What comes into the notch (issue #361): a file that is downloaded, and the extensions. The file is
// made up, so that there is one to see on a first start.

import { icon } from '../icon.mjs';
import { Flight } from '../flight.mjs';
import { hasNotch } from './things.mjs';

const FILE = { name: 'Sunrise.jpg', total: 2_516_582 };
const FLIES_MS = 700;        // from the page into the notch
const LOADS_MS = 4200;
const SIZE = 56;
const BLOCKER = /^uBlock Origin/;

export function inside({ root, win, motion, settings, island, tools, downloads, extensions }) {
  const flight = new Flight({ root, goal: () => island.notch });
  const has = name => hasNotch(settings) && tools.widgets.includes(name);
  const isOpen = () => island.state === 'peek';
  const button = name => (isOpen() ? island.notch.querySelector(`[data-widget="${name}"]`) : null);
  // Point at the notch, then press what is in it.
  const press = name => ({
    fits: () => has(name),
    sign: tools.iconFor(name),
    gesture: () => (isOpen() ? 'press' : 'point'),
    at: () => (island.card ? island.perch : button(name) ?? island.notch),
    isDone: () => island.card === name,
    show() {
      const el = button(name);
      if (el) { island.openCard(name, el.getBoundingClientRect()); return null; }
      island.reach(true);
      return 'more';
    },
  });

  // Out of the page into the notch, where it loads.
  const arrive = () => {
    const { innerWidth: w, innerHeight: tall } = win, start = win.performance.now();
    let frame = 0;
    flight.fly({ what: icon('photo'), look: 'file', motion, box: { left: (w - SIZE) / 2, top: (tall - SIZE) / 2, width: SIZE, height: SIZE } });
    const step = now => {
      const part = Math.min(1, Math.max(0, now - start - FLIES_MS) / LOADS_MS);
      if (now - start > FLIES_MS) downloads.stage({ ...FILE, loaded: FILE.total * part });
      if (part < 1) frame = win.requestAnimationFrame(step);
    };
    frame = win.requestAnimationFrame(step);
    return () => {
      win.cancelAnimationFrame(frame);
      flight.stop();
      island.closeCard();
      downloads.stage(null);
    };
  };
  const putAway = () => { island.closeCard(); island.reach(false); };

  return {
    name: 'inside', page: 'day',
    tasks: [
      downloads && { ...press('downloads'), title: 'Downloads land here',
        line: 'A ring counts up while a file comes in, and a green tick says it is there.', task: 'Point at the notch, then press this.',
        enter() { const stop = arrive(); return () => { stop(); putAway(); }; },
        cheer: 'Your latest files. A press opens one, and the folder beside it shows where it is.' },
      extensions && { ...press('extensions'), title: 'Extensions too',
        line: 'No row of icons along the top. They wait in one list.', task: 'Point at the notch, then press this.',
        enter: () => putAway,
        cheer: () => (extensions.list().some(({ name }) => BLOCKER.test(name)) ? 'uBlock Origin is in already, so most ads are gone from the start. Add as many more as you like.' : 'The ones you add wait here. A press on one uses it on the page you are on.') },
    ].filter(Boolean),
  };
}
