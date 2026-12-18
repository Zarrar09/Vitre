// What Vitre is built with and ships, for About (issue #106). Each entry names its licence
// and links to its source, which the GPL asks of anything that ships uBlock Origin.
// test/credits.test.mjs keeps every bundled add-on in engine/addons.json listed here.

export const CREDITS = [
  {
    id: 'firefox', name: 'Firefox ESR',
    about: 'Vitre is built on Firefox, under the Mozilla Public License 2.0.',
    links: [{ label: 'Licences', url: 'about:license' }, { label: 'Source', url: 'https://archive.mozilla.org/pub/firefox/releases/153.9.0esr/source/' }],
  },
  {
    id: 'uBlock0@raymondhill.net', name: 'uBlock Origin',
    about: 'Blocks ads and trackers. By Raymond Hill and contributors, under the GNU GPL v3.',
    links: [{ label: 'Licence', url: 'https://www.gnu.org/licenses/gpl-3.0.html' }, { label: 'Source', url: 'https://github.com/gorhill/uBlock' }],
  },
  {
    id: 'fluent-icons', name: 'Fluent UI System Icons',
    about: 'The interface icons. By Microsoft, under the MIT License.',
    links: [{ label: 'Source', url: 'https://github.com/microsoft/fluentui-system-icons' }],
  },
];
