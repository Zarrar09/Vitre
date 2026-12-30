// The small window at the corner of the screen with what sites have to say while another app is in
// front (issue #332). It looks as Vitre is set up to, on Vitre's own background, and is never
// see-through. AlertsService.sys.mjs opens and closes it.

import { dress, loadStyles } from '../../../dress.mjs';
import { AlertList } from '../../../ui/alert-list.mjs';
import { FirefoxAlerts } from '../alerts.mjs';
import { FirefoxFiles } from '../files.mjs';
import { FirefoxPrefs } from '../prefs.mjs';

const EDGE = 14;       // between it and the edges of the screen
const COME = [{ opacity: 0, transform: 'translateX(40px)' }, { opacity: 1, transform: 'none' }];

const win = window, root = document.body;
const prefs = new FirefoxPrefs(Services), { motion, undress } = dress(root, { host: { prefs, files: new FirefoxFiles(win) } });
root.classList.add('vt-alert-window');
root.dataset.vtBackdrop = 'frosted';

const alerts = new FirefoxAlerts(win, { isCorner: true }), list = new AlertList({ alerts, motion });
list.el.hidden = false;
root.append(list.el);

// As high as what is in it, and always at the same corner.
function fit() {
  const { availLeft, availTop, availWidth, availHeight } = win.screen, height = Math.ceil(list.el.getBoundingClientRect().height);
  // Counted here and not read back: on Linux a window takes its new size a moment later.
  const outer = height + win.outerHeight - win.innerHeight;
  win.resizeTo(win.outerWidth, outer);
  win.moveTo(availLeft + availWidth - win.outerWidth - EDGE, availTop + availHeight - outer - EDGE);
}

loadStyles(document, ['ui/glass.css', 'ui/alerts.css', 'ui/contrast.css']).then(() => {
  new win.ResizeObserver(fit).observe(list.el);
  alerts.on('change', () => list.update(alerts.list));
  alerts.attach();
  motion.animate(list.el, COME, { spring: 'glide' });
});
win.addEventListener('unload', () => { undress(); prefs.dispose(); }, { once: true });
