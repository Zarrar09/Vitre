// Says once that the system switches off part of the browser's protection, and leads to how to get it back.

const ID = 'sandbox', SAID = 'state.sandboxSaid';

// missing: the host's { guide }, or null. showPage(url) opens the guide.
export function saySandbox({ missing, notice, prefs, showPage }) {
  if (!missing || prefs.get(SAID, false)) return;
  const said = () => prefs.set(SAID, true);
  notice.show(ID, { text: 'Your system switches off part of Vitre\u2019s protection', action: 'Switch it on', run: () => { said(); showPage(missing.guide); }, later: said });
}
