import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VideoWindow } from '../src/hosts/firefox/video-window.mjs';

// A browser window with Firefox's Picture-in-Picture as far as VideoWindow uses it. frames: what
// Firefox counted in each frame of the page.
function fakeWindow(frames) {
  const browser = { browsingContext: {}, docShellIsActive: false }, open = [], sent = [], closed = [];
  const PictureInPicture = {
    weakPipToWin: new Map(), weakWinToBrowser: new Map(),
    *windowGlobalPipCountGenerator() {
      for (const [name, pipCount, pipDisabledCount] of frames) {
        yield { windowGlobal: { getActor: actor => ({ sendAsyncMessage: message => sent.push([name, actor, message]) }) }, pipCount, pipDisabledCount };
      }
    },
    closeSinglePipWindow({ actorRef }) { closed.push(actorRef); },
  };
  const show = (of, actor) => { const w = { closed: false }; open.push(w); PictureInPicture.weakWinToBrowser.set(w, of); PictureInPicture.weakPipToWin.set(actor, w); return w; };
  const win = {
    PictureInPicture,
    Services: { wm: { getEnumerator: type => (type === 'Toolkit:PictureInPicture' ? open : []) } },
    ChromeUtils: { nondeterministicGetWeakMapKeys: map => [...map.keys()] },
  };
  return { win, browser, sent, closed, show };
}

test('a video can be taken out of its page, or of a frame in it, and not one the page keeps', () => {
  const none = fakeWindow([['page', 0, 0]]);
  assert.equal(new VideoWindow(none.win).placeOf(none.browser), null);
  new VideoWindow(none.win).move(none.browser);
  assert.deepEqual(none.sent, []);
  assert.equal(none.browser.docShellIsActive, false, 'a page with nothing to show goes on sleeping');

  const kept = fakeWindow([['page', 1, 1]]);
  assert.equal(new VideoWindow(kept.win).placeOf(kept.browser), null);

  const framed = fakeWindow([['page', 0, 0], ['player', 1, 0]]), video = new VideoWindow(framed.win);
  assert.equal(video.placeOf(framed.browser), 'page');
  video.move(framed.browser);
  assert.deepEqual(framed.sent, [['player', 'PictureInPictureLauncher', 'PictureInPicture:KeyToggle']]);
  assert.equal(framed.browser.docShellIsActive, true, 'its page is woken');

  assert.equal(video.placeOf(undefined), null, 'a tab that is gone');
  assert.equal(video.placeOf({}), null, 'an unloaded tab');
});

test('a video that is out goes back, and only that one', () => {
  const { win, browser, sent, closed, show } = fakeWindow([['page', 1, 0]]), video = new VideoWindow(win);
  show({}, 'of another tab');
  assert.equal(video.placeOf(browser), 'page');
  const small = show(browser, 'of this tab');
  assert.equal(video.placeOf(browser), 'window');
  video.move(browser);
  assert.deepEqual(closed, ['of this tab']);
  assert.deepEqual(sent, []);
  small.closed = true;
  assert.equal(video.placeOf(browser), 'page');
});
