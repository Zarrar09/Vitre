import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LookFade } from '../src/ui/look-fade.mjs';

// A window that has just enough for the picture of it to lie over it. log: what happened, in order.
function setup({ still, effective = 'full', late = false } = {}) {
  const log = [], over = [];
  const canvas = () => {
    const el = {
      setAttribute() {}, append() {}, showPopover: () => log.push('covered'),
      getContext: () => ({ transferFromImageBitmap: picture => log.push(`shows ${picture.name}`) }),
      remove: () => { over.splice(over.indexOf(el), 1); log.push('uncovered'); },
    };
    return el;
  };
  globalThis.document = { createElementNS: canvas };
  const win = { setTimeout: (done, ms, value) => (late ? done(value) : null) };
  const root = { ownerDocument: { defaultView: win }, append: el => over.push(el) };
  const motion = { effective, animate: async () => { log.push('fades'); } };
  return { log, over, fade: new LookFade({ root, motion, still }) };
}

const picture = async () => ({ name: 'the old look', width: 8, height: 8 });
const loaded = async () => {};

test('the old look lies over the window before the new one is put on, and fades out (issue #309)', async () => {
  const { log, over, fade } = setup({ still: picture });
  await fade.into(() => log.push('changed'), loaded);
  assert.deepEqual(log, ['shows the old look', 'covered', 'changed', 'fades', 'uncovered']);
  assert.equal(over.length, 0);
});

test('settings that change in one go are one change', async () => {
  const { log, fade } = setup({ still: picture });
  const first = fade.into(() => log.push('changed'), loaded);
  assert.equal(fade.waits, true);
  await Promise.all([first, fade.into(() => log.push('again'), loaded)]);
  assert.equal(fade.waits, false);
  assert.equal(log.filter(what => what === 'changed').length, 1);
  assert.ok(!log.includes('again'));
});

test('nothing holds a change up: no picture, a late one, one that fails, or animations that are off', async () => {
  const never = () => new Promise(() => {}), fails = async () => { throw new Error('no'); };
  for (const given of [{ still: null }, { still: never, late: true }, { still: fails }, { still: picture, effective: 'off' }]) {
    const { log, fade } = setup(given);
    await fade.into(() => log.push('changed'), loaded);
    assert.deepEqual(log, ['changed']);
  }
  const { log, fade } = setup({ still: picture, late: true });
  await fade.into(() => log.push('changed'), never);
  assert.deepEqual(log, ['changed'], 'nor a photo that does not load');
});

test('a window that is gone meanwhile is left alone', async () => {
  const { log, fade } = setup({ still: picture });
  const change = fade.into(() => log.push('changed'), loaded);
  fade.dispose();
  await change;
  assert.deepEqual(log, []);
});
