// Draws the curtain in a browser window. It is in the head and not deferred, so it is done before
// the window is painted for the first time. The modules are the window's own, which boot.mjs has again.
{
  const { src } = document.querySelector('script[src$="/curtain/load.js"]');
  ChromeUtils.importESModule(new URL('boot.mjs', src).href, { global: 'current' }).drawCurtain(window);
}
