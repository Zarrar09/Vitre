// What someone who is new to Vitre may want to do once (issue #205): bring things over from
// another browser, make Vitre the default one, and choose what it starts with. The welcome and the
// settings show the same rows, and the settings the way back to the welcome.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { toggle } from './setting-controls.mjs';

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
    const make = button('Make default', async () => {
      make.disabled = true;
      const isDefault = await startup.makeDefault();
      make.disabled = false;
      show(isDefault);
      // Windows may want it chosen in its own settings, which it has opened by now.
      if (!isDefault) help.textContent = 'Choose Vitre in the system\u2019s settings to finish';
    });
    const { title, help } = row('globe', 'Default browser', '', h('span', {}, make, done));
    const show = isDefault => {
      title.textContent = isDefault ? 'Vitre is your default browser' : 'Default browser';
      help.textContent = isDefault ? 'Links from other apps open here' : 'For links from other apps';
      make.hidden = isDefault;
      done.hidden = !isDefault;
    };
    show(false);
    refreshers.push(async () => show(await startup.isDefault()));
  }

  if (startup) {
    const last = toggle({ label: 'Start where you left off', pick: on => startup.setReopens(on) });
    row('history', 'Start where you left off', 'The tabs you had open come back', last.el);
    refreshers.push(() => last.update(startup.reopens));
  }

  if (openWelcome) row('star', 'Welcome', 'What Vitre showed on its first start', button('Show', () => openWelcome()));
  return { els: rows, refresh: () => Promise.all(refreshers.map(refresh => refresh())) };
}
