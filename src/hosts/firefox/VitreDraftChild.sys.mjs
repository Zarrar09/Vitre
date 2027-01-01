// Content side of unsaved.mjs: remembers where somebody typed in this page, and tells whether any of it is
// still there, such as a message that was not sent. What was typed stays in the page.

const WORDS = /[^\s\u200b\ufeff]/;
const FORM = 2;         // fields with words in them are a form. One alone is most often a search that was made.

export class VitreDraftChild extends JSWindowActorChild {
  #typed = new Set();

  // Before the page hears of it, so also where an editor of its own writes every letter.
  handleEvent({ composedTarget: field, inputType }) {
    // The browser filled this in, and can do so again.
    if (inputType === 'insertReplacementText' || this.#typed.has(field)) return;
    for (const old of this.#typed) if (!old.isConnected) this.#typed.delete(old);
    this.#typed.add(field);
  }

  receiveMessage() {
    const left = [...this.#typed].filter(field => field.isConnected && WORDS.test(field.value ?? field.textContent));
    return left.length >= FORM || left.some(field => field.localName !== 'input');
  }
}
