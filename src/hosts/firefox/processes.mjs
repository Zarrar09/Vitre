// The processes of the browser, for core/tidy.mjs: what each holds, whether somebody sees or hears
// what is in it, and how to have it give back what it only keeps in case (issue #380).

import { sharingOf } from './sharing.mjs';

const ACTOR = 'VitreTidy';
const MB = 2 ** 20;

export class FirefoxProcesses {
  #win;

  constructor(win) {
    this.#win = win;
    try {
      win.ChromeUtils.registerProcessActor(ACTOR, { child: { esModuleURI: new URL('./VitreTidyChild.sys.mjs', import.meta.url).href } });
    } catch (e) {
      // Another window did it before.
      if (!String(e).includes('NotSupportedError')) throw e;
    }
  }

  // All of them are the business of one window, the oldest: the others have none.
  async list() {
    const { ChromeUtils } = this.#win;
    if (this.#windows()[0] !== this.#win) return [];
    const own = await ChromeUtils.requestProcInfo(), pages = this.#pages(), asked = new Set(this.#askable().map(process => process.osPid));
    return [
      { id: own.pid, mb: own.memory / MB, isSeen: true, isBusy: false },
      ...own.children.filter(({ pid }) => asked.has(pid)).map(({ pid, memory }) => ({ id: pid, mb: memory / MB, isSeen: false, isBusy: false, ...pages.get(pid) })),
    ];
  }

  async tidy(id) {
    const { Cu, Services } = this.#win;
    // This one only cleans up after itself. To ask it for more is to ask all of them, and it would
    // let go of the pages that Back shows at once.
    if (id === Services.appinfo.processID) return new Promise(done => Cu.schedulePreciseShrinkingGC(() => done(true)));
    const process = this.#askable().find(({ osPid }) => osPid === id);
    // It may be gone by now.
    try { return await process.getActor(ACTOR).sendQuery('tidy'); } catch { return false; }
  }

  // fn(isAway): nobody touched the computer for that long, or somebody did again.
  onAway(ms, fn) {
    const { Cc, Ci } = this.#win, service = Cc['@mozilla.org/widget/useridleservice;1'].getService(Ci.nsIUserIdleService);
    const observer = { observe: (_, topic) => { if (topic === 'idle' || topic === 'active') fn(topic === 'idle'); } };
    service.addIdleObserver(observer, ms / 1000);
    return () => service.removeIdleObserver(observer, ms / 1000);
  }

  #windows() { return [...this.#win.Services.wm.getEnumerator('navigator:browser')].filter(win => !win.closed); }

  #askable() { return this.#win.ChromeUtils.getAllDOMProcesses().filter(process => !process.isInProcess && process.childID && process.remoteType !== 'prealloc'); }

  // The process of a page and those of the frames in it.
  #pages() {
    const pages = new Map();
    for (const { gBrowser } of this.#windows()) for (const tab of gBrowser?.tabs ?? []) {
      const context = tab.linkedBrowser?.browsingContext;
      if (!context) continue;
      const isBusy = !!tab.soundPlaying || !!sharingOf(tab) || tab.hasAttribute('busy') || tab.hasAttribute('pictureinpicture');
      for (const { currentWindowGlobal: page } of context.getAllBrowsingContextsInSubtree()) {
        if (!page) continue;
        const known = pages.get(page.osPid);
        pages.set(page.osPid, { isSeen: context.isActive || !!known?.isSeen, isBusy: isBusy || !!known?.isBusy });
      }
    }
    return pages;
  }
}
