// The one script a browser window is given: it loads boot.mjs, and with it all of Vitre.
//
// As a <script type="module"> each window would fetch and compile some hundred and fifty small files
// for itself, one after the other. Loaded like this, as Firefox loads its own, they are read in one
// go and stay compiled, which halves what Vitre adds to the time a new window takes (issue #226).
// It is at another address in a stock Firefox (engine/dev), so it goes by its own.
{
  const { src } = document.querySelector('script[src$="/hosts/firefox/load.js"]');
  ChromeUtils.importESModule(new URL('boot.mjs', src).href, { global: 'current' });
}
