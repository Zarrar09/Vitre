// Vitre for Linux as people use it: with a real mouse, other programs beside it, odd names and bad luck.
// Only for a machine that is nobody's, on a desktop (.github/desktop.sh).
//
//   node scripts/people/run.mjs FOLDER PICTURES PART …     FOLDER: an unpacked Vitre. PART: a file beside this one
import { resolve } from 'node:path';
import { keepPicturesIn, result, say } from './person.mjs';

if (!process.env.CI) { console.error('This takes over the mouse and ends programs. Set CI=1 if that is meant.'); process.exit(2); }
const [folder, pictures, ...parts] = process.argv.slice(2);
process.env.PEOPLE_PICTURES = resolve(pictures);
keepPicturesIn(resolve(pictures));
for (const part of parts) {
  console.log(`== ${part}`);
  try { await (await import(`./${part}.mjs`)).default({ folder: resolve(folder) }); } catch (e) { say(false, `${part} runs to its end`, e.stack); }
}
process.exit(result());
