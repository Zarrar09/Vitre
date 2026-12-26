// The tour on the first start (issues #205, #328, #354 and #361). Someone new does things in a window
// that works, one after the other, and each is shown beside the thing itself: by a light on it, a
// drawn pointer that makes the move, or keys that press themselves. What was done is explained, and
// then the next thing follows, after a moment of nothing. This keeps the time: which chapter and task
// it is at (chapters.mjs), and once a frame whether it was done and where everything is. It is loaded
// only when it is wanted, by vitre.mjs, and gone once it is closed.

import { h, pointerIn } from '../dom.mjs';
import { TourBubble } from './bubble.mjs';
import { TourLight } from './light.mjs';
import { TourPointer } from './pointer.mjs';
import { TourPages } from './pages.mjs';
import { KeyCaps } from './key-caps.mjs';
import { Demo } from './demo.mjs';
import { tourChapters } from './chapters.mjs';
import { boxOf } from './things.mjs';
import { Rest, readingTime } from '../../core/tour-pace.mjs';

const GAP_MS = 480;         // of nothing, between one thing and the next
const QUIET_MS = 900;       // at something done that nothing is said about
const WAITS_MS = 9000;      // until the button that does it for them stands out
const LOST_MS = 500;        // it cannot be done any more for this long: back to the one before
const TOUCHES = ['pointermove', 'pointerdown', 'keydown', 'wheel'];

const valueOf = thing => (typeof thing === 'function' ? thing() : thing);

