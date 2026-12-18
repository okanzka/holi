/* Google Explore stops when few SerpApi searches are left: those stay for hotels and the "Live price" button. */
const test = require('node:test');
const assert = require('node:assert');
const { flightExplore } = require('../server.js');

test('with fewer than 30 searches left this month, Explore is not run', async () => {
  process.env.SERPAPI_KEY = 'secret-key';
  const urls = [];
  global.fetch = async url => { urls.push(String(url));
    return { ok: true, status: 200, json: async () => ({ this_month_usage: 230, searches_per_month: 250, total_searches_left: 20 }) }; };
  const r = await flightExplore(new URLSearchParams({ from: 'NUE', dep: '2027-01-16', ret: '2027-01-20' }));
  assert.equal(r.status, 429);
  assert.match(JSON.parse(r.body).error, /20 SerpApi searches left/);
  assert.equal(urls.filter(u => u.includes('search.json')).length, 0);
});
