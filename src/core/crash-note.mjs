// What somebody may send after Vitre closed by accident (issue #444): only when they press for it, and
// only what these words say, which stand beside the button. No page, no name, and no number that would
// tell one Vitre from another.

const LONGEST = 80;   // of what the computer says about itself

const plain = text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, LONGEST);

// The note, as it is sent. graphics: the name of the card. tabs: how many were open. again: it closed
// soon after it had come back.
export function crashNote({ version, system, graphics, tabs, again = false }) {
  return { version: plain(version), system: plain(system), graphics: plain(graphics), tabs: Math.max(0, Math.round(tabs) || 0), again: !!again };
}

// The same for a person to read.
export const wordsOf = ({ version, system, graphics, tabs, again }) => [
  `Vitre ${version}`.trim(), system, graphics, `${tabs} tab${tabs === 1 ? '' : 's'}`, again ? 'twice in a row' : ''].filter(Boolean).join(', ');
