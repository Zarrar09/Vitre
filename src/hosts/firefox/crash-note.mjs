// What this computer says about itself for a note that Vitre crashed, and the way it goes
// (src/core/crash-note.mjs). Nothing of it happens before somebody presses for it.

import { crashNote } from '../../core/crash-note.mjs';

const WINDOWS_11 = 22000;   // its first build
const TO = 'vitre.crashNotes';   // the address, or nothing for no such button

function system() {
  const say = name => { try { return Services.sysinfo.getProperty(name); } catch { return ''; } };
  if (Services.appinfo.OS === 'WINNT') return `Windows ${say('build') >= WINDOWS_11 ? 11 : 10} (${say('build')})`;
  const desktop = Services.env.get('XDG_CURRENT_DESKTOP').split(':').pop();
  return [say('distroDesc') || Services.appinfo.OS, desktop].filter(Boolean).join(', ');
}

function graphics() {
  try { return Cc['@mozilla.org/gfx/info;1'].getService(Ci.nsIGfxInfo).adapterDescription; } catch { return ''; }
}

// { note, send() }, or null where there is nobody to send it to. send() rejects when it did not arrive.
// win: a window of the browser, as the page itself may not ask the internet for anything.
export function crashNoteFrom(win, { tabs, again }) {
  const to = Services.prefs.getStringPref(TO, '');
  if (!to) return null;
  const note = crashNote({ version: Services.prefs.getStringPref('vitre.version', ''), system: system(), graphics: graphics(), tabs, again });
  return {
    note,
    async send() {
      const answer = await win.fetch(to, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(note), credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' });
      if (!answer.ok) throw new Error(`The note was answered with ${answer.status}`);
    },
  };
}
