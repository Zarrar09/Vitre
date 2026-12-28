// The Vitre settings panel. It opens on a tile for each page (settings-tiles.mjs); a page has the
// list of them down the left and its few groups of rows on the right. Rows are generated from
// the settings schema; which settings appear, and on which page, comes from PAGES in
// schema.mjs. Built on first open.

import { behindDialog, h } from './dom.mjs';
import { icon } from './icon.mjs';
import { WIDGET_ICONS } from './notch-tools.mjs';
import { pictureEl } from './picture-picker.mjs';
import { comboFromEvent, formatCombo } from '../core/hotkeys.mjs';
import { browserShortcutFor } from '../core/browser-shortcuts.mjs';
import { systemKeeps } from '../core/system-shortcuts.mjs';
import { exportTheme, importTheme } from '../core/themes.mjs';
import { CREDITS } from '../core/credits.mjs';
import { backgroundTiles } from './background-tiles.mjs';
import { cursorTiles } from './cursor-tiles.mjs';
import { notchPicture } from './notch-picture.mjs';
import { petRow } from './pet-tiles.mjs';
import { presetTiles } from './preset-tiles.mjs';
import { settingControl } from './setting-controls.mjs';
import { settingsTiles } from './settings-tiles.mjs';
import { Sheet } from './sheet.mjs';
import { softEdges } from './soft-edges.mjs';
import { keepTabIn } from './tab-loop.mjs';
import { topBarChips } from './top-bar-chips.mjs';

// A row with buttons that do something, where others have a setting.
const doing = (text, onclick, extra = '') => h('button', { class: `vt-st-btn${extra}`, type: 'button', text, onclick });
const doingRow = (label, help, ...buttons) => h('div', { class: 'vt-st-row', 'data-search': `${label} ${help}`.toLowerCase() },
  h('div', { class: 'vt-st-text' }, h('div', { class: 'vt-st-label', text: label }), h('div', { class: 'vt-st-help', text: help })),
  h('div', { class: 'vt-st-control' }, ...buttons));

// Pages that change faster than this follow a key that is held down.
const HELD_MS = 180;

export class SettingsPage {
  #settings; #look; #pages; #hotkeys; #motion; #root; #files; #choosePicture; #panels; #openUrl; #start; #cursors; #browserKeys; #newest; #petGrowth; #build;
  #el = null;
  #controls = new Map();
  #unsubs = [];
  #sheet = null;
  #page = null;        // the id of the page that is shown, none on the tiles
  #mark = null;        // behind that page in the list
  #slides = [];
  #slidAt = 0;
  #tiles = null;
  #tilesDue = false;
  #presets = null;     // both draw their tiles as they are set now
  #backgrounds = null;

  // pages: PAGES from schema.mjs. files: optional host file dialogs ({ save(name, text),
  // open() }); without them the page falls back to a download link and a file input.
  // openUrl(url) opens a link in a new tab; without one, About shows no links.
  // start: the rows for a new browser, from startRows() (start-rows.mjs).
  // newest: the row about a newer Vitre (update-row.mjs). petGrowth: what the pets have learned.
  // cursors: whether the host can change the cursor; without that it is not offered.
  // browserKeys(): opens the host's page for its own shortcuts; without one, no row leads there.
  // panels: what a row can open for more of what it sets, by the name its setting has for it, as
  // { label, icon, toggle(button) }.
  // look: Look, to know when it is another one.
  // build: { logo, version } of this Vitre, as far as the host knows them.
  constructor({ settings, look = null, pages, hotkeys, motion, root, files = null, choosePicture = null, panels = {}, openUrl = null, start = null, cursors = false, browserKeys = null, newest = null, petGrowth, build = {} }) {
    this.#settings = settings;
    this.#look = look;
    this.#pages = pages;
    this.#hotkeys = hotkeys;
    this.#motion = motion;
    this.#root = root;
    this.#files = files;
    this.#choosePicture = choosePicture;
    this.#panels = panels;
    this.#openUrl = openUrl;
    this.#start = start;
    this.#newest = newest;
    this.#petGrowth = petGrowth;
    this.#cursors = cursors;
    this.#browserKeys = browserKeys;
    this.#build = build;
  }

