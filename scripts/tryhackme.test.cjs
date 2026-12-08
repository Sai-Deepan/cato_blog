const assert = require('node:assert/strict');
const test = require('node:test');
const snapshot = require('../server/activity/tryhackme-snapshot.json');
const handler = require('../api/tryhackme');

function request() {
  const headers = {};
  return handler({ method: 'GET' }, {
    setHeader(name, value) { headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(body) { return { code: this.code, body, headers }; },
  });
}

test('TryHackMe route caches public data and falls back after provider failures', async (t) => {
  const originalEnv = process.env;
  process.env = { ...originalEnv, TRYHACKME_USERNAME: '' };
  t.after(() => { process.env = originalEnv; });
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-01T12:00:00Z') });
  let blocked = false;
  const fetch = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.hostname, 'tryhackme.com');
    assert.equal(url.searchParams.get('username'), process.env.TRYHACKME_USERNAME);
    assert.deepEqual(options.headers, { Accept: 'application/json' });
    if (blocked) return new Response('<html>Checkpoint</html>', { status: 429, headers: { 'Retry-After': '7200' } });
    if (url.pathname.endsWith('completed-rooms')) {
      return Response.json({ data: { total: 9, rooms: [
        { room: { title: 'Earlier room' }, completedAt: '2025-12-15' },
        { room: { title: 'Latest room' }, completedAt: '2025-12-20' },
      ] } });
    }
    if (url.pathname.endsWith('/badges')) return Response.json({ data: { items: [] } });
    return Response.json({ data: { globalRank: 9, points: 10, streak: 0 } });
  });

  assert.deepEqual((await request()).body, { status: 'disabled' });
  assert.equal(fetch.mock.callCount(), 0);
  process.env.TRYHACKME_USERNAME = 'fixture';
  const [result, duplicate] = await Promise.all([request(), request()]);
  assert.deepEqual(result, duplicate);
  assert.equal(result.headers['Vercel-CDN-Cache-Control'], 's-maxage=86400');
  assert.equal(result.body.profile.data.streak, 0);
  assert.equal(result.body.profile.data.percentile, undefined);
  assert.equal(result.body.badges.data.total, undefined);
  assert.equal(result.body.rooms.data.recent[0].name, 'Latest room');
  assert.equal(fetch.mock.callCount(), 3);
  blocked = true;
  t.mock.timers.tick(86_400_001);
  const stale = await request();
  assert.equal(stale.body.profile.status, 'stale');
  assert.equal(stale.body.updatedAt, result.body.updatedAt);
  t.mock.timers.tick(3_600_001);
  await request();
  assert.equal(fetch.mock.callCount(), 6);

  process.env.TRYHACKME_USERNAME = 'CatoTheYounger';
  const deployedSnapshot = await request();
  assert.equal(deployedSnapshot.code, 200);
  assert.equal(deployedSnapshot.body.profile.status, 'snapshot');
  assert.equal(deployedSnapshot.body.updatedAt, snapshot.updatedAt);
  assert.equal(deployedSnapshot.body.profileUrl, snapshot.profile.profileUrl);
  assert.equal(deployedSnapshot.body.badgeUrl, snapshot.profile.badgeUrl);
  assert.deepEqual(
    JSON.parse(JSON.stringify(deployedSnapshot.body.profile.data)),
    Object.fromEntries(Object.entries(snapshot.profile).filter(([key]) => !key.endsWith('Url'))),
  );
  assert.equal(deployedSnapshot.body.rooms.data, undefined);
  assert.equal(deployedSnapshot.body.badges.data, undefined);

  const originalSnapshot = { ...snapshot };
  Object.assign(snapshot, { username: 'snapshot-test', updatedAt: '2025-12-25', profile: { points: 42 } });
  t.after(() => {
    for (const key of ['username', 'updatedAt', 'profile']) delete snapshot[key];
    Object.assign(snapshot, originalSnapshot);
  });
  process.env.TRYHACKME_USERNAME = 'snapshot-test';
  const fallback = (await request()).body;
  assert.equal(fallback.profile.status, 'snapshot');
  assert.equal(fallback.profile.data.points, 42);
  assert.equal(fallback.updatedAt, '2025-12-25T00:00:00.000Z');
  process.env.TRYHACKME_USERNAME = 'other';
  assert.equal((await request()).body.status, 'unavailable');
});
