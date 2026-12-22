// The pointer position over web content. Mouse events inside a remote browser never reach
// the browser chrome, so a window actor in the content process remembers the last
// position and the launcher asks for it when it opens.

const ACTOR = 'VitrePointer';
let registered = false;

export function registerPointerActor(ChromeUtils) {
  if (registered) return;
  registered = true;
  try {
    ChromeUtils.registerWindowActor(ACTOR, {
      // Resolved from this module so the dev loader and the fork build both work.
      parent: { esModuleURI: new URL('./VitrePointerParent.sys.mjs', import.meta.url).href },
      child: {
        esModuleURI: new URL('./VitrePointerChild.sys.mjs', import.meta.url).href,
        events: { mousemove: { mozSystemGroup: true, passive: true } },
      },
      allFrames: false,
    });
  } catch (e) {
    // Already registered by another window in this process.
    if (!String(e).includes('NotSupportedError')) throw e;
  }
}

// Turns a position reported by the content actor into the chrome window's client
// coordinates. Content pixels are scaled by page zoom; device pixels are not.
export function toClient(p, { ratio, innerScreenX, innerScreenY }) {
  const scale = (p.ratio || 1) / (ratio || 1);
  return { x: p.screenX * scale - innerScreenX, y: p.screenY * scale - innerScreenY, time: p.time ?? 0 };
}

// Returns { x, y, time } in the browser window's client coordinates, or null.
export async function requestPointer(win) {
  const browser = win.gBrowser?.selectedBrowser;
  const actor = browser?.browsingContext?.currentWindowGlobal?.getActor?.(ACTOR);
  if (!actor) return null;
  let timer;
  try {
    const point = await Promise.race([actor.sendQuery('pointer'), new Promise(r => { timer = win.setTimeout(() => r(null), 60); })]);
    if (!point) return null;
    return toClient(point, { ratio: win.devicePixelRatio, innerScreenX: win.mozInnerScreenX, innerScreenY: win.mozInnerScreenY });
  } catch {
    return null;
  } finally {
    win.clearTimeout(timer);
  }
}
