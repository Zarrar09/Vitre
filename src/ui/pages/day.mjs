// The sun of the page Day hums when it is pressed, or when the tour asks for it (src/ui/tour/pages.mjs),
// which it also tells where on the screen the sun is.

import { tuneUrl } from './tune.mjs';

const sun = document.querySelector('.light'), channel = new BroadcastChannel('vitre-tour');
let tune = null;

function hum(on) {
  if (on && !tune) {
    tune = Object.assign(new Audio(tuneUrl()), { loop: true });
    for (const type of ['play', 'pause']) tune.addEventListener(type, () => sun.setAttribute('aria-pressed', !tune.paused));
  }
  if (on) tune.play(); else tune?.pause();
}

// Whoever is sent to the sun finds it where it is: it is up from then on, and stays.
function where() {
  document.documentElement.dataset.up = '';
  const { x, y, width } = sun.getBoundingClientRect();
  channel.postMessage({ sun: { x: x + window.mozInnerScreenX, y: y + window.mozInnerScreenY, size: width, perPixel: devicePixelRatio, hums: !!tune && !tune.paused } });
}

const ASKED = { hum: () => hum(true), hush: () => hum(false), where };
sun.addEventListener('click', () => hum(!tune || tune.paused));
channel.addEventListener('message', ({ data }) => ASKED[data]?.());
