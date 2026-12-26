// Says when a picture of a page was kept, and what it looks like. Firefox tells nobody, so the
// functions that do it are followed here: once for the whole browser, as they are shared by its
// windows. Nothing is decoded: what is shown is a small copy of what Firefox drew itself.

const { ScreenshotsUtils } = ChromeUtils.importESModule('moz-src:///browser/components/screenshots/ScreenshotsUtils.sys.mjs');

const HTML = 'http://www.w3.org/1999/xhtml';
const WIDEST = 960;                 // of the copy, in pixels
const watchers = new WeakMap();     // window -> its function
const drawn = new WeakMap();        // browser -> { picture, box } of the last picture
const saving = new WeakSet();       // windows of which a picture is on its way to the disk

// The part of the picture that is on screen, and where that is in the window. region and view are
// in the page's own pixels, counted from its top; a zoomed page has larger ones.
function onScreen(canvas, region, view, browser) {
  const win = browser.documentGlobal, at = browser.getBoundingClientRect(), scale = view.devicePixelRatio / win.devicePixelRatio;
  const left = Math.max(region.left, view.left), top = Math.max(region.top, view.top);
  const width = Math.min(region.right, view.right) - left, height = Math.min(region.bottom, view.bottom) - top;
  if (width <= 0 || height <= 0) return null;
  const of = canvas.width / region.width, small = Math.min(1, WIDEST / (width * of));
  const picture = win.document.createElementNS(HTML, 'canvas');
  picture.width = Math.max(1, Math.round(width * of * small));
  picture.height = Math.max(1, Math.round(height * of * small));
  picture.getContext('2d').drawImage(canvas, (left - region.left) * of, (top - region.top) * of, width * of, height * of, 0, 0, picture.width, picture.height);
  return { picture, box: { left: at.left + (left - view.left) * scale, top: at.top + (top - view.top) * scale, width: width * scale, height: height * scale } };
}

// A picture of the whole page is looked at in a dialog first, and is kept from there.
function inPreview(browser) {
  const frame = ScreenshotsUtils.getDialog(browser)?._frame, shown = frame?.contentDocument?.querySelector('screenshots-preview')?.previewImg;
  if (!shown) return null;
  const at = frame.getBoundingClientRect(), box = shown.getBoundingClientRect();
  return { left: at.left + box.left, top: at.top + box.top, width: box.width, height: Math.min(box.height, at.height - box.top) };
}

function tell(browser, way) {
  const seen = drawn.get(browser), watcher = watchers.get(browser.documentGlobal);
  drawn.delete(browser);
  if (!seen || !watcher) return false;
  try {
    return watcher({ way, picture: seen.picture, box: inPreview(browser) ?? seen.box }) === true;
  } catch (e) {
    console.error(e);
    return false;
  }
}

const { createCanvas, downloadScreenshot, exit, showCopiedConfirmationHint } = ScreenshotsUtils;

ScreenshotsUtils.createCanvas = async function (region, browser) {
  const view = watchers.has(browser.documentGlobal) ? await this.fetchVisibleBounds(browser).catch(() => null) : null;
  const canvas = await createCanvas.call(this, region, browser);
  try {
    const seen = view && onScreen(canvas, region, view, browser);
    if (seen) drawn.set(browser, seen); else drawn.delete(browser);
  } catch (e) {
    console.error(e);
  }
  return canvas;
};

// Firefox's word that it was copied, unless the window says so itself.
ScreenshotsUtils.showCopiedConfirmationHint = function (browser) {
  if (!tell(browser, 'copy')) showCopiedConfirmationHint.call(this, browser);
};

ScreenshotsUtils.downloadScreenshot = async function (title, url, browser, ...more) {
  const win = browser.documentGlobal;
  saving.add(win);
  try {
    const saved = await downloadScreenshot.call(this, title, url, browser, ...more);
    if (saved) tell(browser, 'save');
    return saved;
  } finally {
    saving.delete(win);
  }
};

// The tool was left, so a picture nobody kept is let go.
ScreenshotsUtils.exit = function (browser) {
  drawn.delete(browser);
  return exit.call(this, browser);
};

export const ScreenshotWatch = {
  // fn({ way, picture, box }): returns true when the window says itself that it was copied.
  watch(win, fn) { watchers.set(win, fn); },
  isSaving: win => saving.has(win),
  leave(win) { watchers.delete(win); },
};
