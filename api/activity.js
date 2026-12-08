const { annualWindow } = require('../server/activity/calendar');
const github = require('../server/activity/github');
const leetcode = require('../server/activity/leetcode');

function createCache() {
  let key;
  let data;
  let inFlight;
  let refreshAfter = 0;
  let status;

  return async (nextKey, load) => {
    if (nextKey !== key) {
      key = nextKey;
      data = undefined;
      inFlight = undefined;
      refreshAfter = 0;
    }
    if (Date.now() < refreshAfter) return { status, data };
    if (inFlight) return inFlight;

    inFlight = (async () => {
      try {
        const next = await load();
        if (key !== nextKey) return { status: 'unavailable' };
        data = { ...next, updatedAt: new Date().toISOString() };
        status = 'ok';
        refreshAfter = Date.now() + 3_600_000;
      } catch {
        if (key !== nextKey) return { status: 'unavailable' };
        status = data ? 'stale' : 'unavailable';
        refreshAfter = Date.now() + 60_000;
      }
      inFlight = undefined;
      return { status, data };
    })();
    return inFlight;
  };
}

const githubCache = createCache();
const leetcodeCache = createCache();

module.exports = async function activity(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const now = new Date();
  const window = annualWindow(now);
  const login = process.env.GITHUB_USERNAME?.trim() || 'Sai-Deepan';
  const token = process.env.GITHUB_TOKEN?.trim();
  const username = (process.env.LEETCODE_USERNAME ?? 'deepan-sai').trim();
  const [githubResult, leetcodeResult] = await Promise.all([
    token && /^[a-z\d-]{1,39}$/i.test(login)
      ? githubCache(login, () => github(login, token, window, now))
      : { status: 'unavailable' },
    username ? leetcodeCache(username, () => leetcode(username, window)) : { status: 'disabled' },
  ]);

  const fresh = (githubResult.status === 'ok' || !token) && ['ok', 'disabled'].includes(leetcodeResult.status);
  const failedRefresh = (token && githubResult.status === 'unavailable') || leetcodeResult.status === 'unavailable';
  const cacheAges = [githubResult, leetcodeResult]
    .filter((result) => result.data)
    .map((result) => Date.now() - Date.parse(result.data.updatedAt));
  const freshFor = Math.max(1, 3600 - Math.ceil(Math.max(0, ...cacheAges) / 1000));
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  res.setHeader('Vercel-CDN-Cache-Control', fresh
    ? 's-maxage=' + freshFor + ', stale-while-revalidate=300, stale-if-error=86400'
    : 's-maxage=60');
  return res.status(failedRefresh ? 503 : 200).json({ github: { username: login, ...githubResult }, leetcode: leetcodeResult });
};
