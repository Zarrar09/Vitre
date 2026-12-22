// Vitre's own icons in packs, icons from SVG files, and icons given to sites (issue #59).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICONS, VIEWBOX } from '../src/ui/icons.mjs';
import { FILLED } from '../src/ui/icons-filled.mjs';
import { ICONS as SOURCES, filledOf } from '../scripts/fluent-icons.mjs';
import { PACKS, iconNameOf, packDrawing, packFile, readPackFile } from '../src/core/icon-packs.mjs';
import { LARGEST_FILE, cleanDrawing, readSvg, svgText } from '../src/core/svg-icon.mjs';
import { cleanGiven, givenKind, iconSiteOf } from '../src/core/given-icons.mjs';

const svg = (inside, attributes = 'viewBox="0 0 24 24"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${inside}</svg>`;
const SETS = { box: VIEWBOX, outline: ICONS, filled: FILLED };

test('every icon can be drawn in every pack, and the filled set matches the generator', () => {
  assert.deepEqual(Object.keys(FILLED).sort(), Object.keys(filledOf(SOURCES)).sort());
  for (const pack of Object.keys(PACKS)) for (const name of Object.keys(ICONS)) assert.ok(cleanDrawing(packDrawing(name, pack, SETS)), `${name} in ${pack}`);
  assert.deepEqual(packDrawing('nothing', 'outline', SETS), packDrawing('dot', 'outline', SETS), 'an unknown name is a dot');
});

test('a two-tone icon is its filled drawing, soft, under its outline', () => {
  const { shapes } = packDrawing('home', 'twotone', SETS);
  assert.deepEqual(shapes.map(([, { d }]) => d), [...FILLED.home, ...ICONS.home]);
  assert.deepEqual(shapes.map(([, { opacity }]) => opacity), [...FILLED.home.map(() => '0.3'), ...ICONS.home.map(() => undefined)]);
});

test('icons that tell something apart by being filled stay outlines', () => {
  assert.ok(!('maximize' in FILLED), 'and so does a window button');
  for (const name of ['star', 'shield']) {
    assert.ok(`${name}Filled` in ICONS);
    assert.deepEqual(packDrawing(name, 'filled', SETS), packDrawing(name, 'outline', SETS));
  }
});

test('an SVG is read as shapes, with what its groups, style and classes say', () => {
  const stroked = readSvg(svg('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', 'width="24" height="24" fill="none" stroke="#123" stroke-width="2px"'));
  assert.equal(stroked.box, '0 0 24 24');
  assert.deepEqual(stroked.shapes[0], ['circle', { cx: '11', cy: '11', r: '8', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }]);
  const styled = readSvg(svg('<defs><style>.a{fill:none;stroke:red}.b{fill:url(#g)}</style></defs><g transform="scale(2)" opacity="0.5"><path class="a" d="M0 0h1"/><rect class="b" width="4" height="4" opacity="0.5"/></g><path style="fill:none;stroke:blue" d="M1 1h1"/>'));
  assert.deepEqual(styled.shapes, [
    ['path', { d: 'M0 0h1', fill: 'none', stroke: 'currentColor', opacity: '0.5', transform: 'scale(2)' }],
    ['rect', { width: '4', height: '4', opacity: '0.25', transform: 'scale(2)' }],
    ['path', { d: 'M1 1h1', fill: 'none', stroke: 'currentColor' }],
  ]);
  assert.equal(readSvg(svg('<path fill="none" d="M0 0h24v24H0z"/><path d="M1 1h2v2z"/>')).shapes.length, 1, 'the empty box around an icon is left out');
  assert.deepEqual(readSvg(svgText(stroked)), stroked, 'and it is the same when written and read again');
});

test('nothing of an SVG but its shapes gets through', () => {
  const { shapes } = readSvg(svg('<script>alert(1)</script><title><path d="M9 9"/></title><path onclick="alert(1)" id="x" href="https://example.com" d="M1 1h2v2z"/>'));
  assert.deepEqual(shapes, [['path', { d: 'M1 1h2v2z' }]]);
  for (const [bad, reason] of [
    ['', /not an SVG/], ['<html><p>hi</p></html>', /not an SVG/], [svg(''), /nothing to draw/], [svg('<path d="M1 1"/>', ''), /how large/],
    [svg('<image href="https://example.com/x.png"/>'), /<image>/], [svg('<text>a</text>'), /<text>/], [svg('<use href="#a"/>'), /<use>/],
    [svg('<path d="M1 1 url(x)"/>'), /cannot have d=/], [svg('<path transform="url(x)" d="M1 1h2"/>'), /transform/],
    [svg('<!-- <path d="M1 1h2v2z"/>'), /missing/], ['x'.repeat(LARGEST_FILE + 1), /too detailed/], [svg('<path d="M1 1h2v2z"/>'.repeat(300)), /too detailed/],
  ]) assert.throws(() => readSvg(bad), { reason }, bad.slice(0, 60));
});

test('a file made to be slow is refused at once', () => {
  const many = (text, n) => text.repeat(n);
  for (const slow of [
    svg(`<polygon points="${many('1', 150_000)}x"/>`), svg(`<circle r="${many('1', 150_000)}x"/>`), svg(`<path transform="${many('scale(1) ', 15_000)}x" d="M0 0h1"/>`),
    svg(`<path transform="${many(' ', 150_000)}x" d="M0 0h1"/>`), `${many('<!--', 45_000)}>`, `<svg${many(' ', 180_000)}<>`, svg(`<style>${many('a', 150_000)}</style>`),
  ]) {
    const start = performance.now();
    assert.throws(() => readSvg(slow));
    assert.ok(performance.now() - start < 500, `${slow.slice(0, 40)} took ${Math.round(performance.now() - start)} ms`);
  }
});

test('an icon pack opens as it was saved, without what will not do', () => {
  const names = Object.keys(ICONS), search = readSvg(svg('<path d="M1 1h2v2z"/>'));
  const file = JSON.parse(JSON.stringify(packFile({ pack: 'filled', own: { search } })));
  assert.deepEqual(readPackFile(file, names), { pack: 'filled', own: { search }, left: 0 });
  Object.assign(file.icons, { nothing: search, home: { box: '0 0 1 1', shapes: [['image', { href: 'x' }]] }, star: { box: '0 0 1 1', shapes: [['path', { d: 'M0 0', onload: 'x' }]] }, constructor: search });
  assert.deepEqual(readPackFile(file, names), { pack: 'filled', own: { search }, left: 4 });
  for (const bad of [null, {}, { vitre: 'theme' }, { vitre: 'icons', pack: 'nice' }, { vitre: 'icons', pack: 'constructor' }]) assert.throws(() => readPackFile(bad, names), { reason: /not an icon pack/ });
});

test('an SVG file is for the icon it is named after', () => {
  const names = Object.keys(ICONS);
  assert.equal(iconNameOf('search.svg', names), 'search');
  assert.equal(iconNameOf('C:\\icons\\StarFilled.SVG', names), 'starFilled');
  assert.equal(iconNameOf('magnifier.svg', names), null);
});

test('a site can be given an emoji, initials, a photo or a drawing, and nothing else', () => {
  const drawing = readSvg(svg('<path d="M1 1h2v2z"/>'));
  assert.deepEqual(['🎧', 'WK', 'data:image/webp;base64,UklGRg==', drawing].map(givenKind), ['emoji', 'initials', 'photo', 'drawing']);
  for (const bad of ['', null, 'abc', 'data:image/svg+xml,<svg/>', 'https://example.com/x.webp', 'picture-1.webp', `data:image/webp;base64,${'A'.repeat(70_000)}`, { box: '0 0 1 1' }]) assert.equal(givenKind(bad), 'none', String(bad).slice(0, 40));
  assert.deepEqual([...cleanGiven({ 'a.example': '🎧', 'b.example': 'no such', '': '🎧' })], [['a.example', '🎧']]);
  assert.deepEqual(['https://www.example.com/x', 'http://docs.example.com', 'about:config', 'file:///c:/x', undefined].map(iconSiteOf), ['example.com', 'docs.example.com', '', '', '']);
});
