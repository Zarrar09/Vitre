// Home and the browser's own pages run in the browser's process, where an event is heard inside their
// document (issue #326). Gives what holds that document in the window, or the target itself where
// it is of the window.
export function inWindow(win, target) {
  const doc = target.ownerDocument ?? target;
  return doc === win.document ? target : doc.defaultView?.browsingContext.top.embedderElement;
}
