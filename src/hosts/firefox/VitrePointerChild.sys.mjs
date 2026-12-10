// Content side of the pointer actor: keeps the last mouse position as a few numbers.
// screenX and screenY are in this page's CSS pixels, which page zoom scales, so the
// device pixel ratio goes along to let the parent convert to its own pixels.
export class VitrePointerChild extends JSWindowActorChild {
  #x = null;
  #y = null;
  #time = 0;

  handleEvent(event) {
    if (event.type === 'mousemove') {
      this.#x = event.screenX;
      this.#y = event.screenY;
      this.#time = Date.now();
    }
  }

  receiveMessage(msg) {
    if (msg.name !== 'pointer' || this.#x == null) return null;
    return { screenX: this.#x, screenY: this.#y, ratio: this.contentWindow?.devicePixelRatio ?? 1, time: this.#time };
  }
}
