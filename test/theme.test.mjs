import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyTheme, contrastText } from '../src/ui/theme.mjs';

function fakeEl() {
  const props = new Map(), attrs = new Map();
  return {
    props, attrs,
    style: { setProperty: (k, v) => props.set(k, v) },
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

test('contrastText', () => {
  assert.equal(contrastText('#0a84ff'), '#fff');
  assert.equal(contrastText('#ffffff'), '#000');
  assert.equal(contrastText('nope'), '#fff');
});
