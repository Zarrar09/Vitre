// A small Marionette client for driving Firefox from scripts.
//
// Marionette speaks JSON over TCP. Every packet is "<length>:<json>", where length is the
// number of bytes (not characters) in the UTF-8 encoded JSON. The server greets first with
// an object; after that, commands are [0, id, name, params] and replies are
// [1, id, error, result].
//
// Firefox has to be started with -marionette. Chrome context also needs
// -remote-allow-system-access.
import net from 'node:net';

export function encode(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  return Buffer.concat([Buffer.from(`${body.length}:`, 'ascii'), body]);
}

// Collects chunks from the socket and returns the complete packets found so far.
export class Decoder {
  #buf = Buffer.alloc(0);

  push(chunk) {
    this.#buf = this.#buf.length ? Buffer.concat([this.#buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      const colon = this.#buf.indexOf(0x3a);
      if (colon < 0) {
        const head = this.#buf.subarray(0, 21).toString('ascii');
        if (head.length > 20 || !/^\d*$/.test(head)) throw new Error('Marionette: bad packet header');
        break;
      }
      const head = this.#buf.subarray(0, colon).toString('ascii');
      if (!/^\d+$/.test(head)) throw new Error(`Marionette: bad packet length "${head.slice(0, 20)}"`);
      const len = Number(head);
      if (this.#buf.length < colon + 1 + len) break;
      out.push(JSON.parse(this.#buf.subarray(colon + 1, colon + 1 + len).toString('utf8')));
      this.#buf = this.#buf.subarray(colon + 1 + len);
    }
    return out;
  }

  get pending() { return this.#buf.length; }
}

export class MarionetteError extends Error {
  constructor(command, error) {
    super(`${command}: ${error?.error ?? 'error'}: ${error?.message ?? JSON.stringify(error)}`);
    this.remote = error;
  }
}

export class Marionette {
  #socket = null;
  #decoder = new Decoder();
  #id = 0;
  #waiting = new Map();
  #greeting = null;
  #closed = null;
  #patience = null;       // how long the browser lets a script run, in ms

  // Connects once. Use connectRetry to wait for a starting browser.
  static connect(port, host = '127.0.0.1') {
    const client = new Marionette();
    return client.#open(port, host).then(() => client);
  }

  // Keeps trying until the server greets or the time runs out. alive() can stop it early,
  // for example when the browser process has already exited.
  static async connectRetry(port, { host = '127.0.0.1', timeout = 60000, alive = () => true } = {}) {
    const end = Date.now() + timeout;
    let last;
    while (Date.now() < end) {
      if (!alive()) throw new Error('Firefox exited before Marionette was ready');
      try {
        return await Marionette.connect(port, host);
      } catch (e) {
        last = e;
        await new Promise(r => setTimeout(r, 500));
      }
    }
    throw new Error(`Marionette did not answer on ${host}:${port} within ${timeout / 1000}s (${last?.message ?? 'no attempt'})`);
  }

  #open(port, host) {
    return new Promise((resolve, reject) => {
      const socket = net.connect(port, host);
      this.#socket = socket;
      let greeted = false;
      const fail = err => {
        for (const w of this.#waiting.values()) w.reject(err);
        this.#waiting.clear();
        if (!greeted) reject(err);
      };
      this.#greeting = new Promise((res, rej) => {
        socket.on('error', e => { fail(e); rej(e); });
        socket.on('data', chunk => {
          let packets;
          try {
            packets = this.#decoder.push(chunk);
          } catch (e) {
            socket.destroy(e);
            return;
          }
          for (const p of packets) {
            if (!Array.isArray(p)) {
              greeted = true;
              res(p);
              resolve();
              continue;
            }
            const [, id, error, result] = p;
            const w = this.#waiting.get(id);
            if (!w) continue;
            this.#waiting.delete(id);
            if (error) w.reject(new MarionetteError(w.name, error));
            else w.resolve(result);
          }
        });
      });
      this.#greeting.catch(() => {});
      this.#closed = new Promise(res => socket.once('close', () => {
        fail(new Error('Marionette connection closed'));
        res();
      }));
      // A server that accepts but never greets is not Marionette.
      setTimeout(() => { if (!greeted) socket.destroy(new Error('No Marionette greeting')); }, 10000).unref();
    });
  }

  get greeting() { return this.#greeting; }

  send(name, params = {}) {
    if (!this.#socket || this.#socket.destroyed) return Promise.reject(new Error('Marionette is not connected'));
    const id = ++this.#id;
    const reply = new Promise((resolve, reject) => this.#waiting.set(id, { name, resolve, reject }));
    this.#socket.write(encode([0, id, name, params]));
    return reply;
  }

  newSession(capabilities = {}) {
    return this.send('WebDriver:NewSession', { capabilities: { alwaysMatch: capabilities } });
  }

  setContext(value) { return this.send('Marionette:SetContext', { value }); }

  // Runs an async function body in the current context and returns what it resolves to.
  // A rejection comes back as an Error here, with the browser side stack in its message.
  async run(body, { args = [], timeout = 30000 } = {}) {
    const script = `const __done = arguments[arguments.length - 1];
(async () => { ${body}\n })().then(
  v => __done({ ok: true, value: v === undefined ? null : v }),
  e => __done({ ok: false, error: String(e), stack: (e && e.stack) || '' }));`;
    // The limit is the session's: one that comes with a script is not looked at.
    if (timeout !== this.#patience) await this.send('WebDriver:SetTimeouts', { script: timeout });
    this.#patience = timeout;
    const res = await this.send('WebDriver:ExecuteAsyncScript', { script, args });
    const out = res?.value;
    if (!out || out.ok !== true) throw new Error(`${out?.error ?? 'script failed'}${out?.stack ? `\n${out.stack}` : ''}`);
    return out.value;
  }

  async screenshot() {
    const res = await this.send('WebDriver:TakeScreenshot', { full: false, hash: false });
    return Buffer.from(res.value, 'base64');
  }

  async close() {
    if (!this.#socket || this.#socket.destroyed) return;
    this.#socket.end();
    await Promise.race([this.#closed, new Promise(r => setTimeout(r, 2000))]);
    this.#socket.destroy();
  }
}

// True when something already accepts connections on the port.
export function portInUse(port, host = '127.0.0.1') {
  return new Promise(resolve => {
    const s = net.connect(port, host);
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
    s.setTimeout(2000, () => { s.destroy(); resolve(false); });
  });
}
