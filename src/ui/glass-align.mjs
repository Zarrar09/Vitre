// Every floating panel shows the part of Vitre's background that lies under it, frosted
// (issue #160, glass.css). For that a panel has to know where in the window it is. This is the
// one place that tells it, so a new panel needs nothing but the class vt-glass.

// The sidebar has its own glass, and the name under the launcher's ring, which moves with every
// tab aimed at, a plain one.
const PANELS = '.vt-glass:not(.vt-sidebar, .vt-ln-name)';

// Tells one panel, for one that moves while it is open.
export function placeGlass(el) {
  const root = el.closest('.vitre');
  // Where it is laid out, not where an animation has it now.
  let x = 0, y = 0;
  for (let at = el; at && at !== root; at = at.offsetParent) { x += at.offsetLeft; y += at.offsetTop; }
  el.style.setProperty('--vt-x', `${-x}px`);
  el.style.setProperty('--vt-y', `${-y}px`);
  el.dataset.vtAligned = '';
}

export function alignGlass(root) {
  const win = root.ownerDocument.defaultView;
  const place = () => {
    for (const el of root.querySelectorAll(PANELS)) if (el.offsetParent) placeGlass(el);   // those that show
  };
  const seen = new win.MutationObserver(place);
  seen.observe(root, { subtree: true, attributes: true, attributeFilter: ['hidden', 'data-layout'] });
  win.addEventListener('resize', place);
  return () => { seen.disconnect(); win.removeEventListener('resize', place); };
}
