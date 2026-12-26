import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rest, readingTime } from '../src/core/tour-pace.mjs';
import { StagedDownloads } from '../src/core/staged-downloads.mjs';
import { Emitter } from '../src/core/emitter.mjs';
import { Demo } from '../src/ui/tour/demo.mjs';

test('the more there is to read, the longer it stays, and never for ever', () => {
  const short = readingTime('Press the one you want.'), long = readingTime('It all stays there. Move the pad where you like, close it, and open it again another day.');
  assert.ok(short > 3000 && long > short + 2500, `${short} ${long}`);
  assert.ok(readingTime('In here you find:', 4) > readingTime('In here you find:') + 1500);
  assert.equal(readingTime('word '.repeat(500)), 12000);
});

test('the time to read runs only while nobody touches anything', () => {
  const rest = new Rest(1000);
  rest.step(400);
  assert.equal(rest.part, 0.4);
  rest.step(400, 100);
  assert.equal(rest.part, 0.4);
  rest.step(5000, 1000);
  assert.ok(rest.isOver && rest.part === 1);
});

function setup() {
  const events = new Emitter('start', 'change', 'list'), asked = [], told = [];
  const file = { id: 'a', name: 'real.pdf', state: 'done' };
  const host = { on: (type, fn) => events.on(type, fn), recent: async limit => [file, file].slice(0, limit), ...Object.fromEntries(['open', 'show', 'cancel', 'retry'].map(name => [name, id => asked.push(`${name} ${id}`)])) };
  const downloads = new StagedDownloads(host, { now: () => 7 });
  downloads.on('change', d => told.push(d.active ? d.progress : d.done ? 'done' : 'gone'));
  return { events, asked, told, host, downloads };
}

test('a file that is made up counts up, is done and goes, among the real ones', async () => {
  const { told, downloads, host } = setup(), stage = loaded => downloads.stage({ name: 'Sunrise.jpg', total: 200, loaded });
  stage(0); stage(100); stage(101); stage(200);
  const [first, second, ...more] = await downloads.recent(2);
  assert.deepEqual([first.name, first.state, first.time, second.name, more.length], ['Sunrise.jpg', 'done', 7, 'real.pdf', 0]);
  assert.equal((await host.recent(2))[0].name, 'real.pdf');
  downloads.stage(null);
  assert.equal((await downloads.recent(2))[0].name, 'real.pdf');
  assert.deepEqual(told, [0, 0.5, 'done', 'gone']);
});

test('nothing is asked of the host for it, and all else goes there', () => {
  const { events, asked, told, downloads } = setup();
  downloads.stage({ name: 'Sunrise.jpg', total: 2, loaded: 2 });
  for (const name of ['open', 'show', 'cancel', 'retry']) for (const id of ['staged', 'a']) downloads[name](id);
  assert.deepEqual(asked, ['open a', 'show a', 'cancel a', 'retry a']);
  told.length = 0;
  const off = downloads.on('start', ({ name }) => told.push(name));
  events.emit('start', { name: 'b.zip' });
  off();
  events.emit('start', { name: 'c.zip' });
  events.emit('change', { active: true, progress: 0.25, done: false });
  assert.deepEqual(told, ['b.zip', 0.25]);
});

test('what is shown is done in the moment its move does it, and one move after the other', () => {
  const played = [], did = [], demo = new Demo({ play: (name, act) => played.push({ name, act }) });
  demo.start(0, { how: () => ({ gesture: did.length ? 'press' : 'point' }), show: () => { did.push(played.at(-1).name); return did.length < 2 ? 'more' : null; } });
  demo.step(0);
  assert.deepEqual([played.length, did.length, demo.isOn], [1, 0, true]);
  played[0].act();
  demo.step(100);
  assert.equal(played.length, 1, 'a breath first');
  demo.step(2000);
  played[0].act();       // late, and of the move before
  assert.deepEqual(did, ['point']);
  played[1].act();
  assert.deepEqual(did, ['point', 'press']);
  demo.step(2100);
  assert.ok(demo.isOn, 'until what came of it can be seen');
  demo.step(9000);
  assert.ok(!demo.isOn && did.length === 2);
});

test('a move that never gets there does it all the same, and one that was stopped does not', () => {
  let did = 0;
  const demo = new Demo({ play() {} }), show = () => { did++; };
  demo.start(0, { how: () => ({ gesture: 'press' }), show });
  demo.step(0); demo.step(3000);
  assert.equal(did, 0);
  demo.step(6000);
  assert.equal(did, 1);
  demo.start(7000, { how: () => ({ gesture: 'press' }), show });
  demo.step(7000); demo.stop(); demo.step(20000);
  assert.equal(did, 1);
});
