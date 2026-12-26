// A few things to try (welcome-moves.mjs), one under the other. The button at the end of each does
// it for whoever would rather watch, and becomes a tick once it was done, by either. The first that
// is left stands out, and what it is about is lit in the window.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';

const LIT = 'data-vt-lit';

// moves(): as they are now; the settings can change what a move is. onAll(): all were done.
// Gives { el, enter() }, where enter gives a function for when the list is left.
export function moveList(moves, { onAll = () => {} } = {}) {
  const made = new Set();      // the titles of those done, kept when going back a step
  const el = h('div', { class: 'vt-st-group vt-moves' });
  return {
    el,
    enter() {
      const rows = moves().map(move => ({ move, ...moveRow(move, () => { if (move.make() === true) done(move); }) }));
      let lit = null;
      const light = target => { lit?.removeAttribute(LIT); lit = target ?? null; lit?.setAttribute(LIT, ''); };
      const update = () => {
        const next = rows.find(({ move }) => !made.has(move.title));
        for (const row of rows) row.update({ done: made.has(row.move.title), next: row === next });
        light(next?.move.at?.());
      };
      const done = ({ title }) => {
        if (made.has(title)) return;
        made.add(title);
        update();
        if (rows.every(row => made.has(row.move.title))) onAll();
      };
      const stops = rows.map(({ move }) => move.watch(() => done(move)));
      el.replaceChildren(...rows.map(row => row.el));
      update();
      return () => { light(null); for (const stop of stops) stop(); };
    },
  };
}

function moveRow({ icon: sign, title, about, keys = [] }, make) {
  const play = h('button', { class: 'vt-move-play', type: 'button', onclick: make });
  const el = h('div', { class: 'vt-st-row vt-move' },
    h('span', { class: 'vt-st-rowicon', 'aria-hidden': 'true' }, typeof sign === 'string' ? icon(sign) : sign),
    h('div', { class: 'vt-st-text' }, h('div', { class: 'vt-st-label', text: title }), h('div', { class: 'vt-st-help', text: about }),
      keys.length ? h('div', { class: 'vt-keys' }, ...keys.map(text => h('kbd', { text }))) : null), play);
  return { el, update({ done, next }) {
    el.toggleAttribute('data-done', done);
    el.toggleAttribute('data-next', next);
    play.replaceChildren(icon(done ? 'check' : 'play'));
    play.setAttribute('aria-label', done ? `${title}: done. Show it again` : `Show me: ${title}`);
  } };
}
