// What everything that changes tells the rest with: on() adds a listener and returns a function
// that takes it off again.
//
// A source names its events when it is made, as in new Emitter('change', 'list'). A name it does
// not have is an error, since a listener for a misspelled event would wait for ever. With no
// names any will do, for events that are keys, as those of the settings are.
export class Emitter {
  #listeners;
  #named;

  constructor(...names) {
    this.#named = names.length > 0;
    this.#listeners = new Map(names.map(name => [name, new Set()]));
  }

  #of(name) {
    const set = this.#listeners.get(name);
    if (!set && this.#named) throw new Error(`There is no event ${name}, only ${[...this.#listeners.keys()].join(', ')}`);
    return set;
  }

  on(name, fn) {
    let set = this.#of(name);
    if (!set) this.#listeners.set(name, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  emit(name, detail) {
    const set = this.#of(name);
    if (!set) return;
    for (const fn of [...set]) fn(detail);
  }
}
