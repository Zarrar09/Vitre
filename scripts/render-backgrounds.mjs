// Draws the pictures that come with Vitre as backgrounds into src/ui/backgrounds.
//
//   node scripts/render-backgrounds.mjs --firefox <Firefox or Vitre folder> [--port 2835]
//
// A headless Firefox draws them onto a canvas from the numbers below, so they are Vitre's own
// and can be drawn again at any size. The files are committed, so a build never needs this
// script. Rerun it after changing a drawing.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT } from './engine-lib.mjs';
import { inHeadlessFirefox } from './headless-firefox.mjs';

const OUT = join(ROOT, 'src', 'ui', 'backgrounds');
const WIDTH = 2560, HEIGHT = 1600, QUALITY = 0.93;

// Mist: rows of mountains one behind the other at dawn, paler the further away, with fog between
// them. Heights and sizes are parts of the picture's height, colours go from a row's peaks down.
const MIST = {
  seed: 19,
  sky: ['#74808b', '#7f8790', '#8f9498', '#9fa19f', '#a9a8a2'],
  sun: { x: 0.69, y: 0.52, size: 0.6, colour: '200 189 172' },
  rows: [
    { at: 0.52, tall: 0.3, peaks: 4, colours: ['#b2b4b7', '#bdbdbe'], fog: 0.5 },
    { at: 0.6, tall: 0.3, peaks: 5, colours: ['#999ba1', '#a3a5aa'], fog: 0.4 },
    { at: 0.68, tall: 0.34, peaks: 5, colours: ['#80858a', '#898c95'], fog: 0.36 },
    { at: 0.77, tall: 0.36, peaks: 6, colours: ['#6c7075', '#707583'], fog: 0.34 },
    { at: 0.86, tall: 0.28, peaks: 6, colours: ['#5d6066', '#555a68'], fog: 0.26 },
    { at: 0.93, tall: 0.34, peaks: 5, colours: ['#5a5a5c', '#3c3f44'], fog: 0 },
  ],
};

// Runs in the browser's chrome context: draws the mountains and returns them as a WebP picture.
const DRAW = `
const [{ seed, sky, sun, rows }, W, H, quality] = arguments;
const win = Services.wm.getMostRecentWindow('navigator:browser') ?? Services.appShell.hiddenDOMWindow;
const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
canvas.width = W; canvas.height = H;
const ctx = canvas.getContext('2d');

let state = seed;
const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 2 ** 32; };
const fill = (style, path) => { ctx.fillStyle = style; if (path) ctx.fill(path); else ctx.fillRect(0, 0, W, H); };
const down = (from, to, colours) => {
  const g = ctx.createLinearGradient(0, from, 0, to);
  colours.forEach((c, i) => g.addColorStop(i / (colours.length - 1), c));
  return g;
};

// A smooth line through random heights, n of them across the picture, from 0 to 1.
const wave = n => {
  const points = Array.from({ length: Math.ceil(n) + 4 }, random), shift = random();
  return x => {
    const at = x * n + shift, i = Math.floor(at), t = at - i, s = t * t * (3 - 2 * t);
    return points[i] * (1 - s) + points[i + 1] * s;
  };
};
// Peaks with steep sides, and smaller and smaller crags on them.
const ridge = ({ at, tall, peaks }) => {
  const parts = [[wave(peaks), 0.5], [wave(peaks * 2.6), 0.3], [wave(peaks * 6), 0.13], [wave(peaks * 13), 0.055], [wave(peaks * 29), 0.015]];
  return x => H * (at + tall / 2 - tall * 1.2 * parts.reduce((sum, [w, much]) => sum + much * w(x), 0));
};
const outline = (line, lift = 0) => {
  const path = new win.Path2D();
  path.moveTo(-200, H + 200);
  for (let x = -200; x <= W + 200; x += 3) path.lineTo(x, line(Math.min(1.05, Math.max(0, x / W))) + lift);
  path.lineTo(W + 200, H + 200);
  path.closePath();
  return path;
};

fill(down(0, H * 0.62, sky));
ctx.save();
ctx.translate(sun.x * W, sun.y * H);
ctx.scale(1.5, 1);
const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, sun.size * H);
for (const [at, much] of [[0, 0.85], [0.25, 0.6], [0.6, 0.2], [1, 0]]) glow.addColorStop(at, 'rgb(' + sun.colour + ' / ' + much + ')');
ctx.fillStyle = glow;
ctx.fillRect(-W, -H, 2 * W, 2 * H);
ctx.restore();

const lines = rows.map(ridge);
rows.forEach((row, i) => {
  const path = outline(lines[i]);
  fill(down(H * (row.at - row.tall / 2), H * (row.at + row.tall), row.colours), path);
  if (!row.fog) return;
  // Fog gathers in front of a row, over the shape of the next one, and drifts along its slopes.
  // It stays off the sky.
  const drift = wave(3.5), under = lines[i + 1];
  const bank = x => (lines[i](x) + under(x)) / 2 + H * (0.05 + 0.1 * (drift(x) - 0.5));
  ctx.save();
  ctx.clip(path);
  ctx.filter = 'blur(' + Math.round(H * 0.022) + 'px)';
  fill('rgb(196 196 194 / ' + row.fog * 0.62 + ')', outline(under, -H * 0.03));
  ctx.strokeStyle = 'rgb(198 197 194 / ' + row.fog + ')';
  ctx.lineWidth = H * 0.05;
  ctx.stroke(outline(bank));
  ctx.restore();
});

// A little grain, so that the soft slopes do not fall into bands.
const picture = ctx.getImageData(0, 0, W, H), d = picture.data;
for (let i = 0; i < d.length; i += 4) {
  const g = (random() + random() - 1) * 3;
  d[i] += g; d[i + 1] += g; d[i + 2] += g;
}
ctx.putImageData(picture, 0, 0);
return canvas.toDataURL('image/webp', quality).split(',')[1];`;

const { values } = parseArgs({ options: { firefox: { type: 'string' }, port: { type: 'string', default: '2835' } } });
try {
  await inHeadlessFirefox({ folder: values.firefox, port: Number(values.port) }, async client => {
    const picture = Buffer.from(await client.run(DRAW, { args: [MIST, WIDTH, HEIGHT, QUALITY], timeout: 60000 }), 'base64');
    mkdirSync(OUT, { recursive: true });
    writeFileSync(join(OUT, 'mist.webp'), picture);
    console.log(`wrote mist.webp, ${Math.round(picture.length / 1024)} KB`);
  });
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
