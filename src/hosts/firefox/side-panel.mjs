// The panel an extension can have beside the page (issue #217), such as a password manager's or a
// tab tree. Vitre's sidebar and notch have one side of the window, so it gets the other: neither
// lies over it, and the page can still slide aside. The look is in side-panel.css.

const START = 'sidebar.position_start';   // Firefox's: whether it is on the left

export class SidePanel {
  #root; #box; #sized; #off;

  // settings: Vitre's, for the side its sidebar is on.
  constructor({ win, settings }) {
    this.#root = win.document.documentElement;
    this.#box = win.document.getElementById('sidebar-box');
    const place = () => win.Services.prefs.setBoolPref(START, settings.get('sidebar.side') === 'right');
    place();
    this.#off = settings.on('sidebar.side', place);
    // Hidden, it has no size, which is told here as well.
    this.#sized = new win.ResizeObserver(() => this.#tellRoom());
    this.#sized.observe(this.#box);
  }

  // For what has to stay clear of it, such as the address bar.
  #tellRoom() {
    const width = this.#box.getBoundingClientRect().width;
    this.#root.toggleAttribute('data-vt-side-panel', width > 0);
    this.#root.style.setProperty('--vt-side-panel-width', `${width}px`);
  }

  dispose() {
    this.#off();
    this.#sized.disconnect();
  }
}
