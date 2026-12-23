/* Server and MCP bugs found in the second 2026-12-23 review: SerpApi searches spent twice or past the reserves,
   free-hotel errors kept, names in other languages, more than 9 travellers, and what the MCP tools say. */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fresh = () => { delete require.cache[require.resolve('../server.js')]; return require('../server.js'); };   // its caches start empty
const sleep = ms => new Promise(r => setTimeout(r, ms));
process.env.SERPAPI_KEY = 'secret-key';
process.env.NO_GFREE = '1';                                             // these test the SerpApi path: free Google Flights off

function serp(left = 200){
  const urls = [];
  global.fetch = async url => { const u = String(url); urls.push(u);
    if (u.includes('account.json')) return { ok: true, status: 200, json: async () => ({ this_month_usage: 250 - left, searches_per_month: 250, total_searches_left: left }) };
    await sleep(30);
    return { ok: true, status: 200, json: async () => ({ destinations: [], best_flights: [], other_flights: [], properties: [], prices: [] }) }; };
  return () => urls.filter(u => u.includes('search.json')).length;
}

test('the same SerpApi search asked twice at once is sent once', async () => {
  const S = fresh(), searches = serp();
  const ex = () => S.flightExplore(new URLSearchParams({ from: 'NUE', month: '3', dur: '1' }));
  const lv = () => S.flightLive(new URLSearchParams({ from: 'NUE', to: 'BCN', dep: '2027-03-06' }));
  const ht = () => S.hotelSearch(new URLSearchParams({ q: 'Rome', ci: '2027-03-06', co: '2027-03-08' }));
  const all = await Promise.all([ex(), ex(), lv(), lv(), ht(), ht()]);
  assert.deepStrictEqual(all.map(r => r.status), [200, 200, 200, 200, 200, 200]);
  assert.equal(searches(), 3);
});

test('searches at once cannot all slip past the Explore reserve', async () => {
  const S = fresh(), searches = serp(30);
  const r = await Promise.all(['NUE', 'MUC', 'FRA'].map(from => S.flightExplore(new URLSearchParams({ from, month: '4', dur: '1' }))));
  assert.deepStrictEqual(r.map(x => x.status).sort(), [200, 429, 429]);
  assert.equal(searches(), 1);
});

test('a failed SerpApi search does not count against the reserve', async () => {
  const S = fresh(); let n = 0;
  global.fetch = async url => { const u = String(url);
    if (u.includes('account.json')) return { ok: true, status: 200, json: async () => ({ total_searches_left: 31 }) };
    n++; return { ok: false, status: 503, json: async () => ({ error: 'busy' }) }; };
  await S.flightLive(new URLSearchParams({ from: 'NUE', to: 'BCN', dep: '2027-03-06' }));
  global.fetch = async url => { const u = String(url); n++;
    return { ok: true, status: 200, json: async () => (u.includes('account.json') ? { total_searches_left: 31 } : { destinations: [] }) }; };
  assert.equal((await S.flightExplore(new URLSearchParams({ from: 'NUE', month: '5', dur: '1' }))).status, 200, '31 left, the failed one cost nothing');
});

test('visitors through the public link get a few new searches an hour; home does not count', async () => {
  const S = fresh(), searches = serp();
  const live = (d, o) => S.flightLive(new URLSearchParams({ from: 'NUE', to: 'BCN', dep: '2027-06-' + String(d).padStart(2, '0') }), o);
  for (let d = 1; d <= S.LINK_PER_HOUR; d++) assert.equal((await live(d, { link: true })).status, 200);
  const before = searches();
  const r = await live(S.LINK_PER_HOUR + 1, { link: true });
  assert.equal(r.status, 429);
  assert.equal(searches(), before, 'no search sent');
  assert.equal((await live(1, { link: true })).status, 200, 'a cached answer is still given');
  assert.equal((await live(28)).status, 200, 'home is not limited');
});

test('more than 9 travellers is refused before a search; children go to Google as children', async () => {
  const S = fresh(), searches = serp();
  const r = await S.flightLive(new URLSearchParams({ from: 'NUE', to: 'BCN', dep: '2027-03-06', adults: '6', children: '4' }));
  assert.equal(r.status, 400); assert.equal(searches(), 0);
  let asked; global.fetch = async url => { asked = new URL(String(url)); return { ok: true, status: 200, json: async () => ({ best_flights: [] }) }; };
  await S.flightLive(new URLSearchParams({ from: 'NUE', to: 'BCN', dep: '2027-03-07', adults: '2', children: '2' }));
  assert.equal(asked.searchParams.get('adults'), '2'); assert.equal(asked.searchParams.get('children'), '2');
});

