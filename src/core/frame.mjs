// Asking where something is, or how large, has the browser lay out the whole window on the spot. Asked
// just before the next frame is drawn, it costs next to nothing: that layout is made then anyway.
// So work that measures, and that many changes in a row ask for, is done once a frame (issue #226).

// Returns a function that asks for run() in the next frame, however often it is called until then.
// Its cancel() takes that back.
export function oncePerFrame(win, run) {
  let frame = 0;
  const ask = () => { frame ||= win.requestAnimationFrame(() => { frame = 0; run(); }); };
  ask.cancel = () => { win.cancelAnimationFrame(frame); frame = 0; };
  return ask;
}
