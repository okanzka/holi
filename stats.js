/* ============ Heybe — visit counter ============
   A page gives the browser a cookie with a random code; when the opened page then loads
   js/common.js, record() writes one line to visits/YYYY-MM-DD.jsonl (never served, never
   committed). So scanners that only download the HTML are not counted. No IP address and no
   name is stored. Days older than KEEP_DAYS are deleted.

   Read it:  node stats.js        (last 7 days)
             node stats.js 30     (last 30 days)                                   */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.join(__dirname, 'visits');
const KEEP_DAYS = 90;
const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
// crawlers, link previews (WhatsApp, Telegram...), scripts and test browsers are not people (Cubot is a phone brand)
const BOT = /(?<!cu)bot\b|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|curl|wget|python|node|undici|go-http|okhttp|java\/|headless|lighthouse|scan|monitor/i;

const dayOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysBefore = (now, n) => dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
const isBot = ua => !ua || BOT.test(ua);
const deviceOf = ua => /ipad|tablet|android(?!.*mobile)/i.test(ua) ? 'tablet' : /mobi|iphone|android/i.test(ua) ? 'phone' : 'computer';

const codeOf = headers => (/(?:^|;\s*)hv=([a-f0-9]{16})(?:;|$)/.exec(headers.cookie || '') || [])[1];

/* the cookie to send with a page: a known visitor keeps their code */
const cookieFor = headers => isBot(headers['user-agent']) ? null
  : `hv=${codeOf(headers) || crypto.randomBytes(8).toString('hex')}; Max-Age=${KEEP_DAYS * 86400}; Path=/; HttpOnly; SameSite=Lax`;

/* the page that loaded the script, or null */
function pageOf(referer){
  let page;
  try { page = new URL(referer).pathname.slice(1) || 'index.html'; } catch (e) { return null; }
  return /^[\w-]+\.html$/.test(page) && fs.existsSync(path.join(__dirname, page)) ? page : null;
}

/* a js/common.js request -> the line to store, or null when it is not a person opening a page */
function visit(headers, now){
  const ua = headers['user-agent'], v = codeOf(headers), p = pageOf(headers.referer);
  if (isBot(ua) || !v || !p || /prefetch|prerender/i.test(headers['sec-purpose'] || headers.purpose || '')) return null;
  // the public link comes through a proxy (Tailscale Funnel); own Tailscale devices carry a login and count as home
  const via = headers['x-forwarded-for'] && !headers['tailscale-user-login'] ? 'link' : 'home';
  return { t: now.toISOString(), v, p, d: deviceOf(ua), via };
}

function prune(dir, now){
  const oldest = daysBefore(now, KEEP_DAYS);
  for (const f of fs.readdirSync(dir)) {
    const m = DAY_FILE.exec(f);
    if (m && m[1] < oldest) fs.unlinkSync(path.join(dir, f));
  }
}

/* counts the page view; a full disk or a missing folder never breaks the page */
function record(headers, dir = DIR, now = new Date()){
  try {
    const entry = visit(headers, now);
    if (!entry) return;
    const file = path.join(dir, dayOf(now) + '.jsonl');
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(file)) prune(dir, now);                            // first visit of the day
    fs.appendFileSync(file, JSON.stringify(entry) + '\n');
  } catch (e) { console.error('Visit not counted: ' + e.message); }
}

/* the last `days` calendar days, today included */
function summary(days, dir = DIR, now = new Date()){
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => DAY_FILE.test(f)).sort() : [];
  const from = daysBefore(now, days - 1);
  const group = () => new Map();                                          // name -> {people:Set, views}
  const add = (g, key, v) => { const x = g.get(key) || { people: new Set(), views: 0 }; x.people.add(v); x.views++; g.set(key, x); };
  const all = group(), by = { day: group(), via: group(), device: group(), page: group() };
  for (const f of files) {
    const day = f.slice(0, 10);
    if (day < from || day > dayOf(now)) continue;
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      let e; try { e = JSON.parse(line); } catch (err) { continue; }       // blank or half-written line
      add(all, 'all', e.v); add(by.day, day, e.v); add(by.via, e.via, e.v); add(by.device, e.d, e.v); add(by.page, e.p, e.v);
    }
  }
  const flat = g => [...g].map(([name, x]) => ({ name, people: x.people.size, views: x.views }));
  const total = flat(all)[0] || { people: 0, views: 0 };
  const res = { from, to: dayOf(now), since: files.length ? files[0].slice(0, 10) : null, people: total.people, views: total.views };
  for (const k in by) res[k] = k === 'day' ? flat(by[k]) : flat(by[k]).sort((a, b) => b.people - a.people || b.views - a.views);
  return res;
}

function print(s){
  console.log(`\n  Heybe visits, ${s.from} to ${s.to}: ${s.people} people, ${s.views} page views`);
  if (!s.since) return console.log('  Nothing recorded yet.\n');
  if (s.since > s.from) console.log(`  (first recorded day: ${s.since})`);
  const titles = { day: 'By day', via: 'From (link = public link, home = home network and own Tailscale devices)', device: 'Device', page: 'Page' };
  for (const k in titles) {
    if (!s[k].length) continue;
    console.log(`\n  ${titles[k]}`);
    for (const r of s[k]) console.log(`    ${r.name.padEnd(16)} ${String(r.people).padStart(4)} people ${String(r.views).padStart(6)} views`);
  }
  console.log('');
}

module.exports = { cookieFor, visit, record, summary, deviceOf, isBot, KEEP_DAYS };
if (require.main === module) {
  const days = process.argv[2] === undefined ? 7 : Number(process.argv[2]);
  if (!Number.isInteger(days) || days < 1 || days > KEEP_DAYS) { console.error(`Usage: node stats.js [days, 1-${KEEP_DAYS}]`); process.exit(1); }
  print(summary(days));
}