export class Welcome {
  #win; #root; #motion; #targets; #pages; #chapters; #onClose; #platform; #demo;
  #at = -1;            // the chapter
  #tasks = [];         // of the chapter, those that fit
  #task = 0;
  #leavers = { chapter: null, task: null, body: null };
  #caps = null;
  #gesture = null;
  #asksAt = 0;         // when the task will be asked for, or 0 once it was
  #rest = null;        // the time to read, once the task was done
  #sinceAt = 0;        // when it was asked for
  #heldAt = 0;         // when it could last be done
  #frame = 0;
  #now = 0;
  #real = { x: 0, y: 0, at: -Infinity };      // the real pointer
  #touchedAt = -Infinity;                     // anything at all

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
    this.light = new TourLight({ motion });
    this.pointer = new TourPointer();
    this.#demo = new Demo(this.pointer);
    this.bubble = new TourBubble({ win: this.#win, motion,
      onShow: () => this.#show(), onNext: () => (this.isDone ? this.#onward() : this.#skip()), onLeave: () => this.show('ready') });
    this.layer = h('div', { class: 'vt-tour' }, this.light.el, this.bubble.el, this.pointer.el);
    this.bubble.el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.close(); } });
  }

  get isOpen() { return this.layer.isConnected; }
  get element() { return this.bubble.el; }
  get chapter() { return this.#chapters[this.#at]?.name ?? null; }
  // How far it is in the chapter, whether that is asked for now, and whether it was done.
  get task() { return this.#task; }
  get isAsking() { return this.#at >= 0 && !this.#asksAt && !this.#rest; }
  get isDone() { return !!this.#rest; }
  get #current() { return this.#tasks[this.#task]; }

  open() {
    if (this.isOpen) return;
    for (const el of this.#targets) el.dataset.vtWelcome = '';
    const { innerWidth: w, innerHeight: tall } = this.#win;
    this.#real = { x: w / 2, y: tall * 0.7, at: -Infinity };
    this.#root.append(this.layer);
    for (const type of TOUCHES) this.#win.addEventListener(type, this.#onTouch, { capture: true, passive: true });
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
    for (const type of TOUCHES) this.#win.removeEventListener(type, this.#onTouch, { capture: true });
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
    this.#turnTo(0);
  }

  #onward() { if (this.#task < this.#tasks.length - 1) this.#turnTo(this.#task + 1); else this.next(); }

  // Only this one thing, and those that need it.
  #skip() {
    const index = this.#tasks.findIndex((task, i) => i > this.#task && (task.holds?.() ?? true));
    if (index < 0) this.next(); else this.#turnTo(index);
  }

  // What was there ends before the next thing begins.
  #turnTo(index) {
    this.#leave('body', 'task');
    this.#task = index;
    this.#rest = this.#caps = null;
    this.#asksAt = this.#now + GAP_MS;
    this.#demo.stop();
    this.pointer.play(null);
    this.bubble.leave();
  }

  #ask() {
    const task = this.#current, { title, sign, keys, rounds, wide, side, next, show, keepsFocus } = task;
    this.#asksAt = 0;
    this.#sinceAt = this.#heldAt = this.#now;
    this.#leavers.task = task.enter?.() ?? null;
    const more = task.body?.() ?? null;
    this.#caps = keys?.length ? new KeyCaps({ keys, rounds, win: this.#win, platform: this.#platform, motion: this.#motion }) : null;
    const body = more || this.#caps ? h('div', {}, this.#caps?.el, more?.el) : null;
    this.bubble.ask({ title, line: valueOf(task.line), task: valueOf(task.task), sign, body, wide, side, next: next ?? 'Skip', main: !!next, canShow: !!show, canLeave: this.#at < this.#chapters.length - 1, at: this.#at, of: this.#chapters.length });
    this.light.found = false;
    this.#caps?.start();
    const leaveMore = more?.enter() ?? null, caps = this.#caps;
    this.#leavers.body = () => { caps?.stop(); leaveMore?.(); };
    this.#gesture = null;
    if (!keepsFocus) this.bubble.focus();
  }

  #leave(...parts) { for (const part of parts) { this.#leavers[part]?.(); this.#leavers[part] = null; } }

  #show() {
    const task = this.#current;
    if (!this.isAsking || this.#demo.isOn || !task.show) return;
    this.#gesture = null;
    this.#demo.start(this.#now, { how: () => ({ gesture: valueOf(task.gesture), caps: this.#caps }), show: () => task.show() });
  }

  #cheer() {
    const { cheer, points } = this.#current, line = valueOf(cheer), more = valueOf(points) ?? [];
    this.#rest = new Rest(line ? readingTime(line, more.length) : QUIET_MS);
    this.#demo.stop();
    this.#caps?.light();
    this.light.found = true;
    this.pointer.play(null);
    this.bubble.cheer(line, more);
  }

  // ---- Every frame

  #step = now => {
    const ms = now - this.#now;
    this.#now = now;
    if (this.#rest) this.#read(ms);
    else if (this.#asksAt) { if (now >= this.#asksAt) this.#ask(); }
    else if (this.#current.isDone?.()) this.#cheer();
    else this.#wait(this.#current);
    if (this.#at < 0) return;
    this.#place(this.#current, ms);
    this.#frame = this.#win.requestAnimationFrame(this.#step);
  };

  // With less motion nothing goes on by itself that there is something to read about.
  #read(ms) {
    const says = !!valueOf(this.#current.cheer);
    if (!says || this.#motion.effective === 'full') this.#rest.step(ms, says ? this.#now - this.#touchedAt : Infinity);
    if (says) this.bubble.rests(this.#rest.part);
    if (this.#rest.isOver) this.#onward();
  }

  #wait(task) {
    const now = this.#now;
    if (task.holds?.() ?? true) this.#heldAt = now;
    else if (now - this.#heldAt > LOST_MS) { this.#turnTo(Math.max(0, this.#task - 1)); return; }
    this.bubble.say({ line: valueOf(task.line), task: valueOf(task.task) });
    this.bubble.nudge(now - this.#sinceAt > WAITS_MS);
    this.#demo.step(now);
    this.bubble.shows = this.#demo.isOn;
    const gesture = valueOf(task.gesture) ?? null;
    if (!this.#demo.isOn && gesture !== this.#gesture) this.pointer.play(this.#gesture = gesture);
  }

  // Where it all is. What is measured is measured first.
  #place(task, ms) {
    if (this.#asksAt) { this.light.step(null, { ms }); return; }
    const thing = task.at?.() ?? null, target = thing?.getBoundingClientRect ? boxOf(thing) : thing;
    const room = { w: this.#win.innerWidth, h: this.#win.innerHeight }, glides = this.#motion.effective === 'full', area = task.area?.();
    this.light.step(task.lit === false ? null : target, { ms, glides, shades: task.lit !== 'ring' });
    this.bubble.step(task.beside ? boxOf(task.beside()) : target, { room, area, ms, glides });
    this.pointer.step(target, { now: this.#now, real: this.#real, moves: glides });
  }

  // The window tells of a pointer that rests too, as things move under it.
  #onTouch = e => {
    const now = this.#win.performance.now();
    if (e.type === 'pointermove') {
      const at = pointerIn(this.#win, e);
      if (at.x === this.#real.x && at.y === this.#real.y) return;
      this.#real = { ...at, at: now };
    }
    this.#touchedAt = now;
  };
}
