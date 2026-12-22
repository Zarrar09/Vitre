// Spaces (issue #164): separate sets of tabs in one window, one of them on screen. This is the
// list itself, as plain state with a function for each change, so it can be tested and saved as
// it is. Which tabs are in which space is the host's to keep (src/hosts/firefox/spaces.mjs).
//
//   { list: [{ id, name }], current: id }      there is always at least one

export const MAX_SPACES = 8;
const LONGEST_NAME = 40;

const freshId = list => `s${1 + Math.max(0, ...list.map(s => Number(/^s(\d+)$/.exec(s.id)?.[1]) || 0))}`;
const cleanName = name => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, LONGEST_NAME);

export const firstSpaces = () => ({ list: [{ id: 's1', name: 'Space 1' }], current: 's1' });

// Saved state as it can be used, whatever was in it.
export function readSpaces(saved) {
  const seen = new Set();
  const list = (Array.isArray(saved?.list) ? saved.list : []).filter(s => {
    const ok = typeof s?.id === 'string' && /^s\d+$/.test(s.id) && !seen.has(s.id);
    if (ok) seen.add(s.id);
    return ok;
  }).slice(0, MAX_SPACES).map((s, i) => ({ id: s.id, name: cleanName(s.name) || `Space ${i + 1}` }));
  if (!list.length) return firstSpaces();
  return { list, current: list.some(s => s.id === saved.current) ? saved.current : list[0].id };
}

export const hasSpace = (state, id) => state.list.some(s => s.id === id);

// Adds a space at the end. The state is returned as it was when there is no room.
export function addSpace(state, name) {
  if (state.list.length >= MAX_SPACES) return state;
  const id = freshId(state.list);
  const names = new Set(state.list.map(s => s.name));
  let n = state.list.length + 1;
  while (names.has(`Space ${n}`)) n++;
  return { ...state, list: [...state.list, { id, name: cleanName(name) || `Space ${n}` }] };
}

export function renameSpace(state, id, name) {
  const clean = cleanName(name);
  return clean ? { ...state, list: state.list.map(s => (s.id === id ? { ...s, name: clean } : s)) } : state;
}

// The space next to one: where its tabs go when it is removed.
export function neighbourOf(state, id) {
  const at = state.list.findIndex(s => s.id === id);
  return state.list[at - 1]?.id ?? state.list[at + 1]?.id ?? null;
}

// The last one stays.
export function removeSpace(state, id) {
  const to = neighbourOf(state, id);
  if (!to || !hasSpace(state, id)) return state;
  return { list: state.list.filter(s => s.id !== id), current: state.current === id ? to : state.current };
}

// The space a step away (1 or -1), or null at an end. round: go on at the other end.
export function spaceBeside(state, step, { round = false } = {}) {
  const count = state.list.length;
  const at = state.list.findIndex(s => s.id === state.current) + step;
  if (count < 2) return null;
  return state.list[round ? (at + count) % count : at]?.id ?? null;
}
