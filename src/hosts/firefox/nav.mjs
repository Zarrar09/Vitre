import { Emitter } from '../../core/emitter.mjs';

// Back, forward, reload and home for the selected tab, through Firefox's own commands so
// they behave exactly like the toolbar buttons. Firefox keeps the disabled state of its
// Back and Forward commands in step with the selected tab, so watching those two is
// enough to know when to look again.
export class FirefoxNav {
  #win;
  #events = new Emitter('change');
  #observer = null;

  constructor(win) {
    this.#win = win;
    const commands = ['Browser:Back', 'Browser:Forward'].map(id => win.document.getElementById(id)).filter(Boolean);
    if (commands.length && win.MutationObserver) {
      this.#observer = new win.MutationObserver(() => this.#events.emit('change'));
      for (const el of commands) this.#observer.observe(el, { attributes: true, attributeFilter: ['disabled'] });
    }
  }

  back() { this.#win.BrowserCommands.back(); }
  forward() { this.#win.BrowserCommands.forward(); }
  reload() { this.#win.BrowserCommands.reload(); }
  home() { this.#win.BrowserCommands.home(); }

  state() {
    const gBrowser = this.#win.gBrowser;
    return { canGoBack: !!gBrowser?.canGoBack, canGoForward: !!gBrowser?.canGoForward };
  }

  on(type, fn) { return this.#events.on(type, fn); }

  dispose() { this.#observer?.disconnect(); }
}
