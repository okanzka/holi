/* ============ Heybe — visit counter ============
   server.js calls record() for every page it serves; one line per page view goes to
   visits/YYYY-MM-DD.jsonl (never served, never committed). No IP address and no name is
   stored: a visitor is a random code kept in a cookie. Days older than KEEP_DAYS are deleted.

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

/* one page view -> the line to store and the cookie to set, or null when it is not a person opening a page */
function visit(headers, page, now){
  const ua = headers['user-agent'];
  if (isBot(ua) || /prefetch|prerender/i.test(headers['sec-purpose'] || headers.purpose || '')) return null;
  const known = /(?:^|;\s*)hv=([a-f0-9]{16})(?:;|$)/.exec(headers.cookie || '');
  const id = known ? known[1] : crypto.randomBytes(8).toString('hex');
  const entry = { t: now.toISOString(), v: id, p: page, d: deviceOf(ua), via: headers['cf-connecting-ip'] ? 'link' : 'home' };
  if (/^[A-Z]{2}$/.test(headers['cf-ipcountry'] || '')) entry.c = headers['cf-ipcountry'];   // added by the Cloudflare tunnel
  return { entry, cookie: `hv=${id}; Max-Age=${KEEP_DAYS * 86400}; Path=/; HttpOnly; SameSite=Lax` };
}

function prune(dir, now){
  const oldest = daysBefore(now, KEEP_DAYS);
  for (const f of fs.readdirSync(dir)) {
    const m = DAY_FILE.exec(f);
    if (m && m[1] < oldest) fs.unlinkSync(path.join(dir, f));
  }
}

/* counts the page view and returns the cookie to send (or null); a full disk or a missing folder never breaks the page */
function record(headers, page, dir = DIR, now = new Date()){
  try {
    const v = visit(headers, page, now);
    if (!v) return null;
    const file = path.join(dir, dayOf(now) + '.jsonl');
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(file)) prune(dir, now);                            // first visit of the day
    fs.appendFileSync(file, JSON.stringify(v.entry) + '\n');
    return v.cookie;
  } catch (e) { console.error('Visit not counted: ' + e.message); return null; }
}

/* the last `days` calendar days, today included */
function summary(days, dir = DIR, now = new Date()){
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => DAY_FILE.test(f)).sort() : [];
  const from = daysBefore(now, days - 1);
  const group = () => new Map();                                          // name -> {people:Set, views}
  const add = (g, key, v) => { const x = g.get(key) || { people: new Set(), views: 0 }; x.people.add(v); x.views++; g.set(key, x); };
  const all = group(), by = { day: group(), via: group(), device: group(), country: group(), page: group() };
  for (const f of files) {
    const day = f.slice(0, 10);
    if (day < from || day > dayOf(now)) continue;
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      let e; try { e = JSON.parse(line); } catch (err) { continue; }       // blank or half-written line
      add(all, 'all', e.v); add(by.day, day, e.v); add(by.via, e.via, e.v); add(by.device, e.d, e.v); add(by.page, e.p, e.v);
      if (e.c) add(by.country, e.c, e.v);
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
  const titles = { day: 'By day', via: 'From (link = public link, home = home network)', device: 'Device', country: 'Country', page: 'Page' };
  for (const k in titles) {
    if (!s[k].length) continue;
    console.log(`\n  ${titles[k]}`);
    for (const r of s[k]) console.log(`    ${r.name.padEnd(16)} ${String(r.people).padStart(4)} people ${String(r.views).padStart(6)} views`);
  }
  console.log('');
}

module.exports = { visit, record, summary, deviceOf, isBot, KEEP_DAYS };
if (require.main === module) {
  const days = process.argv[2] === undefined ? 7 : Number(process.argv[2]);
  if (!Number.isInteger(days) || days < 1 || days > KEEP_DAYS) { console.error(`Usage: node stats.js [days, 1-${KEEP_DAYS}]`); process.exit(1); }
  print(summary(days));
}