  get element() { return this.#el; }
  get page() { return this.#page; }
  get #backdrop() { return this.#root.getAttribute('data-vt-bg'); }

  #make() {
    this.search = h('input', { class: 'vt-st-search', type: 'search', placeholder: 'Search', 'aria-label': 'Search settings', oninput: () => this.#filter() });
    this.body = h('div', { class: 'vt-st-body' });
    softEdges(this.body);
    this.title = h('h2', { class: 'vt-st-title', id: 'vt-st-title' });
    this.importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: e => this.#importFile(e) });
    this.status = h('div', { class: 'vt-st-status', role: 'status', 'aria-live': 'polite' });
    this.navItems = this.#pages.map(p => h('button', {
      class: 'vt-st-navitem', type: 'button', 'data-page': p.id, title: p.label, onclick: () => this.show(p.id),
    }, icon(p.icon), h('span', { text: p.label })));
    this.#mark = h('span', { class: 'vt-st-navmark' });
    this.back = h('button', { class: 'vt-st-brand', type: 'button', onclick: () => this.home() }, icon('back'), h('span', { text: 'Settings' }));
    this.header = h('header', { class: 'vt-st-header' }, this.title);
    this.#tiles = settingsTiles({
      pages: this.#pages,
      open: (id, tile) => this.#growFrom(tile, () => this.show(id)),
      state: () => ({ get: key => this.#settings.get(key), backdrop: this.#backdrop, platform: this.#hotkeys?.platform, ...this.#build }),
    });
    softEdges(this.#tiles.el);
    const nav = h('nav', { class: 'vt-st-nav', 'aria-label': 'Settings pages' },
      this.back,
      h('label', { class: 'vt-st-searchwrap' }, icon('search'), this.search),
      ...this.navItems);
    const panel = h('div', { class: 'vt-st-panel vt-glass', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'vt-st-title' },
      nav,
      this.main = h('div', { class: 'vt-st-main' }, this.header, this.#tiles.el, this.body),
      h('button', { class: 'vt-icon-button vt-st-close', 'aria-label': 'Close settings', title: 'Close', onclick: () => this.close() }, icon('close')),
      this.importInput);
    this.#el = h('div', { class: 'vt-settings', hidden: true },
      h('div', { class: 'vt-st-backdrop', onclick: () => this.close() }), panel);
    this.panel = panel;
    this.#sheet = new Sheet({ el: this.#el, panel, motion: this.#motion, from: 'translateY(2%) scale(0.97)' });
    keepTabIn(panel);
    this.#el.addEventListener('keydown', e => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target.classList?.contains('vt-st-navitem')) this.#stepNav(e);
    });

