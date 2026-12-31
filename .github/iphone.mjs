// Goes through the website on a simulated iPhone as somebody with a thumb would, and films it. node iphone.mjs ADDRESS UDID PART…
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const [, , address, udid, ...parts] = process.argv;
const HOST = 'http://127.0.0.1:4790', sleep = ms => new Promise(done => setTimeout(done, ms));
const driver = spawn('safaridriver', ['-p', '4790'], { stdio: 'inherit' });
// It takes a while on a busy machine before it listens.
for (let i = 0; i < 60 && !(await fetch(HOST + '/status').catch(() => null)); i++) await sleep(1000);
const call = async (method, path, body) => {
  const { value } = await (await fetch(HOST + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  if (value?.error) throw new Error(`${path}: ${value.error} ${value.message}`);
  return value;
};
// The first start of Safari on a new iPhone can take longer than its driver waits.
let sessionId;
for (let i = 1; !sessionId; i++) {
  try { ({ sessionId } = await call('POST', '/session', { capabilities: { alwaysMatch: { platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': udid } } })); } catch (e) { console.log(`try ${i}`, String(e)); if (i === 5) throw e; await sleep(15000); }
}
const at = `/session/${sessionId}`, run = (script, ...args) => call('POST', `${at}/execute/sync`, { script, args });
const later = (script, ...args) => call('POST', `${at}/execute/async`, { script: `const done = arguments[arguments.length - 1]; (async (...args) => { ${script} })(...arguments).then(done, e => done(String(e)));`, args });
const touch = (x, y, way = []) => call('POST', `${at}/actions`, { actions: [{ type: 'pointer', id: 'thumb', parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x, y }, { type: 'pointerDown', button: 0 }, ...way.map(([X, Y, duration]) => ({ type: 'pointerMove', duration, x: X, y: Y })), { type: 'pause', duration: 60 }, { type: 'pointerUp', button: 0 }] }] });
await call('POST', `${at}/timeouts`, { script: 60000 });
mkdirSync('pictures', { recursive: true });
await call('POST', `${at}/url`, { url: address });
await sleep(6000);
console.log(JSON.stringify(await run('return [innerWidth, innerHeight, devicePixelRatio, navigator.userAgent, document.documentElement.className]')));

// Scrolls as a thumb does: for so long, to where the part stands.
const glide = (to, ms) => later(`const [to, ms] = args, el = document.querySelector(to), a = scrollY, b = a + el.getBoundingClientRect().top + 4, t0 = performance.now(); await new Promise(end => { const go = now => { const k = Math.min(1, (now - t0) / ms); scrollTo(0, a + (b - a) * k * k * (3 - 2 * k)); k < 1 ? requestAnimationFrame(go) : end(); }; requestAnimationFrame(go); }); return scrollY;`, to, ms);
const middle = q => run('const r = document.querySelector(arguments[0]).getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2), Math.round(r.width)];', q);

const PARTS = {
  async know() {
    await run('const r = document.querySelector("#know").getBoundingClientRect(); scrollTo(0, scrollY + r.top - innerHeight * 1.1);');
    await sleep(1500);
    await glide('#know', 2500);
    await sleep(9000);
    const [x, y, w] = await middle('.dark-cat');
    await touch(x, y);
    await sleep(1500);
    await touch(x - w / 2, y, [[x + w / 2, y, 200], [x - w / 2, y, 200], [x + w / 2, y, 200], [x - w / 2, y, 200]]);
    await sleep(6000);
    console.log(JSON.stringify(await run('return ["opacity", "scale", "rotate", "transform", "translate", "backgroundPositionX", "backgroundSize"].map(p => p + " " + getComputedStyle(document.querySelector(".dark-cat .pet i"))[p]).concat(getComputedStyle(document.querySelector(".dark-cat .pet")).opacity)')));
  },
  async look() { await run('scrollTo(0, 0)'); await sleep(3000); await glide('#film', 24000); await sleep(1000); },
  async house() { await run('scrollTo(0, 0); location.hash = ""; document.querySelector(\'a[href="#house"]\').click()'); await sleep(3000); const [x, y] = await middle('.cell'); await touch(x, y); await sleep(6000); const back = await middle('.visit .back'); await touch(back[0], back[1]); await sleep(3000); },
  async ask() { await run('document.querySelector("#ask").scrollIntoView()'); await sleep(2000); for (const n of [1, 3, 6]) { const [x, y] = await middle(`#ask details:nth-of-type(${n}) summary`); await touch(x, y); await sleep(1500); } },
  async see() { await glide('#see', 2500); await sleep(4000); },
};
for (const name of parts) {
  const film = spawn('xcrun', ['simctl', 'io', udid, 'recordVideo', '--codec', 'h264', '--force', `pictures/${name}.mp4`], { stdio: 'inherit' });
  await sleep(1500);
  try { await PARTS[name](); } catch (e) { console.log(name, String(e)); }
  writeFileSync(`pictures/${name}.png`, Buffer.from(await call('GET', `${at}/screenshot`), 'base64'));
  film.kill('SIGINT');
  await new Promise(done => film.once('exit', done));
}
await call('DELETE', at).catch(() => {});
driver.kill();
