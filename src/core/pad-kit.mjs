// The tools of the pad (issue #112): which one is in the hand, and the colour and thickness each
// was last used with. Kept, so that the pad opens with the pen it was closed with.

import { Emitter } from './emitter.mjs';

export const KIT_KEY = 'state.padKit';
export const TOOLS = ['point', 'pen', 'marker', 'highlighter', 'eraser', 'select', 'text'];
export const COLOURS = ['ink', 'accent', 'red', 'yellow', 'green', 'blue'];
export const STEPS = ['Thin', 'Medium', 'Thick'];
const FIRST = {
  tool: 'pen', point: {},
  pen: { colour: 'ink', step: 1 }, marker: { colour: 'blue', step: 1 }, highlighter: { colour: 'yellow', step: 1 },
  eraser: { step: 1 }, select: {}, text: { colour: 'ink' },
};

export class PadKit extends Emitter {
  #prefs; #kept;

  constructor({ prefs }) {
    super('change');
    this.#prefs = prefs;
    this.#kept = { ...FIRST, ...prefs.get(KIT_KEY, null) };
    if (!TOOLS.includes(this.#kept.tool)) this.#kept.tool = FIRST.tool;
  }

  get tool() { return this.#kept.tool; }
  // Of the tool in the hand, or of another: null and 1 for one that has none.
  colourOf(tool = this.tool) { return this.#kept[tool].colour ?? null; }
  stepOf(tool = this.tool) { return this.#kept[tool].step ?? 1; }
  hasSteps(tool = this.tool) { return 'step' in this.#kept[tool]; }

  pick(tool) { if (tool !== this.tool) this.#set({ tool }); }
  colour(colour) { if (this.colourOf()) this.#set({ [this.tool]: { ...this.#kept[this.tool], colour } }); }
  nextStep() { if (this.hasSteps()) this.#set({ [this.tool]: { ...this.#kept[this.tool], step: (this.stepOf() + 1) % STEPS.length } }); }

  #set(change) {
    this.#kept = { ...this.#kept, ...change };
    this.#prefs.set(KIT_KEY, this.#kept);
    this.emit('change');
  }
}
