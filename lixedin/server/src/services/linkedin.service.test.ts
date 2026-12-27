import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decryptToken, encryptToken, escapeCommentary } from './linkedin-api.service.js';
import { toTargetUrn } from './linkedin.service.js';

test('escapes reserved characters but keeps hashtags', () => {
  assert.equal(escapeCommentary('Ship (v2) #LENS # done_1'), 'Ship \\(v2\\) #LENS \\# done\\_1');
});

test('reads a post URN from a URN or a post link', () => {
  assert.equal(toTargetUrn('urn:li:share:123'), 'urn:li:share:123');
  assert.equal(toTargetUrn('https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A456/'), 'urn:li:activity:456');
  assert.equal(toTargetUrn('https://www.linkedin.com/posts/someone_hello-activity-789-AbCd?utm=x'), 'urn:li:activity:789');
  assert.throws(() => toTargetUrn('https://example.com/post/1'), /post URN or post link/);
});

test('stored tokens are sealed and tamper-evident', () => {
  const sealed = encryptToken('secret-token', 'k1');
  assert.ok(!sealed.includes('secret-token'));
  assert.equal(decryptToken(sealed, 'k1'), 'secret-token');
  assert.throws(() => decryptToken(sealed, 'k2'));
});
