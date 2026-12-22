// Parts that are in what leaves and in what takes its place, such as the notch's clock (issue
// #148). They go from one place to the other in one move, instead of fading out here and in
// there, so the two read as one thing changing shape.
//
// Mark a part with data-shared, the same name on both sides. Both bodies lie centred on the same
// point, which may itself be moving, so places are taken from their middle.

const parts = body => new Map([...body?.querySelectorAll('[data-shared]') ?? []].map(el => [el.dataset.shared, el]));

function placeOf(el, body) {
  const box = el.getBoundingClientRect(), rect = body.getBoundingClientRect();
  return { x: box.left + box.width / 2 - rect.left - rect.width / 2, y: box.top + box.height / 2 - rect.top - rect.height / 2, size: box.height };
}

// Where the shared parts of a body are now, also halfway through a move of their own.
export function sharedPlaces(body) {
  return new Map([...parts(body)].map(([name, el]) => [name, { el, ...placeOf(el, body) }]));
}

// Moves the parts of the new body in from the places the old one had them, and takes them out of
// the old one. Returns the parts that move.
export function travel(places, body, motion, spring) {
  const moving = [];
  for (const [name, el] of parts(body)) {
    const from = places.get(name), to = from && placeOf(el, body);
    if (!to?.size || !from.size) continue;
    from.el.style.visibility = 'hidden';
    motion?.animate(el, [
      { translate: `${from.x - to.x}px ${from.y - to.y}px`, scale: String(from.size / to.size) },
      { translate: '0px 0px', scale: '1' },
    ], { spring });
    moving.push(el);
  }
  return moving;
}

// What of a body is left to arrive by itself: its children, or what is beside a part that moves.
export function others(body, moving) {
  const holds = el => moving.some(part => el.contains(part));
  return [...body.children].filter(el => !moving.includes(el))
    .flatMap(el => (holds(el) ? [...el.children].filter(child => !holds(child)) : [el]));
}

// Small parts arrive from the middle outward, just behind the shape that uncovers them.
export function popIn(parts, motion) {
  const mid = (parts.length - 1) / 2;
  parts.forEach((el, i) => motion?.animate(el,
    [{ opacity: 0, scale: '0.5', filter: 'blur(5px)' }, { opacity: 1, scale: '1', filter: 'blur(0)' }],
    { spring: 'pop', delay: 30 + Math.abs(i - mid) * 20, fill: 'backwards' }));
}
