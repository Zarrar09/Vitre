// A profile as Vitre draws it everywhere (issue #285): a pane of dark glass lit from its notch, as in
// the logo, with its name on it and its pet on top. In the window that asks which one to open, in the
// panel at the foot of the sidebar, and where one is made or changed.

import { h } from './dom.mjs';
import { pictureEl } from './picture-picker.mjs';
import { PETS } from './pet-sprites.mjs';
import { POSES, petImage } from './pet-sheet.mjs';
import { LIGHTS } from '../core/profiles.mjs';
import { pictureKind } from '../core/profile-picture.mjs';

// The pet on a pane that is lit: along the edge, a look around, and back.
const ROUND = 7600, STEP = 150;
const WALKS = [[0, 1200], [3800, 5000]], BLINKS = [2400, 6200], BLINK = 160;
const FAR = 90;             // how far it goes, in hundredths of itself

const poseAt = name => `${(POSES.indexOf(name) / (POSES.length - 1)) * 100}% 0`;

export function lightVars(light) {
  const { colours: [a, b, c], accent } = LIGHTS[light];
  return { '--vt-light-a': a, '--vt-light-b': b, '--vt-light-c': c, '--vt-light-accent': accent };
}

// The picture of a profile, to be put in something round.
export const profileFace = ({ look, photo }) => pictureEl(look.picture, { pictureUrl: () => photo }, look.pet);

// profile: { name, look, photo } (core/host.mjs). bare: only the light, for a small one.
export function profilePane(profile, { bare = false } = {}) {
  const { name, look } = profile, hasPhoto = !bare && pictureKind(look.picture) === 'photo';
  return h('span', { class: 'vt-pane', style: lightVars(look.light) },
    h('span', { class: 'vt-pane-notch' }),
    bare ? null : h('span', { class: 'vt-pane-name', dir: 'auto', text: name || '\u00a0' }),
    hasPhoto ? h('span', { class: 'vt-pane-face' }, profileFace(profile)) : null);
}

// Its pet, asleep, or null for a profile without one.
export function panePet({ look: { pet } }) {
  if (!PETS[pet]) return null;
  return h('span', { class: 'vt-pane-pet', 'aria-hidden': 'true' }, h('span', { class: 'vt-pane-pose', style: { backgroundImage: petImage(PETS[pet]), backgroundPosition: poseAt('sleep') } }));
}

// Wakes the pet of a pane up, and gives what has it sleep again. All of it is animations that the
// browser runs by itself, and with less motion it only opens its eyes.
export function wakePet(pet, motion) {
  if (!pet) return () => {};
  const pose = pet.firstElementChild;
  pose.style.backgroundPosition = poseAt('stand');
  const sleeps = () => { pose.style.backgroundPosition = poseAt('sleep'); };
  if (motion.effective !== 'full') return sleeps;
  const timing = { duration: ROUND, iterations: Infinity }, there = `translateX(${FAR}%)`;
  const at = (ms, frame) => ({ offset: ms / ROUND, ...frame });
  const [[, out], [back, home]] = WALKS;
  const running = [
    pet.animate([at(0, { transform: 'none' }), at(out, { transform: there }), at(back, { transform: there }), at(home, { transform: 'none' }), at(ROUND, { transform: 'none' })], timing),
    pose.animate(poses(at), timing),
    // It faces the way it goes.
    pose.animate([at(0, { transform: 'none', easing: 'steps(1, end)' }), at(back, { transform: 'scaleX(-1)', easing: 'steps(1, end)' }), at(home + 600, { transform: 'none' }), at(ROUND, { transform: 'none' })], timing),
  ];
  return () => { for (const run of running) run.cancel(); sleeps(); };
}

function poses(at) {
  const frames = [], show = (ms, name) => frames.push(at(ms, { backgroundPosition: poseAt(name), easing: 'steps(1, end)' }));
  for (const [from, to] of WALKS) {
    for (let ms = from, odd = true; ms < to; ms += STEP, odd = !odd) show(ms, odd ? 'step' : 'stand');
    show(to, 'stand');
  }
  for (const ms of BLINKS) { show(ms, 'blink'); show(ms + BLINK, 'stand'); }
  show(ROUND, 'stand');
  return frames.sort((a, b) => a.offset - b.offset);
}
