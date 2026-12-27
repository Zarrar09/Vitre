// Firefox's window buttons on a page (issue #128). The page runs to the top of the window, so
// buttons that are only invisible would still take the clicks meant for what is under them.
// They are out of the way altogether until the pointer reaches the top edge at their corner,
// and leave a moment after it does.
//
//   data-vt-controls="shown"   set on the target while they are in

const LEAVE_MS = 420;
const STRIP_PX = 10;
// Firefox's buttons, and which of Vitre's icons each has.
const SIGNS = { min: 'minimize', max: 'maximize', restore: 'restore', close: 'close' };

export class WindowControls {
  #target; #strip; #timer = null; #offs = [];

  // controls: Firefox's button box. root: Vitre's layer, which holds the strip at the edge.
  // iconUrl(name): one of Vitre's icons as a CSS url().
  constructor({ root, target, controls, iconUrl, leaveMs = LEAVE_MS }) {
    this.#target = target;
    for (const [button, sign] of Object.entries(SIGNS)) controls.querySelector(`.titlebar-${button}`)?.style.setProperty('--vt-sign', iconUrl(sign));
    const strip = root.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    strip.className = 'vt-cornerstrip';
    strip.setAttribute('aria-hidden', 'true');
    // Over all that Vitre can have there, so that the window can always be closed.
    Object.assign(strip.style, { position: 'absolute', top: '0', insetInlineEnd: '0', width: '190px', height: `${STRIP_PX}px`, zIndex: '85' });
    root.append(strip);
    this.#strip = strip;
    for (const el of [strip, controls]) {
      this.#on(el, 'pointerenter', () => this.show());
      this.#on(el, 'pointerleave', () => this.#leaveSoon(leaveMs));
    }
  }

  get shown() { return this.#target.dataset.vtControls === 'shown'; }
  get strip() { return this.#strip; }

  show() { clearTimeout(this.#timer); this.#target.dataset.vtControls = 'shown'; }

  hide() { clearTimeout(this.#timer); delete this.#target.dataset.vtControls; }

  #leaveSoon(ms) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.hide(), ms);
  }

  #on(el, type, fn) {
    el.addEventListener(type, fn);
    this.#offs.push(() => el.removeEventListener(type, fn));
  }

  dispose() {
    this.hide();
    for (const off of this.#offs) off();
    this.#strip.remove();
  }
}
