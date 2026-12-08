const fs = require('node:fs/promises');
const path = require('node:path');
const { fetchPublic, normalize, profileLinks } = require('../server/activity/tryhackme');

const directory = path.join(__dirname, '../server/activity');
const snapshotFile = path.join(directory, 'tryhackme-snapshot.json');
const retryFile = path.join(directory, '.tryhackme-retry.json');

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw error;
  }
}

async function sync() {
  const [mode, file, extra] = process.argv.slice(2);
  if (extra || (mode !== undefined && (mode !== '--import' || !file))) {
    throw new Error('Usage: npm run sync:tryhackme [-- --import path/to/profile.json]');
  }
  const previous = await readJson(snapshotFile, {});
  const username = (process.env.TRYHACKME_USERNAME ?? previous.username ?? '').trim();
  if (!username) throw new Error('Set TRYHACKME_USERNAME before synchronizing.');

  let raw;
  if (file) {
    raw = await readJson(file);
  } else {
    const retry = await readJson(retryFile, {});
    if (Date.now() < retry.retryAt) {
      throw new Error('TryHackMe requested a pause until ' + new Date(retry.retryAt).toISOString());
    }
    try {
      raw = await fetchPublic('profile', username);
    } catch (error) {
      if (error.retryAt) await fs.writeFile(retryFile, JSON.stringify({ retryAt: error.retryAt }));
      throw error;
    }
  }

  const data = raw?.data ?? raw;
  const reportedUsername = (data?.user ?? data?.profile ?? data)?.username;
  if (typeof reportedUsername === 'string' && reportedUsername.toLowerCase() !== username.toLowerCase()) {
    throw new Error('The response username differs from TRYHACKME_USERNAME.');
  }
  const profile = normalize('profile', raw);
  if (!profile || ![profile.rank, profile.points, profile.roomsCompleted, profile.badgeCount].some(Number.isFinite)) {
    throw new Error('The response contains no recognized profile totals.');
  }
  const snapshot = { username, updatedAt: new Date().toISOString(), profile: { ...profile, ...profileLinks(username) } };
  const temporary = snapshotFile + '.' + process.pid + '.tmp';
  await fs.writeFile(temporary, JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' });
  try {
    await fs.rename(temporary, snapshotFile);
  } finally {
    await fs.rm(temporary, { force: true });
  }
  console.log('Updated the TryHackMe snapshot for ' + username + ' at ' + snapshot.updatedAt);
}

sync().catch((error) => {
  console.error(error.message + ' The previous snapshot was preserved.');
  process.exitCode = 1;
});
