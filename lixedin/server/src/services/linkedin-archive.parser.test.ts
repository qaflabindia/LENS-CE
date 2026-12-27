import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsvRecords, parseCsvRows } from '../lib/csv.js';
import { readZip } from '../lib/zip-reader.js';
import { makeZip } from '../lib/zip-fixture.js';
import { commentRefs, isApiDeletablePost, mediaDate, mergeCommentLines, parseArchive, parseArticleHtml, postUrn } from './linkedin-archive.parser.js';

const SHARES = [
  'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility',
  '2024-03-01 10:15:00,https://www.linkedin.com/feed/update/urn:li:share:7001/,"Hello, ""world""\nsecond line",,,MEMBER_NETWORK',
  '2024-04-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:ugcPost:7002/,Another post,,,PUBLIC',
].join('\n');

const COMMENTS = [
  'Date,Link,Message',
  '2024-05-02 08:00:00,https://www.linkedin.com/feed/update/urn:li:activity:900?commentUrn=urn%3Ali%3Acomment%3A%28activity%3A900%2C555%29,Nice work',
].join('\r\n');

test('csv keeps commas, quotes and line breaks inside quoted fields', () => {
  const rows = parseCsvRows('a,b\n"x,1","he said ""hi""\nbye"\n');
  assert.deepEqual(rows, [['a', 'b'], ['x,1', 'he said "hi"\nbye']]);
});

test('csv skips a note above the header and reports unknown layouts', () => {
  const text = 'Notes:\n"some note"\n\nFirst Name,Last Name\nAda,Lovelace\n';
  assert.deepEqual(parseCsvRecords(text, ['first name']), [{ 'First Name': 'Ada', 'Last Name': 'Lovelace' }]);
  assert.equal(parseCsvRecords(text, ['nope']), null);
});

test('zip reader returns only the requested files, stored or deflated', () => {
  for (const method of [0, 8] as const) {
    const zip = makeZip({ 'a/Shares.csv': 'one', 'other.txt': 'two' }, method);
    const entries = readZip(zip, name => name.endsWith('.csv'));
    assert.deepEqual(entries.map(e => e.name), ['a/Shares.csv']);
    assert.equal(entries[0].read().toString(), 'one');
  }
  assert.throws(() => readZip(Buffer.from('not a zip at all, definitely'), () => true), /not a ZIP/);
});

test('urns are read from post and comment links', () => {
  assert.equal(postUrn('https://www.linkedin.com/feed/update/urn%3Ali%3Ashare%3A12/'), 'urn:li:share:12');
  assert.equal(postUrn('https://example.com'), null);
  assert.deepEqual(
    commentRefs('https://x/feed/update/urn:li:activity:9?commentUrn=urn%3Ali%3Acomment%3A%28activity%3A9%2C77%29'),
    { targetUrn: 'urn:li:activity:9', commentId: '77' },
  );
});

test('an archive becomes posts, comments and portal items with stable fingerprints', () => {
  const zip = makeZip({
    'Basic_LinkedInDataExport/Shares.csv': SHARES,
    'Basic_LinkedInDataExport/Comments.csv': COMMENTS,
    'Basic_LinkedInDataExport/Positions.csv': 'Company Name,Title,Description,Location,Started On,Finished On\nAcme,Engineer,Built things,Pune,Jan 2020,\n',
    'Basic_LinkedInDataExport/Skills.csv': 'Name\nTypeScript\nTypeScript\n',
    'Basic_LinkedInDataExport/messages.csv': 'never,read\n',
  });
  const parsed = parseArchive(zip);
  const kinds = parsed.items.map(i => i.kind).sort();
  assert.deepEqual(kinds, ['COMMENT', 'POSITION', 'POST', 'POST', 'SKILL']);
  assert.ok(!parsed.files.includes('messages.csv'));

  const post = parsed.items.find(i => i.urn === 'urn:li:share:7001')!;
  assert.equal(post.text, 'Hello, "world"\nsecond line');
  const comment = parsed.items.find(i => i.kind === 'COMMENT')!;
  assert.equal(comment.targetUrn, 'urn:li:activity:900');
  assert.equal(comment.commentId, '555');

  assert.deepEqual(parseArchive(zip).items.map(i => i.fingerprint), parsed.items.map(i => i.fingerprint));
});

test('an archive without LinkedIn files is reported, not silently accepted', () => {
  const parsed = parseArchive(makeZip({ 'readme.txt': 'hi' }));
  assert.equal(parsed.items.length, 0);
  assert.match(parsed.warnings.join(' '), /No LinkedIn data files/);
});

test('a quote inside an unquoted field is plain text and does not swallow the rows after it', () => {
  const rows = parseCsvRows('a,b\nhe said "hi,there\nnext,row\n');
  assert.deepEqual(rows, [['a', 'b'], ['he said "hi', 'there'], ['next', 'row']]);
});

test('multi-line comments that LinkedIn leaves unquoted are joined back together', () => {
  const merged = mergeCommentLines([
    { Date: '2026-01-02 10:00:00', Link: 'l1', Message: 'first line' },
    { Date: 'second line, with a comma', Link: '', Message: '' },
    { Date: '2026-01-03 10:00:00', Link: 'l2', Message: 'other' },
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].Message, 'first line\nsecond line, with a comma,,');
  assert.equal(merged[1].Message, 'other');
});

