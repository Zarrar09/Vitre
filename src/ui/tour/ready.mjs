// The end of the tour: whoever was picked for the notch, what is worth doing once, and off.

import { h } from '../dom.mjs';
import { icon } from '../icon.mjs';
import { confetti } from '../confetti.mjs';
import { petPicture } from '../pet-tiles.mjs';
import { startRows } from '../start-rows.mjs';
import { formatCombo } from '../../core/hotkeys.mjs';
import { PET_NAMES } from '../../core/pet.mjs';
import { isRight, notchBox } from './things.mjs';

const LATER = [['bookmark', 'Bookmarks', 'hotkeys.bookmarks'], ['search', 'Find anything', 'hotkeys.search'], ['tabs', 'Switch tabs', 'hotkeys.switchTabs'], ['swap', 'Next space', 'hotkeys.nextSpace']];

export function ready(parts) {
  const { root, win, settings, platform, motion, pages, startup, importFromBrowser, tones, rays } = parts;
  const body = () => {
    const { els, refresh } = startRows({ startup, importFromBrowser }), friend = h('div', { class: 'vt-tour-friend' });
    const later = LATER.filter(([, , key]) => settings.get(key)).map(([sign, name, key]) => h('div', { class: 'vt-tour-later' }, icon(sign),
      h('span', {}, name, h('span', { class: 'vt-st-help', text: formatCombo(settings.get(key), platform) }))));
    return {
      el: h('div', { class: 'vt-tour-ready' }, friend, els.length ? h('div', { class: 'vt-st-group' }, ...els) : null, h('div', { class: 'vt-tour-laters' }, ...later)),
      enter() {
        const kind = settings.get('notch.pet');
        friend.replaceChildren(petPicture(PET_NAMES[kind] ? kind : 'cat'));
        win.requestAnimationFrame(() => confetti(friend, { root, motion }));
        // Coming back from the system's settings, the default browser may be another one.
        refresh();
        win.addEventListener('focus', refresh);
        return () => win.removeEventListener('focus', refresh);
      },
    };
  };
  // The light that it began with is back, and stays until the end.
  const enter = () => {
    pages.close();
    rays.from(notchBox(parts), isRight(settings));
    rays.open();
    tones.rise();
    return () => rays.shut();
  };
  return { name: 'ready', enter, tasks: [{ title: 'You are set', line: 'Bring your things along, and off you go.', body, wide: true, next: 'Start browsing' }] };
}
