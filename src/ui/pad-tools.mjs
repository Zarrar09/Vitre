// What a press on the pad's sheet does (issue #112): a tool for each thing in the tray. A tool has
//   cursor                  a CSS cursor
//   down(at)                a press; at is { x, y, time, pressure } on the sheet
//   move(way, ahead)        where the pointer went since, and where it is likely to go next
//   up(at), stop()          it was let go, or taken away
//   leave()                 optional: another tool is picked
// sheet: the PadSheet, which has the page, the two canvases, and the colour and size picked.

import { Nib, SHEET, erase, itemAt, itemsIn, moved, union } from '../core/ink.mjs';
import { PENS, TEXT_STYLE, paintCurves, paintTip, readyFor } from './ink-painter.mjs';

export const ERASERS = [9, 18, 34];

const drawn = (svg, x, y, other) => `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${x} ${y}, ${other}`;
const circle = r => {
  const size = Math.ceil(r * 2) + 4, c = size / 2;
  return drawn(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${c}" cy="${c}" r="${r}" fill="#8885" stroke="#000a"/><circle cx="${c}" cy="${c}" r="${r - 1}" fill="none" stroke="#fff9"/></svg>`, c, c, 'crosshair');
};

// Ink. Curves that stand go on the page's own canvas. The tip changes with every move, so it is
// on the wet canvas over it, which is emptied each time. A see-through pen stays there until it
// is let go: it takes its colour as one.
export class InkTool {
  #sheet; #pen; #nib = null; #next = 1; #size; #colour; #tip = null;

  constructor(sheet, pen) { this.#sheet = sheet; this.#pen = pen; }

  get cursor() {
    const r = Math.max(2, (this.#sheet.size * this.#sheet.scale) / 2);
    return PENS[this.#pen].alpha ? circle(r) : drawn(`<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="${Math.min(4, r)}" fill="${this.#sheet.paint}" stroke="#fff" stroke-width="1.2"/></svg>`, 6, 6, 'crosshair');
  }

  down(at) {
    const { sheet } = this, see = PENS[this.#pen];
    this.#size = sheet.size;
    this.#colour = sheet.colour;
    this.#nib = new Nib(see);
    this.#next = 1;
    sheet.wetFor(this.#pen);
    for (const ctx of [sheet.page, sheet.wet]) readyFor(ctx, sheet.paint);
    this.move([at]);
  }

  move(way, ahead = []) {
    const nib = this.#nib, { sheet } = this;
    if (!nib) return;
    for (const { x, y, time, pressure } of way) nib.add(x, y, { time, pressure });
    const stays = PENS[this.#pen].alpha;
    if (!stays) this.#dry();
    this.#next = paintCurves(stays ? sheet.wet : sheet.page, nib.points, this.#size, this.#next);
    const next = stays ? [] : ahead.flatMap(({ x, y }) => [x, y]);
    paintTip(sheet.wet, nib.points, this.#size, next);
    if (!stays) this.#tip = this.#aroundTip(next);
  }

  #aroundTip(ahead) {
    const p = this.#nib.points.slice(-9), room = this.#size * 1.5 + 4;
    const xs = [...p.filter((_, i) => i % 3 === 0), ...ahead.filter((_, i) => i % 2 === 0)], ys = [...p.filter((_, i) => i % 3 === 1), ...ahead.filter((_, i) => i % 2)];
    return { x: Math.min(...xs) - room, y: Math.min(...ys) - room, w: Math.max(...xs) - Math.min(...xs) + room * 2, h: Math.max(...ys) - Math.min(...ys) + room * 2 };
  }

  #dry() {
    if (this.#tip) this.sheet.wet.clearRect(this.#tip.x, this.#tip.y, this.#tip.w, this.#tip.h);
    this.#tip = null;
  }

  up({ x, y }) {
    if (!this.#nib) return;
    const points = this.#nib.end(x, y), { sheet } = this, onPage = !PENS[this.#pen].alpha;
    this.#nib = this.#tip = null;
    if (onPage) {
      paintCurves(sheet.page, points, this.#size, this.#next);
      paintTip(sheet.page, points, this.#size);
    }
    sheet.add({ kind: 'stroke', pen: this.#pen, colour: this.#colour, size: this.#size, points }, { onPage });
    sheet.dry();
  }

  stop() {
    if (!this.#nib) return;
    this.#nib = this.#tip = null;
    this.#sheet.dry();
    this.#sheet.repaint();
  }

  get sheet() { return this.#sheet; }
}

export class EraserTool {
  #sheet; #last = null; #touched = false;

  constructor(sheet) { this.#sheet = sheet; }

  get #r() { return ERASERS[this.#sheet.sizeStep]; }
  get cursor() { return circle(this.#r * this.#sheet.scale); }

  down(at) { this.#last = at; this.#touched = false; this.move([at]); }

  move(way) {
    if (!this.#last) return;
    const { pad } = this.#sheet;
    let { items } = pad, part = null;
    for (const at of way) {
      const after = erase(items, this.#last, at, this.#r);
      if (after) { ({ items } = after); part = union(part, after.part); }
      this.#last = at;
    }
    if (!part) return;
    pad.change(items, { join: this.#touched, part });
    this.#touched = true;
  }

  up() { this.#last = null; }
  stop() { this.#last = null; }
}

// Goes around things, or presses one, to move, grow, copy or remove them. While they move only
// the wet canvas does, with them on it.
export class SelectTool {
  cursor = 'crosshair';
  #sheet; #loop = null; #from = null; #by = null; #grows = false;

  constructor(sheet) { this.#sheet = sheet; }

  down(at) {
    const { sheet } = this, box = sheet.chosenBox;
    this.#grows = !!box && Math.hypot(at.x - box.r, at.y - box.b) < 16 / sheet.scale;
    if (!this.#grows && !(box && at.x > box.x && at.x < box.r && at.y > box.y && at.y < box.b)) {
      const item = itemAt(sheet.pad.items, at.x, at.y);
      sheet.choose(item ? [item] : []);
      if (!item) { this.#loop = [[at.x, at.y]]; return; }
    }
    this.#from = at;
    this.#by = { dx: 0, dy: 0, k: 1 };
  }

  move(way) {
    const at = way.at(-1), { sheet } = this;
    if (this.#loop) { for (const p of way) this.#loop.push([p.x, p.y]); sheet.showLoop(this.#loop); return; }
    if (!this.#from) return;
    const { x, y, r, b } = sheet.chosenBox;
    if (this.#grows) this.#by.k = Math.min(6, Math.max(0.15, Math.hypot(at.x - x, at.y - y) / Math.hypot(r - x, b - y)));
    else { this.#by.dx = at.x - this.#from.x; this.#by.dy = at.y - this.#from.y; }
    sheet.liftChosen(this.#by);
  }

  up() {
    const { sheet } = this;
    if (this.#loop) { sheet.choose(itemsIn(sheet.pad.items, this.#loop)); sheet.dry(); }
    else if (this.#from) {
      const { dx, dy, k } = this.#by;
      if (dx || dy || k !== 1) {
        const from = sheet.chosenBox, now = new Map(sheet.chosen.map(i => [i, moved(i, dx, dy, k, from)]));
        sheet.putDown();
        sheet.pad.change(sheet.pad.items.map(i => now.get(i) ?? i));
        sheet.choose([...now.values()]);
      }
    }
    this.#loop = this.#from = null;
  }

  stop() { this.#loop = this.#from = null; this.#sheet.putDown(); this.#sheet.dry(); }
  leave() { this.#sheet.choose([]); }
  get sheet() { return this.#sheet; }
}

// Words where it is pressed, or in the text that is there.
export class TextTool {
  cursor = 'text';
  #sheet; #ended = false;

  constructor(sheet) { this.#sheet = sheet; }

  // A press beside a text that is being written ends that, and does not begin another.
  down() { this.#ended = this.#sheet.endWriting(); }
  move() {}
  up(at) {
    if (this.#ended) return;
    const there = itemAt(this.#sheet.pad.items.filter(i => i.kind === 'text'), at.x, at.y);
    this.#sheet.write(there ?? { kind: 'text', colour: this.#sheet.colour, x: Math.min(at.x, SHEET.w - 120), y: Math.max(0, at.y - TEXT_STYLE.line / 2), w: 0, h: 0, text: '' });
  }
  stop() {}
  leave() { this.#sheet.endWriting(); }
}
