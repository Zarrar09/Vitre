// F6 goes round the window: the page, the address bar, the tabs and the page again. From the page
// the browser leads to the address bar by itself, once it is through with the page's frames. This
// is the rest of the way, and Shift+F6 from the tabs, which is the one step back it has no idea of.

import { behindDialog } from './dom.mjs';

// bar: the address bar, or null. dock: what holds the tabs, see notch.mjs.
// go: { bar(), page() }, which give them the focus.
export function areaKeys({ root, bar, dock, go }) {
  const doc = root.ownerDocument;
  const onKey = e => {
    if (e.key !== 'F6' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || dock.aside || behindDialog(root)) return;
    const at = doc.activeElement;
    let step = null;
    if (bar?.contains(at)) step = e.shiftKey ? null : () => dock.focus();
    else if (dock.holds(at)) step = e.shiftKey && bar ? go.bar : go.page;
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    step();
  };
  doc.addEventListener('keydown', onKey, { capture: true });
  return () => doc.removeEventListener('keydown', onKey, { capture: true });
}
