// What sites have to say, shown by Vitre in place of the system (issue #332). Firefox gives every
// message to the system's service for them. This one stands in its place, once for the whole
// browser, and passes on to the system what is not Vitre's to show. alerts.mjs has it for a window.
//
// While a window of Vitre is in front they come out of its notch. With another app in front they
// are in a small window of their own at the corner of the screen (alert-window), or the system's where
// an app cannot put a window there.

import { AlertStack } from '../../core/alerts.mjs';

const { setTimeout, clearTimeout } = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs');

const CONTRACT = '@mozilla.org/system-alerts-service;1';
const WINDOW = new URL('./alert-window/index.html', import.meta.url).href;
const FEATURES = 'chrome,dialog=yes,alert=yes,titlebar=no,width=380,height=96';
const PICTURE = 96;                 // of a message, in pixels
const LONGEST = { title: 120, text: 400 };
// Under Wayland no app says where its windows go, and the small one would come up in the middle of the screen.
// Only a Linux answers that question: asked on another system, it throws.
const HAS_CORNER = Services.appinfo.OS !== 'Linux' || Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).windowProtocol !== 'wayland';
const PREFS = { show: 'vitre.notch.alerts', quietUntil: 'vitre.state.quietUntil' };

const registrar = Components.manager.QueryInterface(Ci.nsIComponentRegistrar);
const systemClass = registrar.isContractIDRegistered(CONTRACT) ? registrar.contractIDToCID(CONTRACT) : null;
// The system's own, by its class now that the name is Vitre's, made when it is first asked for. Null
// where there is none, as when Windows did not let the browser put itself down for messages.
let systemService;
function system() {
  if (systemService === undefined) {
    try { systemService = Components.manager.QueryInterface(Ci.nsIServiceManager).getService(systemClass, Ci.nsIAlertsService); } catch { systemService = null; }
  }
  return systemService;
}

const stack = new AlertStack({ after(ms, fn) { const timer = setTimeout(fn, ms); return () => clearTimeout(timer); } });
const from = new Map();             // id of a message -> { alert, listener }, as Firefox gave them
const windows = new Map();          // a window of the browser -> its function
let corner = null;                  // the small window: { win, show }, or { win } while it loads
let place = null;                   // where they are: a window of the browser, 'corner' or null
let nextId = 1;

function setting(name, fallback) {
  try { return JSON.parse(Services.prefs.getStringPref(name)); } catch { return fallback; }
}

// ---- What Firefox gives, as Vitre shows it

// The icon of a tab at that site, as the sidebar has it.
function siteIcon({ URI }) {
  for (const win of windows.keys()) {
    const tab = win.gBrowser?.tabs.find(({ image, linkedBrowser }) => image && linkedBrowser.currentURI.prePath === URI.prePath);
    if (tab) return tab.image;
  }
  return '';
}

// The page's process has drawn it; it is drawn once more here, small, and never read as a file.
function pictureOf(alert) {
  const { image, imageURL } = alert;
  if (!image) return /^(chrome|resource):/.test(imageURL) ? imageURL : alert.principal?.isContentPrincipal ? siteIcon(alert) : '';
  try {
    const tools = Cc['@mozilla.org/image/tools;1'].getService(Ci.imgITools), scale = Math.min(1, PICTURE / Math.max(image.width, image.height));
    const from = Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream);
    from.setInputStream(tools.encodeScaledImage(image, 'image/png', Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale))));
    return `data:image/png;base64,${btoa(from.readBytes(from.available()))}`;
  } catch { return ''; }
}

const short = (text, most) => (text.length > most ? `${text.slice(0, most).trimEnd()}\u2026` : text);

// Who says it, which is never left out, so that nobody can pass for the browser. Firefox tells of
// an extension's only that no site has sent it; what is the browser's own has a picture of its own.
function sourceOf({ source, image, imageURL }) {
  if (source) return source.replace(/^www\./, '');
  return !image && imageURL.startsWith('chrome:') ? 'Vitre' : 'An extension';
}

function described(id, alert) {
  return {
    id, name: alert.name, source: sourceOf(alert), isSite: !!alert.principal?.isContentPrincipal,
    title: short(alert.title, LONGEST.title), text: short(alert.text, LONGEST.text), dir: alert.dir || 'auto', lang: alert.lang,
    picture: pictureOf(alert), time: Date.now(), stays: alert.requireInteraction, isPrivate: alert.inPrivateBrowsing,
    actions: alert.actions.slice(0, 2).map(({ action, title }) => ({ action, title })),
  };
}

const tell = (id, topic, subject = null, data = '') => {
  const { alert, listener } = from.get(id) ?? {};
  try { listener?.observe(subject, topic, data || alert.cookie); } catch (error) { console.error(error); }
};

// ---- Where they are

// A window that never was in front says it is until it was left once, even when it is minimized.
function frontWindow() {
  const win = Services.focus.activeWindow?.browsingContext?.topChromeWindow;
  return windows.has(win) && win.windowState !== win.STATE_MINIMIZED ? win : null;
}

// A video over the whole screen is not talked over, nor are you while the system holds messages
// back: it keeps them for later.
function isOurs() {
  const win = frontWindow();
  const canShow = setting(PREFS.show, true) && (win ? !win.document.fullscreenElement : HAS_CORNER && !AlertsService.isHeldBack);
  return canShow || !system();
}

