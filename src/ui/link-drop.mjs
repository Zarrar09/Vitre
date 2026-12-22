// A link dragged from a page, or a file from the desktop, opens among the tabs where it is let go
// (issue #211). Held at the window's edge or over the notch, it brings the sidebar out first.
// Unlike a tab, which moves with the pointer's own events, it comes from elsewhere: the browser
// sends only drag events for it, so the dock hears from here where it is.

import { pointerIn } from './dom.mjs';

export class LinkDrop {
  #win; #sidebar; #dock; #links;
  #stops = [];

  // links: the host's droppedLinks, which knows what may be opened from a drag.
  constructor({ root, sidebar, dock, links }) {
    this.#win = root.ownerDocument.defaultView;
    this.#sidebar = sidebar;
    this.#dock = dock;
    this.#links = links;
    const on = (type, fn) => { this.#win.addEventListener(type, fn); this.#stops.push(() => this.#win.removeEventListener(type, fn)); };
    on('dragover', e => this.#over(e));
    on('drop', e => this.#drop(e));
    on('dragleave', e => { if (!e.relatedTarget) this.#gone(); });
    on('dragend', () => this.#gone());
  }

  #targetOf(e, { x, y }) { return this.#sidebar.el.contains(e.target) ? this.#sidebar.targetAt(x, y) : null; }

  #over(e) {
    if (e.defaultPrevented || !this.#links.accepts(e)) return;
    const at = pointerIn(this.#win, e), target = this.#targetOf(e, at);
    this.#dock.dragged(at);
    this.#sidebar.showTarget(target);
    if (!target) return;
    e.preventDefault();   // it may be let go here
    this.#sidebar.scrollNear(at.y);
  }

  async #drop(e) {
    if (e.defaultPrevented || !this.#links.accepts(e)) return;
    const target = this.#targetOf(e, pointerIn(this.#win, e));
    this.#sidebar.showTarget(null);
    if (!target) return;
    e.preventDefault();
    const ids = await this.#links.open(e);
    ids.forEach((id, n) => this.#sidebar.place(id, { ...target, index: target.index + n }));
  }

  #gone() {
    this.#sidebar.showTarget(null);
    this.#dock.dragged(null);
  }

  dispose() { for (const stop of this.#stops) stop(); }
}
