import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  timerView, timerStart, timerPause, timerResume, timerAdd, TIMER_OFF,
  stopwatchView, stopwatchStart, stopwatchPause, STOPWATCH_OFF, clockText, compactTime, nextTick, quickTimes, usedTime, timeParts, partsTime, lengthText } from '../src/core/notch-tools.mjs';
import { typeDigit } from '../src/ui/wheel-picker.mjs';

test('a timer runs, pauses, resumes, takes more time and ends', () => {
  let t = timerStart(5 * 60000, 1000);
  assert.deepEqual(timerView(t, 1000 + 60000), { status: 'running', remaining: 4 * 60000, length: 5 * 60000 });
  t = timerPause(t, 1000 + 60000);
  assert.deepEqual(timerView(t, 999999), { status: 'paused', remaining: 4 * 60000, length: 5 * 60000 }, 'paused time does not run');
  t = timerResume(t, 500000);
  assert.equal(timerView(t, 500000 + 1000).remaining, 4 * 60000 - 1000);
  t = timerAdd(t, 60000, 500000);
  assert.equal(timerView(t, 500000).remaining, 5 * 60000);
  assert.equal(timerView(t, t.end + 1).status, 'done');
  assert.equal(timerView(TIMER_OFF, 0).status, 'off');
  assert.deepEqual(timerAdd(TIMER_OFF, 60000, 10), timerStart(60000, 10), 'adding to no timer starts one');
});

test('a stopwatch counts, pauses and keeps what it banked', () => {
  let w = stopwatchStart(STOPWATCH_OFF, 1000);
  assert.deepEqual(stopwatchView(w, 4000), { status: 'running', elapsed: 3000 });
  w = stopwatchPause(w, 4000);
  assert.deepEqual(stopwatchView(w, 90000), { status: 'paused', elapsed: 3000 });
  w = stopwatchStart(w, 10000);
  assert.equal(stopwatchView(w, 12000).elapsed, 5000);
  assert.equal(stopwatchStart(w, 50000), w, 'starting a running stopwatch changes nothing');
  assert.equal(stopwatchView(STOPWATCH_OFF, 5).status, 'off');
});

test('times read the way a clock does', () => {
  assert.equal(clockText(65000), '1:05');
  assert.equal(clockText(3725000), '1:02:05');
  assert.equal(clockText(400, { ceil: true }), '0:01', 'a timer never shows 0:00 while running');
  assert.equal(clockText(400), '0:00');
  assert.deepEqual(compactTime(25 * 60000, { ceil: true }), { value: '25', unit: 'm' });
  assert.deepEqual(compactTime(42000, { ceil: true }), { value: '42', unit: 's' });
  assert.deepEqual(compactTime(100 * 60000), { value: '1', unit: 'h' });
});

test('a running timer redraws only when what it shows changes', () => {
  assert.equal(nextTick(125000, { ceil: true }), 5000, 'minutes: until 3 m becomes 2 m');
  assert.equal(nextTick(42300, { ceil: true }), 300, 'seconds: until 43 s becomes 42 s');
  assert.equal(nextTick(3400), 600, 'a stopwatch: until the next whole second');
  assert.equal(nextTick(130000), 50000, 'a stopwatch past 99 s: until the next minute');
});

test('any time can be set, and the last ones are offered again (issue #166)', () => {
  assert.deepEqual(quickTimes().map(lengthText), ['1 min', '5 min', '10 min', '25 min']);
  const recent = usedTime(usedTime([], 90000), 3 * 3600000);
  assert.deepEqual(quickTimes(recent).map(lengthText), ['1 min', '1:30', '5 min', '3 h']);
  assert.deepEqual(usedTime(recent, 90000), [90000, 3 * 3600000], 'the same time is kept once');
  assert.deepEqual(timeParts(3723000), [1, 2, 3]);
  assert.equal(partsTime([1, 2, 3]), 3723000);
  assert.equal(lengthText(45000), '45 s');
});

test('digits typed on a wheel make one number while it has it', () => {
  assert.equal(typeDigit('', '4', 59), 4);
  assert.equal(typeDigit('4', '5', 59), 45);
  assert.equal(typeDigit('45', '7', 59), 7);
  assert.equal(typeDigit('2', '4', 23), 4);
});
