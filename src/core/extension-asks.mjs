// How Vitre says what an extension waits for (issue #279).

const WORDS = {
  update: ({ name }) => ({ name, line: 'Wants a new permission', button: 'Look', news: `${name} wants a new permission` }),
  added: ({ name }) => ({ name, line: 'Added by another program', button: 'Look', news: `Another program has added ${name}` }),
  imported: ({ count }) => {
    const name = count === 1 ? '1 extension' : `${count} extensions`;
    return { name, line: 'Ready to be added', button: 'Add', news: `${name} ${count === 1 ? 'is' : 'are'} ready to be added` };
  },
};

// ask: from the host's ExtensionAskHost. name and line are for a row, news for a sentence by
// itself, and button is the word to press.
export const askWords = ask => WORDS[ask.kind](ask);
