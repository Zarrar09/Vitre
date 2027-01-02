// Somebody's hand on a desktop: the real mouse and the real keyboard, as the system hands them on, and not
// events that the browser makes for itself. Places are in points of the screen.
import { execFileSync } from 'node:child_process';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const run = (program, args, env = {}) => execFileSync(program, args, { encoding: 'utf8', env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });

// Keys are named the way X names them: Control_L, Return, Escape, F11, a.
class Hand {
  at = [5, 5];

  async move(x, y, { steps = 12 } = {}) {
    const [fromX, fromY] = this.at;
    for (let i = 1; i <= steps; i++) { this.point(fromX + (x - fromX) * i / steps, fromY + (y - fromY) * i / steps); await sleep(12); }
    this.at = [x, y];
  }

  async click(x, y, { button = 1, times = 1 } = {}) {
    if (x !== undefined) await this.move(x, y);
    await sleep(80);
    for (let i = 0; i < times; i++) { this.button(button, true); await sleep(40); this.button(button, false); await sleep(60); }
  }

  async drag(from, to, { steps = 24, rest = 250 } = {}) {
    await this.move(...from);
    await sleep(120);
    this.button(1, true);
    await sleep(120);
    await this.move(...to, { steps });
    await sleep(rest);
    this.button(1, false);
    await sleep(200);
  }

  async press(...keys) {
    for (const key of keys) { this.key(key, true); await sleep(25); }
    for (const key of keys.reverse()) { this.key(key, false); await sleep(25); }
    await sleep(60);
  }
}

// Under X11, and for KWin, which draws into a screen of X11 here and takes its mouse from there.
class XHand extends Hand {
  #env;
  constructor(screen) { super(); this.#env = { DISPLAY: screen }; }
  #do(...args) { return run('xdotool', args.map(String), this.#env); }
  point(x, y) { this.#do('mousemove', '--', Math.round(x), Math.round(y)); }
  button(n, down) { this.#do(down ? 'mousedown' : 'mouseup', n); }
  // By their names xdotool finds these on the layer of Alt, and presses that too: these are the keys themselves.
  key(name, down) { this.#do(down ? 'keydown' : 'keyup', { F11: 95, F12: 96, KP_Add: 86, KP_Subtract: 82 }[name] ?? name); }
  async type(text) { this.#do('type', '--delay', 30, text); await sleep(100); }
  async wheel(notches) { for (let i = 0; i < Math.abs(notches); i++) { this.#do('click', notches > 0 ? 5 : 4); await sleep(40); } }
  picture(path) { run('import', ['-window', 'root', path], this.#env); }
}

// GNOME has a mouse and a keyboard of its own making, which its programs cannot tell from others.
class ShellHand extends Hand {
  #shell(body) {
    const says = run('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/org/gnome/Shell', '--method', 'org.gnome.Shell.Eval', `(() => {
      const { Clutter, GLib } = imports.gi, seat = Clutter.get_default_backend().get_default_seat(), now = GLib.get_monotonic_time();
      const own = global.vitreHand ??= { mouse: seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE), keys: seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE) };
      ${body} })()`]);
    if (!says.startsWith('(true')) throw new Error(`GNOME: ${says.trim()}`);
    return says;
  }
  point(x, y) { this.#shell(`own.mouse.notify_absolute_motion(now, ${x}, ${y});`); }
  button(n, down) { this.#shell(`own.mouse.notify_button(now, Clutter.BUTTON_${{ 1: 'PRIMARY', 2: 'MIDDLE', 3: 'SECONDARY' }[n]}, Clutter.ButtonState.${down ? 'PRESSED' : 'RELEASED'});`); }
  key(name, down) { this.#shell(`own.keys.notify_keyval(now, Clutter.KEY_${name}, Clutter.KeyState.${down ? 'PRESSED' : 'RELEASED'});`); }
  async type(text) {
    for (const sign of text) {
      for (const state of ['PRESSED', 'RELEASED']) this.#shell(`own.keys.notify_keyval(now, Clutter.unicode_to_keysym(${sign.codePointAt(0)}), Clutter.KeyState.${state});`);
      await sleep(20);
    }
    await sleep(100);
  }
  async wheel(notches) {
    for (let i = 0; i < Math.abs(notches); i++) { this.#shell(`own.mouse.notify_discrete_scroll(now, Clutter.ScrollDirection.${notches > 0 ? 'DOWN' : 'UP'}, Clutter.ScrollSource.WHEEL);`); await sleep(40); }
  }
  picture(path) { run('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell.Screenshot', '--object-path', '/org/gnome/Shell/Screenshot', '--method', 'org.gnome.Shell.Screenshot.Screenshot', 'true', 'false', path]); }
}

export const handOf = desktop => desktop === 'gnome' ? new ShellHand() : new XHand(desktop === 'kde' ? process.env.SCREEN_OF_KDE : process.env.DISPLAY);
