// What someone who is new to Vitre may want to do once (issue #205): bring things over from
// another browser, make Vitre the default one, and choose what it starts with. The welcome and the
// settings show the same rows, and the settings the way back to the welcome.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { toggle } from './setting-controls.mjs';
import { DefaultBrowser } from '../core/default-browser.mjs';

// What the row about the default browser says: its title, what is below it, and its button.
const DEFAULT_ROW = {
  no: () => ['Default browser', 'For links from other apps', 'Make default'],
  asking: () => ['Default browser', 'One moment', 'Make default'],
  waiting: lastStep => ['One step left', lastStep || 'Choose Vitre in the settings that opened', 'Open again'],
  yes: () => ['Vitre is your default browser', 'Links from other apps open here', ''],
};

// startup: the host's StartupHost. importFromBrowser(): the host's own way to do that.
// openWelcome(): shows the welcome. Each can be missing, and so are its rows.
// Gives { els, refresh() }, which asks the host how things are now.
export function startRows({ startup = null, importFromBrowser = null, openWelcome = null }) {
  const rows = [];
  const refreshers = [];
  const row = (glyph, label, about, control) => {
    const title = h('div', { class: 'vt-st-label', text: label }), help = h('div', { class: 'vt-st-help', text: about });
    rows.push(h('div', { class: 'vt-st-row', 'data-search': `${label} ${about}`.toLowerCase() },
      h('span', { class: 'vt-st-rowicon', 'aria-hidden': 'true' }, icon(glyph)),
      h('div', { class: 'vt-st-text' }, title, help), h('div', { class: 'vt-st-control' }, control)));
    return { title, help };
  };
  const button = (text, onclick) => h('button', { class: 'vt-st-btn', type: 'button', text, onclick });

  if (importFromBrowser) row('download', 'From another browser', 'Bookmarks, passwords and history', button('Import\u2026', () => importFromBrowser()));

  if (startup?.canBeDefault) {
    const done = h('span', { class: 'vt-st-done', role: 'img', 'aria-label': 'Done', hidden: true }, icon('check'));
    const own = new DefaultBrowser({ startup }), make = button('', () => own.ask());
    const { title, help } = row('globe', ...DEFAULT_ROW.no().slice(0, 2), h('span', {}, make, done));
    const show = () => {
      [title.textContent, help.textContent, make.textContent] = DEFAULT_ROW[own.state](own.lastStep);
      make.disabled = own.state === 'asking';
      make.hidden = own.state === 'yes';
      done.hidden = !make.hidden;
    };
    own.on('change', show);
    show();
    refreshers.push(() => own.refresh());
  }

  if (startup) {
    const last = toggle({ label: 'Start where you left off', pick: on => startup.setReopens(on) });
    row('history', 'Start where you left off', 'The tabs you had open come back', last.el);
    refreshers.push(() => last.update(startup.reopens));
  }

  if (openWelcome) row('star', 'Welcome', 'What Vitre showed on its first start', button('Show', () => openWelcome()));
  return { els: rows, refresh: () => Promise.all(refreshers.map(refresh => refresh())) };
}
