// What the cursors are drawn from (issue #168): outlines for the smooth looks and pixels for the
// pixel one. A shape has the name of the CSS cursor it stands for, which is also its file's.

// Outlines on a square of 24, with the point of each that points.
const HAND = 'M8.4 12.4h12.9v4.2c0 3.6-2.6 6.2-6.1 6.2h-1.9c-2 0-3.6-.9-4.7-2.6l-3.7-5.4c-.6-.9-.4-1.9.4-2.4.8-.5 1.7-.3 2.3.5l.8 1.1z';
const finger = (x, y, w, h) => `M${x} ${y + w / 2}a${w / 2} ${w / 2} 0 0 1 ${w} 0v${h - w}a${w / 2} ${w / 2} 0 0 1 -${w} 0z`;
const DOUBLE_ARROW = 'M12 2.2l4.6 5.2h-3.3v9.2h3.3l-4.6 5.2-4.6-5.2h3.3V7.4H7.4z';
const MIDDLE = [12, 12];

export const OUTLINES = {
  default: { path: 'M5 2.6v16.6l4.3-3.9 2.9 6.6 3-1.3-2.9-6.5h5.9z', hot: [4.6, 1.8] },
  pointer: { path: [finger(8.4, 2, 3.6, 13), finger(12, 8, 3.4, 8), finger(15.2, 8.8, 3.3, 8), finger(18.3, 10, 3, 7), HAND].join(''), hot: [10.2, 1.4] },
  text: { path: 'M8.2 3h2.6c.7 0 1.2.3 1.2.3s.5-.3 1.2-.3h2.6v1.7h-2.2c-.4 0-.7.3-.7.7v13.2c0 .4.3.7.7.7h2.2V21h-2.6c-.7 0-1.2-.3-1.2-.3s-.5.3-1.2.3H8.2v-1.7h2.2c.4 0 .7-.3.7-.7V5.4c0-.4-.3-.7-.7-.7H8.2z', hot: MIDDLE },
  grab: { path: [finger(8.4, 4.4, 3.3, 11), finger(11.6, 3, 3.3, 12), finger(14.8, 4, 3.3, 11), finger(18, 6.4, 3.3, 9), HAND].join(''), hot: MIDDLE },
  grabbing: { path: [finger(8.4, 9, 3.3, 7), finger(11.6, 8.2, 3.3, 8), finger(14.8, 8.6, 3.3, 8), finger(18, 9.6, 3.3, 7), HAND].join(''), hot: MIDDLE },
  move: { path: 'M12 1.6l3.6 4.2h-2.4v5h5V8.4L22.4 12l-4.2 3.6v-2.4h-5v5h2.4L12 22.4l-3.6-4.2h2.4v-5h-5v2.4L1.6 12l4.2-3.6v2.4h5v-5H8.4z', hot: MIDDLE },
  crosshair: { path: 'M11.2 2.6h1.6v8.6h8.6v1.6h-8.6v8.6h-1.6v-8.6H2.6v-1.6h8.6z', hot: MIDDLE },
  'not-allowed': { path: 'M12 2.8a9.2 9.2 0 1 0 0 18.4 9.2 9.2 0 0 0 0-18.4zm0 2.6c1.4 0 2.7.4 3.8 1.2l-9.2 9.2A6.6 6.6 0 0 1 12 5.4zm0 13.2c-1.4 0-2.7-.4-3.8-1.2l9.2-9.2A6.6 6.6 0 0 1 12 18.6z', hot: MIDDLE },
  'ns-resize': { path: DOUBLE_ARROW, hot: MIDDLE },
  'ew-resize': { path: DOUBLE_ARROW, hot: MIDDLE, turn: 90 },
  'nwse-resize': { path: DOUBLE_ARROW, hot: MIDDLE, turn: -45 },
  'nesw-resize': { path: DOUBLE_ARROW, hot: MIDDLE, turn: 45 },
};

export const CURSOR_SHAPES = Object.keys(OUTLINES);

// Pixels: o the edge, b the body, a dot nothing. No row or column over 14, so that a pixel can
// be two of the screen's in Windows' smallest cursor.
const rows = art => art.trim().split('\n').map(row => row.trim());
const turned = art => art[0].split('').map((_, x) => art.map(row => row[x]).join(''));
const mirrored = art => art.map(row => [...row].reverse().join(''));

