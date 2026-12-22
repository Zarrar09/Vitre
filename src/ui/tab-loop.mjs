// Tab goes round inside a window that lies over the page: from its last stop to the first, and
// the other way with Shift. It would go on to what is behind, which has the window close or leaves
// the focus where nobody sees it.

const BEFORE = 2, AFTER = 4;   // Node.DOCUMENT_POSITION_PRECEDING and _FOLLOWING
const STOPS = ':is(button, input, select, textarea, [tabindex]):not([disabled], [type="hidden"], [tabindex="-1"])';

// panel: the window. Its owner need not know its stops, which may change while it is open.
export function keepTabIn(panel) {
  panel.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    // The focus may be on something Tab does not stop at, such as a row the arrows lead to.
    const at = panel.ownerDocument.activeElement, stops = stopsIn(panel);
    const onward = e.shiftKey ? BEFORE : AFTER;
    if (!stops.length || stops.some(el => at.compareDocumentPosition(el) & onward)) return;
    e.preventDefault();
    stops.at(e.shiftKey ? -1 : 0).focus();
  });
}

// Where Tab stops, in order. Radio buttons that belong together are one stop, at the chosen one.
export function stopsIn(panel) {
  const all = [...panel.querySelectorAll(STOPS)].filter(el => el.checkVisibility({ visibilityProperty: true }));
  const chosen = new Set(all.filter(isRadio).filter(el => el.checked).map(el => el.name));
  return all.filter(el => !isRadio(el) || el.checked || !chosen.has(el.name));
}

const isRadio = el => el.type === 'radio';