test('group posts keep their urn but cannot be removed through the API', () => {
  const urn = postUrn('https://www.linkedin.com/feed/update/urn:li:groupPost:123-456');
  assert.equal(urn, 'urn:li:groupPost:123-456');
  assert.equal(isApiDeletablePost(urn), false);
  assert.equal(isApiDeletablePost('urn:li:share:9'), true);
  assert.equal(isApiDeletablePost('urn:li:ugcPost:9'), true);
  assert.equal(isApiDeletablePost(null), false);
});

test('the real export layout: reposts, group posts, and comments that have no comment id', () => {
  const zip = makeZip({
    'InstantReposts.csv': 'Date,Link\n2026-02-01 09:00:00,https://www.linkedin.com/feed/update/urn:li:activity:55\n',
    'Shares.csv': 'Date,ShareLink,ShareCommentary,SharedUrl,MediaUrl,Visibility\n2026-02-02 09:00:00,https://www.linkedin.com/feed/update/urn:li:groupPost:1-2,In a group,,,MEMBER_NETWORK\n',
    'Comments.csv': 'Date,Link,Message\n2026-02-03 09:00:00,https://www.linkedin.com/feed/update/urn:li:activity:77,"Same text"\n2026-02-04 09:00:00,https://www.linkedin.com/feed/update/urn:li:activity:77,"Same text"\n',
  });
  const { items } = parseArchive(zip);
  assert.deepEqual(items.map(i => i.kind).sort(), ['COMMENT', 'COMMENT', 'POST', 'REPOST']);
  const comments = items.filter(i => i.kind === 'COMMENT');
  assert.equal(comments[0].commentId, null);
  assert.equal(comments[0].targetUrn, 'urn:li:activity:77');
  assert.notEqual(comments[0].fingerprint, comments[1].fingerprint, 'same text on the same post on two dates are two comments');
  assert.equal(items.find(i => i.kind === 'REPOST')!.urn, 'urn:li:activity:55');
});

test('media dates come out of the sentence LinkedIn writes in Rich_Media.csv', () => {
  assert.equal(mediaDate('You uploaded a feed photo on June 12, 2026 at 9:15 AM (GMT)')?.toISOString(), '2026-06-12T09:15:00.000Z');
  assert.equal(mediaDate('You uploaded a feed video on December 1, 2025 at 12:05 AM (GMT)')?.toISOString(), '2025-12-01T00:05:00.000Z');
  assert.equal(mediaDate('You uploaded a feed photo on March 3, 2024 at 12:30 PM (GMT)')?.toISOString(), '2024-03-03T12:30:00.000Z');
  assert.equal(mediaDate('no date here'), null);
});

test('an article keeps its title, public link and created date, and never its body', () => {
  const html = '<html><head><title>My &amp; your &#39;rules&#39;</title></head><body><h1>x</h1><p>SECRET BODY</p>'
    + '<a href="https://www.linkedin.com/pulse/my-rules-abc12">link</a><p>Created on 2026-03-04 10:30</p></body></html>';
  const item = parseArticleHtml(html)!;
  assert.equal(item.kind, 'ARTICLE');
  assert.equal(item.text, "My & your 'rules'");
  assert.equal(item.url, 'https://www.linkedin.com/pulse/my-rules-abc12');
  assert.equal(item.occurredAt?.toISOString(), '2026-03-04T10:30:00.000Z');
  assert.ok(!JSON.stringify(item).includes('SECRET BODY'));
  assert.equal(parseArticleHtml('<html><body>nothing</body></html>'), null);
});

test('the complete export, private files and all, yields only the public activity', () => {
  const zip = makeZip({
    'Complete/messages.csv': 'CONVERSATION ID,CONTENT\n1,private words\n',
    'Complete/Logins.csv': 'Login Date,IP Address\n2026-01-01,1.2.3.4\n',
    'Complete/Rich_Media.csv': 'Date/Time,Media Description,Media Link\n"You uploaded a feed photo on June 12, 2026 at 9:15 AM (GMT)", -,https://media.licdn.com/x/1.png\n"You uploaded a feed photo on June 13, 2026 at 9:15 AM (GMT)", -,\n',
    'Complete/Votes.csv': 'Date,Link,OptionText\n2026-02-01 08:00:00,https://www.linkedin.com/feed/update/urn:li:ugcPost:42,Option A\n',
    'Complete/Articles/Articles/one.html': '<title>One</title><a href="https://www.linkedin.com/pulse/one-1">x</a>Created on 2026-01-01 00:00',
    'Complete/Articles/Articles/two.html': '<title>Two</title><a href="https://www.linkedin.com/pulse/two-2">x</a>Created on 2026-01-02 00:00',
  });
  const { items } = parseArchive(zip);
  assert.deepEqual(items.map(i => i.kind).sort(), ['ARTICLE', 'ARTICLE', 'MEDIA', 'VOTE']);
  assert.equal(items.find(i => i.kind === 'VOTE')!.targetUrn, 'urn:li:ugcPost:42');
  assert.ok(!JSON.stringify(items).includes('private words'));
  assert.ok(!JSON.stringify(items).includes('1.2.3.4'));
});