// For when no window of the browser is in front and it is not the system's: the small window, or the
// window that was used last.
function elsewhere() {
  const last = Services.wm.getMostRecentWindow('navigator:browser');
  return HAS_CORNER || !windows.size ? 'corner' : windows.has(last) ? last : windows.keys().next().value;
}

function goTo(wanted) {
  if (wanted === place) return;
  windows.get(place)?.([]);
  corner?.win.close();
  corner = null;
  place = wanted;
}

function draw() {
  const { list } = stack;
  if (corner?.win.closed) corner = null;
  if (!list.length) goTo(null);
  else if (place !== 'corner') windows.get(place)(list);
  else if (corner) corner.show?.(list);
  else corner = { win: Services.ww.openWindow(null, WINDOW, '_blank', FEATURES, null) };
}

stack.on('change', draw);
stack.on('gone', ({ id }) => {
  tell(id, 'alertfinished', null, 'close');
  from.delete(id);
});

function chime() {
  try { Cc['@mozilla.org/sound;1'].createInstance(Ci.nsISound).playEventSound(Ci.nsISound.EVENT_NEW_MAIL_RECEIVED); } catch {}
}

const isQuiet = () => service.manualDoNotDisturb || service.suppressForScreenSharing || AlertsService.quietUntil > 0;

// ---- In place of the system's

const service = {
  QueryInterface: ChromeUtils.generateQI(['nsIAlertsService', 'nsIAlertsDoNotDisturb']),
  manualDoNotDisturb: false,
  suppressForScreenSharing: false,

  showAlert(alert, listener) {
    if (!isOurs()) {
      try { return system().showAlert(alert, listener); } catch (error) {
        // Not every Linux has something that shows them, and Firefox's own window for it is not Vitre's.
        if (HAS_CORNER) throw error;
      }
    }
    const id = nextId++;
    from.set(id, { alert, listener });
    // For the site it was shown either way: whether somebody wants quiet is not its business.
    tell(id, 'alertshow');
    if (isQuiet()) {
      tell(id, 'alertfinished', null, 'close');
      from.delete(id);
      return;
    }
    const front = frontWindow();
    goTo(front ?? elsewhere());
    stack.add(described(id, alert));
    // As the system's do, and only when you are looking elsewhere.
    if (!front && !alert.silent) chime();
  },

  // The site takes it back, or its page is gone. Then it stays to be read.
  closeAlert(name, contextClosed) {
    if (!contextClosed) stack.clear(alert => alert.name === name);
    try { system()?.closeAlert(name, contextClosed); } catch {}
  },

  getHistory() {
    let older = [];
    try { older = system()?.getHistory() ?? []; } catch {}
    return [...stack.list.map(alert => alert.name), ...older];
  },
  teardown() { stack.clear(); try { system()?.teardown(); } catch {} },
  pbmTeardown() { stack.clear(alert => alert.isPrivate); try { system()?.pbmTeardown(); } catch {} },
  isFullscreen() { return system()?.isFullscreen() ?? false; },
};

registrar.registerFactory(Services.uuid.generateUUID(), 'Vitre alerts', CONTRACT, { createInstance: iid => service.QueryInterface(iid) });

// ---- For the windows

export const AlertsService = {
  // show(list): draws them, in this window from now on or no more with an empty list. Gives a
  // function that takes the window off.
  attach(win, show) {
    windows.set(win, show);
    return () => {
      windows.delete(win);
      // Without a window of the browser there is nothing left to say it for.
      if (!windows.size) stack.clear();
      else if (place === win) { goTo(elsewhere()); draw(); }
    };
  },
  attachCorner(win, show) {
    if (corner?.win !== win) { win.close(); return; }
    corner.show = show;
    show(stack.list);
  },

  // For what the notch shows by itself, such as a timer that is done: that needs no message as
  // well, only its sound. False when there is no notch in sight to show it.
  ringInNotch() {
    const win = frontWindow();
    if (!win || win.document.fullscreenElement || !win.vitre?.notchTells()) return false;
    if (!isQuiet()) chime();
    return true;
  },

  // Whether there is a small window of its own while another app is in front.
  hasCorner: HAS_CORNER,
  hold(on) { stack.hold(on); },
  close(id) { stack.remove(id); },
  // action: one of the site's own, or none for the message itself.
  open(id, action = '') {
    const { alert } = from.get(id) ?? {};
    tell(id, 'alertclickcallback', action ? alert.actions.find(a => a.action === action) ?? null : null);
    stack.remove(id);
  },
  // The site's settings, and never again.
  settings(id) { tell(id, 'alertsettingscallback'); stack.remove(id); },
  block(id) { tell(id, 'alertdisablecallback'); stack.remove(id); },
  // Whether the system holds messages back: do not disturb, or an app over the whole screen.
  get isHeldBack() { try { return Boolean(system()?.isFullscreen()); } catch { return false; } },
  // When messages are shown again, or 0 when they are now.
  get quietUntil() { const until = setting(PREFS.quietUntil, 0); return until > Date.now() ? until : 0; },
  // Nothing for a while, from anybody. 0: from now on again.
  quiet(ms) {
    Services.prefs.setStringPref(PREFS.quietUntil, JSON.stringify(Date.now() + ms));
    stack.clear();
  },
};
