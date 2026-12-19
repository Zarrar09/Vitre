// Water droplet animation for the launcher. Tabs flow out of the cursor as blobs that
// stretch and separate like drops of water, then merge back when the launcher closes.
//
// The goo look comes from an SVG filter: blur the blobs, then raise alpha contrast so
// nearby blobs fuse. The filter is applied to a separate layer of plain blobs, never to
// the glass items, and the layer exists only while an animation runs. When the setting
// is off, or motion is reduced, nothing here is created.

import { SPRINGS, springEasing } from '../core/motion.mjs';

const SVG = 'http://www.w3.org/2000/svg';
// The droplet runs for the layouts around the pointer; the list and the cards fade in.
const RADIAL = new Set(['circle', 'ring']);
let filterSeq = 0;

export function installDroplet(launcher, { settings, motion, root }) {
  let layer = null;
  // Bumped by every animation, so one that was overtaken (closed while opening, or
  // reopened while closing) leaves the items alone when its promises settle.
  let generation = 0;
  const id = `vt-goo-${++filterSeq}`;

  const enabled = () => settings.get('launcher.droplet') && motion.effective === 'full';
  // Every droplet animation runs at the droplet speed on top of the global speed.
  const anim = (el, frames, opts = {}) => motion.animate(el, frames, { ...opts, speed: settings.get('launcher.dropletSpeed') });

  function ensureDefs() {
    const doc = root.ownerDocument;
    if (doc.getElementById(id)) return;
    const svg = doc.createElementNS(SVG, 'svg');
    svg.setAttribute('class', 'vt-goo-defs');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = `<defs><filter id="${id}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">
      <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="blur"/>
      <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9" result="goo"/>
      <feComposite in="SourceGraphic" in2="goo" operator="atop"/>
    </filter></defs>`;
    root.append(svg);
  }

  function makeLayer(count, center) {
    layer?.remove();
    ensureDefs();
    const doc = root.ownerDocument;
    layer = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
    layer.className = 'vt-goo';
    layer.style.filter = `url(#${id})`;
    const hub = blob(doc, 'vt-goo-hub');
    hub.style.transform = `translate(${center.x}px, ${center.y}px) translate(-50%, -50%)`;
    layer.append(hub);
    const blobs = Array.from({ length: count }, () => {
      const b = blob(doc);
      b.style.transform = `translate(${center.x}px, ${center.y}px) translate(-50%, -50%) scale(0.35)`;
      layer.append(b);
      return b;
    });
    launcher.element.insertBefore(layer, launcher.element.querySelector('.vt-ln-stage'));
    return { hub, blobs };
  }

  function dropLayer(l) {
    if (layer === l) { layer.remove(); layer = null; }
  }

  const at = (p, s = 1) => `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${s})`;

  async function animateIn(items, layout) {
    const gen = ++generation;
    const caption = launcher.element.querySelector('.vt-ln-caption');
    if (caption) caption.style.opacity = '';
    if (!enabled() || !layout?.items || !RADIAL.has(launcher.element.dataset.layout)) return fallbackIn(items);
    const c = layout.center;
    const { hub, blobs } = makeLayer(items.length, c);
    const mine = layer;
    // Unscaled spring length; anim() applies the global and droplet speeds to delays.
    const dropletMs = springEasing(SPRINGS.droplet).duration;
    const stagger = Math.min(20, 180 / Math.max(1, items.length));
    for (const el of items) el.style.opacity = '0';

    const runs = [anim(hub, [{ transform: at(c, 0.2) }, { transform: at(c, 1.15) }, { transform: at(c, 0.55) }], { spring: 'snappy' })];
    blobs.forEach((b, i) => {
      const p = layout.items[i];
      runs.push(anim(b, [{ transform: at(c, 0.35) }, { transform: at(p, 1) }], { spring: 'droplet', delay: i * stagger, fill: 'forwards' }));
    });
    // Glass items take over once their drop has nearly arrived.
    items.forEach((el, i) => {
      const t = el.style.transform;
      anim(el, [{ opacity: 0, transform: `${t} scale(0.82)` }, { opacity: 1, transform: `${t} scale(1)` }],
        { spring: 'snappy', delay: i * stagger + dropletMs * 0.42 })
        .then(() => { if (gen === generation) el.style.opacity = ''; });
    });
    await Promise.all(runs);
    if (gen !== generation) return;
    // Fade the blob layer away under the items, then remove it and its filter work.
    await anim(mine, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snappy', fill: 'forwards' });
    dropLayer(mine);
  }

  async function animateOut(items, layout) {
    const gen = ++generation;
    const el = launcher.element;
    if (!enabled() || !layout?.items || !RADIAL.has(el.dataset.layout)) return fallbackOut();
    const c = layout.center;
    const { hub, blobs } = makeLayer(items.length, c);
    const mine = layer;
    const stagger = Math.min(14, 160 / Math.max(1, items.length));
    blobs.forEach((b, i) => { b.style.transform = at(layout.items[i]); });
    for (const it of items) it.style.opacity = '0';
    el.querySelector('.vt-ln-caption').style.opacity = '0';
    const runs = blobs.map((b, i) => anim(b,
      [{ transform: at(layout.items[i], 1) }, { transform: at(c, 0.3) }],
      { spring: 'snappy', delay: (blobs.length - 1 - i) * stagger, fill: 'forwards' }));
    runs.push(anim(hub, [{ transform: at(c, 0.55) }, { transform: at(c, 1.1) }], { spring: 'snappy', fill: 'forwards' }));
    await Promise.all(runs);
    if (gen !== generation) return;
    await anim(mine, [{ transform: 'none', opacity: 1 }, { opacity: 0, transform: 'none' }], { spring: 'snappy', fill: 'forwards' });
    dropLayer(mine);
    if (gen !== generation) return;
    for (const it of items) it.style.opacity = '';
    el.querySelector('.vt-ln-caption').style.opacity = '';
  }

  function fallbackIn(items) {
    motion.animate(launcher.element, [{ opacity: 0 }, { opacity: 1 }], { spring: 'snappy' });
    items.forEach((el, i) => {
      const t = el.style.transform;
      motion.animate(el, [{ opacity: 0, transform: `${t} scale(0.6)` }, { opacity: 1, transform: `${t} scale(1)` }], { spring: 'bouncy', delay: i * 12, fill: 'backwards' });
    });
  }

  function fallbackOut() {
    const el = launcher.element;
    return motion.animate(el, [{ opacity: 1 }, { opacity: 0 }], { spring: 'snappy', fill: 'forwards' })
      .then(() => el.getAnimations?.().forEach(a => a.cancel()));
  }

  launcher.animateIn = animateIn;
  launcher.animateOut = animateOut;

  // Turning the setting off removes any layer and the filter definition from the DOM.
  const off = settings.on('launcher.droplet', on => {
    if (on) return;
    layer?.remove();
    layer = null;
    root.ownerDocument.getElementById(id)?.closest('svg')?.remove();
  });
  return () => { off(); layer?.remove(); root.ownerDocument.getElementById(id)?.closest('svg')?.remove(); };
}

function blob(doc, extra = '') {
  const b = doc.createElementNS('http://www.w3.org/1999/xhtml', 'div');
  b.className = `vt-goo-blob ${extra}`.trim();
  return b;
}
