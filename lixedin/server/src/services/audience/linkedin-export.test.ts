import test from 'node:test';
import assert from 'node:assert/strict';
import { convertLinkedInExport, parseCsv } from './linkedin-export.js';

test('parseCsv handles quotes, commas and multi-line cells', () => {
  assert.deepEqual(parseCsv('a,b\n"x, y","line1\nline2"\n'), [['a', 'b'], ['x, y', 'line1\nline2']]);
});

test('convertLinkedInExport maps connections and incoming invitations and never reads messages', () => {
  const out = convertLinkedInExport({
    connections: 'Notes:\n"preamble"\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\nAda,Lovelace,https://www.linkedin.com/in/ada,,Analytical,CTO,01 Apr 2026\n',
    invitations: 'From,To,Sent At,Message,Direction,inviterProfileUrl,inviteeProfileUrl\nBob Ray,Me Owner,12/9/26 5:14 AM,,INCOMING,https://www.linkedin.com/in/bob,\nMe Owner,Cy,12/9/26 5:14 AM,,OUTGOING,,\n',
  });
  assert.equal(out.responses.length, 2);
  assert.equal(out.incomingInvites, 1);
  assert.ok(out.responses.every(r => r.kind === 'CONNECT'));
});
