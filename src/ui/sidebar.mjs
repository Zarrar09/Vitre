// The vertical tab sidebar, laid out as in the Round 6 design: back, forward, reload and the
// window buttons along the top, the address as a pill, pinned tabs as favourite tiles, the
// rest as pills with a New tab row, and home, bookmarks, extensions and the menu along the foot.
// The DOM is updated by tab id: rows are created, patched, moved or removed,
// never rebuilt as a whole.

import { h, flip, swallowClick } from './dom.mjs';
import { icon } from './icon.mjs';
import { showSiteIcon } from './site-icon.mjs';
import { siteLabel } from '../core/address.mjs';
import { Menu } from './menu.mjs';
import { iconSiteOf } from '../core/given-icons.mjs';
import { BookmarkPanel } from './bookmark-panel.mjs';
import { pictureEl } from './picture-picker.mjs';
import { SpaceSwitcher } from './space-switcher.mjs';

const SPACES_IN_MENU = 2;    // more than these get a menu of their own

export class Sidebar {
  #model; #tabs; #settings; #motion; #nav; #window; #spaces; #shownSpace;
  #rows = new Map();
  #unsubs = [];
  #actions;
  #web = false;          // the current page is a web page, where the shield shows
  #blocked = null;       // the content blocker's state, from setBlocked

