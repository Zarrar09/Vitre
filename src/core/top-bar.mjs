// What the optional top bar shows and in which order (issue #51). It is kept as one line of text,
// "spaces navigate -newTab title": a minus says that an item is not shown, and where it goes when
// it is. Pure.

// In the order they come in at first.
export const BAR_ITEMS = {
  spaces: 'Spaces', navigate: 'Back, forward, reload', newTab: 'New tab',
  title: 'Page title',
  search: 'Search', bookmarks: 'Bookmarks', count: 'Tab count', clock: 'Clock', window: 'Window buttons',
};
export const DEFAULT_ITEMS = 'spaces navigate -newTab title -search -bookmarks count clock window';

const MIDDLE = 'title';   // also while it is not shown, the others are left or right of it

// Returns [{ name, shown }] with every item once, whatever the text says.
export function readItems(text) {
  const items = [];
  const add = (name, shown) => { if (Object.hasOwn(BAR_ITEMS, name) && !items.some(i => i.name === name)) items.push({ name, shown }); };
  for (const word of text.split(' ')) add(word.replace(/^-/, ''), !word.startsWith('-'));
  for (const name of Object.keys(BAR_ITEMS)) add(name, false);
  return items;
}

export const writeItems = items => items.map(({ name, shown }) => (shown ? name : `-${name}`)).join(' ');

export const toggleItem = (items, name) => items.map(i => (i.name === name ? { ...i, shown: !i.shown } : i));

// to: its place among all of them, shown or not.
export function moveItem(items, name, to) {
  const item = items.find(i => i.name === name), rest = items.filter(i => i !== item);
  rest.splice(Math.max(0, to), 0, item);
  return rest;
}

// The names of those shown, by where they are: { left, middle, right }.
export function sidesOf(items) {
  const at = items.findIndex(i => i.name === MIDDLE), names = some => some.filter(i => i.shown).map(i => i.name);
  return { left: names(items.slice(0, at)), middle: names([items[at]]), right: names(items.slice(at + 1)) };
}
