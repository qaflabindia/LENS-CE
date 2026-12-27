import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDesign } from './design.js';

test('accepts a partial design and a leading section', () => {
  const patch = { layout: 'left', accent: '#123456', first: 'certifications', depth: 'glass' };
  assert.deepEqual(parseDesign(JSON.stringify(patch)), patch);
});
test('rejects untrusted styles, content and unknown sections', () => {
  for (const value of [
    {},
    { first: 'constructor' },
    { layout: 'full' },
    { summary: 'new facts' },
    { accent: 'red; color: blue' },
    { ink: '#123456', html: '<script>' },
    { photo: 'file:///' },
  ]) {
    assert.throws(() => parseDesign(JSON.stringify(value)));
  }
  assert.throws(() => parseDesign('malformed'));
});
