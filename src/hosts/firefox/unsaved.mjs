// Whether a page can be taken away without anybody missing it (issue #380). The browser brings back an
// address and simple forms, and no more.

const ACTOR = 'VitreDraft';

export function registerDraftActor(ChromeUtils) {
  try {
    ChromeUtils.registerWindowActor(ACTOR, {
      child: {
        esModuleURI: new URL('./VitreDraftChild.sys.mjs', import.meta.url).href,
        events: { beforeinput: { mozSystemGroup: true, capture: true, passive: true } },
      },
      allFrames: true,
    });
  } catch (e) {
    // Another window did it before.
    if (!String(e).includes('NotSupportedError')) throw e;
  }
}

// page: a <browser>.
export async function isMissed({ Services, Ci }, page) {
  // A chat can only tell of a message while its page is there.
  const may = Services.perms.testPermissionFromPrincipal(page.contentPrincipal, 'desktop-notification');
  return may === Ci.nsIPermissionManager.ALLOW_ACTION || await objects(page) || hasDraft(page);
}

// The page would hold somebody back who closes it. Many pages always listen for that and seldom object, so
// they are asked, which nobody sees. It waits for the answer: Firefox's own way to ask takes a page that is
// busy for a second for one that has nothing to say.
async function objects(page) {
  return page.hasBeforeUnload && !await page.browsingContext.currentWindowGlobal.permitUnload('dontUnload', 0);
}

// Something somebody typed is still in the page or in a frame of it.
async function hasDraft(page) {
  const asked = page.browsingContext.getAllBrowsingContextsInSubtree().map(({ currentWindowGlobal }) => {
    let actor;
    // A frame that is empty so far has none.
    try { actor = currentWindowGlobal.getActor(ACTOR); } catch { return false; }
    // One that goes while it is asked may have had something.
    return actor.sendQuery('draft').catch(() => true);
  });
  return (await Promise.all(asked)).some(Boolean);
}
