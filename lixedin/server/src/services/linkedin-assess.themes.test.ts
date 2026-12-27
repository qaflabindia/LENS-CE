import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knownThemes, themeLabels, themesOf } from './linkedin-assess.themes.js';

test('a strong word places a post in its theme, and the best three themes are kept', () => {
  assert.deepEqual(themesOf('National Quantum Mission update on qubits'), ['quantum']);
  assert.ok(themesOf('Our LLM agents now help the bank with loans and fraud security').length <= 3);
  assert.ok(themesOf('Our LLM agents now help the bank with loans and fraud security').includes('ai'));
});

test('one weak word is not enough, two are', () => {
  assert.deepEqual(themesOf('We discussed the budget'), []);
  assert.ok(themesOf('We discussed the budget and cash').includes('finance'));
});

test('empty text and unrelated text have no theme', () => {
  assert.deepEqual(themesOf(null), []);
  assert.deepEqual(themesOf('   '), []);
  assert.deepEqual(themesOf('Hello everyone'), []);
});

test('a word inside another word does not count', () => {
  assert.ok(!themesOf('The chair said hello').includes('ai'));
  assert.ok(!themesOf('A captain sailed away').includes('ai'));
});

test('unknown theme keys from the AI are dropped and labels come from one list', () => {
  assert.deepEqual(knownThemes(['ai', 'made-up', 'ai', 'finance']), ['ai', 'finance']);
  assert.deepEqual(knownThemes(['ai', 'quantum', 'finance', 'security']), ['ai', 'quantum', 'finance']);
  assert.deepEqual(themeLabels(['quantum', 'nope']), ['Quantum']);
});
