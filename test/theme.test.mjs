import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTheme, clearTheme, contrastText } from '../src/ui/theme.mjs';

function fakeEl() {
  const props = new Map(), attrs = new Map();
  return {
    props, attrs,
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) },
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: k => attrs.delete(k),
  };
}

test('applyTheme writes clamped variables', () => {
  const el = fakeEl();
  applyTheme(el, { accent: '#ffd60a', blur: 500, opacity: 0, radius: 20, theme: 'dark', transparency: 'system' });
  assert.equal(el.props.get('--vt-accent'), '#ffd60a');
  assert.equal(el.props.get('--vt-accent-contrast'), '#000');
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
  assert.equal(el.props.has('--vt-accent'), false);
  assert.equal(el.props.has('--vt-accent-contrast'), false);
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