const UP_DOWN = rows(`
  ....oo....
  ...obbo...
  ..obbbbo..
  .obbbbbbo.
  .ooobbooo.
  ...obbo...
  ...obbo...
  ...obbo...
  ...obbo...
  .ooobbooo.
  .obbbbbbo.
  ..obbbbo..
  ...obbo...
  ....oo....`);
const DOWN_RIGHT = rows(`
  ooooooo......
  obbbbo.......
  obbbo........
  obbbbo.......
  obobbbo......
  oo.obbbo.....
  o...obbbo...o
  .....obbbo.oo
  ......obbbobo
  .......obbbbo
  ........obbbo
  .......obbbbo
  ......ooooooo`);

export const PIXELS = {
  default: { hot: [0, 0], art: rows(`
    o...........
    oo..........
    obo.........
    obbo........
    obbbo.......
    obbbbo......
    obbbbbo.....
    obbbbbbo....
    obbbbbbbo...
    obbbbboooo..
    obbobbo.....
    obo.obbo....
    oo..obbo....
    o....oo.....`) },
  pointer: { hot: [3, 0], art: rows(`
    ...oo.......
    ..obbo......
    ..obbo......
    ..obbo......
    ..obboooo...
    ..obbobbooo.
    ooobbobbobbo
    obobbbbbbbbo
    obbbbbbbbbbo
    .obbbbbbbbbo
    .obbbbbbbbbo
    ..obbbbbbbo.
    ...obbbbbbo.
    ...oooooooo.`) },
  text: { hot: [3, 7], art: rows(`
    ooo.ooo
    obbobbo
    ooobooo
    ..obo..
    ..obo..
    ..obo..
    ..obo..
    ..obo..
    ..obo..
    ..obo..
    ..obo..
    ooobooo
    obbobbo
    ooo.ooo`) },
  grab: { hot: [6, 7], art: rows(`
    ....oooo.....
    ..oobbobbo...
    .obbobobbooo.
    .obbobobbobbo
    ..obbbobbobbo
    oo.obbbbbobbo
    obbobbbbbbbbo
    obbbbbbbbbbbo
    .obbbbbbbbbbo
    ..obbbbbbbbbo
    ..obbbbbbbbo.
    ...obbbbbbo..
    ...oooooooo..`) },
  grabbing: { hot: [6, 6], art: rows(`
    ..ooooooooo..
    .obbobbobboo.
    .obbobbobbobo
    .obbbbbbbbobo
    oobbbbbbbbbbo
    obbbbbbbbbbbo
    obbbbbbbbbbbo
    .obbbbbbbbbbo
    ..obbbbbbbbo.
    ...obbbbbbbo.
    ...ooooooooo.`) },
  move: { hot: [6, 6], art: rows(`
    .....ooo.....
    ....obbbo....
    ...obbbbbo...
    ..oooobooo...
    .oo..obo.oo..
    obooooboooobo
    obbbbbbbbbbbo
    obooooboooobo
    .oo..obo.oo..
    ..oooobooo...
    ...obbbbbo...
    ....obbbo....
    .....ooo.....`) },
  crosshair: { hot: [6, 6], art: rows(`
    .....ooo.....
    .....obo.....
    .....obo.....
    .....obo.....
    .....obo.....
    ooooooboooooo
    obbbbbbbbbbbo
    ooooooboooooo
    .....obo.....
    .....obo.....
    .....obo.....
    .....obo.....
    .....ooo.....`) },
  'not-allowed': { hot: [6, 6], art: rows(`
    ...ooooooo...
    ..obbbbbbbo..
    .obbooooobbo.
    obbo...obbbbo
    obo...obbobbo
    obo..obbo.obo
    obo.obbo..obo
    obo.bbo...obo
    obbobo...obbo
    obbbo...obbo.
    .obbooooobbo.
    ..obbbbbbbo..
    ...ooooooo...`) },
  'ns-resize': { hot: [5, 7], art: UP_DOWN },
  'ew-resize': { hot: [7, 5], art: turned(UP_DOWN) },
  'nwse-resize': { hot: [6, 6], art: DOWN_RIGHT },
  'nesw-resize': { hot: [6, 6], art: mirrored(DOWN_RIGHT) },
};
