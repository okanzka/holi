/* Bugs found in the 2026-12-23 review of the server and the MCP tools, each pinned by a test. */
const test = require('node:test');
const assert = require('node:assert');
const { resolveFile, hotelFree, cityGeo } = require('../server.js');
const { load } = require('./load');

test('a path with a NUL byte is refused, not passed on to the file system (it crashed the server)', () => {
  assert.equal(resolveFile('/js/%00'), null);
  assert.equal(resolveFile('/css/x%00.css'), null);
  assert.ok(resolveFile('/js/common.js'));
});

/* fake Wikidata + Xotelo: `rates` decides whether each rate lookup works */
function freeFetch({ rates = () => ({ result: { rates: [{ name: 'Booking.com', rate: 80, tax: 0 }] } }) } = {}){
  const f = async url => { const u = String(url); f.urls.push(u);
    let body = {};
    if (u.includes('wbsearchentities')) body = { search: [{ id: 'Q' + (u.includes(encodeURIComponent('Москва')) ? 1 : 2) }] };
    else if (u.includes('wbgetentities')) body = { entities: { Q1: { claims: { P3134: [{ mainsnak: { datavalue: { value: '298484' } } }] } },
                                                              Q2: { claims: { P3134: [{ mainsnak: { datavalue: { value: '189400' } } }] } } } };
    else if (u.includes('/list?')) { const g = new URL(u).searchParams.get('location_key');
      body = { result: { list: [1, 2, 3].map(i => ({ key: g + '-' + i, name: 'Hotel ' + g + ' ' + i, url: 'https://x/Hotel_Review-' + g + '-Reviews-Hotel_' + (g === 'g298484' ? 'Moscow' : 'Athens') + '.html' })) } }; }
    else if (u.includes('/rates?')) { const r = rates(u); if (r instanceof Error) throw r; body = r; }
    return { ok: true, status: 200, json: async () => body }; };
  f.urls = []; return f;
}
const fq = (city, o) => new URLSearchParams({ q: city, ci: '2027-02-01', co: '2027-02-03', currency: 'EUR', limit: '3', ...o });

test('a city written in another script never gets the hotels of another such city', async () => {
  global.fetch = freeFetch();
  const moscow = JSON.parse((await hotelFree(fq('Москва'))).body);
  assert.ok(moscow.properties.length);
  global.fetch = freeFetch();
  const athens = JSON.parse((await hotelFree(fq('Αθήνα'))).body);
  assert.ok(!athens.properties.some(p => /g298484/.test(p.name)), 'no Moscow hotels for Athens');
  assert.ok(global.fetch.urls.some(u => u.includes('wbsearchentities') && u.includes(encodeURIComponent('Αθήνα'))), 'Athens is looked up itself');
});

test('a free-hotel answer whose rate lookups failed is not kept for an hour', async () => {
  global.fetch = freeFetch({ rates: () => new Error('timeout') });
  const first = JSON.parse((await hotelFree(fq('Lisbon', { ci: '2027-03-01', co: '2027-03-03' }))).body);
  assert.deepStrictEqual(first.properties.map(p => p.night), [null, null, null]);
  global.fetch = freeFetch();                                         // the rates are back
  const again = JSON.parse((await hotelFree(fq('Lisbon', { ci: '2027-03-01', co: '2027-03-03' }))).body);
  assert.deepStrictEqual(again.properties.map(p => p.night), [80, 80, 80]);
});

test('the server caches have a size limit (anyone with the link can ask for new keys for free)', async () => {
  let calls = 0;
  global.fetch = async () => { calls++; return { ok: true, status: 200, json: async () => [{ lat: '1', lon: '2' }] }; };
  await cityGeo(new URLSearchParams({ q: 'city-0' }));
  for (let i = 1; i <= 1000; i++) await cityGeo(new URLSearchParams({ q: 'city-' + i }));
  const before = calls;
  await cityGeo(new URLSearchParams({ q: 'city-0' }));                // the oldest entry was dropped: asked again
  assert.equal(calls, before + 1);
  await cityGeo(new URLSearchParams({ q: 'city-1000' }));             // a recent one is still kept
  assert.equal(calls, before + 1);
});

test('MCP find_deals does not blame Ryanair when there are simply no routes', async () => {
  const store = new Map();
  const localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const { RYANAIR, TP, HEYBE_TOOLS } = load('airports.js', 'common.js', 'visa.js', 'assistant-tools.js', { localStorage });
  RYANAIR.sourcesTo = async () => [];
  TP.available = async () => false;
  const r = await HEYBE_TOOLS.run('find_deals', { from: 'ANY', to: 'IST', depart_from: '2027-05-01' });
  assert.equal(r.error, undefined);
  assert.ok(r.note);
});
