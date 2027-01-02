// The vertical tab sidebar, laid out as in the Round 6 design: back, forward, reload and the
// window buttons along the top, the address as a pill, pinned tabs as favourite tiles, the
// rest as pills with a New tab row, and home, bookmarks, extensions, settings and the menu along the foot.
// The DOM is updated by tab id: rows are created, patched, moved or removed,
// never rebuilt as a whole.

import { h, restingBox, setAttr, setHidden } from './dom.mjs';
import { icon } from './icon.mjs';
import { showContainer, showSiteIcon } from './site-icon.mjs';
import { brief, siteLabel } from '../core/address.mjs';
import { edgePush } from '../core/edge-scroll.mjs';
import { lightsFor, usesOf } from '../core/in-use.mjs';
import { grouped, Menu } from './menu.mjs';
import { iconSiteOf } from '../core/given-icons.mjs';
import { BookmarkPanel } from './bookmark-panel.mjs';
import { inUseText, USE_ICONS } from './notch-in-use.mjs';
import { pictureEl } from './picture-picker.mjs';
import { RowGlide } from './row-glide.mjs';
import { bringIntoView, RowFollow } from './row-follow.mjs';
import { RowRoom } from './row-room.mjs';
import { softEdges } from './soft-edges.mjs';
import { SpaceSwitcher } from './space-switcher.mjs';
import { pickedMenu } from './picked-menu.mjs';
import { TabDrag } from './tab-drag.mjs';
import { tabMenu } from './tab-menu.mjs';
import { TabPicks } from './tab-picks.mjs';
import { pageButton, pageButtons, windowButtons } from './window-buttons.mjs';

export class Sidebar {
  #model; #tabs; #settings; #motion; #spaces; #shownSpace;
  #picks; #drag; #containers;
  #rows = new Map();
  #glide;                // how the rows move when tabs come and go
  #follow;               // keeps the active one in view
  #room;                 // the gap for the one that is dragged
  #unsubs = [];
  #actions;
  #web = false;          // the current page is a web page, where the shield shows
  #blocked = null;       // the content blocker's state, from setBlocked

