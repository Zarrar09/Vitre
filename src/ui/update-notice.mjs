// A new Vitre in the notice at the corner of the window (issue #381), from "is out" to "Restart now".

const ID = 'release';

// updates: the UpdateRun. showPage(url): the page of the release. dismiss(version): do not say again
// that it is out. Gives a function that ends it.
export function sayUpdate({ updates, notice, showPage, dismiss }) {
  const words = {
    offer: ({ version, url }) => ({
      text: `Vitre ${version} is out`,
      ...(updates.byItself ? { action: 'Update', run: () => updates.get() } : { action: 'See release', run: () => showPage(url) }),
      later: () => dismiss(version),
    }),
    getting: ({ version, part }) => ({ text: `Downloading Vitre ${version}`, part, action: 'Stop', run: () => updates.stop(), later: () => { quiet = true; } }),
    ready: ({ version, reason }) => ({ text: reason || `Vitre ${version} is ready`, action: 'Restart now', run: () => updates.restart() }),
    failed: ({ reason, url }) => ({ text: reason, action: 'See release', run: () => showPage(url) }),
  };
  let quiet = false;           // it was closed while the download goes on
  const show = state => {
    if (state.stage !== 'getting') quiet = false;
    if (words[state.stage] && !quiet) notice.show(ID, words[state.stage](state)); else notice.hide(ID);
  };
  show(updates.state);
  return updates.on(show);
}
