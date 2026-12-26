// Says where the extensions are that one of them waits for something (issue #279): a dot on their
// buttons while it does (sidebar.css), and a notice when that is new. Nothing is there otherwise.

import { askWords } from '../core/extension-asks.mjs';

const WAITS = 'data-vt-extension-asks';

// asks: the host's ExtensionAskHost. notice: a Notice. Returns the function that ends it.
export function sayExtensionAsks({ asks, root, notice }) {
  const say = ({ fresh = [] } = {}) => {
    const { list } = asks;
    root.toggleAttribute(WAITS, list.length > 0);
    notice.keep('extension:', list.map(ask => `extension:${ask.id}`));
    for (const ask of fresh) {
      const { news, button } = askWords(ask);
      notice.show(`extension:${ask.id}`, { text: news, action: button, run: () => asks.answer(ask.id) });
    }
  };
  return asks.on('change', say);
}

// The same as entries of a menu.
export const askEntries = asks => asks.list.map(ask => ({ label: askWords(ask).news, run: () => asks.answer(ask.id) }));
