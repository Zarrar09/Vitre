// Somebody with a home of their own, a Vitre they unpacked in it, and a hand on the mouse.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Marionette } from '../marionette.mjs';
import { handOf } from './hand.mjs';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const until = async (ask, ms = 8000, every = 100) => { for (const end = Date.now() + ms; ;) { const v = await ask(); if (v || Date.now() > end) return v; await sleep(every); } };

let failed = 0, pictures = '';
export const result = () => failed ? 1 : 0;
export const say = (ok, name, detail) => { failed += !ok; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${detail})`); };

// Goes on with the next one whatever happens in this one, and keeps a picture of the whole screen then.
// Tries fn(), which resolves to [ok, what was seen].
export function checksOf(person) {
  return async (name, fn) => {
    let ok = false, detail;
    try { [ok, detail] = await fn(); } catch (e) { detail = String(e?.stack ?? e).split('\n').slice(0, 3).join(' | '); }
    if (typeof detail !== 'string') detail = JSON.stringify(detail);
    say(!!ok, name, detail);
    if (!ok) { try { person.hand.picture(join(pictures, `${name.replace(/[^a-z]+/gi, '-').slice(0, 50)}.png`)); } catch (e) { console.log(`note  no picture: ${e.message.split('\n')[0]}`); } }
  };
}
export const keepPicturesIn = folder => { mkdirSync(folder, { recursive: true }); pictures = folder; };

const PORT = 2845;

// XFCE keeps the settings itself and hands them to every window, whatever GTK's own file says.
function settingsOfXfce(all) {
  for (const [name, value] of Object.entries(all)) execFileSync('xfconf-query', ['-c', 'xsettings', '-p', name, '-n', '-t', typeof value === 'number' ? 'int' : 'string', '-s', String(value)], { stdio: 'ignore', timeout: 10000 });
}

// What is called this, as an expression for clickOn: by its name for a reader, its tooltip or its words, where one can see it.
export const called = (name, within = 'v.root') => `[...${within}.querySelectorAll('button, a, input, select, label, [role], [title]')].find(e => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && [e.getAttribute('aria-label'), e.title, e.textContent].some(t => t?.trim().replace(/\\s+/g, ' ') === ${JSON.stringify(name)}); })`;

export class Person {
  #program = null;

  // folder: an unpacked Vitre. name: of the home, as a system names it after who lives there. apps: where in it Vitre is.
  // buttons: where the windows have theirs, as GNOME writes it; that of Ubuntu if nothing is said.
  // isDark and writing: a dark desktop, and how much larger its writing is, as their settings keep it.
  constructor({ folder, name = 'zoe', apps = 'Apps', downloads = 'Downloads', buttons = ':minimize,maximize,close', isDark = false, writing = 1 }) {
    this.home = join(mkdtempSync(join(tmpdir(), 'people-')), name);
    this.env = { ...process.env, HOME: this.home, MOZ_MARIONETTE: '1', MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: '1', MOZ_MARIONETTE_PREF_STATE_ACROSS_RESTARTS: JSON.stringify({ 'marionette.port': PORT, 'vitre.updates.check': 'false', 'vitre.state.welcomed': 'true', 'browser.sessionstore.resume_from_crash': true }) };
    for (const own of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME']) delete this.env[own];
    this.downloads = join(this.home, downloads);
    for (const dir of ['.config', '.local/share', apps]) mkdirSync(join(this.home, dir), { recursive: true });
    mkdirSync(this.downloads);
    writeFileSync(join(this.home, '.config', 'user-dirs.dirs'), `XDG_DOWNLOAD_DIR="$HOME/${downloads}"\n`);
    // GTK asks the desktop for it, or its own file where there is none.
    this.env.GSETTINGS_BACKEND = 'keyfile';
    for (const dir of ['glib-2.0/settings', 'gtk-3.0']) mkdirSync(join(this.home, '.config', dir), { recursive: true });
    writeFileSync(join(this.home, '.config/glib-2.0/settings/keyfile'), `[org/gnome/desktop/wm/preferences]\nbutton-layout='${buttons}'\n\n[org/gnome/desktop/interface]\ncolor-scheme='${isDark ? 'prefer-dark' : 'default'}'\ntext-scaling-factor=${writing.toFixed(2)}\n`);
    writeFileSync(join(this.home, '.config/gtk-3.0/settings.ini'), `[Settings]\ngtk-decoration-layout=${buttons}\ngtk-application-prefer-dark-theme=${isDark}\n${writing === 1 ? '' : `gtk-xft-dpi=${Math.round(96 * 1024 * writing)}\n`}`);
    if (process.env.PEOPLE_DESKTOP === 'xfce') settingsOfXfce({ '/Net/ThemeName': isDark ? 'Greybird-dark' : 'Adwaita', '/Xft/DPI': Math.round(96 * writing), '/Gtk/DecorationLayout': buttons });
    this.folder = join(this.home, apps, 'vitre');
    cpSync(folder, this.folder, { recursive: true });
    this.program = join(this.folder, 'vitre');
    this.hand = handOf(process.env.PEOPLE_DESKTOP);
  }

  get profileRoot() { return join(this.home, '.config', 'mozilla', 'vitre'); }

  async open(...args) {
    const program = this.#program = spawn(this.program, args, { env: this.env, stdio: 'ignore' });
    this.ended = new Promise(r => program.once('exit', (code, signal) => { program.over = true; r(signal ?? code); }));
    await this.connect(() => !program.over);
  }

  async connect(alive) {
    this.client = await Marionette.connectRetry(PORT, { timeout: 60000, alive });
    // What a page asks stays open until somebody answers.
    await this.client.newSession({ unhandledPromptBehavior: 'ignore' });
    await this.client.setContext('chrome');
    await this.run('for (let i = 0; i < 400 && !window.vitre; i++) await sleep(25); if (!window.vitre) throw new Error("no Vitre");');
  }

  // Asks in the browser's window. v: Vitre.
  run(body, options) { return this.client.run(`const v = window.vitre, sleep = ms => new Promise(r => setTimeout(r, ms)); ${body}`, options); }

  // Goes on in another window of Vitre, the first that which, an expression, is true in.
  async toWindow(which, ms = 8000) {
    return until(async () => {
      for (const handle of await this.client.send('WebDriver:GetWindowHandles')) {
        await this.client.send('WebDriver:SwitchToWindow', { handle, focus: false });
        if (await this.client.run(`return !!window.vitre && !!(${which});`).catch(() => false)) return true;
      }
      return false;
    }, ms, 300);
  }

  // Asks in the page that shows.
  async page(body) {
    const handle = await this.run(`return ChromeUtils.importESModule('chrome://remote/content/shared/NavigableManager.sys.mjs').NavigableManager.getIdForBrowser(gBrowser.selectedBrowser);`);
    await this.client.setContext('content');
    await this.client.send('WebDriver:SwitchToWindow', { handle, focus: false });
    try { return await this.client.run(body); } finally { await this.client.setContext('chrome'); }
  }

  // The system does not tell a program where its window is under Wayland, so the mouse finds out.
  async findWindow() {
    // Goes there first and listens after that: on its way the mouse is felt at the last place inside a small window.
    const feel = async (x, y) => {
      await this.hand.move(x - 1, y);
      await sleep(80);
      await this.run(`window.felt = null; window.addEventListener('mousemove', e => { window.felt = [e.clientX, e.clientY]; }, { capture: true, once: false, signal: (window.feeling = new AbortController()).signal });`);
      await this.hand.move(x, y, { steps: 1 });
      await until(() => this.run('return window.felt;'), 1500);
      await sleep(150);
      return this.run('window.feeling.abort(); return window.felt;');
    };
    // Desktops put it where they like, so the places lie all over the screen.
    for (const [x, y] of [[700, 420], [1200, 700], [1700, 1000], [420, 260]]) {
      const a = await feel(x, y), b = a && (await feel(x + 200, y + 140) ?? await feel(x - 200, y - 140));
      if (!b) continue;
      this.scale = 200 / Math.abs(b[0] - a[0]);
      this.origin = [x - a[0] * this.scale, y - a[1] * this.scale];
      return { scale: this.scale, origin: this.origin.map(Math.round) };
    }
    throw new Error('The window does not feel the mouse');
  }

  onScreen([x, y]) { return [this.origin[0] + x * this.scale, this.origin[1] + y * this.scale]; }

  // The middle of something, once it stays where it is. what: an expression for an element of the window.
  async middleOf(what, [alongX, alongY] = [0.5, 0.5]) {
    const place = await this.run(`let was = '';
      for (let i = 0; i < 60; i++) {
        const el = ${what}, r = el?.getBoundingClientRect(), now = r && r.width ? [r.left, r.top, r.width, r.height].map(Math.round).join() : '';
        if (now && now === was) {
          // What is in a dialog is placed within that, and the dialog within the window.
          let x = r.left + r.width * ${alongX}, y = r.top + r.height * ${alongY};
          for (let w = el.ownerGlobal; w !== window; ) { const frame = w.browsingContext.embedderElement, f = frame.getBoundingClientRect(); x += f.left; y += f.top; w = frame.ownerGlobal; }
          return [x, y];
        }
        was = now; await sleep(60);
      }
      return null;`);
    if (!place) throw new Error(`Not to be seen: ${what}`);
    return this.onScreen(place);
  }

  async middleOnPage(selector, along = [0.5, 0.5]) {
    const box = await this.page(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left + r.width * ${along[0]}, r.top + r.height * ${along[1]}];`);
    const from = await this.run('const r = gBrowser.selectedBrowser.getBoundingClientRect(); return [r.left, r.top];');
    return this.onScreen([from[0] + box[0], from[1] + box[1]]);
  }

  async clickOn(what, options) { await this.hand.click(...await this.middleOf(what), options); }
  async pointAt(what) { await this.hand.move(...await this.middleOf(what)); }

  // Away from everything that opens under the mouse.
  async stepBack() { const [w, h] = await this.run('return [innerWidth, innerHeight];'); await this.hand.move(...this.onScreen([w * 0.62, h * 0.66])); await sleep(700); }

  // The notch opened under the mouse, and what: a selector of something in it pressed, or only pointed at.
  // The mouse comes in at its lower end, where the clock is: a tab in its middle would open its card.
  async inNotch(what, { press = true } = {}) {
    // What was open from it before folds into it first.
    await until(() => this.run(`return v.island.state !== 'peek' && !v.island.card;`), 4000);
    await sleep(600);
    await this.hand.move(...await this.middleOf(`v.root.querySelector('.vt-notch')`, [0.5, 0.9]));
    if (!await until(() => this.run(`return v.root.querySelector('.vt-notch .vt-island-body:not(.vt-island-leaving)')?.dataset.kind === 'peek';`), 4000)) throw new Error('The notch does not open');
    await sleep(500);
    const at = `v.root.querySelector('.vt-notch .vt-island-body:not(.vt-island-leaving) ${what}')`;
    await (press ? this.clickOn(at) : this.pointAt(at));
  }

  // A picture of the whole screen, for a person to look at afterwards.
  see(name) { try { this.hand.picture(join(pictures, `${name}.png`)); } catch (e) { console.log(`note  no picture of ${name}: ${e.message.split('\n')[0]}`); } }

  // Opens a page in a new tab and waits for its title.
  visit(url, label) { return this.run(`const t = gBrowser.selectedTab = gBrowser.addTrustedTab(${JSON.stringify(url)}); for (let i = 0; i < 200 && t.label !== ${JSON.stringify(label)}; i++) await sleep(50); await sleep(300); return t.label;`); }

  // What Firefox makes of the session before this one.
  get before() { return this.run(`const { SessionStartup: s } = ChromeUtils.importESModule('resource:///modules/sessionstore/SessionStartup.sys.mjs'); const folder = PathUtils.join(PathUtils.profileDir, 'sessionstore-backups'); return { page: Services.prefs.getIntPref('browser.startup.page'), kind: s.sessionType, crashed: s.previousSessionCrashed, files: (await IOUtils.exists(folder) ? await IOUtils.getChildren(folder) : []).map(f => PathUtils.filename(f)) };`); }

  get tabs() { return this.run('return gBrowser.tabs.map(t => t.linkedBrowser.currentURI.spec);'); }

  async close() {
    if (!this.#program || this.#program.over) return;
    this.client.run('Services.startup.quit(Ci.nsIAppStartup.eForceQuit)').catch(() => {});
    await Promise.race([this.ended, sleep(15000)]);
    await this.client.close();
  }

  kill() { execFileSync('pkill', ['-KILL', '-f', this.folder]); return this.ended; }

  leave() { if (existsSync(this.home)) rmSync(this.home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); }
}

// A site on this computer. pages: path to [type, text or bytes], or to a function that answers.
export async function siteOf(pages) {
  const server = createServer((req, res) => {
    const page = pages[decodeURIComponent(req.url.split(/[?#]/)[0])];
    if (typeof page === 'function') return page(req, res);
    res.writeHead(page ? 200 : 404, { 'content-type': page?.[0] ?? 'text/plain' });
    res.end(page?.[1] ?? '');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  server.unref();
  return `http://127.0.0.1:${server.address().port}`;
}
