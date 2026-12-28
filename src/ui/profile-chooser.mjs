// The window that asks which profile to open (issue #285): a pane for each, all dark but the one that is
// pointed at, whose light fills the room and whose pet wakes up. It comes before the browser, and only
// where there are several.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { ProfileEditor } from './profile-editor.mjs';
import { lightVars, panePet, profilePane, wakePet } from './profile-pane.mjs';
import { toggle } from './setting-controls.mjs';

const MOST = 8;            // more than these are smaller, and scroll
const GROWS_MS = 420, GROWS = 'cubic-bezier(0.3, 0.05, 0.1, 1)';

export class ProfileChooser {
  #root; #profiles; #motion;
  #all = []; #els = []; #on = -1; #sleeps = () => {}; #leaving = false;

  // window: its buttons (window-buttons.mjs), or null where the system draws them.
  constructor({ root, profiles, files, motion, windowButtons = null }) {
    this.#root = root;
    this.#profiles = profiles;
    this.#motion = motion;
    this.rowEl = h('div', { class: 'vt-chooser-row' });
    const asks = toggle({ pick: on => profiles.setAsks(on) });
    asks.update(profiles.asks);
    root.classList.add('vt-chooser');
    root.append(
      h('h1', { text: 'Choose a profile' }), this.rowEl,
      h('div', { class: 'vt-chooser-foot vt-glass' },
        h('button', { class: 'vt-tool-btn', type: 'button', onclick: () => this.editor.open(null, this.#all) }, icon('plus'), 'New profile'),
        h('label', {}, 'Ask at every start', asks.el)));
    if (windowButtons) root.append(windowButtons);
    this.editor = new ProfileEditor({ profiles, files, motion, root, done: made => this.#changed(made) });
    this.rowEl.addEventListener('pointerover', e => this.#light(this.#indexOf(e.target)));
    this.rowEl.addEventListener('focusin', e => this.#light(this.#indexOf(e.target)));
    this.rowEl.addEventListener('click', e => this.#onClick(e));
    root.ownerDocument.addEventListener('keydown', e => this.#onKey(e));
  }

  async show() {
    this.#all = await this.#profiles.read();
    this.#draw(Math.max(0, this.#all.findIndex(p => p.last)));
    this.#els[this.#on]?.firstElementChild.focus({ focusVisible: false });
  }

  #draw(on) {
    const { length } = this.#all;
    this.#sleeps();
    this.#sleeps = () => {};
    this.#on = -1;
    this.rowEl.dataset.count = length > MOST ? 'many' : String(length);
    this.#els = this.#all.map(p => h('div', { class: 'vt-chooser-one' },
      h('button', { class: 'vt-chooser-open', type: 'button', 'aria-label': p.name }, profilePane(p)), panePet(p),
      h('button', { class: 'vt-chooser-edit', type: 'button', text: 'Edit', 'aria-label': `Edit ${p.name}` })));
    this.rowEl.replaceChildren(...this.#els);
    this.#light(Math.min(on, length - 1));
  }

  #indexOf(target) { return this.#els.indexOf(target.closest('.vt-chooser-one')); }

  #light(index) {
    if (index < 0 || index === this.#on) return;
    this.#els[this.#on]?.removeAttribute('data-on');
    this.#sleeps();
    this.#on = index;
    this.#els[index].setAttribute('data-on', '');
    this.#sleeps = wakePet(this.#els[index].querySelector('.vt-pane-pet'), this.#motion);
    const vars = lightVars(this.#all[index].look.light);
    for (const [name, value] of Object.entries(vars)) this.#root.style.setProperty(name, value);
    this.#root.style.setProperty('--vt-user-accent', vars['--vt-light-accent']);
  }

  #onClick(e) {
    const index = this.#indexOf(e.target);
    if (index < 0 || !e.target.closest('button')) return;
    if (e.target.closest('.vt-chooser-edit')) this.editor.open(this.#all[index], this.#all);
    else this.#open(this.#all[index].id);
  }

  // The arrows go through them in order, and up and down to the one above or below.
  #onKey(e) {
    if (this.editor.isOpen || e.ctrlKey || e.altKey || e.metaKey) return;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], updown = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step && !updown) return;
    e.preventDefault();
    const { length } = this.#els, next = step ? (this.#on + step + length) % length : this.#beside(updown);
    if (next < 0) return;
    this.#light(next);
    this.#els[next].firstElementChild.focus();
  }

  #beside(way) {
    const boxes = this.#els.map(el => ({ x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop })), from = boxes[this.#on];
    const rows = boxes.filter(({ y }) => (y - from.y) * way > 1).map(({ y }) => y), row = way > 0 ? Math.min(...rows) : Math.max(...rows);
    const near = boxes.map(({ x, y }, i) => ({ i, far: y === row ? Math.abs(x - from.x) : Infinity }));
    return rows.length ? near.reduce((a, b) => (b.far < a.far ? b : a)).i : -1;
  }

  // One was made, changed or deleted. A new one opens.
  async #changed(made) {
    this.#all = await this.#profiles.read();
    this.#draw(made ? this.#all.findIndex(p => p.id === made.id) : 0);
    this.#els[this.#on]?.firstElementChild.focus({ focusVisible: false });
    if (made?.isNew) this.#open(made.id);
  }

  async #open(id) {
    if (this.#leaving) return;
    this.#leaving = true;
    const index = this.#all.findIndex(p => p.id === id);
    this.#light(index);
    await this.#grow(this.#els[index]).catch(() => {});
    try { await this.#profiles.open(id); } catch (e) {
      console.error('Vitre: opening a profile', e);
      this.#leaving = false;
      this.#root.querySelector('.vt-chooser-grows')?.remove();
    }
  }

  async #grow(el) {
    if (this.#motion.effective !== 'full') return;
    const { innerWidth, innerHeight } = this.#root.ownerDocument.defaultView, from = el.querySelector('.vt-pane').getBoundingClientRect();
    const pane = h('div', { class: 'vt-chooser-grows' }, profilePane(this.#all[this.#els.indexOf(el)]));
    this.#root.append(pane);
    const timing = { duration: GROWS_MS / this.#motion.speed, easing: GROWS, fill: 'both' };
    pane.querySelector('.vt-pane-name').animate([{ opacity: 1 }, { opacity: 0, offset: 0.7 }, { opacity: 0 }], timing);
    const start = `translate(${from.left}px, ${from.top}px) scale(${from.width / innerWidth}, ${from.height / innerHeight})`;
    await pane.animate([{ transform: start }, { transform: 'none' }], timing).finished;
  }
}
