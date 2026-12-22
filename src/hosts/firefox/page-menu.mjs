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
  #win; #tabs; #vitre; #menu; #rows; #iconUrl;

  // vitre: the mounted interface, for its split picker, notes and shortcuts. iconUrl(name): one
  // of its icons as a CSS image.
  constructor({ win, vitre, iconUrl }) {
    this.#win = win;
    this.#iconUrl = iconUrl;
    this.#vitre = vitre;
    this.#tabs = vitre.host.tabs;
    this.#menu = win.document.getElementById('contentAreaContextMenu');
    this.#menu.addEventListener('popupshowing', this.#onShowing);
  }

  // Each row: the Firefox row it comes after, when it shows and what it does. menu is Firefox's
  // nsContextMenu, which knows what was clicked.
  get #ownRows() {
    const win = this.#win, vitre = this.#vitre;
    const isShown = id => !win.document.getElementById(id).hidden;
    return [
      { after: 'context-openlinkintab', icon: 'split', label: 'Open Link Beside This Page',
        shows: () => isShown('context-openlinkintab') && this.#hasRoom, run: menu => this.#openBeside(menu) },
      { after: 'context-sep-navigation', icon: 'split', label: 'Open Beside Another Tab…', key: 'hotkeys.split',
        shows: () => isShown('context-navigation') && this.#hasRoom, run: () => vitre.split.open(vitre.model.active().id) },
      { after: 'context-sep-navigation', icon: 'search', label: 'Find in Page…', command: 'cmd_find',
        shows: () => isShown('context-navigation') },
      { after: 'context-copy', icon: 'note', label: 'Put in Notes',
        shows: menu => menu.isContentSelected && !menu.onTextInput, run: menu => vitre.pad.write(menu.selectionInfo.fullText) },
    ];
  }

  // Firefox takes no pinned tab into a split.
  get #hasRoom() {
    const tab = this.#win.gBrowser.selectedTab;
    return !tab.pinned && (tab.splitview?.tabs.length ?? 1) < this.#tabs.tiles.most;
  }

  // The rows and icons are made when the menu is first asked for.
  #build() {
    const doc = this.#win.document;
    for (const [id, icon] of Object.entries(ICONS)) {
      const row = doc.getElementById(id);
      if (row) row.style.setProperty('--vt-menu-icon', this.#iconUrl(icon));
    }
    doc.getElementById('context-bookmarkpage')?.style.setProperty('--vt-menu-icon-on', this.#iconUrl('starFilled'));
    return this.#ownRows.map(row => {
      const el = doc.createXULElement('menuitem');
      el.setAttribute('label', row.label);
      el.style.setProperty('--vt-menu-icon', this.#iconUrl(row.icon));
      if (row.command) el.setAttribute('command', row.command);
      else el.addEventListener('command', () => row.run(this.#win.gContextMenu));
      doc.getElementById(row.after).after(el);
      return { ...row, el };
    });
  }

  #onShowing = e => {
    if (e.target !== this.#menu || !this.#win.gContextMenu) return;
    this.#rows ??= this.#build();
    for (const { el, shows, key } of this.#rows) {
      el.hidden = !shows(this.#win.gContextMenu);
      if (key) el.setAttribute('acceltext', formatCombo(this.#vitre.settings.get(key), this.#vitre.host.platform));
    }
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
  }
}
