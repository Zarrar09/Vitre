// The pages a tab was on (issue #223). A right click on Back or Forward, or holding it, lists them
// with the newest first, to go several back at once.

import { swallowClick } from './dom.mjs';
import { brief } from '../core/address.mjs';

const HOLD_MS = 450;
const GAP = 6;

// button: Back or Forward. nav: the host's NavHost. menu(items, x, y, options): opens the menu of
// the surface the button is on, as Menu.open does.
export function listPagesFrom(button, nav, menu) {
  const open = () => {
    const pages = nav.pages();
    if (pages.length < 2) return false;
    const { left, bottom } = button.getBoundingClientRect();
    menu(pages.map(({ step, title, url, icon }) => ({
      label: brief(title || url), site: { title, url, icon }, checked: step === 0 || undefined, run: e => nav.go(step, e),
    })), left, bottom + GAP, { returnFocus: button.ownerDocument.activeElement, label: 'Pages of this tab' });
    return true;
  };
  let held = 0;
  const release = () => clearTimeout(held);
  button.addEventListener('contextmenu', e => { e.preventDefault(); release(); open(); });
  button.addEventListener('pointerdown', e => {
    if (e.button === 0) held = setTimeout(() => { if (open()) swallowClick(button, { held: true }); }, HOLD_MS);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, release);
}
