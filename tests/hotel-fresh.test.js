/* Dec 2026 audit: hotel prices could be 12 hours old (6 h on the server, then 6 h more in the browser) and still read as live. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const { hotelSearch, hotelFree } = require('../server.js');

const json = body => ({ ok: true, status: 200, json: async () => body });

test('the server says when it asked, and asks again after an hour', async t => {
  process.env.SERPAPI_KEY = 'test';
  let calls = 0;
  global.fetch = async () => { calls++; return json({ properties: [{ name: 'A', rate_per_night: { extracted_lowest: 50 } }] }); };
  const q = new URLSearchParams({ q: 'hotels in Fresh City', ci: '2027-02-10', co: '2027-02-12' });
  const t0 = Date.now(), a = JSON.parse((await hotelSearch(q)).body);
  assert.ok(a.at >= t0 && a.at <= Date.now(), 'when the prices were asked');
  assert.equal(JSON.parse((await hotelSearch(q)).body).at, a.at);         // from the cache: still the time they were asked
  t.mock.method(Date, 'now', () => t0 + 61 * 60e3);
  await hotelSearch(q);
  assert.equal(calls, 2, 'older than an hour: asked again');
  t.mock.restoreAll();
  delete process.env.SERPAPI_KEY;
});

test('the free source says when it asked too', async () => {
  global.fetch = async url => { const u = new URL(String(url));
    if (u.pathname === '/api/list') return json({ error: null, result: { list: [] } });
    return json({}); };
  const r = JSON.parse((await hotelFree(new URLSearchParams({ q: 'Lisbon', ci: '2027-03-20', co: '2027-03-22', currency: 'EUR' }))).body);
  assert.ok(r.at > 0);
});

test('the browser keeps a search for an hour from when the prices were asked, not from when it saved them', async () => {
  const store = {}, localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } };
  let asked = 0, at = Date.now() - 50 * 60e3;                               // the server's copy is already 50 minutes old
  const fetch = async u => { const p = new URL(String(u)).pathname; asked++;
    if (p === '/tp/health') return json({ hotels: true, freeHotels: false });
    return json({ ok: true, at, properties: [{ name: 'Old Inn', night: 60 }] }); };
  const { STAYS } = load('airports.js', 'common.js', 'stays.js', { fetch, localStorage });
  const c = { city: 'Faro', ci: '2027-02-10', co: '2027-02-12' };
  const l = await STAYS.search(c, 2, 'EUR');
  assert.equal(l.at, at);                                                   // the page can say when they were checked
  assert.equal((await STAYS.search(c, 2, 'EUR')).at, at);                   // 50 minutes: still kept
  const n = asked;
  at = Date.now();
  store['heybe.stays2:' + [c.city, c.ci, c.co, 2, 'EUR'].join('|')] = JSON.stringify({ t: Date.now() - 61 * 60e3, list: [] });
  assert.equal((await STAYS.search(c, 2, 'EUR')).at, at, 'older than an hour: asked again');
  assert.ok(asked > n);
});
