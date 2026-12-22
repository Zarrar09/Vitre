// Firefox shows a page's own questions, and its own dialogs, as small documents over the page
// (issue #180). Each one is given Vitre's tokens and dialogs.css before it is measured and shown,
// so it follows the theme, the accent and the corners like any other window. What is around the
// document, the glass itself, is in popups.css.

const LOADED = 'subdialog-loaded';                  // told with the dialog's window
const COVERED = 'window-modal-open';                 // on the root while a dialog is over the window
const SHEETS = ['../../ui/glass.css', '../../ui/contrast.css', './dialogs.css'];
const WITHOUT = /^chrome:\/\/global\/content\/print/; // the print window is one of Firefox's pages (own-pages.mjs)

export class Dialogs {
  #doc; #services; #covered; #observer;
  #over = false;

  // covered(on): one lies over the whole window, or did. Firefox puts its own shortcuts away then.
  constructor({ win, covered }) {
    this.#covered = covered;
    this.#doc = win.document;
    this.#services = win.Services;
    this.#services.obs.addObserver(this, LOADED);
    this.#observer = new win.MutationObserver(() => this.#look());
    this.#observer.observe(this.#doc.documentElement, { attributes: true, attributeFilter: [COVERED] });
  }

  #look() {
    const over = this.#doc.documentElement.hasAttribute(COVERED);
    if (over === this.#over) return;
    this.#over = over;
    this.#covered(over);
  }

  observe(dialog) {
    const frame = dialog.docShell?.chromeEventHandler;
    if (frame?.ownerDocument !== this.#doc || WITHOUT.test(dialog.location.href)) return;
    const { documentElement: root } = dialog.document;
    root.classList.add('vitre-tokens');
    this.#copyTheme(this.#doc.documentElement, root);
    for (const path of SHEETS) {
      const link = dialog.document.createElementNS('http://www.w3.org/1999/xhtml', 'link');
      link.rel = 'stylesheet';
      link.href = new URL(path, import.meta.url).href;
      root.append(link);
    }
    frame.closest('.dialogBox')?.classList.add('vt-dialog-box');
  }

  // What the user picked is on the root element, as attributes and as values (theme.mjs).
  #copyTheme(from, to) {
    for (const { name, value } of from.attributes) if (name.startsWith('data-vt-')) to.setAttribute(name, value);
    for (const name of from.style) if (name.startsWith('--vt-')) to.style.setProperty(name, from.style.getPropertyValue(name));
  }

  dispose() {
    this.#observer.disconnect();
    this.#services.obs.removeObserver(this, LOADED);
  }
}
