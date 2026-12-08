const tryhackme = require('../server/activity/tryhackme');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const username = (process.env.TRYHACKME_USERNAME ?? 'CatoTheYounger').trim();
  res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  if (!username) return res.status(200).json({ status: 'disabled' });

  const sections = await tryhackme(username);
  const results = Object.values(sections);
  const synced = results.flatMap(({ updatedAt }) => updatedAt ? [updatedAt] : []).sort();
  const fresh = results.every(({ status }) => status === 'ok');
  const ttl = fresh ? Math.max(1, 86400 - Math.ceil((Date.now() - Date.parse(synced[0])) / 1000)) : 300;
  res.setHeader('Vercel-CDN-Cache-Control', 's-maxage=' + ttl);
  return res.status(200).json({
    username,
    ...tryhackme.profileLinks(username),
    status: fresh ? 'ok' : synced.length ? 'partial' : 'unavailable',
    updatedAt: synced.at(-1),
    ...sections,
  });
};
