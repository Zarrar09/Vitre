// What the system leaves of the browser's sandbox (issue #420). Ubuntu and some others let only programs
// they know put a page into a space of its own, and do not know one that somebody unpacked. Firefox has
// a bar about that, which speaks of Firefox and leads to how to mend it there (off in engine/prefs).

const GUIDE = 'https://github.com/Zarrar09/Vitre/blob/main/docs/linux.md#switching-on-all-of-the-protection';

// { guide }: the page that says how to switch the rest on. Null where nothing is missing.
export function missingSandbox(win) {
  const { Services } = win;
  if (Services.appinfo.OS !== 'Linux' || Services.appinfo.name !== 'Vitre') return null;
  return Services.sysinfo.getPropertyAsBool('hasUserNamespaces') || Services.sysinfo.getPropertyAsBool('isPackagedApp') ? null : { guide: GUIDE };
}
