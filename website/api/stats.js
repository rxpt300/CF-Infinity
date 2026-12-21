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

// Google may answer a server with a cookie-consent page, so send the consent
// cookies a browser would have, and try the old store address as well.
const CWS_URLS = [
  CWS_URL,
  'https://chromewebstore.google.com/detail/cf-infinity-%E2%80%94-codeforces/hohcbbjpibjnndmmmibbgaooghbdceih?hl=en&gl=US',
  'https://chrome.google.com/webstore/detail/hohcbbjpibjnndmmmibbgaooghbdceih?hl=en'
];
const CWS_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml',
  'Accept-Language': 'en-US,en;q=0.9',
  'Cookie': 'CONSENT=YES+cb; SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg'
};

function parseUsers(html) {
  const pats = [
    />\s*([\d,]+)(\+?)\s+users?\s*</i,
    /([\d,]+)(\+?)\s+users?\b/i,
    /"([\d,]+)\+? users"/i
  ];
  for (const p of pats) {
    const m = html.match(p);
    if (m) {
      const n = parseInt(m[1].replace(/,/g, ''), 10);
      if (Number.isFinite(n)) return { users: n, plus: m[2] === '+' };
    }
  }
  return null;
}

// The store page carries its data in AF_initDataCallback({key: 'ds:0', ... data:[...]}).
// Pull that array out by matching brackets, then JSON.parse it.
function extractDs0(html) {
  const k = html.indexOf("key: 'ds:0'");
  if (k < 0) return null;
  const d = html.indexOf('data:', k);
  if (d < 0) return null;
  const start = html.indexOf('[', d);
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '[') depth++;
    else if (c === ']' && --depth === 0) {
      const raw = html.slice(start, i + 1);
      try { return { raw, data: JSON.parse(raw) }; } catch (e) { return { raw, data: null }; }
    }
  }
  return null;
}

// Numbers in the first record, with their paths, so debug mode shows where the count sits.
function numericPaths(node, path, out, depth) {
  if (out.length > 80 || depth > 3) return out;
  if (typeof node === 'number') out.push([path.join('.'), node]);
  else if (Array.isArray(node)) node.forEach((v, i) => numericPaths(v, path.concat(i), out, depth + 1));
  return out;
}

function snippets(html) {
  const out = [];
  const grab = (re, max) => {
    let m, n = 0;
    re.lastIndex = 0;
    while ((m = re.exec(html)) && n < max) {
      out.push(html.slice(Math.max(0, m.index - 90), m.index + 90).replace(/\s+/g, ' '));
      n++;
    }
  };
  grab(/users?/gi, 8);
  grab(/CF Infinity/g, 3);
  grab(/hohcbbjpibjnndmmmibbgaooghbdceih",/g, 3);
  return out;
}

// Where the user count sits inside ds:0. Set from what debug mode shows.
// data[0][14] is the user count (data[0][3] is the rating, data[0][4] the number of ratings).
const DS0_USERS_PATH = [0, 14];

function usersFromDs0(data) {
  if (!DS0_USERS_PATH || !Array.isArray(data) || !Array.isArray(data[0]) || data[0][0] !== 'hohcbbjpibjnndmmmibbgaooghbdceih') return null;
  let v = data;
  for (const i of DS0_USERS_PATH) { if (v == null) return null; v = v[i]; }
  return typeof v === 'number' && Number.isFinite(v) ? { users: v, plus: false } : null;
}

async function chromeUsers(debug) {
  for (const url of CWS_URLS) {
    try {
      const r = await withTimeout(url, { headers: CWS_HEADERS, redirect: 'follow' });
      const html = r.ok ? await r.text() : '';
      let got = r.ok ? parseUsers(html) : null;
      const ds0 = r.ok ? extractDs0(html) : null;
      if (!got && ds0 && ds0.data) got = usersFromDs0(ds0.data);
      if (debug) debug.push({ url, status: r.status, final: r.url, length: html.length, consent: /consent\.google/i.test(r.url + html.slice(0, 2000)), found: !!got, ds0Head: ds0 ? ds0.raw.slice(0, 1500) : null, ds0Numbers: ds0 && ds0.data ? numericPaths(ds0.data[0], ['0'], [], 0) : null });
      if (got) return got;
    } catch (e) {
      if (debug) debug.push({ url, error: String(e && e.message || e) });
    }
  }
  return null;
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
  const debug = req && req.query && req.query.debug ? [] : null;
  let [chrome, firefox, github, downloads] = await Promise.all([chromeUsers(debug), firefoxUsers(), githubStars(), githubDownloads()]);
  // If the store page can't be read from Vercel, CHROME_USERS (a Vercel
  // environment variable) can hold the number from the developer dashboard.
  if (!chrome && process.env.CHROME_USERS && /^\d+$/.test(process.env.CHROME_USERS)) {
    chrome = { users: parseInt(process.env.CHROME_USERS, 10), plus: false, manual: true };
  }
  if (github) github.downloads = downloads;
  const parts = [chrome && chrome.users, firefox && firefox.users, downloads].filter(n => typeof n === 'number');
  const total = parts.length ? parts.reduce((a, b) => a + b, 0) : null;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', debug ? 'no-store' : (chrome ? 'public, s-maxage=21600, stale-while-revalidate=86400' : 'public, s-maxage=600'));
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.status(200).send(JSON.stringify(Object.assign({ total, chrome, firefox, github, updated: new Date().toISOString() }, debug ? { debug } : {})));
};
