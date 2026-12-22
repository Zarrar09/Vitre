// A tab held over the page becomes a tile there (issue #50). The page shows where it would go
// before it is let go, as a tiling desktop does. One of the places a tab can be dragged to, like
// the bookmarks: target, showTarget, clearTarget and take are what the sidebar asks of each.

import { h } from './dom.mjs';
import { iconTile } from './site-icon.mjs';
import { tileDrop } from '../core/tiles.mjs';

const percent = v => `${v * 100}%`;

export class TileDrop {
  #root; #content; #sidebar; #model; #tabs;
  #el = null;

  // content: the element that holds the pages. sidebar: what covers part of it while it is open.
  constructor({ root, content, sidebar, model, tabs }) {
    this.#root = root;
    this.#content = content;
    this.#sidebar = sidebar;
    this.#model = model;
    this.#tabs = tabs;
  }

  // Where a tab held at x, y would go, or null: not over a page, or already on screen.
  target(x, y, tab) {
    const front = this.#model.active(), box = this.#pages();
    if (!front || !tab || x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
    const { ids, layout, most } = this.#tabs.splitOf(front.id);
    if (ids.includes(tab.id)) return null;
    const place = tileDrop({ count: ids.length, most, layout, x: (x - box.left) / (box.right - box.left), y: (y - box.top) / (box.bottom - box.top) });
    return { ...place, tab, box, beside: ids[place.onto] ?? front.id };
  }

  // The part of the pages that the sidebar leaves free.
  #pages() {
    const page = this.#content.getBoundingClientRect(), root = this.#root.getBoundingClientRect(), side = this.#sidebar.getBoundingClientRect();
    const onLeft = side.left + side.width / 2 < root.left + root.width / 2;
    return {
      left: Math.max(page.left, root.left, onLeft ? side.right : 0),
      right: Math.min(page.right, root.right, onLeft ? Infinity : side.left),
      top: Math.max(page.top, root.top), bottom: Math.min(page.bottom, root.bottom),
    };
  }

  showTarget({ area, box, tab }) {
    if (!this.#el) {
      this.#el = h('div', { class: 'vt-tile-drop', 'aria-hidden': 'true' },
        h('div', { class: 'vt-tile-drop-place' },
          h('div', { class: 'vt-tile-drop-card' }, h('span', { class: 'vt-list-tile' }, iconTile(tab)), h('span', { class: 'vt-tile-drop-name', dir: 'auto', text: tab.title || tab.url }))));
      this.#root.append(this.#el);
    }
    const root = this.#root.getBoundingClientRect();
    Object.assign(this.#el.style, { left: `${box.left - root.left}px`, top: `${box.top - root.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` });
    Object.assign(this.#el.firstElementChild.style, { left: percent(area.left), top: percent(area.top), width: percent(area.width), height: percent(area.height) });
  }

  clearTarget() { this.#el?.remove(); this.#el = null; }

  // Those picked with it come along, as far as there is room.
  take(tab, { beside, direction }, tabs = []) {
    const id = this.#tabs.split(beside, tab.id);
    if (id && direction) this.#tabs.moveTile(id, direction);
    for (const other of tabs.filter(t => t.id !== tab.id)) {
      const { ids, most } = this.#tabs.splitOf(beside);
      if (ids.length < most && !ids.includes(other.id)) this.#tabs.split(beside, other.id);
    }
  }

  dispose() { this.clearTarget(); }
}
