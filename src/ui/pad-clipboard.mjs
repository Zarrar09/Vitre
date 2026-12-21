// Copy and paste in the pad (issue #112). What is copied goes to the system's clipboard, as text
// when it is only words and as a picture otherwise. It is also kept as it is, so that pasted
// back into the pad ink is still ink. Text and pictures from anywhere else can be pasted.

import { h } from './dom.mjs';
import { SHEET, boundsOfAll, moved } from '../core/ink.mjs';

const LARGEST = 1600;       // pixels a pasted picture keeps on its longer side
const TOO_MUCH = 40 * 1024 * 1024;
const NEXT = 22;            // how far from the last one a copy goes

const sameText = (a, b) => a.replaceAll('\r\n', '\n').trimEnd() === b.trimEnd();

export class PadClipboard {
  #sheet; #win;
  #copied = null;           // { items, text, w, h, times }

  constructor(sheet) {
    this.#sheet = sheet;
    this.#win = sheet.el.ownerDocument.defaultView;
  }

  async copy(items, paper) {
    if (!items.length) return;
    const { ClipboardItem, navigator } = this.#win, words = items.every(i => i.kind === 'text');
    const text = words ? items.toSorted((a, b) => a.y - b.y).map(i => i.text).join('\n') : null;
    const canvas = words ? null : this.#sheet.drawing(items, paper);
    this.#copied = { items, text, w: canvas?.width, h: canvas?.height, times: 0 };
    if (words) await navigator.clipboard.writeText(text);
    else await navigator.clipboard.write([new ClipboardItem({ 'image/png': await new Promise(done => canvas.toBlob(done)) })]);
  }

  // Puts what is on the clipboard on the page. Resolves to the items it made.
  async paste() {
    const { pad } = this.#sheet, found = await this.#read(), own = this.#copied;
    if (this.#sheet.pad !== pad) return [];
    const ours = own && (!found || (found.text != null ? own.text != null && sameText(found.text, own.text) : found.width === own.w && found.height === own.h));
    let items = [];
    if (ours) items = this.#again(own);
    else if (found?.text) items = [this.#sheet.textItem({ text: found.text.replaceAll('\r\n', '\n').trimEnd(), x: 48, y: this.#sheet.inView.y + 40 })];
    else if (found) items = [await this.#picture(found)];
    if (items.length) pad.change([...pad.items, ...items]);
    return items;
  }

  // The picture or the text there is: an ImageBitmap, { text } or null.
  async #read() {
    const all = await this.#win.navigator.clipboard.read().catch(() => []);
    for (const item of all) {
      const type = item.types.find(t => t.startsWith('image/'));
      const blob = type && await item.getType(type);
      if (blob && blob.size < TOO_MUCH) return this.#win.createImageBitmap(blob);
    }
    for (const item of all) if (item.types.includes('text/plain')) return { text: await (await item.getType('text/plain')).text() };
    return null;
  }

  // A little beside the last one, and always on the sheet.
  #again(own) {
    const by = ++own.times * NEXT, box = boundsOfAll(own.items);
    const dx = Math.min(by, SHEET.w - box.r), dy = Math.min(by, SHEET.h - box.b);
    return own.items.map(i => moved(i, dx, dy));
  }

  async #picture(bitmap) {
    const { width, height } = bitmap, k = Math.min(1, LARGEST / Math.max(width, height));
    const canvas = h('canvas', { width: Math.round(width * k), height: Math.round(height * k) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const src = await this.#sheet.pad.addPicture(canvas.toDataURL('image/webp', 0.92));
    this.#sheet.setPicture(src, canvas);
    const view = this.#sheet.inView, fit = Math.min(1, (SHEET.w * 0.7) / width, ((view.b - view.y) * 0.8) / height), w = width * fit, tall = height * fit;
    return { kind: 'picture', src, x: (SHEET.w - w) / 2, y: view.y + (view.b - view.y - tall) / 2, w, h: tall };
  }
}
