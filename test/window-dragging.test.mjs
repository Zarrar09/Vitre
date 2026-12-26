import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Firefox moves the window from every box marked drag minus every box marked no-drag, however
// they nest (issue #107). A container marked no-drag cancels every handle inside it, which
// left the window with no handle at all. Only what takes a press may be no-drag.
const CONTAINERS = ['#vitre-root > *', '.vt-sidebar', '#navigator-toolbox', '#nav-bar', '#vitre-root', '.vt-sb-middle', '.vt-sb-scroll', '.vt-sb-top', '.vt-sb-bottom'];

function rules(file) {
  const css = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, body]) => ({ selectors: sel.split(',').map(s => s.trim()), body }));
}

test('no container is marked no-drag, so the handles inside it work', () => {
  for (const file of ['ui/sidebar.css', 'hosts/firefox/firefox.css']) {
    for (const { selectors, body } of rules(file)) {
      if (!/-moz-window-dragging:\s*no-drag/.test(body)) continue;
      for (const sel of selectors) {
        const subject = sel.replace(/^:root\S*\s+/, '');
        assert.ok(!CONTAINERS.includes(subject), `${file}: ${sel} is a container and must not be no-drag`);
      }
    }
  }
});

test('the sidebar, the home background and the window controls move the window', () => {
  const drag = file => rules(file).filter(r => /-moz-window-dragging:\s*drag/.test(r.body)).flatMap(r => r.selectors);
  assert.ok(drag('ui/sidebar.css').includes('.vt-sidebar'));
  const firefox = drag('hosts/firefox/firefox.css');
  assert.ok(firefox.some(s => s.includes('#tabbrowser-tabbox') && s.includes('data-vt-home')));
  assert.ok(firefox.some(s => s.includes('.titlebar-buttonbox-container')));
});
