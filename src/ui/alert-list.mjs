// What sites have to say, one under the other on one piece of glass (issue #332): beside the notch
// (notch-alerts.mjs), and in a small window of its own with another app in front (alert-window).
// A press opens it. While pointed at, all of them stay.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { letterIcon } from './letter-icon.mjs';

const HOUR = 3600e3;
const ARRIVE = [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }];

export class AlertList {
  #alerts; #motion;
  #rows = new Map();     // id of a message -> its row

  // alerts: the host's (AlertHost in core/host.mjs).
  constructor({ alerts, motion }) {
    this.#alerts = alerts;
    this.#motion = motion;
    this.el = h('div', { class: 'vt-alerts vt-glass', role: 'log', 'aria-live': 'polite', 'aria-label': 'Messages', hidden: true });
    this.el.addEventListener('pointerenter', () => alerts.hold(true));
    this.el.addEventListener('pointerleave', () => alerts.hold(false));
  }

  // Puts the list in, and leaves the last ones as they are when there are none any more: they are
  // on their way out with what they are on.
  update(list) {
    if (!list.length) return;
    const before = this.#rows, first = !before.size;
    this.#rows = new Map(list.map(alert => [alert.id, before.get(alert.id) ?? this.#row(alert)]));
    this.el.replaceChildren(...this.#rows.values());
    if (!first) for (const [id, row] of this.#rows) if (!before.has(id)) this.#motion.animate(row, ARRIVE, { spring: 'snappy' });
  }

  clear() {
    this.#rows.clear();
    this.el.replaceChildren();
  }

  #row(alert) {
    const { id, title, text, source, picture, isSite, dir, lang, actions } = alert, does = this.#alerts;
    const button = (label, run, name = '') => h('button', { class: `vt-tool-btn ${name}`.trim(), type: 'button', text: label, onclick: run });
    const sign = (name, label, run) => h('button', { class: 'vt-icon-button', type: 'button', title: label, 'aria-label': label, onclick: run }, icon(name));
    const words = { dir, ...(lang ? { lang } : {}) };
    const src = picture || (isSite && letterIcon({ url: `https://${source}/`, title: source }));
    const main = h('button', { class: 'vt-alert-main', type: 'button', onclick: () => does.open(id) },
      src ? h('img', { class: 'vt-alert-picture', src, alt: '' }) : h('span', { class: 'vt-alert-picture' }, icon('extensions')),
      h('span', { class: 'vt-alert-words' }, h('span', { class: 'vt-alert-title', text: title || source, ...words }),
        text ? h('span', { class: 'vt-alert-text', text, ...words }) : null, h('span', { class: 'vt-alert-source', text: source })));
    const own = h('div', { class: 'vt-alert-buttons' }, ...actions.map(({ action, title: label }, i) => button(label, () => does.open(id, action), i ? '' : 'vt-tool-primary')));
    own.hidden = !actions.length;
    // What to do about messages, behind the dots: in place of the site's own buttons, not over them.
    const about = h('div', { class: 'vt-alert-buttons', hidden: true }, button('Quiet for an hour', () => does.quiet(HOUR)),
      ...(isSite ? [button('Turn off', () => does.block(id)), button('Settings', () => does.settings(id))] : []));
    const more = sign('more', 'More', () => {
      about.hidden = !about.hidden;
      own.hidden = !about.hidden || !actions.length;
      more.setAttribute('aria-expanded', String(!about.hidden));
    });
    more.setAttribute('aria-expanded', 'false');
    return h('div', { class: 'vt-alert', 'data-alert': String(id) }, main, h('div', { class: 'vt-alert-tools' }, more, sign('close', 'Dismiss', () => does.close(id))), own, about);
  }
}
