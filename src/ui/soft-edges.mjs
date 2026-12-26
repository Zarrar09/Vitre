// A list that goes on fades out at that end (issue #318), instead of cutting a row in two. The
// element says at which ends there is more, and soft-edges.css does the rest.

import { setAttr } from './dom.mjs';
import { oncePerFrame } from '../core/frame.mjs';

const SLACK = 2;   // a scaled screen leaves fractions of a pixel

// Where there is more to scroll to: 'start', 'end', both or null.
export function moreOf({ scrollTop, clientHeight, scrollHeight }) {
  const ends = [scrollTop > SLACK && 'start', scrollTop + clientHeight < scrollHeight - SLACK && 'end'].filter(Boolean);
  return clientHeight && ends.length ? ends.join(' ') : null;
}

// list: what scrolls. It is looked at again when it scrolls, when it changes size, and when rows
// come, go or are hidden, once a frame. Returns a function that stops that.
export function softEdges(list) {
  const win = list.ownerDocument.defaultView;
  const look = oncePerFrame(win, () => setAttr(list, 'data-more', moreOf(list)));
  const size = new win.ResizeObserver(look), rows = new win.MutationObserver(look);
  size.observe(list);
  rows.observe(list, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  list.addEventListener('scroll', look, { passive: true });
  look();
  return () => {
    look.cancel();
    size.disconnect();
    rows.disconnect();
    list.removeEventListener('scroll', look);
    setAttr(list, 'data-more', null);
  };
}
