// The sheet of paper in the pad (issue #112): shows a page of a Pad (src/core/pad.mjs) and gives
// the pointer to the tool in the hand (pad-tools.mjs). Two canvases lie on each other: `page`
// has what is on the page, `wet` what is only there while the pointer is down. A change draws
// again just the part of the page it is in.

import { h } from './dom.mjs';
import { icon } from './icon.mjs';
import { SHEET, boundsOf, boundsOfAll, changedPart } from '../core/ink.mjs';
import { PENS, TEXT_STYLE, paint, sizeOfText } from './ink-painter.mjs';
import { ERASERS, EraserTool, InkTool, Loop, Pan, SelectTool, TextTool } from './pad-tools.mjs';

const WHOLE = { x: 0, y: 0, r: SHEET.w, b: SHEET.h };
const SHARP = 2400;         // most pixels a canvas is wide
const SETTLE_MS = 140;      // after the last change of size, until it is drawn sharp again
const MARGIN = 16;          // kept free at the right of a text
const PEN_ERASER = 5;       // the button a pen's other end is

export class PadSheet {
  #kit; #actions;
  #tools; #tool = null;
  #held = null;             // the tool and the pointer that is down: { tool, id, box }
  #pad = null; #off = null;
  #pictures = new Map();    // src -> what can be drawn, of the page that shows
  #apart = new Set();       // items that are on the page but not drawn there: moving, or written in
  #inked = null;            // a stroke that is on the page's canvas already
  #redrawn = false;         // the page was drawn again since the pen went down, without its stroke
  #writing = null;          // { item, area }
  #settle = 0;
  #density = 1;
  scale = 1;                // pixels of the window for one of the sheet
  chosen = [];

