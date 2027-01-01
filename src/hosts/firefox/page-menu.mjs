// The right click menu of a page (issue #180): Firefox's own, with Vitre's icons and a few rows
// that lead to what Vitre adds: a link or another tab beside this page (issue #50), finding in
// the page, and chosen words into Notes. Which rows Firefox shows is still up to Firefox, and
// each of these goes with one of them. The look is in popups.css.

import { formatCombo } from '../../core/hotkeys.mjs';

// Firefox's rows, by id, and the icon each one gets.
const ICONS = {
  'context-back': 'back', 'context-forward': 'forward', 'context-reload': 'reload', 'context-stop': 'close', 'context-bookmarkpage': 'star',
  'context-openlinkintab': 'plus', 'context-openlinkprivate': 'lock', 'context-bookmarklink': 'bookmark', 'context-savelink': 'download',
  'context-copylink': 'copy', 'context-copyemail': 'copy', 'context-copyphone': 'copy',
  'context-media-play': 'play', 'context-media-pause': 'pause', 'context-media-mute': 'muted', 'context-media-unmute': 'speaker',
  'context-viewimage': 'photo', 'context-saveimage': 'download', 'context-copyimage-contents': 'copy',
  'context-savevideo': 'download', 'context-saveaudio': 'download', 'context-viewvideo': 'video',
  'context-savepage': 'download', 'context-undo': 'undo', 'context-redo': 'redo', 'context-copy': 'copy', 'context-delete': 'trash',
  'context-take-screenshot': 'photo', 'context-searchselect': 'search',
};

export class PageMenu {
  #win; #tabs; #vitre; #menu; #rows; #iconUrl; #unsubscribe;

  // vitre: the mounted interface, for its split picker, notes and shortcuts. iconUrl(name): one
  // of its icons as a CSS image.
  constructor({ win, vitre, iconUrl }) {
    this.#win = win;
    this.#iconUrl = iconUrl;
    this.#vitre = vitre;
    this.#tabs = vitre.host.tabs;
    this.#menu = win.document.getElementById('contentAreaContextMenu');
    this.#menu.addEventListener('popupshowing', this.#onShowing);
    this.#menu.addEventListener('popuphidden', this.#onHidden);
    this.#unsubscribe = vitre.icons.on('change', () => { if (this.#rows) this.#drawIcons(); });
  }

  // Each row: the Firefox row it comes after, when it shows and what it does. menu is Firefox's
  // nsContextMenu, which knows what was clicked.
  get #ownRows() {
    const win = this.#win, vitre = this.#vitre;
    const isShown = id => !win.document.getElementById(id).hidden;
    // Back, forward and reload are one row of buttons, but rows of their own on a Mac.
    const isOnPage = () => isShown(vitre.host.platform === 'mac' ? 'context-back' : 'context-navigation');
    return [
      { after: 'context-openlinkintab', icon: 'split', label: 'Open Link Beside This Page',
        shows: () => isShown('context-openlinkintab') && this.#hasRoom, run: menu => this.#openBeside(menu) },
      { after: 'context-sep-navigation', icon: 'split', label: 'Open Beside Another Tab…', key: 'hotkeys.split',
        shows: () => isOnPage() && this.#hasRoom, run: () => vitre.split.open(vitre.model.active().id) },
      { after: 'context-sep-navigation', icon: 'search', label: 'Find in Page…', command: 'cmd_find',
        shows: () => isOnPage() },
      { after: 'context-copy', icon: 'note', label: 'Put in Notes',
        shows: menu => menu.isContentSelected && !menu.onTextInput, run: menu => vitre.pad.write(menu.selectionInfo.fullText) },
    ];
  }

  // A popup is not split.
  get #hasRoom() {
    const tab = this.#win.gBrowser.selectedTab;
    return !!this.#win.vitre.split && (tab.splitview?.tabs.length ?? 1) < this.#tabs.tiles.most;
  }

  // The rows are made when the menu is first asked for.
  #build() {
    const doc = this.#win.document;
    return this.#ownRows.map(row => {
      const el = doc.createXULElement('menuitem');
      el.setAttribute('label', row.label);
      if (row.command) el.setAttribute('command', row.command);
      else el.addEventListener('command', () => row.run(this.#win.gContextMenu));
      doc.getElementById(row.after).after(el);
      return { ...row, el };
    });
  }

  #drawIcons() {
    const doc = this.#win.document;
    const draw = (row, icon, property = '--vt-menu-icon') => row?.style.setProperty(property, this.#iconUrl(icon));
    for (const [id, icon] of Object.entries(ICONS)) draw(doc.getElementById(id), icon);
    draw(doc.getElementById('context-bookmarkpage'), 'starFilled', '--vt-menu-icon-on');
    for (const { el, icon } of this.#rows) draw(el, icon);
  }

  #onShowing = e => {
    if (e.target !== this.#menu || !this.#win.gContextMenu) return;
    if (!this.#rows) {
      this.#rows = this.#build();
      this.#drawIcons();
    }
    for (const { el, shows, key } of this.#rows) {
      el.hidden = !shows(this.#win.gContextMenu);
      if (key) el.setAttribute('acceltext', formatCombo(this.#vitre.settings.get(key), this.#vitre.host.platform));
    }
  };

  // The next time, Firefox picks the lines between the rows before #onShowing: a row still there
  // from this time would leave a line with nothing above it.
  #onHidden = e => {
    if (e.target === this.#menu) this.#rows?.forEach(({ el }) => { el.hidden = true; });
  };

  // As Firefox opens a link in its own split view, but into Vitre's tiles.
  #openBeside(menu) {
    const { gBrowser } = this.#win, here = gBrowser.selectedTab;
    this.#win.openLinkIn(menu.linkURL, 'tab', menu._openLinkInParameters({
      userContextId: here.userContextId,
      ...menu._getGlobalHistoryOptions(),
      inBackground: false,
      resolveOnNewTabCreated: browser => {
        const opened = gBrowser.getTabForBrowser(browser);
        if (opened) this.#tabs.tiles.add(here, opened);
      },
    }));
  }

  dispose() {
    this.#menu.removeEventListener('popupshowing', this.#onShowing);
    this.#menu.removeEventListener('popuphidden', this.#onHidden);
    this.#unsubscribe();
  }
}
