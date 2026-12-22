// The small window in front of all others that Firefox can show a page's video in (its
// Picture-in-Picture), for the notch's controls (issue #230). Firefox counts the videos that are
// worth it, long enough and with sound, and those whose page wants to keep them.

const WINDOW_TYPE = 'Toolkit:PictureInPicture';

export class VideoWindow {
  #win;

  constructor(win) { this.#win = win; }

  // Where the video of a tab's page is: 'window' while it is in the small one, 'page' when it could
  // go there, null when there is none to take out.
  placeOf(browser) {
    if (this.#windowOf(browser)) return 'window';
    return this.#frameOf(browser) ? 'page' : null;
  }

  // Takes it out, or puts it back in its page. It goes on playing either way.
  move(browser) {
    const { PictureInPicture: videos, ChromeUtils } = this.#win;
    const shown = this.#windowOf(browser);
    if (shown) {
      const actorRef = ChromeUtils.nondeterministicGetWeakMapKeys(videos.weakPipToWin).find(actor => videos.weakPipToWin.get(actor) === shown);
      videos.closeSinglePipWindow({ reason: 'Unpip', actorRef });
    } else {
      const frame = this.#frameOf(browser);
      if (!frame) return;
      // Firefox puts pages behind the others to sleep, and lets one wake whose video is out. It
      // expects that to be the page in front, so one from behind has to be woken first.
      browser.docShellIsActive = true;
      // What Firefox's own key does: the video that plays, or else the longest.
      frame.getActor('PictureInPictureLauncher').sendAsyncMessage('PictureInPicture:KeyToggle');
    }
  }

  #windowOf(browser) {
    const { PictureInPicture: videos, Services } = this.#win;
    return [...Services.wm.getEnumerator(WINDOW_TYPE)].find(w => !w.closed && videos.weakWinToBrowser.get(w) === browser) ?? null;
  }

  // The page itself, or a frame in it, with a video to take out.
  #frameOf(browser) {
    if (!browser?.browsingContext) return null;
    for (const { windowGlobal, pipCount, pipDisabledCount } of this.#win.PictureInPicture.windowGlobalPipCountGenerator(browser)) {
      if (pipCount > 0 && !pipDisabledCount) return windowGlobal;
    }
    return null;
  }
}
