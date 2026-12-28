// Loads what is on this page the way ../load.js does for a browser window.
ChromeUtils.importESModule(new URL('boot.mjs', document.currentScript.src).href, { global: 'current' });
