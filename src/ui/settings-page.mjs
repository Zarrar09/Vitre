// The Vitre settings panel. Every control is generated from the settings schema,
// so a new schema entry appears here with no extra code. Built on first open.

import { h, icon } from './dom.mjs';
import { comboFromEvent, formatCombo } from '../core/hotkeys.mjs';
import { browserShortcutFor } from '../core/browser-shortcuts.mjs';
import { PRESETS, applyPreset, currentPreset, exportTheme, importTheme } from '../core/themes.mjs';

const SWATCHES = ['', '#0a84ff', '#5e5ce6', '#bf5af2', '#ff375f', '#ff9f0a', '#ffd60a', '#30d158', '#64d2ff', '#8e8e93'];

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]):not([type="hidden"]), [tabindex]:not([tabindex="-1"])';

export class SettingsPage {
  #settings; #sections; #hotkeys; #motion; #root; #files;
  #el = null;
  #controls = new Map();
  #unsubs = [];
  #restoreFocus = null;

  // files: optional host file dialogs ({ save(name, text), open() }). Without them the
  // page falls back to a download link and a file input, which work in a normal page.
  constructor({ settings, sections, hotkeys, motion, root, files = null }) {
    this.#settings = settings;
    this.#sections = sections;
    this.#hotkeys = hotkeys;
    this.#motion = motion;
    this.#root = root;
    this.#files = files;
    this.isOpen = false;
  }