  // bookmarks: the host's BookmarkHost, or null for no bookmark button.
  // nav: the host's NavHost, or null for no back, forward, reload and home buttons.
  // windowControls: the host's window when it has window buttons, or null.
  // spaces: the host's SpaceHost, or null for one set of tabs.
  constructor({ model, settings, motion, actions = {}, bookmarks = null, nav = null, windowControls = null, spaces = null }) {
    this.#model = model;
    this.#tabs = model.host;
    this.#settings = settings;
    this.#motion = motion;
    this.#actions = actions;
    this.#nav = nav;
    this.#window = windowControls;
    this.#spaces = spaces;
    this.#shownSpace = spaces?.current;

    this.pinnedEl = h('div', { class: 'vt-sb-pinned', role: 'tablist', 'aria-label': 'Pinned tabs', 'aria-orientation': 'horizontal' });
    this.listEl = h('div', { class: 'vt-sb-list', role: 'tablist', 'aria-label': 'Tabs', 'aria-orientation': 'vertical' });
    const pill = (name, label, run, cls = 'vt-sb-pill') => h('button', { class: cls, type: 'button', title: label, 'aria-label': label, onclick: run }, icon(name));
    if (nav) {
      this.backBtn = pill('back', 'Back', () => nav.back());
      this.forwardBtn = pill('forward', 'Forward', () => nav.forward());
    }
    if (windowControls) this.maximizeBtn = pill('maximize', 'Maximize', () => windowControls.toggleMaximize(), 'vt-sb-winbtn');
    this.addressIcon = h('span', { class: 'vt-sb-address-icon', 'aria-hidden': 'true' });
    this.addressText = h('span', { class: 'vt-sb-address-text' });
    this.addressEl = actions.openAddressBar
      ? h('button', { class: 'vt-sb-address', type: 'button', onclick: () => this.#actions.openAddressBar() }, this.addressIcon, this.addressText)
      : null;
    // A star at the end of the pill bookmarks the page, as in every browser (issue #104), and
    // takes the bookmark away again. A right click on it changes the name or the folder.
    this.starBtn = this.addressEl && actions.bookmarkPage
      ? h('button', { class: 'vt-sb-star', type: 'button', title: 'Bookmark this page', 'aria-label': 'Bookmark this page', 'aria-pressed': 'false', onclick: () => this.#star() }, icon('star'))
      : null;
    // A shield before it: what the content blocker stopped on the page, and its panel
    // (issue #106). It shows once the host says a blocker runs (setBlocked).
    this.shieldCount = h('b', { class: 'vt-sb-shield-count' });
    this.shieldBtn = this.addressEl && actions.openBlocker
      ? h('button', { class: 'vt-sb-shield', type: 'button', hidden: true, onclick: () => this.#actions.openBlocker(this.shieldBtn) }, icon('shield'), this.shieldCount)
      : null;
    this.addressRow = this.starBtn || this.shieldBtn
      ? h('div', { class: 'vt-sb-addressrow' }, this.addressEl, this.shieldBtn, this.starBtn)
      : this.addressEl;
    // The bookmarks open over the page (issue #117).
    this.bookmarksBtn = bookmarks ? pill('bookmark', 'Bookmarks', () => this.bookmarks.toggle({ from: this.bookmarksBtn })) : null;
    this.bookmarks = bookmarks ? new BookmarkPanel({ host: bookmarks, button: this.bookmarksBtn, settings, motion, hooks: {
      tabTarget: (x, y) => this.#tabAreaTarget(x, y),
      showIndicator: t => this.#showIndicator(t),
      open: (id, t) => this.#openBookmark(id, t),
      dragging: on => this.el.classList.toggle('vt-drag-active', on),
      homeTab: () => model.home()?.id ?? null,
      menu: (...args) => (this.menu ??= new Menu(this.el.parentElement)).open(...args),
      menuOpen: () => !!this.menu?.isOpen,
    } }) : null;
    this.menuBtn = pill('profile', 'Menu', () => this.#openMainMenu(), 'vt-sb-pill vt-sb-profile');
    this.#syncPicture();
    this.menuBtn.setAttribute('aria-haspopup', 'menu');

    this.el = h('nav', { class: 'vt-sidebar vt-glass', 'aria-label': 'Vitre tabs' },
      h('div', { class: 'vt-sb-top' },
        nav ? [this.backBtn, this.forwardBtn, pill('reload', 'Reload', () => nav.reload())] : null,
        h('span', { class: 'vt-sb-spacer' }),
        windowControls ? h('div', { class: 'vt-sb-winbtns' },
          pill('minimize', 'Minimize', () => windowControls.minimize(), 'vt-sb-winbtn'),
          this.maximizeBtn,
          pill('close', 'Close window', () => windowControls.close(), 'vt-sb-winbtn vt-sb-winclose')) : null),
      this.addressRow,
      this.pinnedEl,
      h('div', { class: 'vt-sb-scroll' }, this.listEl,
        h('button', { class: 'vt-sb-newtab', type: 'button', onclick: () => this.#newTab() }, icon('plus'), h('span', { text: 'New tab' }))),
      h('div', { class: 'vt-sb-bottom' },
        nav ? pill('home', 'Home', () => nav.home()) : null,
        this.bookmarksBtn,
        h('span', { class: 'vt-sb-spacer' }),
        actions.openExtensions ? pill('extensions', 'Extensions', () => this.#actions.openExtensions()) : null,
        this.menuBtn));

    if (spaces) {
      this.spaces = new SpaceSwitcher({ spaces, motion, area: this.el, list: this.el.querySelector('.vt-sb-scroll'),
        menu: (...args) => (this.menu ??= new Menu(this.el.parentElement)).open(...args) });
      this.el.querySelector('.vt-sb-bottom').before(this.spaces.el);
    }

    this.el.addEventListener('click', e => this.#onClick(e));
    this.el.addEventListener('auxclick', e => this.#onAuxClick(e));
    this.el.addEventListener('keydown', e => this.#onKeyDown(e));
    this.el.addEventListener('pointerdown', e => this.#onPointerDown(e));
    this.el.addEventListener('contextmenu', e => this.#onContextMenu(e));
    this.indicator = h('div', { class: 'vt-drop-indicator', hidden: true });
    this.el.append(this.indicator);

    this.#applyWidth();
    this.#unsubs.push(settings.on('profile.picture', () => motion.animate(this.#syncPicture(), [{ scale: '0.4' }, { scale: '1' }], { spring: 'bouncy' })));
    this.#unsubs.push(settings.on('sidebar.width', () => this.#applyWidth()));
    if (nav) this.#unsubs.push(nav.on('change', () => this.#syncNav()));
    if (windowControls) this.#unsubs.push(windowControls.on('change', () => this.#syncWindow()));
    this.#syncNav();
    this.#syncWindow();
    this.#unsubs.push(model.on('change', diff => { this.#update(diff); this.#syncAddress(); }));
    this.#renderAll();
  }

  #syncNav() {
    if (!this.#nav) return;
    const { canGoBack, canGoForward } = this.#nav.state();
    this.backBtn.disabled = !canGoBack;
    this.forwardBtn.disabled = !canGoForward;
  }

  #syncWindow() {
    if (!this.#window) return;
    const max = !!this.#window.maximized;
    const label = max ? 'Restore' : 'Maximize';
    if (this.maximizeBtn.title === label) return;
    this.maximizeBtn.title = label;
    this.maximizeBtn.setAttribute('aria-label', label);
    this.maximizeBtn.replaceChildren(icon(max ? 'restore' : 'maximize'));
  }

  // The address pill shows the active tab's site; the whole address is in the one bar.
  #syncAddress() {
    if (!this.addressEl) return;
    const tab = this.#model.active();
    const site = siteLabel(tab?.url);
    if (this.addressText.textContent !== site.text) this.addressText.textContent = site.text;
    if (this.addressIcon.dataset.icon !== site.icon) {
      this.addressIcon.dataset.icon = site.icon;
      this.addressIcon.replaceChildren(icon(site.icon));
    }
    setAttr(this.addressEl, 'aria-label', `Edit address, ${site.text}${site.secure ? ', secure' : ''}`);
    setAttr(this.addressEl, 'title', tab?.url ?? '');
    if (this.starBtn) this.starBtn.hidden = !/^(https?|file):/.test(tab?.url ?? '');
    this.#web = /^https?:/.test(tab?.url ?? '');
    this.#showShield();
  }

  // The content blocker's state for the current page: null while none runs, else
  // { count }, the text it gives for what it blocked ('' for nothing yet).
  setBlocked(state) {
    this.#blocked = state;
    this.#showShield();
  }

  #showShield() {
    const btn = this.shieldBtn;
    if (!btn) return;
    const state = this.#web ? this.#blocked : null;
    btn.hidden = !state;
    if (!state) return;
    const count = state.count ?? '';
    if (this.shieldCount.textContent !== count) this.shieldCount.textContent = count;
    const on = count !== '';
    // Filled once it has stopped something, as the star is once the page is saved.
    if (btn.hasAttribute('data-count') !== on) btn.querySelector('.vt-svg')?.replaceWith(icon(on ? 'shieldFilled' : 'shield'));
    btn.toggleAttribute('data-count', on);
    const label = count ? `Blocked on this page: ${count}. Open the blocker` : 'Nothing blocked on this page. Open the blocker';
    if (btn.title !== label) { btn.title = label; btn.setAttribute('aria-label', label); }
  }

  // The current page was just bookmarked: the star bounces, and the button it went behind.
  saved() {
    if (this.starBtn) this.#motion.animate(this.starBtn, [{ scale: '1.35' }, { scale: '1' }], { spring: 'bouncy' });
    this.bookmarks?.nudge();
  }

  #star() {
    const tab = this.#model.active();
    if (this.bookmarks && tab && this.starBtn.getAttribute('aria-pressed') === 'true') this.bookmarks.removePage(tab);
    else this.#actions.bookmarkPage();
  }

  // Filled while the current page is bookmarked; the host tells us.
  setStarred(on) {
    if (!this.starBtn || this.starBtn.getAttribute('aria-pressed') === String(on)) return;
    this.starBtn.setAttribute('aria-pressed', String(on));
    this.starBtn.replaceChildren(icon(on ? 'starFilled' : 'star'));
    const label = !on ? 'Bookmark this page' : this.bookmarks ? 'Remove bookmark' : 'Edit bookmark';
    this.starBtn.title = on && this.bookmarks ? `${label}. Right click to edit it` : label;
    this.starBtn.setAttribute('aria-label', label);
  }

  // What has no button of its own, there being no toolbar: Vitre's windows and the host's own, then
  // Vitre's settings and the browser's.
  #openMainMenu() {
    const box = this.menuBtn.getBoundingClientRect();
    this.menu ??= new Menu(this.el.parentElement);
    this.menu.open([
      ...(this.#actions.windowsMenu?.() ?? []), ...(this.#actions.hostMenu?.() ?? []), 'separator',
      { label: 'Vitre settings', run: () => this.#actions.openSettings?.() },
      this.#actions.choosePicture ? { label: 'Change picture', run: () => this.#actions.choosePicture(this.menuBtn) } : null,
      this.#actions.openBrowserSettings ? { label: 'Browser settings', run: () => this.#actions.openBrowserSettings() } : null,
    ], box.left, box.top - 8, { returnFocus: this.menuBtn, label: 'Vitre menu', above: true });
  }

  // The picture on the profile button (issue #119).
  #syncPicture() {
    const picture = pictureEl(this.#settings.get('profile.picture'), this.#actions.files);
    this.menuBtn.replaceChildren(picture);
    this.menuBtn.toggleAttribute('data-picture', picture.classList.contains('vt-picture'));
    return picture;
  }

  #applyWidth() {
    this.el.style.setProperty('--vt-sidebar-width', `${this.#settings.get('sidebar.width')}px`);
  }

  #newTab() {
    this.#actions.newTab ? this.#actions.newTab() : this.#tabs.open({ url: 'about:newtab', title: 'New Tab' });
  }

  #renderAll() {
    for (const tab of this.#model.list()) this.#rows.set(tab.id, this.#createRow(tab));
    this.#placeRows();
    this.#syncAddress();
  }

  #createRow(tab) {
    const el = h('div', { class: 'vt-tab', role: 'tab', 'data-id': tab.id, tabindex: '-1' },
      h('img', { class: 'vt-tab-icon', alt: '', draggable: 'false' }),
      h('span', { class: 'vt-tab-title' }),
      h('span', { class: 'vt-tab-state', 'aria-hidden': 'true' }),
      h('button', { class: 'vt-tab-close', tabindex: '-1', 'aria-label': 'Close tab', title: 'Close tab' }, icon('close')));
    this.#patchRow(el, tab);
    return el;
  }

  // Writes only what differs. Firefox updates a loading tab many times a second, and
  // unchanged writes would still invalidate style for the row.
  #patchRow(el, tab) {
    const img = el.querySelector('.vt-tab-icon');
    showSiteIcon(img, tab);
    const text = tab.title || tab.url;
    const title = el.querySelector('.vt-tab-title');
    if (title.textContent !== text) title.textContent = text;
    setAttr(el, 'title', `${tab.title}\n${tab.url}`);
    el.classList.toggle('vt-pinned', tab.pinned);
    el.classList.toggle('vt-active', tab.active);
    el.classList.toggle('vt-discarded', tab.discarded);
    setAttr(el, 'aria-selected', String(tab.active));
    el.classList.toggle('vt-split-tab', tab.split > 0);
    const state = el.querySelector('.vt-tab-state');
    const want = tab.audible ? 'speaker' : tab.discarded ? 'sleep' : '';
    if (state.dataset.icon !== want) {
      state.dataset.icon = want;
      state.replaceChildren(...(want ? [icon(want)] : []));
    }
    const label = [text, tab.pinned && 'pinned', tab.audible && 'playing audio', tab.discarded && 'unloaded'].filter(Boolean).join(', ');
    setAttr(el, 'aria-label', label);
  }

  // Puts every row in the right container and order, touching only rows that are out of place.
  #placeRows() {
    const tabs = this.#model.list();
    const place = (container, list) => {
      let cursor = container.firstElementChild;
      for (const tab of list) {
        const row = this.#rows.get(tab.id);
        if (row === cursor) { cursor = cursor.nextElementSibling; continue; }
        container.insertBefore(row, cursor);
      }
    };
    place(this.pinnedEl, tabs.filter(t => t.pinned));
    place(this.listEl, tabs.filter(t => !t.pinned));
    this.pinnedEl.hidden = !tabs.some(t => t.pinned);
    this.#syncTabStops();
  }

  // Roving tabindex: exactly one row is reachable with Tab. That is the focused row
  // while focus is inside the sidebar, otherwise the active tab.
  #syncTabStops() {
    const focused = this.#rowFrom(this.el.ownerDocument.activeElement ?? null);
    const stop = focused?.dataset.id ?? this.#model.active()?.id ?? this.#model.list()[0]?.id;
    for (const [id, row] of this.#rows) row.tabIndex = id === stop ? 0 : -1;
  }

  #focusRow(id) {
    const row = this.#rows.get(id);
    if (!row) return;
    for (const r of this.#rows.values()) r.tabIndex = -1;
    row.tabIndex = 0;
    row.focus();
    row.scrollIntoView?.({ block: 'nearest' });
  }

  #onKeyDown(e) {
    const row = this.#rowFrom(e.target);
    if (!row || e.target !== row) return;
    const ids = this.#model.list().map(t => t.id);
    const index = ids.indexOf(row.dataset.id);
    const tab = this.#model.get(row.dataset.id);
    const step = d => ids[Math.min(ids.length - 1, Math.max(0, index + d))];
    let handled = true;
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      const box = row.getBoundingClientRect();
      this.#openMenu(row, box.left + 24, box.top + box.height / 2, row);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      this.moveBy(row.dataset.id, e.key === 'ArrowUp' ? -1 : 1);
      requestAnimationFrame(() => this.#focusRow(row.dataset.id));
    } else switch (e.key) {
      case 'ArrowDown': case 'ArrowRight': this.#focusRow(step(1)); break;
      case 'ArrowUp': case 'ArrowLeft': this.#focusRow(step(-1)); break;
      case 'Home': this.#focusRow(ids[0]); break;
      case 'End': this.#focusRow(ids.at(-1)); break;
      case 'Enter': case ' ': this.#tabs.activate(row.dataset.id); break;
      case 'Delete': case 'Backspace': {
        const next = ids[index + 1] ?? ids[index - 1];
        this.#tabs.close(row.dataset.id);
        if (next) this.#focusRow(next);
        break;
      }
      case 'p': case 'P':
        if (e.ctrlKey || e.metaKey || e.altKey) { handled = false; break; }
        this.#tabs.pin(row.dataset.id, !tab.pinned);
        requestAnimationFrame(() => this.#focusRow(row.dataset.id));
        break;
      default: handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  }

  // Moves a tab by a number of places inside its own section (pinned or not).
  moveBy(id, delta) {
    const tab = this.#model.get(id);
    if (!tab) return;
    const section = this.#model.list().filter(t => t.pinned === tab.pinned);
    const index = section.findIndex(t => t.id === id) + delta;
    if (index < 0 || index >= section.length) return;
    this.#tabs.move(id, this.#model.indexOf(section[index].id));
  }

  #update({ added, removed, changed, moved }) {
    // Another space: its tabs come in together (space-switcher.mjs), not one by one.
    const elsewhere = this.#spaces && this.#shownSpace !== this.#spaces.current;
    if (elsewhere) this.#shownSpace = this.#spaces.current;
    // Most updates only change a title or an icon. Those patch the row and stop there:
    // no measuring, no reordering, no animation.
    const wrongSection = id => {
      const row = this.#rows.get(id), tab = this.#model.get(id);
      return row && tab && row.parentElement !== (tab.pinned ? this.pinnedEl : this.listEl);
    };
    const structural = added.length || removed.length || moved || changed.some(wrongSection);
    if (!structural) {
      for (const id of changed) {
        const row = this.#rows.get(id), tab = this.#model.get(id);
        if (row && tab) this.#patchRow(row, tab);
      }
      if (changed.length) this.#syncTabStops();
      return;
    }

    const doFlip = flip(this.listEl, this.#motion);
    const doFlipPinned = flip(this.pinnedEl, this.#motion);
    // If the focused row goes away, focus moves to the row that takes its place.
    const doc = this.el.ownerDocument;
    let refocus = -1;
    for (const id of removed) {
      const row = this.#rows.get(id);
      if (row?.contains(doc.activeElement)) refocus = [...this.#rows.keys()].indexOf(id);
      this.#rows.delete(id);
      row?.remove();
    }
    for (const id of changed) {
      const row = this.#rows.get(id), tab = this.#model.get(id);
      if (row && tab) this.#patchRow(row, tab);
    }
    for (const id of added) {
      const tab = this.#model.get(id);
      if (tab) this.#rows.set(id, this.#createRow(tab));
    }
    this.#placeRows();
    if (refocus !== -1) {
      const ids = this.#model.list().map(t => t.id);
      const next = ids[Math.min(refocus, ids.length - 1)];
      if (next) this.#focusRow(next);
    }
    if (elsewhere) return;
    doFlip();
    doFlipPinned();
    for (const id of added) {
      const row = this.#rows.get(id);
      if (row) this.#motion.animate(row, [{ opacity: 0, transform: 'translateX(-12px) scale(0.96)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
    }
  }

  #rowFrom(target) {
    const row = target.closest?.('.vt-tab');
    return row && this.el.contains(row) ? row : null;
  }

  #onClick(e) {
    const row = this.#rowFrom(e.target);
    if (!row) return;
    if (e.target.closest('.vt-tab-close')) this.#tabs.close(row.dataset.id);
    else this.#tabs.activate(row.dataset.id);
  }

  #onAuxClick(e) {
    if (e.button !== 1) return;
    const row = this.#rowFrom(e.target);
    if (row) { e.preventDefault(); this.#tabs.close(row.dataset.id); }
  }

  // Where else a tab can be dragged to: the bookmarks, and the page, where it becomes a tile.
  get #places() { return [this.bookmarks, this.tileDrop].filter(Boolean); }

  // Drag to reorder. Rows stay in place while dragging; a line shows where the tab will land.
  // Dropping over the pinned grid pins the tab, dropping over the list unpins it.
  // Near the top or bottom of a long list the list scrolls, and Escape cancels the drag.
  #onPointerDown(e) {
    if (e.button !== 0) return;
    const row = this.#rowFrom(e.target);
    if (!row || e.target.closest('.vt-tab-close')) return;
    const win = this.el.ownerDocument.defaultView;
    const scroller = this.listEl.parentElement;
    const inScroller = scroller.contains(row);
    const startX = e.clientX, startY = e.clientY, startScroll = scroller.scrollTop;
    let drag = null, x = startX, y = startY, frame = 0, maxDown = Infinity;

    const position = () => {
      const follow = inScroller ? startScroll - scroller.scrollTop : 0;
      // A row moved below the end of the list would make the list longer, and the auto
      // scroll would chase it forever. It may not go past the last row.
      const dy = Math.min(y - startY - follow, maxDown);
      row.style.transform = `translate(${x - startX}px, ${dy}px)`;
      drag.target = this.#dropTarget(x, y, row);
      this.#showIndicator(drag.target);
    };
    // Scrolls while the pointer rests near an edge, faster the closer it gets.
    const autoScroll = () => {
      frame = 0;
      if (!drag || drag.target?.place) return;
      const box = scroller.getBoundingClientRect();
      const edge = 40;
      const push = y < box.top + edge ? y - (box.top + edge) : y > box.bottom - edge ? y - (box.bottom - edge) : 0;
      if (!push) return;
      const before = scroller.scrollTop;
      scroller.scrollTop += Math.max(-18, Math.min(18, Math.round(push / 3)));
      if (scroller.scrollTop === before) return;
      position();
      frame = win.requestAnimationFrame(autoScroll);
    };
    const move = ev => {
      x = ev.clientX; y = ev.clientY;
      if (!drag) {
        if (Math.hypot(x - startX, y - startY) < 5) return;
        drag = { id: row.dataset.id };
        if (inScroller) maxDown = this.listEl.offsetHeight - (row.offsetTop - this.listEl.offsetTop) - row.offsetHeight;
        row.classList.add('vt-dragging');
        this.el.classList.add('vt-drag-active');
        // Keep receiving the pointer even outside the window, so a release there ends the drag.
        try { row.setPointerCapture(ev.pointerId); } catch { /* not supported */ }
      }
      position();
      if (!frame) frame = win.requestAnimationFrame(autoScroll);
    };
    const finish = (ev, { drop }) => {
      win.removeEventListener('pointermove', move);
      win.removeEventListener('pointerup', up);
      win.removeEventListener('pointercancel', cancel);
      win.removeEventListener('keydown', key, true);
      row.removeEventListener('lostpointercapture', cancel);
      win.cancelAnimationFrame(frame);
      frame = 0;
      if (!drag) return;
      ev?.preventDefault();
      row.classList.remove('vt-dragging');
      this.el.classList.remove('vt-drag-active');
      this.indicator.hidden = true;
      for (const place of this.#places) place.clearTarget();
      const settle = flip(row.parentElement, this.#motion, ':scope > .vt-dragging, :scope > [data-id]');
      row.style.transform = '';
      const target = drag.target;
      drag = null;
      if (drop && target) this.#drop(row.dataset.id, target);
      settle();
      swallowClick(this.el, { held: !ev });
    };
    const up = ev => finish(ev, { drop: true });
    const cancel = ev => finish(ev, { drop: false });
    const key = ev => {
      if (ev.key !== 'Escape' || !drag) return;
      ev.preventDefault();
      ev.stopPropagation();
      finish(null, { drop: false });
    };
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', up);
    win.addEventListener('pointercancel', cancel);
    win.addEventListener('keydown', key, true);
    row.addEventListener('lostpointercapture', cancel);
  }

  #dropTarget(x, y, dragged) {
    if (dragged) for (const place of this.#places) {
      const target = place.target(x, y, this.#model.get(dragged.dataset.id));
      if (target) return { ...target, place };
    }
    const pr = this.pinnedEl.getBoundingClientRect();
    const lr = this.listEl.getBoundingClientRect();
    const overPinned = !this.pinnedEl.hidden ? (y <= pr.bottom + 4) : (y < lr.top - 4);
    const container = overPinned ? this.pinnedEl : this.listEl;
    const rows = [...container.children].filter(r => r !== dragged && r.dataset.id);
    let index = rows.length, before = null;
    for (let i = 0; i < rows.length; i++) {
      const box = rows[i].getBoundingClientRect();
      const hit = overPinned
        ? (y < box.top || (y <= box.bottom && x < box.left + box.width / 2))
        : y < box.top + box.height / 2;
      if (hit) { index = i; before = rows[i]; break; }
    }
    return { pinned: overPinned, index, before, after: before ? null : rows.at(-1) ?? null, container };
  }

  #showIndicator(t) {
    for (const place of this.#places) if (place !== t?.place) place.clearTarget();
    if (t?.place) { this.indicator.hidden = true; t.place.showTarget(t); return; }
    if (!t) { this.indicator.hidden = true; return; }
    const host = this.el.getBoundingClientRect();
    const ref = t.before ?? t.after;
    const ind = this.indicator;
    ind.hidden = false;
    ind.classList.toggle('vt-vertical', t.pinned);
    if (!ref) {
      const box = t.container.getBoundingClientRect();
      Object.assign(ind.style, { left: `${box.left - host.left}px`, top: `${box.top - host.top}px`, width: t.pinned ? '' : `${box.width}px`, height: '' });
      return;
    }
    const rect = ref.getBoundingClientRect();
    if (t.pinned) {
      const x = (t.before ? rect.left - 3 : rect.right + 3) - host.left;
      Object.assign(ind.style, { left: `${x - 1}px`, top: `${rect.top - host.top}px`, height: `${rect.height}px`, width: '' });
    } else {
      const y = (t.before ? rect.top - 1 : rect.bottom + 1) - host.top;
      Object.assign(ind.style, { left: `${rect.left - host.left}px`, top: `${y - 1}px`, width: `${rect.width}px`, height: '' });
    }
  }

  #drop(id, target) {
    const { pinned, index } = target;
    const tab = this.#model.get(id);
    if (!tab) return;
    if (target.place) { target.place.take(tab, target); return; }
    if (tab.pinned !== pinned) this.#tabs.pin(id, pinned);
    const pinnedCount = this.#model.pinned().filter(t => t.id !== id).length;
    this.#tabs.move(id, pinned ? index : pinnedCount + index);
  }

  // Where a bookmark dragged to x, y would open among the tabs, or null outside the tab area.
  #tabAreaTarget(x, y) {
    const box = this.el.getBoundingClientRect();
    const sr = this.listEl.parentElement.getBoundingClientRect();
    const top = this.pinnedEl.hidden ? sr.top : this.pinnedEl.getBoundingClientRect().top;
    if (x < box.left || x > box.right || y < top - 4 || y > sr.bottom) return null;
    return this.#dropTarget(x, y, null);
  }

  #openBookmark(id, { pinned, index }) {
    const pinnedCount = this.#model.pinned().length;
    return this.bookmarks.openAt(id, { pinned, index: pinned ? index : pinnedCount + index });
  }

  #onContextMenu(e) {
    if (this.menuBtn.contains(e.target) && this.#actions.choosePicture) {
      e.preventDefault();
      this.#actions.choosePicture(this.menuBtn);
      return;
    }
    if (this.starBtn?.contains(e.target)) {
      e.preventDefault();
      if (this.starBtn.getAttribute('aria-pressed') === 'true') this.#actions.bookmarkPage();   // opens the host's editor
      return;
    }
    const row = this.#rowFrom(e.target);
    if (!row) return;
    e.preventDefault();
    this.#openMenu(row, e.clientX, e.clientY, this.el.ownerDocument.activeElement);
  }

  #openMenu(row, x, y, returnFocus) {
    this.menu ??= new Menu(this.el.parentElement);
    const tab = this.#model.get(row.dataset.id);
    if (!tab) return;
    const others = this.#model.list().filter(t => t.id !== tab.id && !t.discarded && !t.active);
    const site = iconSiteOf(tab.url);
    this.menu.open([
      { label: tab.pinned ? 'Unpin tab' : 'Pin tab', run: () => this.#tabs.pin(tab.id, !tab.pinned) },
      this.#tabs.setNotch ? { label: tab.notch > 0 ? 'Take off the notch' : 'Pin to the notch', run: () => this.#tabs.setNotch(tab.id, !(tab.notch > 0)) } : null,
      ...this.#splitItems(tab),
      ...this.#spaceItems(tab, items => this.menu.open(items, x, y, { returnFocus, label: 'Move to a space' })),
      site && this.#actions.chooseSiteIcon ? { label: 'Icon for this site\u2026', run: () => this.#actions.chooseSiteIcon(site, row) } : null,
      { label: 'Unload tab', disabled: tab.discarded, run: () => this.unload(tab.id) },
      { label: 'Unload other tabs', disabled: !others.length, run: () => this.unloadOthers(tab.id) },
      'separator',
      { label: 'Close tab', run: () => this.#tabs.close(tab.id) },
    ], x, y, { returnFocus, label: `Actions for ${tab.title || tab.url}` });
  }

  #splitItems(tab) {
    const tabs = this.#tabs;
    if (!tabs.split) return [];
    if (tab.split) {
      return [
        { label: 'Take out of the split', run: () => tabs.leaveSplit(tab.id) },
        tabs.splitOf(tab.id).ids.length > 2 ? { label: 'End the split', run: () => tabs.endSplit(tab.id) } : null,
      ];
    }
    const front = this.#model.active();
    if (!front || front.id === tab.id) return [{ label: 'Split with\u2026', run: () => this.#actions.split?.(tab.id) }];
    return [{ label: 'Open beside this page', run: () => tabs.split(front.id, tab.id) }];
  }

  // again(items): opens the menu once more in the same place, with these.
  #spaceItems(tab, again) {
    if (!this.#spaces || tab.pinned) return [];
    const others = this.#spaces.list.filter(s => s.id !== tab.space).map(s => ({ name: s.name, run: () => this.#tabs.moveToSpace(tab.id, s.id) }));
    if (others.length <= SPACES_IN_MENU) return others.map(({ name, run }) => ({ label: `Move to ${name}`, run }));
    return [{ label: 'Move to a space\u2026', run: () => again(others.map(({ name, run }) => ({ label: name, run }))) }];
  }

  // Unloads a tab. The active tab cannot be unloaded, so switch to the previous one first.
  unload(id) {
    const tab = this.#model.get(id);
    if (!tab || tab.discarded) return;
    if (tab.active) {
      const prev = this.#model.mru().find(t => t.id !== id);
      if (!prev) return;
      this.#tabs.activate(prev.id);
    }
    this.#tabs.discard(id);
  }

  unloadOthers(keepId) {
    for (const t of this.#model.list()) {
      if (t.id !== keepId && !t.active && !t.discarded && !t.audible && !t.sharing) this.#tabs.discard(t.id);
    }
  }

  rowFor(id) { return this.#rows.get(id) ?? null; }

  // True while the context menu or one of the browser's own panels hangs from the sidebar (the
  // blocker's, the bookmark star's), so the dock does not hide the sidebar under it.
  get busy() { return !!this.menu?.isOpen || !!this.#actions.panelOpenFrom?.(this.el) || !!this.#actions.choosingPicture?.() || this.el.classList.contains('vt-drag-active'); }

  dispose() {
    for (const u of this.#unsubs) u();
    this.bookmarks?.dispose();
    this.menu?.dispose();
    this.spaces?.dispose();
    this.el.remove();
  }
}

function setAttr(el, name, value) {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}
