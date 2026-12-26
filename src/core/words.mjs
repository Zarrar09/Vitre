// Whether a text has every word of what is typed, in any order and in capitals or not.
export const hasWords = (text, query) => query.toLowerCase().split(/\s+/).every(word => text.toLowerCase().includes(word));
