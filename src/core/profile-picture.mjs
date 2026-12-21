// The picture on the profile button (issue #119). One setting holds it: an emoji, one or two
// initials, or the name of a photo the browser keeps in the profile. Empty is the plain icon.

const EMOJI = /^\p{RGI_Emoji}$/v;
const INITIALS = /^[\p{L}\p{N}]{1,2}$/u;
const PHOTO = /^picture-\d+\.webp$/;

// What the setting may hold.
export const PICTURE = { test: value => EMOJI.test(value) || INITIALS.test(value) || PHOTO.test(value) };

// 'emoji', 'initials', 'photo' or 'none'.
export function pictureKind(value) {
  if (!value) return 'none';
  if (PHOTO.test(value)) return 'photo';
  if (EMOJI.test(value)) return 'emoji';
  return INITIALS.test(value) ? 'initials' : 'none';
}

// The emoji on offer, each with its name and more words to find it by.
const CHOICES = [
  ['🦊', 'Fox'], ['🐱', 'Cat', 'kitten'], ['🐶', 'Dog', 'puppy'], ['🦄', 'Unicorn', 'horse magic'], ['🐼', 'Panda', 'bear'], ['🐸', 'Frog'], ['🐧', 'Penguin', 'linux'],
  ['🦉', 'Owl', 'bird night'], ['🐻', 'Bear'], ['🐯', 'Tiger', 'cat'], ['🦁', 'Lion', 'cat'], ['🐨', 'Koala', 'bear'], ['🐰', 'Rabbit', 'bunny'], ['🐹', 'Hamster', 'mouse'],
  ['🐢', 'Turtle', 'slow'], ['🐙', 'Octopus', 'sea'], ['🐳', 'Whale', 'sea'], ['🐬', 'Dolphin', 'sea'], ['🦈', 'Shark', 'sea'], ['🐝', 'Bee', 'honey'], ['🦋', 'Butterfly', 'insect'],
  ['🐉', 'Dragon', 'fire'], ['🦖', 'Dinosaur', 'rex'], ['🦥', 'Sloth', 'slow lazy'], ['🦦', 'Otter'], ['🦔', 'Hedgehog'], ['🐺', 'Wolf', 'dog'], ['🦅', 'Eagle', 'bird'],
  ['😀', 'Smile', 'happy face grin'], ['😎', 'Cool', 'sunglasses face'], ['🤓', 'Nerd', 'glasses face'], ['😇', 'Angel', 'halo face'], ['🥳', 'Party', 'birthday face'], ['😴', 'Sleeping', 'tired face'], ['🤠', 'Cowboy', 'hat face'],
  ['👻', 'Ghost', 'spooky halloween'], ['👽', 'Alien', 'space'], ['🤖', 'Robot', 'machine'], ['👾', 'Monster', 'game pixel arcade'], ['💀', 'Skull', 'skeleton'], ['🎃', 'Pumpkin', 'halloween'], ['🥷', 'Ninja'],
  ['🌸', 'Blossom', 'flower cherry pink'], ['🌻', 'Sunflower', 'flower yellow'], ['🌹', 'Rose', 'flower red'], ['🌵', 'Cactus', 'plant desert'], ['🌿', 'Leaves', 'plant herb green'], ['🍀', 'Clover', 'luck plant green'], ['🍄', 'Mushroom', 'red'],
  ['🌙', 'Moon', 'night'], ['⭐', 'Star', 'gold'], ['☀️', 'Sun', 'day weather'], ['⚡', 'Lightning', 'bolt power'], ['🔥', 'Fire', 'hot flame'], ['🌈', 'Rainbow', 'colours'], ['❄️', 'Snowflake', 'cold winter'],
  ['🌊', 'Wave', 'sea water ocean'], ['🪐', 'Planet', 'saturn space'], ['🚀', 'Rocket', 'space'], ['🏔️', 'Mountain', 'snow'], ['🏝️', 'Island', 'beach palm'], ['🌍', 'Earth', 'world globe'], ['💎', 'Gem', 'diamond'],
  ['☕', 'Coffee', 'tea cup'], ['🍕', 'Pizza', 'food'], ['🍣', 'Sushi', 'food fish'], ['🍩', 'Doughnut', 'donut food sweet'], ['🍓', 'Strawberry', 'fruit red'], ['🍉', 'Watermelon', 'fruit'], ['🥑', 'Avocado', 'fruit green'],
  ['🎮', 'Controller', 'game play'], ['🎧', 'Headphones', 'music'], ['🎸', 'Guitar', 'music'], ['🎨', 'Palette', 'paint art'], ['📚', 'Books', 'read study'], ['⚽', 'Football', 'soccer sport ball'], ['🏀', 'Basketball', 'sport ball'],
  ['❤️', 'Red heart', 'love'], ['💙', 'Blue heart', 'love'], ['💜', 'Purple heart', 'love'], ['🖤', 'Black heart', 'love'], ['✨', 'Sparkles', 'magic'], ['👑', 'Crown', 'king queen'], ['🍁', 'Maple leaf', 'autumn'],
].map(([value, name, more = '']) => ({ value, name, words: `${name} ${more}`.toLowerCase().split(' ') }));

// The choices for what was typed: what it would be by itself, then every emoji with a word
// that starts like it. All of them when nothing was typed.
export function findPictures(text = '') {
  const typed = text.trim();
  if (!typed) return CHOICES;
  const own = ownPicture(typed);
  const wanted = typed.toLowerCase().split(/\s+/);
  const found = CHOICES.filter(c => wanted.every(w => c.words.some(word => word.startsWith(w))) && c.value !== own?.value);
  return own ? [own, ...found] : found;
}

// Any emoji pasted in, or initials. Some emoji are typed without the mark that says to draw
// them in colour.
function ownPicture(typed) {
  const emoji = [typed, `${typed}\uFE0F`].find(v => EMOJI.test(v));
  if (emoji) return CHOICES.find(c => c.value === emoji) ?? { value: emoji, name: 'This emoji' };
  const initials = [typed.toUpperCase(), typed].find(v => INITIALS.test(v));
  return initials ? { value: initials, name: `Initials ${initials}` } : null;
}
