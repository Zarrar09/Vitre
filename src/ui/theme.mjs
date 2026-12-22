// Applies theme values to the Vitre root element as CSS variables and data attributes.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function applyTheme(root, t = {}) {
  const style = root.style;
  // The stylesheet works out the accent family from these (glass.css, issue #110).
  if (t.accent) {
    style.setProperty('--vt-user-accent', t.accent);
    style.setProperty('--vt-user-accent-contrast', contrastText(t.accent));
    setAttr(root, 'data-vt-accent', '');
  } else if (t.accent === '') {
    // No colour of our own: the neutral accent, the text colour, which follows the theme.
    style.removeProperty('--vt-user-accent');
    style.removeProperty('--vt-user-accent-contrast');
    setAttr(root, 'data-vt-accent', null);
  }
  if (t.blur != null) {
    const blur = clamp(t.blur, 0, 80);
    style.setProperty('--vt-glass-blur', `${blur}px`);
    // With no blur there is no reason to pay for a backdrop filter at all.
    setAttr(root, 'data-vt-blur', blur === 0 ? 'none' : null);
  }
  if (t.opacity != null) style.setProperty('--vt-glass-opacity', String(clamp(t.opacity, 0.05, 1)));
  if (t.radius != null) for (const [name, px] of Object.entries(radii(t.radius))) style.setProperty(name, `${px}px`);
  if (t.theme) setAttr(root, 'data-vt-theme', t.theme === 'system' ? null : t.theme);
  if (t.transparency) setAttr(root, 'data-vt-transparency', t.transparency === 'system' ? null : t.transparency);
  if (t.tint) setAttr(root, 'data-vt-tint', t.tint === 'none' ? null : t.tint);
  if (t.icons) setAttr(root, 'data-vt-icons', t.icons === 'clear' ? null : t.icons);
  if (t.background) {
    // { kind, color, image }: image is the photo's address. Without one, or a colour, it is
    // Vitre's own background (glass.css), as it is while a photo loads or if it is gone.
    const { kind, color, image } = t.background;
    const use = (kind === 'photo' && !image) || (kind === 'colour' && !color) ? 'vitre' : kind;
    setAttr(root, 'data-vt-bg', use && use !== 'vitre' ? use : null);
    if (use === 'colour') style.setProperty('--vt-bg-color', color); else style.removeProperty('--vt-bg-color');
    if (use === 'photo') style.setProperty('--vt-bg-photo', `url(${cssString(image)})`); else style.removeProperty('--vt-bg-photo');
  }
}

function cssString(text) {
  return `"${String(text).replace(/[\\"]/g, c => `\\${c}`).replace(/[\n\r\f]/g, '')}"`;
}

// The corner scale for a base radius (see glass.css). Rows inside a panel sit 6px in, so
// their radius is the panel's less 6px and the two curves share a centre; pills are round
// at the default and square off with the rest.
export function radii(radius) {
  const r = clamp(Math.round(radius), 0, 24);
  return {
    '--vt-radius': r,
    '--vt-radius-lg': r + 6,
    '--vt-radius-sm': Math.max(r - 6, 2),
    '--vt-radius-pill': Math.round(r * 1.15),
  };
}

const PROPS = ['--vt-bg-color', '--vt-bg-photo', '--vt-user-accent', '--vt-user-accent-contrast', '--vt-glass-blur', '--vt-glass-opacity', '--vt-radius', '--vt-radius-lg', '--vt-radius-sm', '--vt-radius-pill'];
const ATTRS = ['data-vt-bg', 'data-vt-theme', 'data-vt-transparency', 'data-vt-blur', 'data-vt-tint', 'data-vt-icons', 'data-vt-accent'];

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
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return '#fff';
  const n = parseInt(match[1], 16);
  const lin = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4 ? '#000' : '#fff';
}
