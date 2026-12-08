const assert = require('node:assert/strict');
const test = require('node:test');
const { annualWindow, summarize } = require('../server/activity/calendar');
const handler = require('../api/activity');

async function request(method = 'GET') {
  const headers = {};
  return handler({ method }, {
    setHeader(name, value) { headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(body) { return { code: this.code, body, headers }; },
  });
}

test('UTC leap-day window and current streak with an unfinished day', () => {
  const { from, to, days } = annualWindow(new Date('2024-03-01T00:30:00+05:30'));
  assert.equal(from, '2023-03-02');
  assert.equal(to, '2024-02-29');
  assert.equal(new Set(days).size, 365);
  assert.deepEqual(summarize([0, 1, 2, 0].map((count) => ({ count }))), {
    total: 3, active: 2, longest: 2, current: 2,
  });
  assert.equal(summarize([1, 0, 0].map((count) => ({ count }))).current, 0);
});

test('activity route handles missing config, deduplication, empty data and provider outages', async (t) => {
  const originalEnv = process.env;
  process.env = { ...originalEnv, GITHUB_TOKEN: '', LEETCODE_USERNAME: '', GITHUB_USERNAME: 'activity-test' };
  t.after(() => { process.env = originalEnv; });
  const now = new Date('2025-01-02T12:00:00Z');
  t.mock.timers.enable({ apis: ['Date'], now });
  let outage = false;
  const mockFetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.signal.aborted, false);
    const { variables } = JSON.parse(options.body);
    if (url.includes('github.com')) {
      assert.equal(options.headers.Authorization, 'Bearer fixture-token');
      assert.match(variables.merged, /is:pr is:merged is:public.*merged:2024-01-04\.\.2025-01-02/);
      if (outage) return new Response(null, { status: 429 });
      const contributionDays = annualWindow(now).days.map((date) => ({
        date, contributionCount: 0, contributionLevel: 'NONE',
      }));
      return Response.json({ data: {
        user: {
          login: 'activity-test',
          repositories: { totalCount: 0 },
          contributionsCollection: { contributionCalendar: { weeks: [{ contributionDays }] } },
        },
        search: { issueCount: 0 },
      } });
    }
    assert.equal(options.headers.Authorization, undefined);
    assert.equal(variables.startYear, 2024);
    assert.equal(variables.endYear, 2025);
    if (outage) throw new DOMException('Timed out', 'TimeoutError');
    return Response.json({ data: {
      allQuestionsCount: [{ difficulty: 'Easy', count: 100 }],
      matchedUser: {
        username: 'fixture',
        submitStatsGlobal: { acSubmissionNum: [{ difficulty: 'All', count: 1 }] },
        start: { submissionCalendar: '{"1735603200":2}' },
        end: { submissionCalendar: '{"1735689600":3}' },
      },
      userContestRanking: null,
    } });
  });

  const missing = await request();
  assert.equal(missing.body.github.status, 'unavailable');
  assert.equal(missing.body.leetcode.status, 'disabled');
  assert.equal(mockFetch.mock.callCount(), 0);
  assert.equal((await request('POST')).code, 405);

  process.env.GITHUB_TOKEN = 'fixture-token';
  process.env.LEETCODE_USERNAME = 'fixture';
  const [success, duplicate] = await Promise.all([request(), request()]);
  assert.deepEqual(success, duplicate);
  assert.equal(mockFetch.mock.callCount(), 2);
  assert.equal(success.body.github.data.total, 0);
  assert.equal(success.body.github.data.merged, 0);
  assert.equal(success.body.github.data.days.length, 365);
  assert.equal(success.body.leetcode.data.activity.longest, 2);
  assert.equal(success.body.leetcode.data.attended, null);
  assert.equal(success.body.leetcode.data.solved, 1);
  assert.match(success.headers['Vercel-CDN-Cache-Control'], /s-maxage=3600/);
  assert.ok(!JSON.stringify(success).includes('fixture-token'));

  t.mock.timers.tick(3_600_001);
  outage = true;
  const stale = await request();
  assert.equal(stale.body.github.status, 'stale');
  assert.equal(stale.body.leetcode.status, 'stale');
  assert.equal(stale.body.github.data.updatedAt, success.body.github.data.updatedAt);
  await request();
  assert.equal(mockFetch.mock.callCount(), 4);

  process.env.LEETCODE_USERNAME = 'other-profile';
  const failed = await request();
  assert.equal(failed.code, 503);
  assert.equal(failed.body.leetcode.status, 'unavailable');
  assert.equal(failed.body.leetcode.data, undefined);
  assert.equal(failed.body.github.status, 'stale');
});
