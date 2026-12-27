import assert from 'node:assert/strict';
import test from 'node:test';
import { readAnalytics, finishAnalytics, startAnalytics } from './linkedin-analytics.service.js';

const both = 'r_member_profileAnalytics,r_member_postAnalytics';
const now = new Date('2026-01-02T12:00:00Z');
test('followers are current and post totals cover only completed UTC days', async () => {
  const result = await readAnalytics('test', '202611', both, now, async (input, options) => {
    const url = String(input);
    assert.equal(new Headers(options?.headers).get('LinkedIn-Version'), '202611');
    if (url.endsWith('/memberFollowersCount?q=me'))
      return Response.json({ elements: [{ memberFollowersCount: 91 }] });
    assert.ok(
      url.endsWith(
        '&aggregation=TOTAL&dateRange=(start:(day:3,month:12,year:2025),end:(day:2,month:1,year:2026))',
      ),
    );
    return Response.json({ elements: url.includes('queryType=COMMENT&') ? [] : [{ count: 0 }] });
  });
  assert.equal(result.metrics.followers, 91);
  assert.equal(result.metrics.IMPRESSION, 0);
  assert.equal(result.metrics.COMMENT, undefined);
  assert.equal(Object.keys(result.metrics).length, 11);
  assert.deepEqual(result.issues, ['missing']);
  assert.equal(result.through, '2026-01-01');
});
test('partial scope only reads authorized metrics', async () => {
  let calls = 0;
  const result = await readAnalytics('test', '202611', 'r_member_profileAnalytics', now, async () => {
    calls++;
    return Response.json({ elements: [{ memberFollowersCount: 0 }] });
  });
  assert.equal(calls, 1);
  assert.deepEqual(result.metrics, { followers: 0 });
  assert.deepEqual(result.issues, ['posts']);
});
test('rejected and rate limited requests do not become zero metrics', async () => {
  for (const [status, issue] of [
    [401, 'expired'],
    [429, 'limit'],
  ] as const) {
    let calls = 0;
    const result = await readAnalytics('test', '202611', both, now, async () => {
      calls++;
      return new Response(null, { status });
    });
    assert.equal(calls, 1);
    assert.deepEqual(result.issues, [issue]);
    assert.deepEqual(result.metrics, {});
  }
});
test('analytics consent is read-only, browser-bound and single use', async () => {
  process.env.LINKEDIN_CLIENT_ID ||= 'test';
  process.env.LINKEDIN_CLIENT_SECRET ||= 'test';
  process.env.LINKEDIN_TOKEN_KEY ||= 'test';
  const { url, nonce } = startAnalytics('test-profile', 'all');
  const params = new URL(url).searchParams;
  const state = params.get('state')!;
  assert.equal(params.get('scope'), 'openid profile r_member_profileAnalytics r_member_postAnalytics');
  assert.equal(await finishAnalytics(state, undefined, 'ignored', undefined), 'expired');
  assert.equal(await finishAnalytics(state, nonce, undefined, 'unauthorized_scope_error'), 'permissions');
  assert.equal(await finishAnalytics(state, nonce, undefined, 'access_denied'), 'expired');
});
