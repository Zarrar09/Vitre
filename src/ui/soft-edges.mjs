// A list that goes on fades out at that end (issue #318), instead of cutting a row in two. The
// element says at which ends there is more, and soft-edges.css does the rest.

import { setAttr } from './dom.mjs';
import { oncePerFrame } from '../core/frame.mjs';

const SLACK = 2;   // a scaled screen leaves fractions of a pixel

// Where there is more to scroll to: 'start', 'end', both or null. reach: how far the rows go.
export function moreOf({ scrollTop, clientHeight, reach }) {
  const ends = [scrollTop > SLACK && 'start', scrollTop + clientHeight < reach - SLACK && 'end'].filter(Boolean);
  return clientHeight && ends.length ? ends.join(' ') : null;
}

// The last of what is in the list and shows, or null.
export function lastIn(list) {
  let last = list.lastElementChild;
  while (last && !last.offsetHeight) last = last.previousElementSibling;
  return last;
}

// How far the list goes, asked of the layout, which has every row where it belongs. scrollHeight also
// counts one that is still gliding there, and nothing tells when it has arrived.
export function reachOf(list, last = lastIn(list)) {
  if (!last) return 0;
  const from = last.offsetParent === list ? 0 : list.offsetTop + list.clientTop;
  return last.offsetTop - from + last.offsetHeight;
}

// list: what scrolls. It is looked at again when it scrolls or changes size, when rows come, go or are
// hidden, and when anything else moves its end in or out of view: a day of the history gets its
// real height only as it is drawn. Returns a function that stops that.
export function softEdges(list) {
  const win = list.ownerDocument.defaultView;
  let last = null;
  const see = () => {
    const now = lastIn(list);
    if (now !== last) {
      if (last) end.unobserve(last);
      if (now) end.observe(now);
      last = now;
    }
    setAttr(list, 'data-more', moreOf({ scrollTop: list.scrollTop, clientHeight: list.clientHeight, reach: reachOf(list, last) }));
  };
  const look = oncePerFrame(win, see);
  // These two call after the layout, when measuring is free.
  const size = new win.ResizeObserver(see);
  const end = new win.IntersectionObserver(see, { root: list, threshold: [0, 1] });
  const rows = new win.MutationObserver(look);
  size.observe(list);
  rows.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  list.addEventListener('scroll', look, { passive: true });
  look();
  return () => {
    look.cancel();
    for (const watch of [size, end, rows]) watch.disconnect();
    list.removeEventListener('scroll', look);
    setAttr(list, 'data-more', null);
  };
}
