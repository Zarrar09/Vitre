// Opens Vitre's setup and presses what somebody would press in its window. hand.cs does it, as only a
// program of Windows reaches into another one's page.
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join, win32 } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const COMPILER = join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const SOURCE = fileURLToPath(new URL('hand.cs', import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// What the window says and offers.
const SEEN = `var el = function (id) { return document.getElementById(id); }, text = function (id) { return el(id).textContent; };
  return JSON.stringify({ stage: document.body.getAttribute('data-stage'), there: document.body.getAttribute('data-there'), folder: el('folder').value, title: text('title'),
    subtitle: text('subtitle'), note: text('note'), main: text('main'), other: el('other').hidden ? null : text('other'), percent: Number(text('percent')), doing: text('doing') });`;

export class Setup {
  #hand; #answers = []; #pictures; #many = 0;

  // folder: for the program and the pictures.
  static async open(file, folder, args = []) {
    const program = join(folder, 'hand.exe');
    mkdirSync(folder, { recursive: true });
    execFileSync(COMPILER, ['/nologo', '/optimize', '/reference:System.Drawing.dll', `/out:${program}`, SOURCE]);
    const setup = new Setup(program, folder);
    setup.process = spawn(win32.normalize(file), args, { stdio: 'ignore' });
    setup.ended = new Promise(r => setup.process.once('exit', r));
    await setup.until(seen => seen.stage, 20000);
    await sleep(900);                                   // it comes in with a movement
    return setup;
  }

  constructor(program, folder) {
    this.#pictures = folder;
    this.#hand = spawn(program, [], { stdio: ['pipe', 'pipe', 'inherit'] });
    createInterface(this.#hand.stdout).on('line', line => this.#answers.shift()?.(line));
  }

  #order(line) {
    return new Promise((r, no) => {
      this.#answers.push(answer => /^ok\b/.test(answer) ? r(answer.slice(3)) : no(new Error(answer)));
      this.#hand.stdin.write(`${line.replace(/\s*\n\s*/g, ' ')}\n`);
    });
  }

  run(code) { return this.#order(`js ${code}`); }
  async seen() { return JSON.parse(await this.run(SEEN)); }
  windows() { return this.#order('windows'); }
  // The window, and the room there is for it: each left, top, right, bottom.
  async place() { const all = (await this.#order('place')).split(' ').map(Number); return { window: all.slice(0, 4), room: all.slice(4) }; }
  picture(name) { return this.#order(`picture ${join(this.#pictures, `${String(++this.#many).padStart(2, '0')}-${name}.png`)}`); }

  // The page waits for nobody, so the press is made after the answer.
  press(id) { return this.run(`setTimeout(function () { document.getElementById('${id}').click(); }, 20);`); }

  // Resolves to what is seen as soon as it is so, or throws with what is seen instead.
  async until(is, ms) {
    let seen = null, why = '';
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      try { seen = await this.seen(); if (is(seen)) return seen; } catch (e) { why = e.message; }
    }
    throw new Error(`It did not come to that: ${JSON.stringify(seen)} ${why} ${await this.windows()}`);
  }

  async close() {
    this.process.kill();
    this.#hand.stdin.end();
    await Promise.race([this.ended, sleep(5000)]);
  }
}