    const schema = this.#settings.schema;
    for (const page of this.#pages) {
      const section = h('section', { class: 'vt-st-page', 'data-page': page.id, 'aria-label': page.label },
        h('h3', { class: 'vt-st-pagehead', text: page.label }));
      for (const group of page.groups) {
        if ((group.cursors && !this.#cursors) || (group.start && !this.#start?.els.length) || (group.browserKeys && !this.#browserKeys)) continue;
        let rows;
        if (group.presets) rows = [this.#presetsRow()];
        else if (group.background) rows = [this.#backgroundRow()];
        else if (group.cursors) rows = [this.#cursorRow(), this.#row('appearance.cursorSize', schema['appearance.cursorSize'])];
        else if (group.pets) rows = [this.#ownRow((settings, motion) => petRow({ settings, motion, growth: this.#petGrowth }))];
        else if (group.start) rows = this.#start.els;
        else if (group.files) rows = this.#fileRows();
        else if (group.browserKeys) rows = [this.#browserKeysRow()];
        else if (group.credits) rows = this.#creditRows();
        else if (group.chips) rows = [this.#chipsRow(group, schema)];
        else rows = group.keys.filter(k => schema[k] && !schema[k].hidden).map(k => this.#row(k, schema[k]));
        if (group.newest && this.#newest) rows.unshift(this.#newest);
        if (group.notchPicture) rows.unshift(this.#ownRow(notchPicture));
        if (group.topBar) rows.push(this.#ownRow(topBarChips));
        if (group.title) section.append(h('h4', { class: 'vt-st-grouphead', text: group.title }));
        section.append(h('div', { class: group.presets || group.background ? 'vt-st-group vt-st-group-bare' : 'vt-st-group' }, ...rows));
      }
      this.body.append(section);
    }
    this.#unsubs.push(this.#settings.on('*', ({ key }) => { this.#sync(key); this.#redrawTiles(); }));
    // The background in use, which the pictures of the window have too, may come a moment later.
    if (this.#look) this.#unsubs.push(this.#look.on('change', () => { this.#presets?.(); this.#redrawTiles(); }));
    this.#root.append(this.#el);
  }

  // Shows one page, as if picked in the list on the left.
  show(id) {
    const before = this.isOpen ? this.#place() : null;
    this.#turnTo((this.#pages.find(page => page.id === id) ?? this.#pages[0]).id);
    if (before?.page) this.#slideFrom(before);
  }

  #place() { return { page: this.#page, y: this.#mark.getBoundingClientRect().y }; }

  // The mark in the list slides to the page that is shown now, and the page comes in from the side
  // it lies on in the list. Not when an arrow key is held down: then the pages just follow it.
  #slideFrom({ page, y }) {
    const now = this.#place();
    if (now.page === page) return;
    this.#motion.play(this.#mark, [{ translate: `0 ${y - now.y}px` }, { translate: '0 0' }], { spring: 'snappy' });
    const held = performance.now() - this.#slidAt < HELD_MS, side = Math.sign(now.y - y) * 16;
    this.#slidAt = performance.now();
    for (const slide of this.#slides) slide?.cancel();
    this.#slides = held ? [] : [this.title, this.body].map(el => this.#motion.play(el, [{ opacity: 0, translate: `0 ${side}px` }, { opacity: 1, translate: '0 0' }], { spring: 'snappy' }));
  }

  // Shows the tiles, with the focus on the one of the page it comes from.
  home() {
    const from = this.#page;
    this.#turnTo(null);
    if (!from || !this.isOpen) return;
    this.#tiles.tileOf(from).focus();
    this.#motion.play(this.main, [{ opacity: 0, transform: 'scale(1.04)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
  }

  #turnTo(id) {
    if (!this.#el) this.#make();
    this.#page = id;
    this.panel.toggleAttribute('data-home', !id);
    this.back.disabled = !id;
    this.search.value = '';
    for (const item of this.navItems) {
      if (item.dataset.page !== id) { item.removeAttribute('aria-current'); continue; }
      item.setAttribute('aria-current', 'page');
      item.prepend(this.#mark);
    }
    if (!id) this.#tiles.update();
    this.#filter();
    this.body.scrollTop = 0;
  }

  // The page a tile opens grows out of it.
  #growFrom(tile, show) {
    const from = tile.getBoundingClientRect();
    show();
    this.navItems.find(item => item.dataset.page === this.#page).focus();
    const at = this.main.getBoundingClientRect();
    this.main.style.transformOrigin = `${from.x + from.width / 2 - at.x}px ${from.y + from.height / 2 - at.y}px`;
    this.#motion.play(this.main, [{ opacity: 0, transform: 'scale(0.9)' }, { opacity: 1, transform: 'none' }], { spring: 'snappy' });
  }

  // Draws the tiles again after a setting changed, once the theme has it on the root.
  #redrawTiles() {
    if (this.#page || !this.isOpen || this.#tilesDue) return;
    this.#tilesDue = true;
    queueMicrotask(() => { this.#tilesDue = false; this.#tiles.update(); });
  }

  #stepNav(e) {
    e.preventDefault();
    const index = this.navItems.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1);
    const next = this.navItems[(index + this.navItems.length) % this.navItems.length];
    next.focus();
    this.show(next.dataset.page);
  }

  // Settings and theme files, and starting over.
  #fileRows() {
    return [
      doingRow('Settings file', 'Every setting, to keep or to move to another computer.',
        doing('Export', () => this.#export()), doing('Import', () => this.#import(null))),
      doingRow('Theme file', 'Just the look, to share.',
        doing('Export', () => this.#download(exportTheme(this.#settings), 'vitre-theme.json', 'Theme exported')), doing('Import', () => this.#import('theme'))),
      doingRow('Reset all settings', 'Back to how Vitre came.', doing('Reset', () => this.#resetAll(), ' vt-st-danger')),
      this.status,
    ];
  }

  #browserKeysRow() {
    return doingRow('Every other shortcut', 'New tab, print, zoom, back and the rest of the browser.',
      doing('Change', () => { this.close(); this.#browserKeys(); }));
  }

  // What Vitre is built with, each with its licence and source.
  #creditRows() {
    return CREDITS.map(c => h('div', { class: 'vt-st-row', 'data-search': `${c.name} ${c.about} licence license source`.toLowerCase() },
      h('div', { class: 'vt-st-text' }, h('div', { class: 'vt-st-label', text: c.name }), h('div', { class: 'vt-st-help', text: c.about })),
      this.#openUrl ? h('div', { class: 'vt-st-control' }, ...c.links.map(l =>
        h('button', { class: 'vt-st-btn', type: 'button', text: l.label, title: l.url, onclick: () => { this.#openUrl(l.url); this.close(); } }))) : null));
  }

  #row(key, def) {
    const id = `vt-st-${key.replace(/\W/g, '-')}`;
    const control = this.#control(key, def, id);
    const reset = h('button', { class: 'vt-st-reset', title: 'Reset to default', 'aria-label': `Reset ${def.label}`, onclick: () => this.#settings.reset(key) }, icon('undo'));
    const row = h('div', { class: 'vt-st-row', 'data-key': key, 'data-search': `${def.label} ${def.help ?? ''} ${key}`.toLowerCase() },
      h('div', { class: 'vt-st-text' },
        h('label', { class: 'vt-st-label', for: id, text: def.label }),
        def.help ? h('div', { class: 'vt-st-help', text: def.help }) : null),
      h('div', { class: 'vt-st-control' }, control.el, this.#panelButton(def), reset));
    this.#controls.set(key, { ...control, row, reset });
    this.#sync(key);
    return row;
  }

  // The way to a panel with more of what a row sets, at the row's end.
  #panelButton({ panel }) {
    if (!this.#panels[panel]) return null;
    const { label, icon: glyph, toggle } = this.#panels[panel];
    const button = h('button', { class: 'vt-icon-button vt-st-more', type: 'button', title: label, 'aria-label': label, 'aria-haspopup': 'dialog', 'data-panel': panel, onclick: () => toggle(button) }, icon(glyph));
    return button;
  }

  // Switches that belong together, as one row of chips to press on or off.
  #chipsRow({ title, keys }, schema) {
    const chips = keys.map(key => {
      const def = schema[key];
      const input = h('input', { type: 'checkbox', onchange: e => this.#settings.set(key, e.target.checked) });
      this.#controls.set(key, { el: input, update: on => { input.checked = on; } });
      const chip = h('label', { class: 'vt-st-chip', title: def.help ?? null }, input, h('span', {}, icon(WIDGET_ICONS[key.slice(6)] ?? 'apps'), def.label));
      this.#sync(key);
      return chip;
    });
    const words = keys.map(k => `${schema[k].label} ${schema[k].help ?? ''}`).join(' ');
    return h('div', { class: 'vt-st-row vt-st-chips', role: 'group', 'aria-label': title, 'data-search': `${title} ${words} notch`.toLowerCase() }, ...chips);
  }

  #control(key, def, id) {
    const settings = this.#settings;
    if (def.control === 'picture') {
      const el = h('button', { id, class: 'vt-st-picture', type: 'button', title: 'Choose your picture', onclick: () => this.#choosePicture?.(el) });
      return { el, update: v => el.replaceChildren(pictureEl(v, this.#files)) };
    }
    return def.type === 'hotkey' ? this.#hotkeyControl(key, def, id) : settingControl(settings, key, id);
  }

  // Click, then press the new shortcut. Escape cancels, Backspace clears.
  #hotkeyControl(key, def, id) {
    const platform = this.#hotkeys?.platform ?? 'linux';
    const warn = h('span', { class: 'vt-st-warn', role: 'alert' });
    const btn = h('button', { id, class: 'vt-st-hotkey', type: 'button' });
    const stop = () => {
      btn.classList.remove('vt-st-recording');
      btn.removeEventListener('keydown', onKey, true);
      btn.removeEventListener('blur', stop);
      this.#hotkeys?.resume();
      this.#sync(key);
    };
    const onKey = e => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return stop();
      if (e.key === 'Backspace' || e.key === 'Delete') { this.#settings.set(key, ''); return stop(); }
      const combo = comboFromEvent(e, platform);
      if (!combo) return;
      if (!/^(Mod|Ctrl|Alt|Meta)\+/.test(combo) && !/^F\d/.test(combo.split('+').pop())) {
        warn.textContent = 'Use Ctrl, Alt or Cmd with a key';
        return;
      }
      if (systemKeeps(combo, platform)) { warn.textContent = 'Your system keeps that one'; return; }
      try { this.#settings.set(key, combo); } catch { warn.textContent = 'That key cannot be used'; return; }
      stop();
    };
    btn.addEventListener('click', () => {
      if (btn.classList.contains('vt-st-recording')) return;
      btn.classList.add('vt-st-recording');
      btn.textContent = 'Press keys\u2026';
      warn.textContent = '';
      this.#hotkeys?.suspend();
      btn.addEventListener('keydown', onKey, true);
      btn.addEventListener('blur', stop);
    });
    const action = key.split('.')[1];
    const el = h('div', { class: 'vt-st-hotkeywrap' }, btn, warn);
    return {
      el,
      update: v => {
        if (btn.classList.contains('vt-st-recording')) return;
        btn.textContent = v ? formatCombo(v, platform) : 'Not set';
        const clash = v && this.#hotkeys?.conflictFor(v, action);
        // Taking over a Firefox shortcut is allowed; say which one, once the user chose it.
        const firefox = v && !this.#settings.isDefault(key) ? browserShortcutFor(v, platform) : null;
        warn.textContent = systemKeeps(v, platform) ? 'Your system keeps this one' : clash
          ? `Also used by ${this.#settings.schema[`hotkeys.${clash}`]?.label ?? clash}`
          : firefox ? `Replaces Firefox: ${firefox}` : '';
        warn.classList.toggle('vt-st-note', !clash && !!firefox);
      },
    };
  }

  #presetsRow() {
    const { els, update } = presetTiles(this.#settings, () => this.#backdrop);
    this.#presets = update;
    update();
    return h('div', { class: 'vt-st-presets', role: 'group', 'aria-label': 'Theme presets', 'data-search': 'theme preset clear frost midnight solid' }, ...els);
  }

  #backgroundRow() {
    const { els, note, update } = backgroundTiles({ settings: this.#settings, files: this.#files });
    this.#backgrounds = update;
    update();
    return h('div', { class: 'vt-st-bgrow', 'data-search': 'background wallpaper photo picture image colour color vitre aurora dusk tide mist mountains' },
      h('div', { class: 'vt-st-bgs', role: 'group', 'aria-label': 'Background' }, ...els), note);
  }

  // How the cursor looks (issue #168), and no size to choose for the system's own.
  #cursorRow() {
    const { els, update } = cursorTiles(this.#settings);
    const show = () => {
      update();
      const size = this.#controls.get('appearance.cursorSize')?.row;
      if (size) size.toggleAttribute('data-off', this.#settings.get('appearance.cursor') === 'system');
    };
    this.#controls.set('appearance.cursor', { update: show });
    queueMicrotask(show);
    return h('div', { class: 'vt-st-bgrow vt-st-cursorrow', 'data-search': 'cursor pointer mouse arrow hand black white glass dot pixel' },
      h('div', { class: 'vt-st-bgs vt-st-cursors', role: 'group', 'aria-label': 'Cursor' }, ...els));
  }

  // A row of a module of its own, which says what settings it shows. off(): ends what else it listens to.
  #ownRow(make) {
    const { el, update, keys, off = null } = make(this.#settings, this.#motion, this.#root);
    if (off) this.#unsubs.push(off);
    for (const key of keys) this.#unsubs.push(this.#settings.on(key, update));
    return el;
  }

  async #download(data, filename, message) {
    const text = JSON.stringify(data, null, 2);
    if (this.#files) {
      try {
        if (await this.#files.save(filename, text)) this.status.textContent = message;
      } catch {
        this.status.textContent = 'Could not save the file';
      }
      return;
    }
    const doc = this.#root.ownerDocument;
    const link = doc.createElementNS('http://www.w3.org/1999/xhtml', 'a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    this.status.textContent = message;
  }

  #sync(key) {
    if (key.startsWith('appearance.')) this.#presets?.();
    if (key.startsWith('appearance.background')) this.#backgrounds?.();
    if (key === 'appearance.accent') this.#controls.get('appearance.cursor')?.update();
    const control = this.#controls.get(key);
    if (!control) return;
    control.update(this.#settings.get(key));
    if (control.reset) control.reset.hidden = this.#settings.isDefault(key);
    if (key.startsWith('hotkeys.')) for (const [k, o] of this.#controls) if (k !== key && k.startsWith('hotkeys.')) o.update(this.#settings.get(k));
  }

  // Shows what the search field asks for, from every page, or else the page or the tiles.
  #filter() {
    const query = this.search.value.trim().toLowerCase();
    this.body.toggleAttribute('data-searching', !!query);
    this.#tiles.el.hidden = !!this.#page || !!query;
    this.header.hidden = this.body.hidden = !this.#tiles.el.hidden;
    if (!query) {
      for (const row of this.body.querySelectorAll('[data-search]')) row.hidden = false;
      for (const el of this.body.querySelectorAll('.vt-st-group, .vt-st-grouphead')) el.hidden = false;
      for (const section of this.body.children) section.hidden = section.dataset.page !== this.#page;
      this.title.textContent = this.#pages.find(p => p.id === this.#page)?.label ?? 'Settings';
      return;
    }
    let total = 0;
    for (const section of this.body.children) {
      let any = false;
      for (const group of section.querySelectorAll('.vt-st-group')) {
        let shown = 0;
        for (const row of group.querySelectorAll(':scope > [data-search]')) {
          row.hidden = !row.dataset.search.includes(query);
          if (!row.hidden) shown++;
        }
        group.hidden = !shown;
        const head = group.previousElementSibling;
        if (head?.classList.contains('vt-st-grouphead')) head.hidden = !shown;
        any ||= shown > 0;
        total += shown;
      }
      section.hidden = !any;
    }
    this.title.textContent = total ? 'Search results' : 'No settings match';
  }

  #export() {
    this.#download(this.#settings.export(), 'vitre-settings.json', 'Settings exported');
  }

  // mode 'theme' imports only appearance values; null imports every setting.
  async #import(mode) {
    if (!this.#files) {
      this.importMode = mode;
      this.importInput.click();
      return;
    }
    let text;
    try { text = await this.#files.open(); } catch { this.status.textContent = 'Could not open the file'; return; }
    if (text != null) this.importText(text, mode);
  }

  async #importFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const mode = this.importMode;
    this.importMode = null;
    this.importText(await file.text(), mode);
  }

  // Applies a settings or theme file and reports what happened in the status line.
  importText(text, mode = null) {
    let applied = [], rejected = [];
    try {
      const data = JSON.parse(text);
      ({ applied, rejected } = mode === 'theme' ? importTheme(this.#settings, data) : this.#settings.import(data));
    } catch { /* nothing in it to use */ }
    this.status.textContent = applied.length
      ? `Imported ${applied.length} setting${applied.length === 1 ? '' : 's'}${rejected.length ? `, skipped ${rejected.length}` : ''}`
      : `That file is not a Vitre ${mode === 'theme' ? 'theme' : 'settings file'}`;
  }

  #resetAll() {
    this.#settings.resetAll();
    this.status.textContent = 'All settings reset';
  }

  // page: the id of a page to show, such as 'shortcuts'; the tiles without one.
  open(page = null) {
    if (page) this.show(page);
    if (this.isOpen) return;
    if (!page) this.home();
    // Escape closes settings wherever the focus went, such as to the page after a click
    // that re-rendered the control that had it.
    this.#root.ownerDocument.addEventListener('keydown', this.#onEscape, true);
    this.status.textContent = '';
    this.#start?.refresh();
    this.#sheet.open(this.search);
  }

  #onEscape = e => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.target.closest?.('.vt-st-recording') || behindDialog(this.#root)) return;
    e.preventDefault();
    e.stopPropagation();
    this.close();
  };

  get isOpen() { return !!this.#sheet?.isOpen; }

  // Resolves once it is off the screen.
  async close() {
    if (!this.isOpen) return;
    this.#root.ownerDocument.removeEventListener('keydown', this.#onEscape, true);
    await this.#sheet.close();
  }

  toggle() { return this.isOpen ? this.close() : this.open(); }

  dispose() {
    for (const u of this.#unsubs) u();
    this.#root.ownerDocument.removeEventListener('keydown', this.#onEscape, true);
    this.#el?.remove();
  }
}
