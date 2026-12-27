// Draws the light of the installer's window (issue #375) into engine/installer/page.
//
//   node scripts/render-installer.mjs --firefox <Firefox or Vitre folder> [--port 2835]
//
// The window is the logo (engine/branding/art/vitre.svg) come alive: dark glass, with the notch at its
// left edge throwing coloured light across it. Each beam is a picture of its own, so that scene.js can
// let them grow. The files are committed, so a build never needs this script.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ENGINE } from './engine-lib.mjs';
import { inHeadlessFirefox } from './headless-firefox.mjs';

const OUT = join(ENGINE, 'installer', 'page');
// In pixels of the window, as .beam in window.css. from: where the beams start, a little behind the notch.
// reach: where they are gone, which is inside the picture, or its edges would show.
const PICTURE = { width: 1040, height: 1060, from: { x: 80, y: 340 }, blur: 48, reach: 940 };
// The colours of the logo. up and down: how steep the two edges of a beam are.
const BEAMS = [
  { name: 'blue', colour: '79 116 255', much: 0.86, up: -0.36, down: 0.12 },
  { name: 'violet', colour: '143 107 240', much: 0.8, up: 0.04, down: 0.62 },
  { name: 'teal', colour: '43 184 180', much: 0.74, up: 0.5, down: 1.7 },
];

// Runs in the browser's chrome context.
const DRAW = `
const [beams, { width: W, height: H, from, blur, reach }] = arguments;
const win = Services.wm.getMostRecentWindow('navigator:browser') ?? Services.appShell.hiddenDOMWindow;
return beams.map(({ colour, much, up, down }) => {
  const canvas = Object.assign(win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(from.x, from.y, 0, from.x, from.y, reach);
  for (const [at, part] of [[0, 1], [0.35, 0.92], [0.7, 0.62], [0.94, 0]]) fade.addColorStop(at, 'rgb(' + colour + ' / ' + much * part + ')');
  ctx.fillStyle = fade;
  ctx.filter = 'blur(' + blur + 'px)';
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(from.x + 2 * W, from.y + 2 * W * up);
  ctx.lineTo(from.x + 2 * W, from.y + 2 * W * down);
  ctx.fill();

  // A little grain, so that the light does not fall into bands.
  const picture = ctx.getImageData(0, 0, W, H), d = picture.data;
  let state = 7;
  for (let i = 3; i < d.length; i += 4) {
    state = (state * 1664525 + 1013904223) >>> 0;
    if (d[i]) d[i] += (state / 2 ** 32 - 0.5) * 3;
  }
  ctx.putImageData(picture, 0, 0);
  return canvas.toDataURL('image/png').split(',')[1];
});`;

const { values } = parseArgs({ options: { firefox: { type: 'string' }, port: { type: 'string', default: '2835' } } });
try {
  await inHeadlessFirefox({ folder: values.firefox, port: Number(values.port) }, async client => {
    const pictures = await client.run(DRAW, { args: [BEAMS, PICTURE], timeout: 60000 });
    BEAMS.forEach(({ name }, i) => {
      const picture = Buffer.from(pictures[i], 'base64');
      writeFileSync(join(OUT, `light-${name}.png`), picture);
      console.log(`wrote light-${name}.png, ${Math.round(picture.length / 1024)} KB`);
    });
  });
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
