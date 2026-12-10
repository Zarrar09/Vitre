import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { encode, Decoder, Marionette, portInUse } from '../scripts/marionette.mjs';

test('packets are prefixed with their length in bytes, not characters', () => {
  const packet = encode([0, 1, 'Test', { text: 'glass é ✓' }]);
  const text = packet.toString('utf8');
  const [len, ...rest] = text.split(':');
  const body = rest.join(':');
  assert.equal(Number(len), Buffer.byteLength(body, 'utf8'));
  assert.notEqual(Number(len), body.length);
});

test('the decoder joins packets split across chunks, even inside a character', () => {
  const a = encode({ applicationType: 'gecko', marionetteProtocol: 3 });
  const b = encode([1, 1, null, { value: 'tab ✓ é' }]);
  const all = Buffer.concat([a, b]);
  const d = new Decoder();
  const got = [];
  // One byte at a time cuts through the header, the body and the multi byte characters.
  for (let i = 0; i < all.length; i++) got.push(...d.push(all.subarray(i, i + 1)));
  assert.deepEqual(got, [{ applicationType: 'gecko', marionetteProtocol: 3 }, [1, 1, null, { value: 'tab ✓ é' }]]);
  assert.equal(d.pending, 0);
});

test('the decoder returns every packet in one chunk and keeps the rest', () => {
  const d = new Decoder();
  const two = Buffer.concat([encode([1, 1, null, {}]), encode([1, 2, null, { a: 1 }])]);
  const third = encode([1, 3, null, null]);
  assert.deepEqual(d.push(Buffer.concat([two, third.subarray(0, 4)])), [[1, 1, null, {}], [1, 2, null, { a: 1 }]]);
  assert.deepEqual(d.push(third.subarray(4)), [[1, 3, null, null]]);
});

test('the decoder rejects a stream that is not Marionette', () => {
  assert.throws(() => new Decoder().push(Buffer.from('HTTP/1.1 200 OK\r\n')), /bad packet/);
  assert.throws(() => new Decoder().push(Buffer.from('x'.repeat(40))), /bad packet header/);
});

// A fake server that greets, answers Echo with its params and fails anything else.
function fakeServer() {
  const server = net.createServer(socket => {
    const d = new Decoder();
    socket.on('error', () => {});
    socket.write(encode({ applicationType: 'gecko', marionetteProtocol: 3 }));
    socket.on('data', chunk => {
      for (const [, id, name, params] of d.push(chunk)) {
        if (name === 'Echo') socket.write(encode([1, id, null, params]));
        else socket.write(encode([1, id, { error: 'unknown command', message: name }, null]));
      }
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('the client sends commands and matches replies to them', async () => {
  const server = await fakeServer();
  const { port } = server.address();
  try {
    assert.equal(await portInUse(port), true);
    const client = await Marionette.connect(port);
    assert.deepEqual(await client.greeting, { applicationType: 'gecko', marionetteProtocol: 3 });
    const [a, b] = await Promise.all([client.send('Echo', { n: 1 }), client.send('Echo', { n: 2, s: '✓' })]);
    assert.deepEqual(a, { n: 1 });
    assert.deepEqual(b, { n: 2, s: '✓' });
    await assert.rejects(client.send('Nope'), /Nope: unknown command/);
    await client.close();
    await assert.rejects(client.send('Echo'), /not connected/);
  } finally {
    server.close();
  }
});

test('connecting gives up when nothing answers or the browser is gone', async () => {
  const server = await fakeServer();
  const { port } = server.address();
  await new Promise(r => server.close(r));
  assert.equal(await portInUse(port), false);
  await assert.rejects(Marionette.connectRetry(port, { timeout: 1200 }), /did not answer/);
  await assert.rejects(Marionette.connectRetry(port, { timeout: 5000, alive: () => false }), /exited/);
});
