import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { applyTheme, clearTheme, contrastText, radii } from '../src/ui/theme.mjs';

function fakeEl() {
  const props = new Map(), attrs = new Map();
  return {
    props, attrs,
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) },
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: k => attrs.delete(k),
  };
}

const stylesIn = dir => readdirSync(new URL(`../src/${dir}/`, import.meta.url)).filter(f => f.endsWith('.css')).map(f => `${dir}/${f}`);

test('applyTheme writes clamped variables', () => {
  const el = fakeEl();
  applyTheme(el, { accent: '#ffd60a', blur: 500, opacity: 0, radius: 20, theme: 'dark', transparency: 'system' });
  // The picked colour; glass.css works out the family (text, soft, ring) from it.
  assert.equal(el.props.get('--vt-user-accent'), '#ffd60a');
  assert.equal(el.props.get('--vt-user-accent-contrast'), '#000');
  assert.equal(el.attrs.get('data-vt-accent'), '', 'marked, so Firefox\'s own parts take it too');
  assert.equal(el.props.get('--vt-glass-blur'), '80px');
  assert.equal(el.props.get('--vt-glass-opacity'), '0.05');
  assert.equal(el.props.get('--vt-radius'), '20px');
  assert.equal(el.attrs.get('data-vt-theme'), 'dark');
  assert.equal(el.attrs.has('data-vt-transparency'), false);
});

test('no blur marks the root so the backdrop filter can be dropped', () => {
  const el = fakeEl();
  applyTheme(el, { blur: 0 });
  assert.equal(el.attrs.get('data-vt-blur'), 'none');
  applyTheme(el, { blur: 12 });
  assert.equal(el.attrs.has('data-vt-blur'), false);
});

test('clearTheme removes everything applyTheme wrote', () => {
  const el = fakeEl();
  applyTheme(el, { accent: '#0a84ff', blur: 0, opacity: 0.5, radius: 12, theme: 'dark', transparency: 'reduced' });
  clearTheme(el);
  assert.equal(el.props.size, 0);
  assert.equal(el.attrs.size, 0);
});

test('an empty accent falls back to the neutral stylesheet accent', () => {
  const el = fakeEl();
  applyTheme(el, { accent: '#ffd60a' });
  applyTheme(el, { accent: '' });
  assert.equal(el.props.has('--vt-user-accent'), false);
  assert.equal(el.props.has('--vt-user-accent-contrast'), false);
  assert.equal(el.attrs.has('data-vt-accent'), false);
});

test('the glass tint is an attribute, none removes it', () => {
  const el = fakeEl();
  applyTheme(el, { tint: 'dark' });
  assert.equal(el.attrs.get('data-vt-tint'), 'dark');
  applyTheme(el, { tint: 'none' });
  assert.equal(el.attrs.has('data-vt-tint'), false);
});

test('contrastText', () => {
  assert.equal(contrastText('#0a84ff'), '#fff');
  assert.equal(contrastText('#ffffff'), '#000');
  assert.equal(contrastText('nope'), '#fff');
});

test('one corner scale: rows in a panel stay concentric and pills square off with the rest', () => {
  assert.deepEqual(radii(16), { '--vt-radius': 16, '--vt-radius-lg': 22, '--vt-radius-sm': 10, '--vt-radius-pill': 18 });
  for (const r of [0, 4, 10, 16, 24]) {
    const s = radii(r);
    if (r >= 8) assert.equal(s['--vt-radius'] - s['--vt-radius-sm'], 6, 'a row sits 6px in, so its corner is 6px smaller');
    assert.ok(s['--vt-radius-sm'] >= 2 && s['--vt-radius-pill'] <= s['--vt-radius-lg']);
  }
  assert.equal(radii(99)['--vt-radius'], 24, 'large values are held to what the layout can take');
  assert.equal(radii(0)['--vt-radius-pill'], 0, 'with sharp corners the pills square off too');
});

