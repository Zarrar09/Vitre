// Asking where something is, or how large, has the browser lay out the whole window on the spot. Asked
// just before the next frame is drawn, it costs next to nothing: that layout is made then anyway.
// So work that measures, and that many changes in a row ask for, is done once a frame (issue #226).

// A window that has just opened is still busy with a hundred things, and what moves in it would
// stutter. Resolves once it draws one frame after the other, or after mostMs in any case.
export function steadyFrames(win, mostMs) {
  const ENOUGH = 8, QUICK_MS = 34, start = win.performance.now();
  return new Promise(done => {
    let was = start, steady = 0;
    const step = now => {
      steady = now - was < QUICK_MS ? steady + 1 : 0;
      was = now;
      if (steady >= ENOUGH || now - start > mostMs) done(); else win.requestAnimationFrame(step);
    };
    win.requestAnimationFrame(step);
  });
}

// Returns a function that asks for run() in the next frame, however often it is called until then.
// Its cancel() takes that back, and now() does at once what was asked for, if anything was.
export function oncePerFrame(win, run) {
  let frame = 0;
  const ask = () => { frame ||= win.requestAnimationFrame(() => { frame = 0; run(); }); };
  ask.cancel = () => { win.cancelAnimationFrame(frame); frame = 0; };
  ask.now = () => { if (!frame) return; ask.cancel(); run(); };
  return ask;
}