  // kit: a PadKit. actions: { copy(), remove() }, for what is chosen.
  constructor({ kit, actions }) {
    this.#kit = kit;
    this.#actions = actions;
    this.canvases = ['page', 'wet'].map(name => h('canvas', { class: `vt-pad-${name}`, 'aria-hidden': 'true' }));
    [this.page, this.wet] = this.canvases.map(c => c.getContext('2d'));
    this.frameEl = h('div', { class: 'vt-pad-frame', hidden: true },
      h('div', { class: 'vt-pad-frame-bar' },
        ...[['copy', 'Copy', 'copy'], ['trash', 'Delete', 'remove']].map(([glyph, name, act]) => h('button', { class: 'vt-tool-icon', type: 'button', title: name, 'aria-label': name, onclick: () => this.#actions[act]() }, icon(glyph)))));
    this.el = h('div', { class: 'vt-pad-sheet', role: 'img', 'aria-label': 'Page', tabindex: '-1' }, this.canvases, this.frameEl);
    this.#tools = {
      ...Object.fromEntries(Object.keys(PENS).map(pen => [pen, new InkTool(this, pen)])),
      eraser: new EraserTool(this),
      point: new SelectTool(this, { cursor: 'default', onPaper: new Pan(this) }), select: new SelectTool(this, { cursor: 'crosshair', onPaper: new Loop(this) }), text: new TextTool(this),
    };
    this.el.addEventListener('pointerdown', e => this.#down(e));
    this.el.addEventListener('pointermove', e => this.#move(e));
    this.el.addEventListener('pointerup', e => this.#up(e));
    this.el.addEventListener('pointercancel', () => this.#stop());
    this.sized = new (this.el.ownerDocument.defaultView.ResizeObserver)(() => this.#onSize());
    kit.on('change', () => this.#onKit());
  }

  get pad() { return this.#pad; }
  get isWriting() { return !!this.#writing; }

  // Shows a pad, or nothing with null, when it lets go of its canvases' memory.
  show(pad) {
    this.#stop();
    this.#off?.();
    this.#off = null;
    this.choose([]);
    this.#pad = pad;
    this.#pictures.clear();
    if (!pad) {
      this.sized.disconnect();
      clearTimeout(this.#settle);
      for (const c of this.canvases) c.width = c.height = 0;
      return;
    }
    this.#off = pad.on('change', change => this.#onChange(change));
    this.sized.observe(this.el);
    this.#onKit();
  }

  // ---- What the tools ask for

  get colour() { return this.#kit.colourOf() ?? 'ink'; }
  get sizeStep() { return this.#kit.stepOf(); }
  get size() { return PENS[this.#kit.tool]?.sizes[this.sizeStep] ?? ERASERS[this.sizeStep]; }
  get paint() { return this.colours[this.colour]; }

  // How far the paper is moved up in the window.
  get scrolled() { return this.el.parentElement.scrollTop; }
  set scrolled(px) { this.el.parentElement.scrollTop = px; }

  // The stroke that was just drawn. onPage: its ink is on the page's canvas already.
  add(item, { onPage = false } = {}) {
    this.#inked = onPage && !this.#redrawn ? item : null;
    this.#pad.add(item);
    this.#inked = null;
  }

  // The wet canvas shows its ink as the pen's will look: see-through as a whole, for one that is.
  wetFor(pen) { this.canvases[1].toggleAttribute('data-see-through', !!PENS[pen].alpha); }
  dry() { this.wet.clearRect(0, 0, SHEET.w, SHEET.h); }

  // ---- Drawing

  repaint(part = WHOLE) {
    if (!this.#pad || !part || !this.canvases[0].width) return;
    this.#redrawn = true;
    // Whole pixels, or the edge of the part would show.
    const n = this.#density, room = { x: Math.floor(part.x * n) / n, y: Math.floor(part.y * n) / n, r: Math.ceil(part.r * n) / n, b: Math.ceil(part.b * n) / n };
    paint(this.page, this.#apart.size ? this.#pad.items.filter(i => !this.#apart.has(i)) : this.#pad.items, { colours: this.colours, pictures: this.#pictures, part: room });
  }

  // Colours are the stylesheet's, so they follow the theme and the accent.
  readColours(colours) {
    this.colours = colours;
    this.repaint();
    this.#aim();
  }

  // A picture of some items on the paper, twice their size: a canvas.
  drawing(items, paper) {
    const box = boundsOfAll(items), room = 8, k = 2;
    const canvas = h('canvas', { width: Math.ceil((box.r - box.x + 2 * room) * k), height: Math.ceil((box.b - box.y + 2 * room) * k) }), ctx = canvas.getContext('2d');
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, (room - box.x) * k, (room - box.y) * k);
    paint(ctx, items, { colours: this.colours, pictures: this.#pictures });
    return canvas;
  }

  #onChange({ before, after, part, page, first, paper }) {
    if (paper || page) this.el.dataset.paper = this.#pad.paper;
    if (page && !first) {
      this.#stop();
      this.#dropWriting();
      this.choose([]);
    }
    if (page) this.repaint();
    if (after) {
      this.choose(this.chosen.filter(i => after.includes(i)));
      const more = after.length === before.length + 1 && before.every((item, i) => item === after[i]) ? after.at(-1) : null;
      if (!more) this.repaint(part ?? changedPart(before, after));
      else if (more !== this.#inked) paint(this.page, [more], { colours: this.colours, pictures: this.#pictures });
    }
    if (page || after) this.#fetchPictures();
  }

  async #fetchPictures() {
    const pad = this.#pad;
    await Promise.all(pad.items.filter(i => i.kind === 'picture' && !this.#pictures.has(i.src)).map(async item => {
      const src = await pad.picture(item.src);
      if (!src) return;
      const img = h('img', { src });
      await img.decode();
      this.setPicture(item.src, img);
      if (this.#pad === pad && pad.items.includes(item)) this.repaint(boundsOf(item));
    }));
  }
  setPicture(name, drawable) { this.#pictures.set(name, drawable); }

  // ---- Its size

  #onSize() {
    const { width } = this.el.getBoundingClientRect(), scale = this.el.offsetWidth / SHEET.w;
    if (!width) return;
    const first = !this.canvases[0].width;
    this.scale = scale;
    this.el.style.setProperty('--vt-pad-scale', scale);
    this.#placeFrame();
    this.#placeWriting();
    // The canvases stretch while the window is being sized, and are drawn sharp once it is.
    clearTimeout(this.#settle);
    if (first) this.#sharpen(); else this.#settle = setTimeout(() => this.#sharpen(), SETTLE_MS);
  }

  #sharpen() {
    if (!this.#pad || this.#held) return;
    const win = this.el.ownerDocument.defaultView, wide = Math.min(SHARP, Math.round(this.el.offsetWidth * win.devicePixelRatio));
    this.#density = wide / SHEET.w;
    if (this.canvases[0].width !== wide) {
      for (const c of this.canvases) { c.width = wide; c.height = Math.round((wide * SHEET.h) / SHEET.w); }
      for (const ctx of [this.page, this.wet]) ctx.setTransform(this.#density, 0, 0, this.#density, 0, 0);
      this.repaint();
    }
    this.#aim();
  }

  // ---- The pointer

  #onKit() {
    const tool = this.#tools[this.#kit.tool];
    if (tool !== this.#tool) { this.#stop(); this.#tool?.leave?.(); this.#tool = tool; }
    this.#aim();
  }
  #aim() { if (this.#tool && this.colours) this.el.style.cursor = this.#tool.cursor; }

  // Where an event is on the sheet. A mouse has no pressure to tell.
  #at(e) {
    const { box } = this.#held;
    return { x: (e.clientX - box.left) / this.scale, y: (e.clientY - box.top) / this.scale, time: e.timeStamp, pressure: e.pointerType === 'pen' ? e.pressure : null };
  }

  #down(e) {
    if (e.target.closest('.vt-pad-frame-bar, textarea') || !(e.button === 0 || e.button === PEN_ERASER) || this.#held || !this.#pad) return;
    // Once there is a pen, a finger or the hand that holds it only scrolls.
    if (e.pointerType === 'pen') this.el.toggleAttribute('data-pen', true);
    if (e.pointerType === 'touch' && this.el.hasAttribute('data-pen')) return;
    this.el.focus({ preventScroll: true });
    this.el.setPointerCapture(e.pointerId);
    this.#held = { tool: e.button === PEN_ERASER ? this.#tools.eraser : this.#tool, id: e.pointerId, box: this.el.getBoundingClientRect() };
    this.#redrawn = false;
    this.#held.tool.down(this.#at(e));
  }

  #move(e) {
    if (e.pointerId !== this.#held?.id) return;
    // Every place the pointer was since the last frame, not only where it is now.
    const all = e.getCoalescedEvents?.() ?? [];
    this.#held.tool.move((all.length ? all : [e]).map(one => this.#at(one)), (e.getPredictedEvents?.() ?? []).map(one => this.#at(one)));
  }

  #up(e) {
    if (e.pointerId !== this.#held?.id) return;
    const { tool } = this.#held, at = this.#at(e);
    this.#held = null;
    tool.up(at);
  }

  #stop() {
    const { tool } = this.#held ?? {};
    this.#held = null;
    tool?.stop();
  }

  // ---- What is chosen

  // The box around it, or null.
  get chosenBox() {
    const box = boundsOfAll(this.chosen);
    return box && { x: box.x - 6, y: box.y - 6, r: box.r + 6, b: box.b + 6 };
  }

  choose(items) {
    this.chosen = items;
    this.frameEl.hidden = !items.length;
    this.frameEl.toggleAttribute('data-grows', items.some(i => i.kind !== 'text'));   // words keep their size
    this.#placeFrame();
  }

  showLoop(loop) {
    const { wet } = this;
    this.dry();
    wet.save();
    wet.beginPath();
    loop.forEach(([x, y], i) => (i ? wet.lineTo(x, y) : wet.moveTo(x, y)));
    wet.closePath();
    wet.strokeStyle = this.colours.accent;
    wet.lineWidth = 1.5 / this.scale;
    wet.setLineDash([6 / this.scale, 5 / this.scale]);
    wet.stroke();
    wet.restore();
  }

  // What is chosen goes along with the pointer: it is drawn on the wet canvas once, and that
  // canvas moves. by: { dx, dy, k }, as for moved().
  liftChosen({ dx, dy, k }) {
    const box = this.chosenBox, canvas = this.canvases[1];
    if (!this.#apart.size) {
      this.#apart = new Set(this.chosen);
      this.repaint(box);
      this.wetFor('pen');
      this.dry();
      paint(this.wet, this.chosen, { colours: this.colours, pictures: this.#pictures });
    }
    canvas.style.transformOrigin = `${box.x * this.scale}px ${box.y * this.scale}px`;
    canvas.style.transform = `translate(${dx * this.scale}px, ${dy * this.scale}px) scale(${k})`;
    this.#placeFrame({ x: box.x + dx, y: box.y + dy, r: box.x + dx + (box.r - box.x) * k, b: box.y + dy + (box.b - box.y) * k });
  }

  // Back where it was, or where it is now.
  putDown() {
    this.canvases[1].style.transform = '';
    if (!this.#apart.size) return;
    this.#apart.clear();
    this.dry();
    this.repaint(this.chosenBox);
    this.#placeFrame();
  }

  #placeFrame(box = this.chosenBox) {
    if (!box) return;
    const { x, y, r, b } = box, s = this.scale;
    Object.assign(this.frameEl.style, { left: `${x * s}px`, top: `${y * s}px`, width: `${(r - x) * s}px`, height: `${(b - y) * s}px` });
    this.frameEl.toggleAttribute('data-under', y * s < 44);   // no room for its buttons over it
  }

  // ---- Words

  // A text item that is as big as its words, which go on to the edge of the sheet.
  textItem({ text, x, y, colour = 'ink' }) { return { kind: 'text', colour, x, y, text, ...sizeOfText(this.page, text, SHEET.w - x - MARGIN) }; }

  // Lets a text be written, one that is on the page or a new one.
  write(item) {
    this.endWriting();
    const area = h('textarea', { class: 'vt-pad-write', spellcheck: 'true', 'aria-label': 'Text', placeholder: 'Write', style: {
      font: `${TEXT_STYLE.size}px/${TEXT_STYLE.line}px ${TEXT_STYLE.font}`, color: this.colours[item.colour], width: `${SHEET.w - item.x - MARGIN}px`,
    } });
    area.value = item.text;
    const fit = () => { area.style.height = `${sizeOfText(this.page, area.value, SHEET.w - item.x - MARGIN).h}px`; };
    area.addEventListener('input', fit);
    area.addEventListener('blur', () => this.endWriting());
    this.#writing = { item, area };
    this.el.append(area);
    fit();
    this.#placeWriting();
    if (this.#pad.items.includes(item)) { this.#apart.add(item); this.repaint(boundsOf(item)); }
    area.focus();
  }

  #placeWriting() {
    const { item, area } = this.#writing ?? {};
    if (area) Object.assign(area.style, { left: `${item.x * this.scale}px`, top: `${item.y * this.scale}px` });
  }

  // Puts what was written on the page. Returns whether there was anything.
  endWriting() {
    const { item } = this.#writing ?? {}, text = this.#dropWriting();
    if (!item) return false;
    const pad = this.#pad, there = pad.items.includes(item), now = text ? this.textItem({ ...item, text }) : null;
    if (there && text === item.text) this.repaint(boundsOf(item));
    else if (there) pad.change(pad.items.flatMap(i => (i !== item ? [i] : now ? [now] : [])));
    else if (now) pad.add(now);
    return !!text;
  }

  #dropWriting() {
    const { area } = this.#writing ?? {};
    this.#writing = null;
    this.#apart.clear();
    area?.remove();
    return area?.value.trimEnd() ?? '';
  }

  // The part of the sheet that shows in the window, for what is put on it.
  get inView() {
    const box = this.el.getBoundingClientRect(), rect = this.el.parentElement.getBoundingClientRect(), s = this.scale;
    return { x: 0, r: SHEET.w, y: Math.max(0, (rect.top - box.top) / s), b: Math.min(SHEET.h, (rect.bottom - box.top) / s) };
  }

  dispose() { this.show(null); }
}