  // bookmarks: the host's BookmarkHost, or null for no bookmark button.
  // nav: the host's NavHost, or null for no back, forward, reload and home buttons.
  // windowControls: the host's window when it has window buttons, or null.
  // spaces: the host's SpaceHost, or null for one set of tabs.
  // containers: the host's ContainerHost, or null for none.
  // isPrivate: whether the window is, which the menu button says.
  constructor({ model, settings, motion, actions = {}, bookmarks = null, nav = null, windowControls = null, spaces = null, containers = null, isPrivate = false }) {
    this.#model = model;
    this.#tabs = model.host;
    this.#settings = settings;
    this.#motion = motion;
    this.#actions = actions;
    this.#spaces = spaces;
    this.#shownSpace = spaces?.current;
    this.#containers = containers;
    this.#picks = new TabPicks(model);

    this.pinnedEl = h('div', { class: 'vt-sb-pinned', role: 'tablist', 'aria-label': 'Pinned tabs', 'aria-orientation': 'horizontal', 'aria-multiselectable': 'true' });
    this.listEl = h('div', { class: 'vt-sb-list', role: 'tablist', 'aria-label': 'Tabs', 'aria-orientation': 'vertical', 'aria-multiselectable': 'true' });
    this.scrollEl = h('div', { class: 'vt-sb-scroll' }, this.listEl);
    this.#unsubs.push(softEdges(this.pinnedEl), softEdges(this.scrollEl));
    const pill = (name, label, run, cls = 'vt-sb-pill') => h('button', { class: cls, type: 'button', title: label, 'aria-label': label, onclick: run }, icon(name));
    const shared = made => { if (made) this.#unsubs.push(made.off); return made?.el; };
    this.addressIcon = h('span', { class: 'vt-sb-address-icon', 'aria-hidden': 'true' });
    this.addressText = h('span', { class: 'vt-sb-address-text' });
    this.addressEl = actions.openAddressBar
      ? h('button', { class: 'vt-sb-address', type: 'button', onclick: () => this.#actions.openAddressBar() }, this.addressIcon, this.addressText)
      : null;
    // A star at the end of the pill bookmarks the page, as in every browser (issue #104), and
    // takes the bookmark away again. A right click on it changes the name or the folder.
    this.starBtn = this.addressEl && actions.bookmarkPage
      ? h('button', { class: 'vt-sb-address-btn vt-sb-star', type: 'button', title: 'Bookmark this page', 'aria-label': 'Bookmark this page', 'aria-pressed': 'false', onclick: () => this.#star() }, icon('star'))
      : null;
    // A shield before it: what the content blocker stopped on the page, and its panel
    // (issue #106). It shows once the host says a blocker runs (setBlocked).
    this.shieldCount = h('b', { class: 'vt-sb-shield-count' });
    this.shieldBtn = this.addressEl && actions.openBlocker
      ? h('button', { class: 'vt-sb-address-btn vt-sb-shield', type: 'button', hidden: true, onclick: () => this.#actions.openBlocker(this.shieldBtn) }, icon('shield'), this.shieldCount)
      : null;
    // How far the page is zoomed, while it is, and a press goes back (issue #216).
    this.zoomBtn = this.addressEl && actions.resetZoom
      ? h('button', { class: 'vt-sb-address-btn vt-sb-zoom', type: 'button', hidden: true, onclick: () => this.#actions.resetZoom() })
      : null;
    this.addressRow = this.addressEl
      ? h('div', { class: 'vt-sb-addressrow' }, this.addressEl, this.zoomBtn, this.shieldBtn, this.starBtn)
      : null;
    // The bookmarks open over the page (issue #117).
    this.bookmarksBtn = bookmarks ? pill('bookmark', 'Bookmarks', () => this.bookmarks.toggle({ from: this.bookmarksBtn })) : null;
    this.bookmarks = bookmarks ? new BookmarkPanel({ host: bookmarks, button: this.bookmarksBtn, settings, motion, hooks: {
      tabTarget: (x, y) => this.#tabAreaTarget(x, y),
      showIndicator: t => this.#showIndicator(t),
      open: (id, t) => this.#openBookmark(id, t),
      dragging: on => this.el.classList.toggle('vt-drag-active', on),
      homeTab: () => model.home()?.id ?? null,
      menu: this.#showMenu,
      menuOpen: () => !!this.menu?.isOpen,
    } }) : null;
    this.menuBtn = pill('profile', isPrivate ? 'Private window: menu' : actions.openProfiles ? 'Profiles and menu' : 'Menu', () => (actions.openProfiles ? actions.openProfiles(this.menuBtn) : this.openMainMenu()), 'vt-sb-pill vt-sb-profile');
    if (isPrivate) this.menuBtn.replaceChildren(icon('private')); else this.syncPicture();
    this.menuBtn.setAttribute('aria-haspopup', actions.openProfiles ? 'dialog' : 'menu');

    this.el = h('nav', { class: 'vt-sidebar vt-glass', 'aria-label': 'Vitre tabs' },
      h('div', { class: 'vt-sb-top' },
        shared(nav && pageButtons(nav, 'vt-sb-pill', this.#showMenu)),
        h('span', { class: 'vt-sb-spacer' }),
        shared(windowControls && windowButtons(windowControls))),
      this.addressRow,
      this.pinnedEl,
      this.middleEl = h('div', { class: 'vt-sb-middle' }, this.scrollEl,
        h('button', { class: 'vt-sb-newtab', type: 'button', onclick: e => (this.#containers?.asked ? this.#openNewTabMenu(e) : this.#newTab()) }, icon('plus'), h('span', { text: 'New tab' }))),
      h('div', { class: 'vt-sb-bottom' },
        nav ? pageButton('vt-sb-pill', 'home', 'Home', e => nav.home(e)) : null,
        this.bookmarksBtn,
        h('span', { class: 'vt-sb-spacer' }),
        actions.openExtensions ? pill('extensions', 'Extensions', e => this.#openExtensions(e.currentTarget), 'vt-sb-pill vt-sb-extensions') : null,
        actions.openSettings ? pill('gear', 'Vitre settings', () => actions.openSettings(), 'vt-sb-pill vt-sb-settings') : null,
        this.menuBtn));

    if (spaces) {
      this.spaces = new SpaceSwitcher({ spaces, motion, area: this.el, list: this.middleEl,
        menu: this.#showMenu });
      this.el.querySelector('.vt-sb-bottom').before(this.spaces.el);
    }

    this.el.addEventListener('click', e => this.#onClick(e));
    this.el.addEventListener('auxclick', e => this.#onAuxClick(e));
    this.el.addEventListener('keydown', e => this.#onKeyDown(e));
    this.el.addEventListener('pointerdown', e => this.#onPointerDown(e));
    this.el.addEventListener('contextmenu', e => this.#onContextMenu(e));
    // A press on the page gives up the picked tabs, as one on another tab does.
    const win = this.el.ownerDocument.defaultView;
    const elsewhere = e => { if (!this.el.parentElement?.contains(e.target)) this.#picks.clear(); };
    win?.addEventListener('mousedown', elsewhere, true);
    this.#unsubs.push(() => win?.removeEventListener('mousedown', elsewhere, true));
    this.indicator = h('div', { class: 'vt-drop-indicator', hidden: true });
    this.el.append(this.indicator);
    const tabMotion = motion.behind(() => settings.get('motion.tabs'));
    this.#glide = new RowGlide({ area: this.el, rows: '.vt-tab[data-id], .vt-sb-newtab', motion: tabMotion });
    this.#room = new RowRoom({ area: this.el, motion: tabMotion });
    this.#follow = new RowFollow({ lists: [this.pinnedEl, this.scrollEl], motion: tabMotion, row: () => this.#rows.get(this.#model.active()?.id) ?? null });
    this.#drag = new TabDrag({ area: this.el, glide: this.#glide, motion: tabMotion, hooks: {
      along: id => this.#along(id),
      target: (x, y, drag) => this.#dropTarget(x, y, drag),
      // One among its own gets a gap, all else a line.
      show: (target, { row, rows }) => this.#showIndicator(rows.length === 1 && this.#room.show(row, target) ? null : target),
      scrollNear: y => this.scrollNear(y),
      drop: (row, rows, target) => this.#drop(row.dataset.id, target, rows.map(r => r.dataset.id)),
      end: () => { this.#room.close(); this.indicator.hidden = true; for (const place of this.#places) place.clearTarget(); },
    } });

    this.#applyWidth();
    if (!isPrivate) this.#unsubs.push(
      settings.on('profile.picture', () => motion.animate(this.syncPicture(), [{ scale: '0.4' }, { scale: '1' }], { spring: 'bouncy' })),
      settings.on('notch.pet', () => this.syncPicture()));
    this.#unsubs.push(settings.on('sidebar.width', () => this.#applyWidth()));
    this.#unsubs.push(model.on('change', diff => { this.#update(diff); this.#syncAddress(); }));
    this.#renderAll();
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
    setAttr(this.addressEl, 'title', brief(tab?.url) ?? '');
    if (this.starBtn) setHidden(this.starBtn, !/^(https?|file):/.test(tab?.url ?? ''));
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
    setHidden(btn, !state);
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

  // How far the page is zoomed: { percent, zoomed }, from the host.
  setZoom({ percent, zoomed }) {
    const btn = this.zoomBtn;
    if (!btn) return;
    const says = `The page is at ${percent}%. Back to the usual size`;
    setHidden(btn, !zoomed);
    if (btn.title === says) return;
    btn.textContent = `${percent}%`;
    btn.title = says;
    btn.setAttribute('aria-label', says);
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

  // What has no button of its own, there being no toolbar: the host's windows, then places to look
  // things up, what to do with the page, and the settings.
  openMainMenu() {
    const box = this.menuBtn.getBoundingClientRect();
    const host = this.#actions.hostMenu?.();
    this.#showMenu(grouped(host?.open, [...(this.#actions.windowsMenu?.() ?? []), ...(host?.places ?? [])], host?.page, [
      { label: 'Vitre settings', run: () => this.#actions.openSettings?.() },
      this.#actions.choosePicture ? { label: 'Change picture', run: () => this.#actions.choosePicture(this.menuBtn) } : null,
      this.#actions.openBrowserSettings ? { label: 'Browser settings', run: () => this.#actions.openBrowserSettings() } : null,
    ]), box.left, box.top - 8, { returnFocus: this.menuBtn, label: 'Vitre menu', above: true });
  }

  // Their page, or first what one of them waits for (issue #279).
  #openExtensions(button) {
    const asks = this.#actions.extensionAsks?.() ?? [];
    if (!asks.length) { this.#actions.openExtensions(); return; }
    const box = button.getBoundingClientRect();
    this.#showMenu(grouped(asks, [{ label: 'Manage extensions', run: () => this.#actions.openExtensions() }]), box.left, box.top - 8, { returnFocus: button, label: 'Extensions', above: true });
  }

  // The picture on the profile button (issue #119). Of a profile among others it is the pet, where
  // nothing else was chosen (issue #285).
  syncPicture() {
    const picture = pictureEl(this.#settings.get('profile.picture'), this.#actions.files, this.#actions.profilePet?.());
    this.menuBtn.replaceChildren(picture);
    this.menuBtn.toggleAttribute('data-picture', picture.classList.contains('vt-picture'));
    return picture;
  }

  // The one menu of the sidebar, made when it is first asked for.
  #showMenu = (...args) => (this.menu ??= new Menu(this.el.parentElement)).open(...args);

  #applyWidth() {
    this.el.style.setProperty('--vt-sidebar-width', `${this.#settings.get('sidebar.width')}px`);
  }

  #newTab(options) {
    this.#actions.newTab ? this.#actions.newTab(options) : this.#tabs.open({ url: 'about:newtab', title: 'Home', ...options });
  }

  #renderAll() {
    for (const tab of this.#model.list()) this.#rows.set(tab.id, this.#createRow(tab));
    this.#placeRows();
    this.#syncAddress();
  }

  #createRow(tab) {
    const el = h('div', { class: 'vt-tab', role: 'tab', 'data-id': tab.id, tabindex: '-1' },
      h('img', { class: 'vt-tab-icon', alt: '', draggable: 'false' }),
      h('span', { class: 'vt-tab-title', dir: 'auto' }),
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
    showContainer(el, tab);
    const text = tab.title || tab.url;
    const title = el.querySelector('.vt-tab-title');
    if (title.textContent !== text) title.textContent = text;
    const uses = usesOf(tab), inUse = uses.length > 0 && inUseText(uses);
    setAttr(el, 'title', [tab.title, brief(tab.url), tab.container && `In the container ${tab.container.name}`, inUse].filter(Boolean).join('\n'));
    el.classList.toggle('vt-pinned', tab.pinned);
    el.classList.toggle('vt-active', tab.active);
    el.classList.toggle('vt-discarded', tab.discarded);
    el.classList.toggle('vt-picked', !!tab.picked);
    setAttr(el, 'aria-selected', String(tab.active || !!tab.picked));
    const close = el.querySelector('.vt-tab-close'), closes = tab.picked ? 'Close the picked tabs' : 'Close tab';
    setAttr(close, 'title', closes);
    setAttr(close, 'aria-label', closes);
    el.classList.toggle('vt-split-tab', tab.split > 0);
    const state = el.querySelector('.vt-tab-state');
    const want = inUse ? USE_ICONS[uses[0]] : tab.audible ? 'speaker' : tab.discarded ? 'sleep' : '';
    setAttr(state, 'data-use', lightsFor(uses)[0] ?? null);
    if (state.dataset.icon !== want) {
      state.dataset.icon = want;
      state.replaceChildren(...(want ? [icon(want)] : []));
    }
    const label = [text, tab.pinned && 'pinned', tab.container?.name, inUse, tab.audible && 'playing audio', tab.discarded && 'unloaded'].filter(Boolean).join(', ');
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
    setHidden(this.pinnedEl, !tabs.some(t => t.pinned));
    this.#syncTabStops();
  }

  // Roving tabindex: exactly one row is reachable with Tab. That is the focused row
  // while focus is inside the sidebar, otherwise the active tab.
  #syncTabStops() {
    const focused = this.#rowFrom(this.el.ownerDocument.activeElement ?? null);
    const stop = focused?.dataset.id ?? this.#model.active()?.id ?? this.#model.list()[0]?.id;
    for (const [id, row] of this.#rows) setAttr(row, 'tabindex', id === stop ? '0' : '-1');
  }

  #focusRow(id) {
    const row = this.#rows.get(id);
    if (!row) return;
    for (const r of this.#rows.values()) r.tabIndex = -1;
    row.tabIndex = 0;
    row.focus({ preventScroll: true });
    this.#follow.leave();
    bringIntoView(row.closest('.vt-sb-scroll, .vt-sb-pinned'), row);
  }

  #onKeyDown(e) {
    const row = this.#rowFrom(e.target);
    if (!row || e.target !== row) return;
    const ids = this.#model.list().map(t => t.id);
    const index = ids.indexOf(row.dataset.id);
    const tab = this.#model.get(row.dataset.id);
    const step = d => ids[Math.min(ids.length - 1, Math.max(0, index + d))];
    const go = d => { this.#focusRow(step(d)); if (e.shiftKey) this.#picks.extend(step(d)); };
    let handled = true;
    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
      const box = row.getBoundingClientRect();
      this.#openMenu(row, box.left + 24, box.top + box.height / 2, row);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      this.moveBy(row.dataset.id, e.key === 'ArrowUp' ? -1 : 1);
      requestAnimationFrame(() => this.#focusRow(row.dataset.id));
    } else switch (e.key) {
      case 'ArrowDown': case 'ArrowRight': go(1); break;
      case 'ArrowUp': case 'ArrowLeft': go(-1); break;
      case 'Home': this.#focusRow(ids[0]); break;
      case 'End': this.#focusRow(ids.at(-1)); break;
      case 'Enter': case ' ':
        if (e.key === ' ' && e.ctrlKey) this.#picks.toggle(row.dataset.id); else this.#tabs.activate(row.dataset.id);
        break;
      case 'Escape': handled = this.#picks.clear(); break;
      case 'Delete': case 'Backspace': {
        const gone = this.#along(row.dataset.id).map(r => r.dataset.id), left = ids.filter((id, i) => i === index || !gone.includes(id));
        const at = left.indexOf(row.dataset.id), next = left[at + 1] ?? left[at - 1];
        this.#picks.close(row.dataset.id);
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
      if (changed.length) { this.#syncTabStops(); this.#follow.look(); }
      return;
    }

    if (elsewhere) this.#glide.drop(); else this.#glide.hold();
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
    this.#follow.look({ moved: true, atOnce: elsewhere });
    if (refocus !== -1) {
      const ids = this.#model.list().map(t => t.id);
      const next = ids[Math.min(refocus, ids.length - 1)];
      if (next) this.#focusRow(next);
    }
    if (!elsewhere) for (const id of added) this.#glide.arrive(this.#rows.get(id));
  }

  #rowFrom(target) {
    const row = target.closest?.('.vt-tab');
    return row && this.el.contains(row) ? row : null;
  }

  #onClick(e) {
    const row = this.#rowFrom(e.target);
    if (!row) return;
    const { id } = row.dataset;
    if (e.target.closest('.vt-tab-close')) this.#picks.close(id);
    else if (!this.#picks.press(id, e)) this.#tabs.activate(id);
  }

  #onAuxClick(e) {
    if (e.button !== 1) return;
    if (e.target.closest('.vt-sb-newtab')) { this.#newTab(); return; }
    const row = this.#rowFrom(e.target);
    if (row) { e.preventDefault(); this.#picks.close(row.dataset.id); }
  }

  // Where else a tab can be dragged to: the bookmarks, and what dropPlaces holds, such as the page,
  // where it becomes a tile (tile-drop.mjs).
  dropPlaces = [];
  get #places() { return [this.bookmarks, ...this.dropPlaces].filter(Boolean); }

  // A tab is moved by dragging it (tab-drag.mjs). Over the pinned grid it gets pinned, over the
  // list unpinned.
  #onPointerDown(e) {
    if (e.button !== 0) return;
    const row = this.#rowFrom(e.target);
    if (row && !e.target.closest('.vt-tab-close')) this.#drag.start(e, row);
  }

  // The rows that something done to one of them is done to: all that are picked, or itself.
  #along(id) {
    const picked = this.#model.picked().map(t => t.id);
    return (picked.includes(id) ? picked : [id]).map(one => this.#rows.get(one));
  }

  // drag: the row that is held and all that go with it, or null for something from elsewhere.
  #dropTarget(x, y, drag) {
    if (drag) for (const place of this.#places) {
      const target = place.target(x, y, this.#model.get(drag.row.dataset.id));
      if (target) return { ...target, place };
    }
    const pr = this.pinnedEl.getBoundingClientRect();
    const lr = this.listEl.getBoundingClientRect();
    const overPinned = !this.pinnedEl.hidden ? (y <= pr.bottom + 4) : (y < lr.top - 4);
    const container = overPinned ? this.pinnedEl : this.listEl;
    const rows = [...container.children].filter(r => r.dataset.id && !drag?.rows.includes(r));
    let index = rows.length, before = null;
    for (let i = 0; i < rows.length; i++) {
      const box = restingBox(rows[i]);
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

  // ids: all that were dragged, in order; id is the one that was held.
  #drop(id, target, ids = [id]) {
    const { pinned, before, after } = target;
    const tab = this.#model.get(id);
    if (!tab) return;
    if (target.place) { target.place.take(tab, target, ids.map(one => this.#model.get(one)).filter(Boolean)); return; }
    let last = null;
    for (const one of ids) {
      const moving = this.#model.get(one);
      if (!moving) continue;
      if (moving.pinned !== pinned) this.#tabs.pin(one, pinned);
      this.#tabs.move(one, this.#model.indexBeside(one, last ? { after: last } : { before: before?.dataset.id, after: after?.dataset.id }));
      last = one;
    }
  }

  // For what is dragged here from elsewhere (link-drop.mjs): where it would go among the tabs, the
  // line that shows it, and a tab that was opened for it put there.
  targetAt(x, y) { return this.#tabAreaTarget(x, y); }
  showTarget(target) { this.#showIndicator(target); }
  place(id, target) { this.#drop(id, target); }

  // Scrolls the list while something is held near its top or bottom. Returns whether it did.
  scrollNear(y) {
    const scroller = this.scrollEl, before = scroller.scrollTop;
    scroller.scrollTop += edgePush(y, scroller.getBoundingClientRect());
    if (scroller.scrollTop === before) return false;
    this.#follow.leave();
    return true;
  }

  // Where a bookmark dragged to x, y would open among the tabs, or null outside the tab area.
  #tabAreaTarget(x, y) {
    const box = this.el.getBoundingClientRect();
    const middle = this.middleEl.getBoundingClientRect();
    const top = this.pinnedEl.hidden ? middle.top : this.pinnedEl.getBoundingClientRect().top;
    if (x < box.left || x > box.right || y < top - 4 || y > middle.bottom) return null;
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
    if (this.#containers && e.target.closest('.vt-sb-newtab')) {
      e.preventDefault();
      this.#openNewTabMenu(e);
      return;
    }
    if (e.defaultPrevented || e.target.closest('input')) return;
    e.preventDefault();
    const row = this.#rowFrom(e.target);
    if (row) this.#openMenu(row, e.clientX, e.clientY, this.el.ownerDocument.activeElement);
    // Beside them all: what the window has to offer (window-menu.mjs).
    else if (!e.target.closest('button')) this.#showMenu(this.#actions.windowItems?.() ?? [], e.clientX, e.clientY, { label: 'Window' });
  }

  // A new tab, or one in a container.
  #openNewTabMenu({ clientX, clientY, target }) {
    // A press with the keyboard has no place of its own.
    if (!clientX && !clientY) ({ left: clientX, bottom: clientY } = target.closest('.vt-sb-newtab').getBoundingClientRect());
    this.#showMenu(grouped([{ label: 'New tab', run: () => this.#newTab() }],
      this.#containers.list.map(({ id, name, colour }) => ({ label: `New tab in ${name}`, colour, run: () => this.#newTab({ container: id }) })),
      [{ label: 'Manage containers\u2026', run: () => this.#containers.manage() }]),
    clientX, clientY, { returnFocus: this.el.ownerDocument.activeElement, label: 'New tab' });
  }

  #openMenu(row, x, y, returnFocus) {
    const tab = this.#model.get(row.dataset.id);
    if (!tab) return;
    const open = (items, label) => this.#showMenu(items, x, y, { returnFocus, label });
    const site = iconSiteOf(tab.url);
    const parts = {
      model: this.#model, tabs: this.#tabs, spaces: this.#spaces, containers: this.#containers, more: open,
      actions: {
        splitWith: id => this.#actions.split?.(id),
        giveIcon: site && this.#actions.chooseSiteIcon ? () => this.#actions.chooseSiteIcon(site, row) : null,
        unload: (...ids) => this.unload(...ids), unloadOthers: id => this.unloadOthers(id),
      },
    };
    if (tab.picked) open(grouped(...pickedMenu(parts)), 'Actions for the picked tabs');
    else open(grouped(...tabMenu(tab, parts)), `Actions for ${tab.title || tab.url}`);
  }

  // Unloads tabs. The one in front cannot be, so the last one used that stays comes there first;
  // where there is none, it is left as it is.
  unload(...ids) {
    const tabs = ids.map(id => this.#model.get(id)).filter(t => t && !t.discarded);
    if (tabs.some(t => t.active)) {
      const stays = this.#model.mru().find(t => !ids.includes(t.id));
      if (stays) this.#tabs.activate(stays.id);
    }
    for (const { id } of tabs) this.#tabs.discard(id);
  }

  unloadOthers(keepId) {
    for (const t of this.#model.list()) {
      if (t.id !== keepId && !t.active && !t.discarded && !t.audible && !t.sharing) this.#tabs.discard(t.id);
    }
  }

  rowFor(id) { return this.#rows.get(id) ?? null; }

  // Several tabs are picked only as long as the list shows: Ctrl+W would close them all, unseen.
  putAway() { this.#picks.clear(); }

  // True while tabs are picked, and while the context menu or one of the browser's own panels hangs
  // from the sidebar (the blocker's, the bookmark star's), so the dock does not hide it.
  get busy() { return this.#picks.any || !!this.menu?.isOpen || !!this.#actions.panelOpenFrom?.(this.el) || !!this.#actions.choosingPicture?.() || this.el.classList.contains('vt-drag-active'); }

  dispose() {
    for (const u of this.#unsubs) u();
    for (const place of this.dropPlaces) place.clearTarget();
    this.#follow.dispose();
    this.bookmarks?.dispose();
    this.menu?.dispose();
    this.spaces?.dispose();
    this.el.remove();
  }
}
