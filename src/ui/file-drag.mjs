// Files that are dragged out of a list (issue #363), into a page, a folder or another program. The
// panel they are in gets out of the way once the pointer has left it, since the page to drop them on
// lies behind it.

const AWAY = 'data-vt-away';   // out of sight and out of the way, but there: the drag comes from it

export class FileDrag {
  #panel; #hooks; #win;
  #onOver = e => {
    if (!this.#panel.isConnected) this.#stop();   // a panel that closed meanwhile hears of no end
    else if (!this.#panel.contains(e.target)) this.#panel.toggleAttribute(AWAY, true);
  };

  // panel: what the rows are in. hooks:
  //   take(target, dataTransfer)   puts the file of the row that target is in into the drag, and
  //                                returns an element to show at the pointer; null when there is none
  //   gone()                       it was let go somewhere that took it
  constructor(panel, hooks) {
    this.#panel = panel;
    this.#hooks = hooks;
    this.#win = panel.ownerDocument.defaultView;
    panel.addEventListener('dragstart', e => this.#start(e));
    panel.addEventListener('dragend', e => this.#end(e));
  }

  #start(e) {
    if (!e.target.closest?.('[draggable="true"]')) return;   // words out of a field are no file
    const shown = this.#hooks.take(e.target, e.dataTransfer);
    if (!shown) { e.preventDefault(); return; }
    e.stopPropagation();
    e.dataTransfer.setDragImage(shown, shown.offsetWidth / 2, shown.offsetHeight / 2);
    this.#win.addEventListener('dragover', this.#onOver, true);
  }

  #end(e) {
    const wasAway = this.#panel.hasAttribute(AWAY);
    this.#stop();
    if (wasAway && e.dataTransfer.dropEffect !== 'none') this.#hooks.gone();
  }

  #stop() {
    this.#win.removeEventListener('dragover', this.#onOver, true);
    this.#panel.removeAttribute(AWAY);
  }
}
