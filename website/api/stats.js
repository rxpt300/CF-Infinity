// GET /api/stats -> live user counts for the landing page.
// Runs on Vercel as a serverless function; the response is cached at the edge
// for 6 hours so the stores are asked at most a few times a day.
//
// Chrome: the Chrome Web Store has no public API, so this reads the
// "N users" line from the extension's public store page. If Google changes
// the page, chrome comes back as null and the site hides that number.
// Firefox: addons.mozilla.org's public API (average daily users).
// GitHub: stars, and zip downloads summed over every release's files.
// total = Chrome users + Firefox users + GitHub zip downloads.

const CWS_URL = 'https://chromewebstore.google.com/detail/hohcbbjpibjnndmmmibbgaooghbdceih?hl=en';
const AMO_URL = 'https://addons.mozilla.org/api/v5/addons/addon/cf-infinity/';
const GH_URL = 'https://api.github.com/repos/Sukumarsawant/CF-Infinity';

async function withTimeout(url, opts = {}, ms = 8000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function chromeUsers() {
  try {
    const r = await withTimeout(CWS_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; cf-infinity-site)', 'Accept-Language': 'en-US,en;q=0.9' }
    });
    if (!r.ok) return null;
    const html = await r.text();
    const m = html.match(/>\s*([\d,]+)(\+?)\s+users?\s*</i) || html.match(/([\d,]+)(\+?)\s+users?\b/i);
    if (!m) return null;
    const n = parseInt(m[1].replace(/,/g, ''), 10);
    return Number.isFinite(n) ? { users: n, plus: m[2] === '+' } : null;
  } catch (e) {
    return null;
  }
}

async function firefoxUsers() {
  try {
    const r = await withTimeout(AMO_URL);
    if (!r.ok) return null;
    const d = await r.json();
    return {
      users: typeof d.average_daily_users === 'number' ? d.average_daily_users : null,
      rating: d.ratings ? d.ratings.average : null,
      ratings: d.ratings ? d.ratings.count : null
    };
  } catch (e) {
    return null;
  }
}

async function githubStars() {
  try {
    const r = await withTimeout(GH_URL, { headers: { 'User-Agent': 'cf-infinity-site', Accept: 'application/vnd.github+json' } });
    if (!r.ok) return null;
    const d = await r.json();
    return { stars: d.stargazers_count, forks: d.forks_count, issues: d.open_issues_count };
  } catch (e) {
    return null;
  }
}

async function githubDownloads() {
  try {
    const r = await withTimeout(GH_URL + '/releases?per_page=100', { headers: { 'User-Agent': 'cf-infinity-site', Accept: 'application/vnd.github+json' } });
    if (!r.ok) return null;
    const list = await r.json();
    let n = 0;
    for (const rel of list) for (const a of rel.assets || []) n += a.download_count || 0;
    return n;
  } catch (e) {
    return null;
  }
}

module.exports = async (req, res) => {
  const [chrome, firefox, github, downloads] = await Promise.all([chromeUsers(), firefoxUsers(), githubStars(), githubDownloads()]);
  if (github) github.downloads = downloads;
  const parts = [chrome && chrome.users, firefox && firefox.users, downloads].filter(n => typeof n === 'number');
  const total = parts.length ? parts.reduce((a, b) => a + b, 0) : null;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.status(200).send(JSON.stringify({ total, chrome, firefox, github, updated: new Date().toISOString() }));
};
