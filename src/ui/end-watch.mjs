// Says when the end of a list comes near as it is scrolled, for one that is read a part at a time.
export class EndWatch {
  #observer; #end;

  // end: an element after the last row. root: what scrolls. ahead: how far before the end is near.
  constructor({ end, root, ahead, onNear }) {
    const { IntersectionObserver } = end.ownerDocument.defaultView;
    this.#end = end;
    // A slow window hands over several looks at once, and the newest comes last (issue #194).
    this.#observer = new IntersectionObserver(looks => { if (looks.at(-1).isIntersecting) onNear(); }, { root, rootMargin: `0px 0px ${ahead} 0px` });
    this.#observer.observe(end);
  }

  // Looks again after a new part. Where that was too little to scroll the end is still in view,
  // and the browser speaks up only when that changes.
  again() {
    this.#observer.unobserve(this.#end);
    this.#observer.observe(this.#end);
  }

  stop() { this.#observer.disconnect(); }
}