test('the background: a preset, a colour or a photo, and Vitre\'s own when either is missing', () => {
  const el = fakeEl();
  applyTheme(el, { background: { kind: 'aurora', color: '#112233', image: null } });
  assert.equal(el.attrs.get('data-vt-bg'), 'aurora');
  assert.equal(el.props.has('--vt-bg-color'), false);
  applyTheme(el, { background: { kind: 'colour', color: '#112233', image: null } });
  assert.equal(el.attrs.get('data-vt-bg'), 'colour');
  assert.equal(el.props.get('--vt-bg-color'), '#112233');
  applyTheme(el, { background: { kind: 'photo', color: '#112233', image: 'file:///C:/p/a"b.jpg' } });
  assert.equal(el.attrs.get('data-vt-bg'), 'photo');
  assert.equal(el.props.get('--vt-bg-photo'), 'url("file:///C:/p/a\\"b.jpg")', 'quoted, so the address cannot end the value');
  assert.equal(el.props.has('--vt-bg-color'), false);
  applyTheme(el, { background: { kind: 'photo', color: '#112233', image: null } });
  assert.equal(el.attrs.has('data-vt-bg'), false, 'no photo: Vitre\'s own');
  assert.equal(el.props.has('--vt-bg-photo'), false);
  applyTheme(el, { background: { kind: 'colour', color: '#112233', image: null } });
  clearTheme(el);
  assert.equal(el.attrs.has('data-vt-bg'), false);
  assert.equal(el.props.has('--vt-bg-color'), false);
});

test('no glass mode overrides the picked accent, only its neutral contrast', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['sidebar.css', 'settings.css', 'launcher.css', 'search.css', 'switcher.css']) {
    const css = readFileSync(new URL(`../src/ui/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(css, /--vt-accent(-contrast)?\s*:/, `${file} must not set the accent itself`);
  }
  const glass = readFileSync(new URL('../src/ui/glass.css', import.meta.url), 'utf8');
  assert.match(glass, /--vt-accent:\s*var\(--vt-user-accent, var\(--vt-text\)\)/);
  assert.match(glass, /\.vitre, \.vitre-tokens, \.vitre > :is\(\.vt-sidebar, \.vt-notch, \.vt-island-card\) \{/, 'worked out again on the sidebar, the notch and its cards, whose glass modes change the text colour');
});

test('nothing that can sit over a page relies on a backdrop filter, which cannot reach one', async () => {
  const { readFileSync } = await import('node:fs');
  for (const file of ['ui/glass.css', 'ui/launcher.css', 'ui/search.css', 'ui/switcher.css', ...stylesIn('hosts/firefox')]) {
    assert.doesNotMatch(readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8'), /backdrop-filter\s*:/, file);
  }
});

test('high contrast gives every colour token a system colour', async () => {
  const { readFileSync } = await import('node:fs');
  const read = file => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
  const contrast = read('ui/contrast.css');
  const base = read('ui/glass.css').replace(/\/\*[^]*?\*\//g, '');
  // Tokens that only ever feed another one, which is replaced: the glass colour, the accent's
  // neutral contrast and the backgrounds that --vt-bg picks from.
  const feeds = /^--vt-(glass-rgb|glass-tint|accent-contrast-neutral|bg-.+)$/;
  const colours = [...base.matchAll(/(--vt-[\w-]+):\s*([^;]+);/g)]
    .filter(([, name, value]) => /rgb\(|color-mix|gradient\(/.test(value) && !feeds.test(name)).map(m => m[1]);
  const missing = [...new Set(colours)].filter(name => !contrast.includes(`${name}:`));
  assert.deepEqual(missing, []);
  assert.doesNotMatch(contrast.replace(/\/\*[^]*?\*\//g, ''), /rgb\(|#[0-9a-f]{3,8}\b/i, 'no colour of our own');
  // Firefox's own windows never match the value `active`, so a rule asking for it never runs.
  for (const file of [...stylesIn('ui'), ...stylesIn('hosts/firefox')]) {
    assert.doesNotMatch(read(file).replace(/\/\*[^]*?\*\//g, ''), /forced-colors:\s*active/, file);
  }
});
