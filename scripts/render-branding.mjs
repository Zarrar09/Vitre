// Renders Vitre's branding images from the SVG sources in engine/branding/art into
// engine/branding/vitre, where the import copies them over Firefox's unofficial branding.
//
//   node scripts/render-branding.mjs --firefox <Firefox or Vitre folder> [--port 2835]
//
// A headless Firefox draws each SVG onto a canvas at the exact size, which keeps the alpha
// channel and the vector sharpness at 16 pixels. This script then packs the pixels into the
// formats Windows wants: .ico for the app, window and installer icons, 24 bit .bmp for the
// installer pictures.
// The rendered files are committed, so a build never needs this script. Rerun it after
// changing the art.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawn, execFileSync } from 'node:child_process';
import { ENGINE } from './engine-lib.mjs';
import { firefoxBinary, QUIET_PREFS, launchArgs } from './dev-profile.mjs';
import { Marionette, portInUse } from './marionette.mjs';

const ART = join(ENGINE, 'branding', 'art');
const OUT = join(ENGINE, 'branding', 'vitre');
const SMALL = 32;   // up to this many pixels the simpler drawing is used

// The inside of an SVG document, for nesting it in another one.
export function svgInner(svg) {
  const open = svg.indexOf('>', svg.indexOf('<svg'));
  return svg.slice(open + 1, svg.lastIndexOf('</svg>'));
}

