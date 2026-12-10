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

// Returns { x, y } in the browser window's client coordinates, or null.
export async function requestPointer(win) {
  const browser = win.gBrowser?.selectedBrowser;
  const actor = browser?.browsingContext?.currentWindowGlobal?.getActor?.(ACTOR);
  if (!actor) return null;
  try {
    const p = await Promise.race([actor.sendQuery('pointer'), new Promise(r => win.setTimeout(() => r(null), 60))]);
    if (!p) return null;
    return { x: p.screenX - win.mozInnerScreenX, y: p.screenY - win.mozInnerScreenY };
  } catch {
    return null;
  }
}
