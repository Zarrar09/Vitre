import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TabNews, unreadIn } from '../src/core/news.mjs';

test('how much is unread is read from the ways that mail and chats write it', () => {
  const titles = {
    '(3) Chat': 3, '(12) Home / X': 12, '\u2022 (2) Room | Talk': 2, '(99+) Messages': 99,
    'Inbox (7) - someone@example.com - Mail': 7, 'Inbox (1,204) - someone@example.com - Mail': 1204,
    'Inbox - someone@example.com - Mail': 0, 'A film (1986) - Reviews': 0, 'Chat': 0, '': 0,
  };
  for (const [title, count] of Object.entries(titles)) assert.equal(unreadIn(title), count, title);
});

test('only what came in since the tab was looked at is news', () => {
  const news = new TabNews(), at = (title, active = false) => [...news.among([{ id: 'a', title, active }])];
  assert.deepEqual(at('(2) Chat'), [['a', 2]], 'what waits from before the browser was opened');
  assert.deepEqual(at('(2) Chat', true), [], 'looking at it');
  assert.deepEqual(at('(2) Chat'), [], 'left unread');
  assert.deepEqual(at('(3) Chat'), [['a', 3]], 'one more');
  assert.deepEqual(at('Chat'), [], 'read on the phone');
  assert.deepEqual(at('(1) Chat'), [['a', 1]], 'and a new one after that');
});