// The mark placed at x, y with a size, inside a larger picture. Its gradient ids are
// prefixed so they cannot clash with the picture's own.
export function placeMark(svg, x, y, size, prefix = 'm') {
  const inner = svgInner(svg).replace(/id="(\w+)"/g, `id="${prefix}-$1"`).replace(/url\(#(\w+)\)/g, `url(#${prefix}-$1)`);
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 256 256">${inner}</svg>`;
}

// A picture with a background and the mark, for the installer, the about dialog and the
// Start menu tiles (background 'none' keeps it transparent).
export function scene(mark, { width, height, x, y, size, background }) {
  const bg = background === 'none' ? '' : background === 'white'
    ? '<rect width="100%" height="100%" fill="#ffffff"/>'
    : `<defs><linearGradient id="scene" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbfbfd"/><stop offset="1" stop-color="#d8d8dc"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#scene)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${bg}${placeMark(mark, x, y, size)}</svg>`;
}

// The word Vitre for the about dialog, coloured by the page through context-fill.
export function wordmark() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 372 99">
  <text x="0" y="82" font-family="Segoe UI Variable Display, Segoe UI, system-ui, sans-serif" font-size="100" font-weight="600" letter-spacing="2" fill="context-fill">Vitre</text>
</svg>
`;
}

// Windows .ico. Sizes up to 128 are stored as 32 bit bitmaps, which every part of Windows
// reads; 256 is stored as PNG, as Windows expects for that size.
// images: [{ size, rgba }] or [{ size, png }] for 256.
export function icoFile(images) {
  const entries = images.map(img => ({ size: img.size, data: img.size >= 256 ? img.png : dib(img.size, img.rgba) }));
  const header = Buffer.alloc(6 + 16 * entries.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  let offset = header.length;
  entries.forEach((e, i) => {
    const at = 6 + 16 * i;
    header.writeUInt8(e.size >= 256 ? 0 : e.size, at);
    header.writeUInt8(e.size >= 256 ? 0 : e.size, at + 1);
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(e.data.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += e.data.length;
  });
  return Buffer.concat([header, ...entries.map(e => e.data)]);
}

// One icon image as a device independent bitmap: a header with twice the height, BGRA rows
// from the bottom up, then an all clear AND mask (the alpha channel does the masking).
function dib(size, rgba) {
  if (rgba.length !== size * size * 4) throw new Error(`Expected ${size}x${size} RGBA pixels`);
  const head = Buffer.alloc(40);
  head.writeUInt32LE(40, 0);
  head.writeInt32LE(size, 4);
  head.writeInt32LE(size * 2, 8);
  head.writeUInt16LE(1, 12);
  head.writeUInt16LE(32, 14);
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = ((size - 1 - y) * size + x) * 4;
      const d = (y * size + x) * 4;
      pixels[d] = rgba[s + 2];
      pixels[d + 1] = rgba[s + 1];
      pixels[d + 2] = rgba[s];
      pixels[d + 3] = rgba[s + 3];
    }
  }
  const maskRow = Math.ceil(size / 32) * 4;
  return Buffer.concat([head, pixels, Buffer.alloc(maskRow * size)]);
}

// A 24 bit Windows bitmap, the format NSIS takes for installer images. Transparent pixels
// are blended over white.
export function bmpFile(width, height, rgba) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const size = 54 + row * height;
  const out = Buffer.alloc(size);
  out.write('BM', 0, 'ascii');
  out.writeUInt32LE(size, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(width, 18);
  out.writeInt32LE(height, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * height, 34);
  out.writeInt32LE(2835, 38);
  out.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const s = ((height - 1 - y) * width + x) * 4;
      const a = rgba[s + 3] / 255;
      const d = 54 + y * row + x * 3;
      out[d] = Math.round(rgba[s + 2] * a + 255 * (1 - a));
      out[d + 1] = Math.round(rgba[s + 1] * a + 255 * (1 - a));
      out[d + 2] = Math.round(rgba[s] * a + 255 * (1 - a));
    }
  }
  return out;
}

// Every file this script writes, relative to engine/branding/vitre. Names and sizes follow
// browser/branding/unofficial. macOS art (icns, dmg background) is left for later.
// smallMark is the drawing for sizes up to SMALL pixels.
export function plan(mark, privateMark, smallMark = mark) {
  const png = (file, svg, size) => ({ file, kind: 'png', svg, width: size, height: size });
  const at = size => (size <= SMALL ? smallMark : mark);
  return [
    ...[16, 22, 24, 32, 48, 64, 128, 256].map(s => png(`default${s}.png`, at(s), s)),
    ...['firefox.ico', 'firefox64.ico', 'document.ico'].map(file => ({ file, kind: 'ico', svg: at, sizes: [16, 32, 48, 256] })),
    ...['newtab.ico', 'newwindow.ico'].map(file => ({ file, kind: 'ico', svg: at, sizes: [16, 32] })),
    { file: 'pbmode.ico', kind: 'ico', svg: () => privateMark, sizes: [256] },
    { file: 'setup.ico', kind: 'ico', svg: at, sizes: [16, 32, 48, 256] },
    png('VisualElements_150.png', mark, 300),
    png('VisualElements_70.png', mark, 142),
    png('PrivateBrowsing_150.png', privateMark, 300),
    png('PrivateBrowsing_70.png', privateMark, 142),
    png('content/about-logo.png', mark, 192),
    png('content/about-logo@2x.png', mark, 384),
    png('content/about-logo-private.png', privateMark, 192),
    png('content/about-logo-private@2x.png', privateMark, 384),
    { file: 'content/about.png', kind: 'png', svg: scene(mark, { width: 300, height: 236, x: 86, y: 54, size: 128 }), width: 300, height: 236 },
    { file: 'wizWatermark.bmp', kind: 'bmp', svg: scene(mark, { width: 164, height: 314, x: 32, y: 72, size: 100 }), width: 164, height: 314 },
    { file: 'wizHeader.bmp', kind: 'bmp', svg: scene(mark, { width: 150, height: 57, x: 99, y: 6, size: 45, background: 'white' }), width: 150, height: 57 },
    { file: 'wizHeaderRTL.bmp', kind: 'bmp', svg: scene(mark, { width: 150, height: 57, x: 6, y: 6, size: 45, background: 'white' }), width: 150, height: 57 },
    ...msixAssets(mark),
    { file: 'content/about-logo.svg', kind: 'text', text: mark },
    { file: 'content/about-wordmark.svg', kind: 'text', text: wordmark() },
    { file: 'content/firefox-wordmark.svg', kind: 'text', text: wordmark() },
  ];
}

// The tiles and logos of an MSIX package, at the sizes browser/branding/unofficial/msix has.
// Tiles show the mark at half their height, logos fill their square.
export function msixAssets(mark) {
  const tile = (name, w, h) => ({ file: `msix/Assets/${name}`, kind: 'png', width: w, height: h,
    svg: scene(mark, { width: w, height: h, x: (w - h / 2) / 2, y: h / 4, size: h / 2, background: 'none' }) });
  const logo = (name, size) => ({ file: `msix/Assets/${name}`, kind: 'png', svg: mark, width: size, height: size });
  return [
    tile('SmallTile.scale-200.png', 142, 142),
    tile('MedTile.scale-200.png', 300, 300),
    tile('Square150x150Logo.scale-200.png', 300, 300),
    tile('LargeTile.scale-200.png', 620, 620),
    tile('Wide310x150Logo.scale-200.png', 620, 300),
    logo('Square44x44Logo.scale-200.png', 88),
    logo('Square44x44Logo.targetsize-256.png', 256),
    logo('Square44x44Logo.altform-unplated_targetsize-256.png', 256),
    logo('Square44x44Logo.altform-lightunplated_targetsize-256.png', 256),
    logo('StoreLogo.scale-200.png', 100),
    logo('Document44x44.png', 44),
  ];
}

// Runs in the browser's chrome context: draws an SVG at a size and returns its pixels.
const RASTERIZE = `
const [svg, width, height] = arguments;
const win = Services.wm.getMostRecentWindow('navigator:browser') ?? Services.appShell.hiddenDOMWindow;
const doc = win.document;
const img = new win.Image(width, height);
img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
await img.decode();
const canvas = doc.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
canvas.width = width;
canvas.height = height;
const ctx = canvas.getContext('2d');
ctx.drawImage(img, 0, 0, width, height);
const rgba = ctx.getImageData(0, 0, width, height).data;
let bin = '';
for (let i = 0; i < rgba.length; i += 0x8000) bin += String.fromCharCode.apply(null, rgba.subarray(i, i + 0x8000));
return { rgba: btoa(bin), png: canvas.toDataURL('image/png').split(',')[1] };`;

async function main() {
  const { values } = parseArgs({ options: { firefox: { type: 'string' }, port: { type: 'string', default: '2835' } } });
  const exe = values.firefox && firefoxBinary(resolve(values.firefox));
  if (!exe) {
    console.error('Pass --firefox <folder> with a Firefox or Vitre build in it.');
    process.exit(2);
  }
  const port = Number(values.port);
  if (await portInUse(port)) {
    console.error(`Something already listens on port ${port}. Pick another --port.`);
    process.exit(2);
  }
  const mark = readFileSync(join(ART, 'vitre.svg'), 'utf8');
  const privateMark = readFileSync(join(ART, 'vitre-private.svg'), 'utf8');
  const smallMark = readFileSync(join(ART, 'vitre-small.svg'), 'utf8');
  const profile = mkdtempSync(join(tmpdir(), 'vitre-render-'));
  writeFileSync(join(profile, 'user.js'), `${QUIET_PREFS}\nuser_pref("marionette.port", ${port});\n`);
  const child = spawn(exe, launchArgs(profile, ['-marionette', '-remote-allow-system-access', '-headless']), { stdio: 'ignore', env: { ...process.env, MOZ_CRASHREPORTER_DISABLE: '1' } });
  let exited = false;
  child.once('exit', () => { exited = true; });
  let client = null;
  try {
    client = await Marionette.connectRetry(port, { timeout: 120000, alive: () => !exited });
    await client.newSession({});
    await client.setContext('chrome');
    const draw = async (svg, w, h) => {
      const r = await client.run(RASTERIZE, { args: [svg, w, h], timeout: 60000 });
      return { rgba: Buffer.from(r.rgba, 'base64'), png: Buffer.from(r.png, 'base64') };
    };
    for (const item of plan(mark, privateMark, smallMark)) {
      const file = join(OUT, item.file);
      mkdirSync(dirname(file), { recursive: true });
      if (item.kind === 'text') writeFileSync(file, item.text);
      else if (item.kind === 'png') writeFileSync(file, (await draw(item.svg, item.width, item.height)).png);
      else if (item.kind === 'bmp') writeFileSync(file, bmpFile(item.width, item.height, (await draw(item.svg, item.width, item.height)).rgba));
      else if (item.kind === 'ico') {
        const images = [];
        for (const size of item.sizes) images.push({ size, ...(await draw(item.svg(size), size, size)) });
        writeFileSync(file, icoFile(images));
      }
      console.log(`wrote ${item.file}`);
    }
  } finally {
    if (client) {
      await Promise.race([client.send('Marionette:Quit', { flags: ['eForceQuit'] }).catch(() => {}), new Promise(r => setTimeout(r, 10000))]);
      await client.close().catch(() => {});
    }
    for (let i = 0; i < 40 && !exited; i++) await new Promise(r => setTimeout(r, 250));
    if (!exited && process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* gone */ } }
    else if (!exited) child.kill('SIGKILL');
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
