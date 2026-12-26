// What a person takes from the page in front, and where it flies to (flight.mjs): the notch, or the
// menu button while only the sidebar is there. A picture of the page, which the notch says was copied
// (issue #303), and a file whose download starts (issue #307). Each has a switch of its own.

import { fileKind } from '../core/downloads.mjs';
import { Flight } from './flight.mjs';
import { icon } from './icon.mjs';

const FILE_SIZE = 56;

// vitre: what is mounted, for its dock and its notch. Returns what undoes it.
export function wirePageFlights({ root, host, settings, motion, vitre, menuBtn }) {
  const { dock, island } = vitre, { screenshots, downloads } = host;
  const { notch } = dock;
  const flight = new Flight({ root, goal: () => (dock.aside ? null : dock.showsNotch ? notch : menuBtn) });
  const behind = key => motion.behind(() => settings.get(key));

  if (screenshots) {
    const own = behind('motion.screenshots');
    screenshots.onKept(({ way, picture, box }) => {
      const tells = way === 'copy' && dock.showsNotch && island.tells;
      flight.fly({ what: picture, look: 'picture', box, motion: own }).then(() => {
        if (!tells) return;
        island.copied();
        flight.say('Screenshot copied');
      });
      return tells;
    });
  }

  if (!downloads) return () => flight.stop();
  const own = behind('motion.downloads');
  const off = downloads.on('start', async ({ name }) => {
    // A picture that is saved is a download too, and flies as the picture.
    if (own.effective !== 'full' || flight.isUp || screenshots?.saving) return;
    const at = await host.pointer?.() ?? { x: root.clientWidth / 2, y: root.clientHeight / 2 };
    const box = { left: at.x - FILE_SIZE / 2, top: at.y - FILE_SIZE / 2, width: FILE_SIZE, height: FILE_SIZE };
    flight.fly({ what: icon(fileKind(name)), look: 'file', box, motion: own });
  });
  return () => { off(); flight.stop(); };
}
