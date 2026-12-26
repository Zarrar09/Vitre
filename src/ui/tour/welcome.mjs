// The tour on the first start (issues #205, #328 and #354). Someone new does things in a window that
// works, one after the other, and each is shown beside the thing itself: by a light on it, a drawn
// pointer that makes the move, or keys that press themselves. What was done moves it on. This keeps
// the time: which chapter and task it is at (chapters.mjs), and once a frame whether it was done and
// where everything is. It is loaded only when it is wanted, by vitre.mjs, and gone once it is closed.

import { h, pointerIn } from '../dom.mjs';
import { TourBubble } from './bubble.mjs';
import { TourLight } from './light.mjs';
import { TourPointer } from './pointer.mjs';
import { TourPages } from './pages.mjs';
import { KeyCaps } from './key-caps.mjs';
import { tourChapters } from './chapters.mjs';
import { boxOf } from './things.mjs';

const REST_MS = 1900;       // from done to the next, for as long as it takes to read what is said
const QUIET_MS = 550;       // the same with nothing said
const WAITS_MS = 9000;      // until the button that does it for them stands out
const LOST_MS = 500;        // it cannot be done any more for this long: back to the one before

const ask = thing => (typeof thing === 'function' ? thing() : thing);

export class Welcome {
  #win; #root; #motion; #targets; #pages; #chapters; #onClose; #platform;
  #at = -1;            // the chapter
  #tasks = [];         // of the chapter, those that fit
  #task = 0;
  #leavers = { chapter: null, task: null, body: null };
  #caps = null;
  #gesture = null;
  #doneAt = 0;         // when the task was done, or 0
  #sinceAt = 0;        // when it was asked for
  #heldAt = 0;         // when it could last be done
  #frame = 0;
  #now = 0;
  #real = { x: 0, y: 0, at: -Infinity };      // the real pointer

