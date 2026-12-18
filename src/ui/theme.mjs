// Applies theme values to the Vitre root element as CSS variables and data attributes.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function applyTheme(root, t = {}) {
  const s = root.style;
  if (t.accent) {
    s.setProperty('--vt-accent', t.accent);
    s.setProperty('--vt-accent-contrast', contrastText(t.accent));
  } else if (t.accent === '') {
    // No colour of our own: the stylesheet's neutral accent, which follows the theme.
    s.removeProperty('--vt-accent');
    s.removeProperty('--vt-accent-contrast');
  }
  if (t.blur != null) {
    const blur = clamp(t.blur, 0, 80);
    s.setProperty('--vt-glass-blur', `${blur}px`);
    // With no blur there is no reason to pay for a backdrop filter at all.
    setAttr(root, 'data-vt-blur', blur === 0 ? 'none' : null);
  }
  if (t.opacity != null) s.setProperty('--vt-glass-opacity', String(clamp(t.opacity, 0.05, 1)));
  if (t.radius != null) {
    s.setProperty('--vt-radius', `${clamp(t.radius, 0, 32)}px`);
    s.setProperty('--vt-radius-sm', `${Math.round(clamp(t.radius, 0, 32) * 0.62)}px`);
  }
  if (t.theme) setAttr(root, 'data-vt-theme', t.theme === 'system' ? null : t.theme);
  if (t.transparency) setAttr(root, 'data-vt-transparency', t.transparency === 'system' ? null : t.transparency);
  if (t.tint) setAttr(root, 'data-vt-tint', t.tint === 'none' ? null : t.tint);
}

const PROPS = ['--vt-accent', '--vt-accent-contrast', '--vt-glass-blur', '--vt-glass-opacity', '--vt-radius', '--vt-radius-sm'];
const ATTRS = ['data-vt-theme', 'data-vt-transparency', 'data-vt-blur', 'data-vt-tint'];

// Undoes applyTheme, for when Vitre is unmounted.
export function clearTheme(root) {
  for (const p of PROPS) root.style.removeProperty(p);
  for (const a of ATTRS) root.removeAttribute(a);
}

function setAttr(el, name, value) {
  if (value == null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

// Picks black or white text for a hex background using relative luminance.
export function contrastText(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4 ? '#000' : '#fff';
}
