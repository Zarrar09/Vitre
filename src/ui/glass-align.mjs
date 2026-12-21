// Every floating panel shows the part of Vitre's background that lies under it, frosted
// (issue #160, glass.css). For that a panel has to know where in the window it is. This is the
// one place that tells it, so a new panel needs nothing but the class vt-glass.

// The sidebar has its own glass, and the launcher's many small pieces, placed by transforms, a
// plain one.
const PANELS = '.vt-glass:not(.vt-sidebar, .vt-ln-bubble, .vt-ln-hub, .vt-ln-caption)';

export function alignGlass(root) {
  const win = root.ownerDocument.defaultView;
  const place = () => {
    for (const el of root.querySelectorAll(PANELS)) {
      if (!el.offsetParent) continue;   // not shown
      // Where it is laid out, not where an animation has it now.
      let x = 0, y = 0;
      for (let at = el; at && at !== root; at = at.offsetParent) { x += at.offsetLeft; y += at.offsetTop; }
      el.style.setProperty('--vt-x', `${-x}px`);
      el.style.setProperty('--vt-y', `${-y}px`);
      el.dataset.vtAligned = '';
    }
  };
  const seen = new win.MutationObserver(place);
  seen.observe(root, { subtree: true, attributes: true, attributeFilter: ['hidden', 'data-layout'] });
  win.addEventListener('resize', place);
  return () => { seen.disconnect(); win.removeEventListener('resize', place); };
}