test('free hotels: an error answer from Xotelo or Wikidata is not kept', async () => {
  const S = fresh(); let down = true; const urls = [];
  global.fetch = async url => { const u = String(url); urls.push(u); let body = {};
    if (u.includes('wbsearchentities')) body = down ? { error: { code: 'internal_api_error' } } : { search: [{ id: 'Q1' }] };
    else if (u.includes('wbgetentities')) body = { entities: { Q1: { claims: { P3134: [{ mainsnak: { datavalue: { value: '190327' } } }] }, labels: { en: { value: 'Gozo' } } } } };
    else if (u.includes('/list?')) { const g = new URL(u).searchParams.get('location_key');
      body = { result: { list: [1, 2, 3].map(i => ({ key: g + '-' + i, name: 'Hotel ' + i, url: 'https://x/Hotel_Review-' + g + '-Reviews-Hotel_' + i + '-Gozo_Island_Lisbon.html' })) } }; }
    else if (u.includes('/rates?')) body = down ? { error: { message: 'Service unavailable' }, result: null } : { result: { rates: [{ name: 'Booking.com', rate: 80, tax: 0 }] } };
    return { ok: true, status: 200, json: async () => body }; };
  const q = city => new URLSearchParams({ q: city, ci: '2027-04-01', co: '2027-04-03', limit: '3' });
  await S.hotelFree(q('Lisbon')); await S.hotelFree(q('Gozo'));
  down = false;
  assert.deepStrictEqual(JSON.parse((await S.hotelFree(q('Lisbon'))).body).properties.map(p => p.night), [80, 80, 80]);
  assert.equal(JSON.parse((await S.hotelFree(q('Gozo'))).body).properties.length, 3);
});

test('free hotels for a city typed in German or Turkish ("Wien", "Viyana")', async () => {
  const S = fresh();
  global.fetch = async url => { const u = String(url); let body = {};
    if (u.includes('wbsearchentities')) body = { search: [{ id: 'Q1741' }] };
    else if (u.includes('wbgetentities')) body = { entities: { Q1741: { claims: { P3134: [{ mainsnak: { datavalue: { value: '190454' } } }] }, labels: { en: { value: 'Vienna' } } } } };
    else if (u.includes('/list?')) body = { result: { list: [1, 2, 3].map(i => ({ key: 'g190454-d' + i, name: 'Hotel ' + i, url: 'https://www.tripadvisor.com/Hotel_Review-g190454-d' + i + '-Reviews-Hotel_' + i + '-Vienna.html' })) } };
    else if (u.includes('/rates?')) body = { result: { rates: [{ name: 'Booking.com', rate: 70, tax: 0 }] } };
    return { ok: true, status: 200, json: async () => body }; };
  for (const city of ['Wien', 'Viyana'])
    assert.equal(JSON.parse((await S.hotelFree(new URLSearchParams({ q: city, ci: '2027-04-01', co: '2027-04-03', limit: '3' }))).body).properties.length, 3, city);
});

test('MCP route_calendar: Ryanair not answering is not "no flights"', async () => {
  const { load } = require('./load');
  const store = new Map(), localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const { HEYBE_TOOLS } = load('airports.js', 'common.js', 'visa.js', 'assistant-tools.js', { localStorage, fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }), URL });
  const r = await HEYBE_TOOLS.run('route_calendar', { from: 'NUE', to: 'PMI', months: ['2027-05'] });
  assert.ok(!r.note, r.note); assert.match(r.error || '', /could not reach ryanair/i);
});

test('MCP texts do not promise other airlines it does not search', () => {
  const fs = require('fs');
  for (const f of ['js/assistant-tools.js', 'mcp/holi-mcp.js'])
    assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''), /Aviasales|other airlines \(recent prices/i, f);
});

test('MCP search_hotels lists the free places too, and still answers when Google Hotels fails (or has no key)', async () => {
  const S = fresh();
  global.fetch = async url => { const u = String(url); let body = {};
    if (u.includes('serpapi.com')) body = { properties: [{ name: 'Hotel Roma', rate_per_night: { extracted_lowest: 90 } }] };
    else if (u.includes('/list?')) body = { result: { list: [{ key: 'g187791-d1', name: 'Hotel Roma', url: 'https://x/Hotel_Review-g187791-d1-Reviews-Hotel_Roma-Rome.html' }, { key: 'g187791-d2', name: 'Ostello Bello', accommodation_type: 'Hostel', url: 'https://x/Hotel_Review-g187791-d2-Reviews-Ostello-Rome.html' }] } };
    else if (u.includes('/rates?')) body = { result: { rates: [{ name: 'Booking.com', rate: u.includes('d1') ? 70 : 30, tax: 0 }] } };
    return { ok: true, status: 200, json: async () => body }; };
  const { callTool } = require('../mcp/holi-mcp.js');
  const r = await callTool('search_hotels', { city: 'Rome', check_in: '2027-04-01', check_out: '2027-04-03' });
  const by = Object.fromEntries(r.hotels.map(h => [h.name, h.night]));
  assert.deepStrictEqual(by, { 'Ostello Bello': 30, 'Hotel Roma': 70 }, 'the cheaper price of the same place');
  const free = global.fetch;
  global.fetch = async (url, o) => String(url).includes('serpapi.com') ? { ok: false, status: 503, json: async () => ({ error: 'down' }) } : free(url, o);
  const r2 = await callTool('search_hotels', { city: 'Rome', check_in: '2027-04-05', check_out: '2027-04-07' });
  assert.equal(r2.hotels.length, 2);
});
