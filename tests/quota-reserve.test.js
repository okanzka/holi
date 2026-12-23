/* Every SerpApi search counts against the reserves, not only Explore and hotel Book (2026-12-23 review). */
const test = require('node:test');
const assert = require('node:assert');
process.env.NO_GFREE = '1';                                             // these test the SerpApi path: free Google Flights off
const { flightExplore, flightLive, hotelSearch } = require('../server.js');

test('live flight and hotel searches lower the remembered quota, so the Explore reserve holds', async () => {
  process.env.SERPAPI_KEY = 'secret-key';
  const urls = [];
  global.fetch = async url => { const u = String(url); urls.push(u);
    const body = u.includes('account.json') ? { this_month_usage: 219, searches_per_month: 250, total_searches_left: 31 }
      : { destinations: [], best_flights: [], other_flights: [], properties: [] };
    return { ok: true, status: 200, json: async () => body }; };
  const searches = () => urls.filter(u => u.includes('search.json')).length;
  assert.equal((await flightExplore(new URLSearchParams({ from: 'NUE', dep: '2027-01-16' }))).status, 200);   // 31 → 30
  assert.equal((await flightLive(new URLSearchParams({ from: 'NUE', to: 'BCN', dep: '2027-01-16' }))).status, 200);   // → 29
  assert.equal((await hotelSearch(new URLSearchParams({ q: 'Rome', ci: '2027-01-16', co: '2027-01-18' }))).status, 200);   // → 28
  const before = searches();
  assert.equal((await flightExplore(new URLSearchParams({ from: 'MUC', dep: '2027-01-16' }))).status, 429);
  assert.equal(searches(), before, 'no search sent below the reserve');
});
