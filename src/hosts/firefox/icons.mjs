// The addresses Vitre's icons come from inside Firefox. They are drawn at up to 36 pixels
// (issue #165), twice that on a sharp screen, so each is asked for larger than Firefox does.

const ICON_PX = 64;

export const logoOf = px => `chrome://branding/content/icon${px}.png`;
export const LOGO = logoOf(ICON_PX);

// Firefox has a page's SVG icon drawn for the 16 pixels of its own tab strip.
export function sharpIcon(src) {
  return src.startsWith('moz-remote-image:') ? src.replace(/([?&](?:width|height)=)\d+/g, (_, name) => name + ICON_PX) : src;
}

// The icon of a page that need not be open, from Firefox's favicon cache; nothing is fetched.
export function pageIcon(url) {
  return /^(https?|file|ftp):/.test(url) ? `page-icon:${url}#size=${ICON_PX}` : '';
}
