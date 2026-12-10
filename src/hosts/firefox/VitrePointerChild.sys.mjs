// Content side of the pointer actor: keeps the last mouse position as two numbers.
export class VitrePointerChild extends JSWindowActorChild {
  #x = null;
  #y = null;

  handleEvent(event) {
    if (event.type === 'mousemove') {
      this.#x = event.screenX;
      this.#y = event.screenY;
    }
  }

  receiveMessage(msg) {
    if (msg.name !== 'pointer' || this.#x == null) return null;
    return { screenX: this.#x, screenY: this.#y };
  }
}
