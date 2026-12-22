// What pages use of the computer just now (issue #240): the camera, the microphone, the screen.
// A tab's `sharing` has the names of those that are on, with a space between.

export const USES = ['camera', 'microphone', 'screen'];

export function usesOf(tab) {
  const on = tab.sharing ? tab.sharing.split(' ') : [];
  return USES.filter(use => on.includes(use));
}

// The tabs that use something, and all of what they use.
export function inUse(tabs) {
  const using = tabs.filter(t => usesOf(t).length);
  return { using, uses: USES.filter(use => using.some(t => usesOf(t).includes(use))) };
}

// The lights that tell of it, as on a phone: the camera's stands for the microphone with it.
export function lightsFor(uses) {
  return uses.filter(use => use !== 'microphone' || !uses.includes('camera'));
}

// In words: camera, microphone and screen.
export function usesText(uses) {
  return uses.length > 1 ? `${uses.slice(0, -1).join(', ')} and ${uses.at(-1)}` : uses.join('');
}
