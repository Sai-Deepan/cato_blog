const snapshot = require('./tryhackme-snapshot.json');

const DAY = 86_400_000;
const routes = {
  profile: 'public-profile',
  rooms: 'public-profile/completed-rooms',
  badges: 'users/badges',
};
const cache = new Map();

function number(...values) {
  return values.find((value) => typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

function label(...values) {
  return values.find((value) => typeof value === 'string' && value.trim())?.trim();
}

function timestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : undefined;
}

function profile(data) {
  const user = data?.user ?? data?.profile ?? data;
  const stats = data?.stats ?? user?.stats ?? user;
  return {
    rank: number(stats?.globalRank, stats?.rank, user?.globalRank, user?.rank),
    points: number(stats?.points, stats?.totalPoints, user?.points),
    roomsCompleted: number(stats?.roomsCompleted, stats?.completedRooms, stats?.completedRoomsCount, stats?.completedRoomCount, user?.roomsCompleted),
    badgeCount: number(stats?.badgeCount, stats?.badgesCount, stats?.badges, stats?.totalBadges, user?.badgeCount),
    streak: number(stats?.streak?.current, stats?.streak, stats?.currentStreak, user?.streak),
    level: number(stats?.level?.number, stats?.level, user?.level) ?? label(stats?.level?.title, stats?.level, user?.level),
    percentile: number(stats?.percentile, user?.percentile),
    topPercentage: number(stats?.topPercentage, stats?.topPercent, user?.topPercentage),
    longestStreak: number(stats?.longestStreak, stats?.streak?.longest, user?.longestStreak),
    league: label(stats?.league?.name, stats?.league, user?.league?.name, user?.league),
    capabilityScore: number(stats?.capabilityScore, user?.capabilityScore),
    learningPath: label(stats?.currentLearningPath?.title, stats?.currentLearningPath?.name,
      stats?.currentLearningPath, user?.currentLearningPath?.title, user?.currentLearningPath?.name,
      user?.currentLearningPath, stats?.learningPath?.title, stats?.learningPath),
  };
}

function history(data, kind) {
  const records = Array.isArray(data) ? data
    : kind === 'rooms' ? data?.completedRooms ?? data?.rooms ?? data?.items
    : data?.badges ?? data?.items;
  const total = Array.isArray(data) ? undefined : number(data?.total, data?.totalCount,
    data?.pagination?.total, kind === 'rooms' ? data?.roomsCompleted : data?.badgeCount);
  return {
    total,
    recent: Array.isArray(records) ? records.flatMap((record) => {
      const item = (kind === 'rooms' ? record?.room : record?.badge) ?? record;
      const name = label(item?.title, item?.name, record?.name);
      const date = timestamp(record?.date ?? (kind === 'rooms' ? record?.completedAt : record?.earnedAt ?? record?.awardedAt));
      return name && date ? [{ name, date }] : [];
    }).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5) : undefined,
  };
}

function normalize(kind, input) {
  const data = input?.data ?? input;
  const result = kind === 'profile' ? profile(data) : history(data, kind);
  return Object.values(result).some((value) => value !== undefined) ? result : undefined;
}

async function fetchPublic(kind, username) {
  const url = new URL('https://tryhackme.com/api/v2/' + routes[kind]);
  url.searchParams.set('username', username);
  const response = await fetch(url, {
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (response.status === 429 || (response.status === 503 && response.headers.has('retry-after'))) {
    const retry = response.headers.get('retry-after');
    const date = /^\d+$/.test(retry ?? '') ? Date.now() + Number(retry) * 1000 : Date.parse(retry);
    const retryAt = Math.max(Date.now() + 3_600_000, Number.isFinite(date) ? date : 0);
    throw Object.assign(new Error('TryHackMe returned HTTP ' + response.status), { retryAt });
  }
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('TryHackMe returned an unavailable or non-JSON response (HTTP ' + response.status + ')');
  }
  return response.json();
}

function profileLinks(username) {
  const handle = encodeURIComponent(username);
  return {
    profileUrl: 'https://tryhackme.com/p/' + handle,
    badgeUrl: 'https://tryhackme-badges.s3.amazonaws.com/' + handle + '.png',
  };
}

async function refresh(kind, username, entry) {
  try {
    const data = normalize(kind, await fetchPublic(kind, username));
    if (!data) throw new Error('TryHackMe response has no supported fields');
    entry.live = { data, updatedAt: new Date().toISOString() };
    entry.expires = Date.now() + DAY;
    entry.fresh = true;
  } catch (error) {
    entry.expires = error.retryAt ?? Date.now() + 300_000;
  }
}

async function load(kind, username) {
  const key = username + ':' + kind;
  if (!cache.has(key)) cache.set(key, { expires: 0, fresh: false });
  const entry = cache.get(key);
  if (Date.now() >= entry.expires && !entry.pending) {
    entry.fresh = false;
    entry.pending = refresh(kind, username, entry).finally(() => { entry.pending = undefined; });
  }
  if (entry.pending) await entry.pending;
  if (entry.live) return { ...entry.live, status: entry.fresh ? 'ok' : 'stale' };
  if (label(snapshot.username)?.toLowerCase() === username.toLowerCase()) {
    const updatedAt = timestamp(snapshot.updatedAt);
    const data = normalize(kind, snapshot[kind]);
    if (updatedAt && data) return { data, updatedAt, status: 'snapshot' };
  }
  return { status: 'unavailable' };
}

module.exports = async function tryhackme(username) {
  const kinds = Object.keys(routes);
  const results = await Promise.all(kinds.map((kind) => load(kind, username)));
  return Object.fromEntries(kinds.map((kind, index) => [kind, results[index]]));
};
module.exports.fetchPublic = fetchPublic;
module.exports.normalize = normalize;
module.exports.profileLinks = profileLinks;