  // targets: the elements told that it is open, as data-vt-welcome, so that what would lie over it
  // can make way.
  // parts: what the chapters need (chapters.mjs), besides root, win and the pages they show.
  // onClose(): it was closed, and is off the screen.
  constructor({ root, targets, motion, parts, onClose = () => {} }) {
    this.#win = root.ownerDocument.defaultView;
    this.#root = root;
    this.#motion = motion;
    this.#targets = targets;
    this.#onClose = onClose;
    this.#platform = parts.platform;
    this.#pages = new TourPages({ ...parts, win: this.#win });
    this.#chapters = tourChapters({ ...parts, root, win: this.#win, motion, pages: this.#pages });
    this.light = new TourLight();
    this.pointer = new TourPointer();
    this.bubble = new TourBubble({ win: this.#win, motion,
      onShow: () => this.#current.show?.(), onNext: () => (this.isDone ? this.#onward() : this.next()), onLeave: () => this.show('ready') });
    this.layer = h('div', { class: 'vt-tour' }, this.light.el, this.bubble.el, this.pointer.el);
    this.bubble.el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
  }

  get isOpen() { return this.layer.isConnected; }
  get element() { return this.bubble.el; }
  get chapter() { return this.#chapters[this.#at]?.name ?? null; }
  // How far it is in the chapter, and whether what it asks for was done.
  get task() { return this.#task; }
  get isDone() { return this.#doneAt > 0; }
  get #current() { return this.#tasks[this.#task]; }

  open() {
    if (this.isOpen) return;
    for (const el of this.#targets) el.dataset.vtWelcome = '';
    const { innerWidth: w, innerHeight: tall } = this.#win;
    this.#real = { x: w / 2, y: tall * 0.7, at: -Infinity };
    this.#root.append(this.layer);
    this.#win.addEventListener('pointermove', this.#onPointer, { capture: true, passive: true });
    this.#now = this.#win.performance.now();
    this.#go(0);
    this.#frame = this.#win.requestAnimationFrame(this.#step);
  }

  // The chapter with this name.
  show(name) { this.#go(this.#chapters.findIndex(chapter => chapter.name === name)); }

  // On to the next chapter, whatever is left of this one.
  next() { if (this.#at < this.#chapters.length - 1) this.#go(this.#at + 1); else this.close(); }

  async close() {
    if (!this.isOpen || this.#at < 0) return;
    this.#stop();
    await this.#motion.animate(this.layer, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snappy' });
    this.layer.remove();
    this.#onClose();
  }

  dispose() {
    this.#stop();
    this.bubble.dispose();
    this.layer.remove();
  }

  #stop() {
    if (this.#at < 0) return;
    this.#win.cancelAnimationFrame(this.#frame);
    this.#win.removeEventListener('pointermove', this.#onPointer, { capture: true });
    this.#leave('body', 'task', 'chapter');
    this.#at = -1;
    if (this.bubble.el.contains(this.#win.document.activeElement)) this.#win.document.activeElement.blur();
    for (const el of this.#targets) delete el.dataset.vtWelcome;
    this.#pages.close();
  }

  // ---- From one thing to the next

  #go(index) {
    this.#leave('body', 'task', 'chapter');
    const tasksOf = chapter => chapter.tasks.filter(task => task.fits?.() !== false);
    while (!tasksOf(this.#chapters[index]).length) index++;       // the last one always has its task
    this.#at = index;
    const { page, enter } = this.#chapters[index];
    this.#tasks = tasksOf(this.#chapters[index]);
    if (page) this.#pages.show(page);
    this.#leavers.chapter = enter?.() ?? null;
    this.#begin(0);
  }

  #begin(index) {
    this.#leave('body', 'task');
    this.#task = index;
    this.#doneAt = 0;
    this.#sinceAt = this.#heldAt = this.#now;
    const task = this.#current, { title, keys, rounds, wide, side, next, show, keepsFocus } = task, last = this.#at === this.#chapters.length - 1;
    this.#leavers.task = task.enter?.() ?? null;
    const more = task.body?.() ?? null;
    this.#caps = keys?.length ? new KeyCaps({ keys, rounds, win: this.#win, platform: this.#platform, motion: this.#motion }) : null;
    const body = more || this.#caps ? h('div', {}, this.#caps?.el, more?.el) : null;
    this.bubble.ask({ title, line: ask(task.line), body, wide, side, next: next ?? 'Skip', main: !!next, canShow: !!show, canLeave: !last, at: this.#at, of: this.#chapters.length });
    this.light.found = false;
    this.#caps?.start();
    const leaveMore = more?.enter() ?? null, caps = this.#caps;
    this.#leavers.body = () => { caps?.stop(); leaveMore?.(); };
    this.#gesture = null;
    this.pointer.play(null);
    if (!keepsFocus) this.bubble.focus();
  }

  #leave(...parts) { for (const part of parts) { this.#leavers[part]?.(); this.#leavers[part] = null; } }

  #cheer() {
    this.#doneAt = this.#now;
    this.#caps?.light();
    this.light.found = true;
    this.pointer.play(null);
    this.bubble.cheer(this.#current.cheer);
  }

  // ---- Every frame

  #step = now => {
    const ms = now - this.#now, task = this.#current;
    this.#now = now;
    if (this.#doneAt) {
      if (now - this.#doneAt > (task.rest ?? (task.cheer ? REST_MS : QUIET_MS))) this.#onward();
    } else if (task.isDone?.()) this.#cheer();
    else this.#wait(task, now);
    if (this.#at < 0) return;
    this.#place(this.#current, now, ms);
    this.#frame = this.#win.requestAnimationFrame(this.#step);
  };

  #onward() { if (this.#task < this.#tasks.length - 1) this.#begin(this.#task + 1); else this.next(); }

  #wait(task, now) {
    if (task.holds?.() ?? true) this.#heldAt = now;
    else if (now - this.#heldAt > LOST_MS) { this.#begin(Math.max(0, this.#task - 1)); return; }
    this.bubble.say(ask(task.line));
    this.bubble.nudge(now - this.#sinceAt > WAITS_MS);
    const gesture = ask(task.gesture) ?? null;
    if (gesture !== this.#gesture) this.pointer.play(this.#gesture = gesture);
  }

  // Where it all is. What is measured is measured first.
  #place(task, now, ms) {
    const thing = task.at?.() ?? null, target = thing?.getBoundingClientRect ? boxOf(thing) : thing;
    const room = { w: this.#win.innerWidth, h: this.#win.innerHeight }, glides = this.#motion.effective === 'full';
    this.light.step(task.lit === false ? null : target, { ms, glides, shades: task.lit !== 'ring' });
    this.bubble.step(task.beside ? boxOf(task.beside()) : target, { room, ms, glides });
    this.pointer.step(target, { now, real: this.#real, moves: glides });
  }

  #onPointer = e => { this.#real = { ...pointerIn(this.#win, e), at: this.#win.performance.now() }; };
}
