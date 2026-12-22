// The addresses Vitre's icons come from inside Firefox. They are drawn at up to 36 pixels
// (issue #165), twice that on a sharp screen, so each is asked for larger than Firefox does.

const ICON_PX = 64;

export const logoOf = px => `chrome://branding/content/icon${px}.png`;
export const LOGO = logoOf(ICON_PX);

// The logo in one tone: the window, with the notch cut out of it. Its light has no place there.
export const LOGO_SYMBOL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill-rule="evenodd" d="M4.5 1h7A3.5 3.5 0 0 1 15 4.5v7a3.5 3.5 0 0 1-3.5 3.5h-7A3.5 3.5 0 0 1 1 11.5v-7A3.5 3.5 0 0 1 4.5 1ZM5 4a1 1 0 0 0-1 1v6a1 1 0 0 0 2 0V5a1 1 0 0 0-1-1Z"/></svg>';

// Firefox has a page's SVG icon drawn for the 16 pixels of its own tab strip.
export function sharpIcon(src) {
  return src.startsWith('moz-remote-image:') ? src.replace(/([?&](?:width|height)=)\d+/g, (_, name) => name + ICON_PX) : src;
}

// The icon of a page that need not be open, from Firefox's favicon cache; nothing is fetched.
export function pageIcon(url) {
  return /^(https?|file|ftp):/.test(url) ? `page-icon:${url}#size=${ICON_PX}` : '';
}
