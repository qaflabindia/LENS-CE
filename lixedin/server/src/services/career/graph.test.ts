import assert from 'node:assert/strict';
import test from 'node:test';
import { graphRequest, mapLinks, parseEdges } from './graph.js';
const focus = { id: 'role', kind: 'POSITION', text: 'Led the Atlas project with Python' };
const project = { id: 'project', kind: 'PROJECT', text: 'Atlas project' };
const match = { index: 1, reason: 'Worked on Atlas', quote: 'Atlas project' };
test('Only existing endpoints with supporting quotes can appear, once', () => {
  const raw = JSON.stringify({
    edges: [
      match,
      match,
      { ...match, index: 2 },
      { ...match, index: 9 },
      { ...match, index: 3, quote: 'Unrelated expertise' },
    ],
  });
  assert.deepEqual(parseEdges(raw, focus, [project, focus, { ...project, id: 'another' }]), [
    { from: 'role', to: 'project', source: 'role', reason: match.reason, quote: match.quote },
  ]);
  assert.throws(() => parseEdges('invalid', focus, []));
});
test('Reject analysis without consent or outside the loaded archive', async () => {
  const input = { focus: 'unknown', model: 'ollama/test', confirm: true } as const;
  assert.throws(() => graphRequest.parse({ ...input, confirm: false }));
  const prev = { ...process.env };
  try {
    process.env.CAREER_OLLAMA_URL = 'http://localhost:11434';
    process.env.CAREER_OLLAMA_MODEL = 'test';
    await assert.rejects(mapLinks([], input), /Milestone unavailable/);
    await assert.rejects(mapLinks([], { ...input, model: 'other' }), /model changed/);
  } finally {
    process.env = prev;
  }
});
