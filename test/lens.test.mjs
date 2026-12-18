import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displacementMap } from '../src/ui/lens.mjs';

const at = (m, x, y) => { const i = (y * m.width + x) * 4; return [m.data[i], m.data[i + 1]]; };

test('the map is still in the middle and pushes outwards at the rim', () => {
  const m = displacementMap(200, 400, { radius: 20, bezel: 16, margin: 24 });
  assert.equal(m.width, 248);
  assert.equal(m.height, 448);
  assert.deepEqual(at(m, 124, 224), [128, 128], 'the middle does not move');
  const [rx, ry] = at(m, 24 + 199, 224);
  assert.ok(rx > 230 && ry === 128, `right rim points right: ${rx}, ${ry}`);
  const [tx, ty] = at(m, 124, 24);
  assert.ok(ty < 30 && tx === 128, `top rim points up: ${tx}, ${ty}`);
  const [cx, cy] = at(m, 24 + 8, 24 + 8);
  assert.ok(cx < 128 && cy < 128, 'a corner points out along its diagonal');
  assert.deepEqual(at(m, 2, 2), [128, 128], 'outside the shape nothing moves');
  assert.deepEqual(at(m, 24 + 30, 224), [128, 128], 'past the bezel nothing moves');
});

test('the push grows towards the rim', () => {
  const m = displacementMap(200, 400, { radius: 20, bezel: 16, margin: 24 });
  const near = at(m, 24 + 199, 224)[0], mid = at(m, 24 + 192, 224)[0], far = at(m, 24 + 186, 224)[0];
  assert.ok(near > mid && mid > far && far >= 128, `${near} > ${mid} > ${far}`);
});