  get element() { return this.#el; }

  #build() {
    this.search = h('input', { class: 'vt-st-search', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings', oninput: () => this.#filter() });
    this.body = h('div', { class: 'vt-st-body' });
    this.importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: e => this.#importFile(e) });
    this.status = h('div', { class: 'vt-st-status', role: 'status', 'aria-live': 'polite' });
    const panel = h('div', { class: 'vt-st-panel vt-glass', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'vt-st-title' },
      h('header', { class: 'vt-st-header' },
        h('h2', { id: 'vt-st-title', text: 'Settings' }),
        this.search,
        h('button', { class: 'vt-icon-button', 'aria-label': 'Close settings', title: 'Close', onclick: () => this.close() }, icon('close'))),
      this.body,
      h('footer', { class: 'vt-st-footer' },
        h('button', { class: 'vt-st-btn', text: 'Export', onclick: () => this.#export() }),
        h('button', { class: 'vt-st-btn', text: 'Import', onclick: () => this.#import(null) }),
        this.status,
        h('button', { class: 'vt-st-btn vt-st-danger', text: 'Reset all', onclick: () => this.#resetAll() }),
        this.importInput));
    this.#el = h('div', { class: 'vt-settings', hidden: true },
      h('div', { class: 'vt-st-backdrop', onclick: () => this.close() }), panel);
    this.panel = panel;
    this.#el.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !e.target.closest('.vt-st-recording')) { e.stopPropagation(); this.close(); }
      else if (e.key === 'Tab') this.#trapFocus(e);
    });

    const schema = this.#settings.schema;
    for (const [id, title] of this.#sections) {
      const keys = Object.keys(schema).filter(k => k.startsWith(`${id}.`) && !schema[k].hidden);
      if (!keys.length) continue;
      // Each section is one rounded group of rows, as in the Round 6 settings board.
      const section = h('section', { class: 'vt-st-section', 'data-section': id },
        h('h3', { text: title }),
        id === 'appearance' ? h('div', { class: 'vt-st-group' }, this.#presetsRow()) : null,
        h('div', { class: 'vt-st-group' }, ...keys.map(k => this.#row(k, schema[k]))));
      this.body.append(section);
    }
    this.#unsubs.push(this.#settings.on('*', ({ key }) => this.#sync(key)));
    this.#root.append(this.#el);
  }

  #row(key, def) {
    const id = `vt-st-${key.replace(/\W/g, '-')}`;
    const control = this.#control(key, def, id);
    const reset = h('button', { class: 'vt-st-reset', title: 'Reset to default', 'aria-label': `Reset ${def.label}`, onclick: () => this.#settings.reset(key) }, icon('undo'));
    const row = h('div', { class: 'vt-st-row', 'data-key': key, 'data-search': `${def.label} ${def.help ?? ''} ${key}`.toLowerCase() },
      h('div', { class: 'vt-st-text' },
        h('label', { class: 'vt-st-label', for: id, text: def.label }),
        def.help ? h('div', { class: 'vt-st-help', text: def.help }) : null),
      h('div', { class: 'vt-st-control' }, control.el, reset));
    this.#controls.set(key, { ...control, row, reset });
    this.#sync(key);
    return row;
  }

  #control(key, def, id) {
    const s = this.#settings;
    switch (def.type) {
      case 'boolean': {
        const el = h('input', { id, type: 'checkbox', role: 'switch', class: 'vt-st-switch', onchange: e => s.set(key, e.target.checked) });
        return { el, update: v => { el.checked = v; } };
      }
      case 'number': {
        const out = h('output', { class: 'vt-st-value', for: id });
        const input = h('input', { id, type: 'range', min: def.min, max: def.max, step: def.step ?? 1, oninput: e => s.set(key, Number(e.target.value)) });
        const el = h('div', { class: 'vt-st-range' }, input, out);
        return { el, update: v => { input.value = v; out.textContent = `${v}${def.unit ? ` ${def.unit}` : ''}`; } };
      }
      case 'enum': {
        const name = `${id}-group`;
        const buttons = def.values.map(v => h('label', { class: 'vt-st-seg' },
          h('input', { type: 'radio', name, value: v, id: v === def.values[0] ? id : null, onchange: () => s.set(key, v) }),
          h('span', { text: v[0].toUpperCase() + v.slice(1) })));
        const el = h('div', { class: 'vt-st-segmented', role: 'radiogroup', 'aria-label': def.label }, ...buttons);
        return { el, update: v => { for (const b of el.querySelectorAll('input')) b.checked = b.value === v; } };
      }
      case 'color': {
        const input = h('input', { id, type: 'color', class: 'vt-st-color', oninput: e => s.set(key, e.target.value) });
        const choices = def.none ? SWATCHES : SWATCHES.filter(Boolean);
        const swatches = choices.map(c => h('button', {
          class: c ? 'vt-st-swatch' : 'vt-st-swatch vt-st-swatch-none', style: c ? { background: c } : null,
          title: c || 'None', 'aria-label': c ? `Use ${c}` : 'No colour', 'data-value': c, onclick: () => s.set(key, c),
        }));
        const el = h('div', { class: 'vt-st-colors' }, ...swatches, input);
        return { el, update: v => { if (v) input.value = v; for (const b of swatches) b.classList.toggle('vt-on', b.dataset.value === v); } };
      }
      case 'hotkey':
        return this.#hotkeyControl(key, def, id);
      default: {
        const el = h('input', { id, type: 'text', onchange: e => s.set(key, e.target.value) });
        return { el, update: v => { el.value = v; } };
      }
    }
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
        warn.textContent = clash
          ? `Also used by ${this.#settings.schema[`hotkeys.${clash}`]?.label ?? clash}`
          : firefox ? `Replaces Firefox: ${firefox}` : '';
        warn.classList.toggle('vt-st-note', !clash && !!firefox);
      },
    };
  }

  // Theme presets with a live preview swatch, plus sharing a theme as a file.
  #presetsRow() {
    const cards = Object.entries(PRESETS).map(([name, p]) => {
      const v = p.values;
      const dark = v['appearance.theme'] === 'dark';
      const accent = v['appearance.accent'] || (dark ? '#f5f5f7' : '#1d1d1f');
      const preview = h('span', { class: 'vt-st-preview', style: {
        background: dark ? 'linear-gradient(135deg,#48484a,#1c1c1e)' : 'linear-gradient(135deg,#f2f2f7,#aeaeb2)',
      } }, h('span', { class: 'vt-st-preview-glass', style: {
        background: dark ? `rgb(28 28 30 / ${v['appearance.opacity']})` : `rgb(255 255 255 / ${v['appearance.opacity']})`,
        backdropFilter: `blur(${v['appearance.blur'] / 3}px)`,
        borderRadius: `${v['appearance.radius'] / 2}px`,
        boxShadow: `inset 0 0 0 1px rgb(255 255 255 / 0.4), 0 0 0 0 ${accent}`,
        borderLeft: `3px solid ${accent}`,
      } }));
      return h('button', { class: 'vt-st-preset', type: 'button', 'data-preset': name, 'aria-pressed': 'false', onclick: () => applyPreset(this.#settings, name) },
        preview, h('span', { text: p.label }));
    });
    this.presetCards = cards;
    const row = h('div', { class: 'vt-st-row vt-st-presets', 'data-search': 'theme preset clear frost midnight solid share' },
      h('div', { class: 'vt-st-presetlist', role: 'group', 'aria-label': 'Theme presets' }, ...cards),
      h('div', { class: 'vt-st-theme-share' },
        h('button', { class: 'vt-st-btn', type: 'button', text: 'Share theme', onclick: () => this.#download(exportTheme(this.#settings), 'vitre-theme.json', 'Theme exported') }),
        h('button', { class: 'vt-st-btn', type: 'button', text: 'Load theme', onclick: () => this.#import('theme') })));
    queueMicrotask(() => this.#syncPresets());
    return row;
  }

  #syncPresets() {
    const cur = currentPreset(this.#settings);
    for (const c of this.presetCards ?? []) c.setAttribute('aria-pressed', String(c.dataset.preset === cur));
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
    const a = doc.createElementNS('http://www.w3.org/1999/xhtml', 'a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    this.status.textContent = message;
  }

  #sync(key) {
    if (key.startsWith('appearance.')) this.#syncPresets();
    const c = this.#controls.get(key);
    if (!c) return;
    c.update(this.#settings.get(key));
    c.reset.hidden = this.#settings.isDefault(key);
    if (key.startsWith('hotkeys.')) for (const [k, o] of this.#controls) if (k !== key && k.startsWith('hotkeys.')) o.update(this.#settings.get(k));
  }

  #filter() {
    const q = this.search.value.trim().toLowerCase();
    for (const section of this.body.children) {
      let any = false;
      for (const row of section.querySelectorAll('.vt-st-row')) {
        const show = !q || row.dataset.search.includes(q);
        row.hidden = !show;
        any ||= show;
      }
      section.hidden = !any;
    }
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
    try {
      const data = JSON.parse(text);
      const { applied, rejected } = mode === 'theme' ? importTheme(this.#settings, data) : this.#settings.import(data);
      this.status.textContent = `Imported ${applied.length} setting${applied.length === 1 ? '' : 's'}${rejected.length ? `, skipped ${rejected.length}` : ''}`;
    } catch {
      this.status.textContent = mode === 'theme' ? 'That file is not a Vitre theme' : 'That file is not a Vitre settings file';
    }
  }

  // The panel is modal: Tab and Shift+Tab cycle inside it.
  #trapFocus(e) {
    const items = [...this.panel.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items.at(-1);
    const active = this.#root.ownerDocument.activeElement;
    if (e.shiftKey && (active === first || !this.panel.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !this.panel.contains(active))) { e.preventDefault(); first.focus(); }
  }

  #resetAll() {
    this.#settings.resetAll();
    this.status.textContent = 'All settings reset';
  }

  open() {
    if (!this.#el) this.#build();
    if (this.isOpen) return;
    this.isOpen = true;
    this.#restoreFocus = this.#root.ownerDocument.activeElement;
    this.#el.hidden = false;
    this.status.textContent = '';
    this.#motion.animate(this.panel, [{ opacity: 0, transform: 'translate(-50%, -48%) scale(0.97)' }, { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' }], { spring: 'snappy' });
    this.search.focus();
  }

  async close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    await this.#motion.animate(this.panel, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snappy', fill: 'forwards' });
    if (this.isOpen) return;
    this.panel.getAnimations?.().forEach(a => a.cancel());
    this.#el.hidden = true;
    this.#restoreFocus?.focus?.();
  }

  toggle() { return this.isOpen ? this.close() : this.open(); }

  dispose() {
    for (const u of this.#unsubs) u();
    this.#el?.remove();
  }
}
