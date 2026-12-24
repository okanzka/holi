/* A → ? → last stop → B: the last flight goes to B instead of back to A. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const { ryanairFetch, row } = require('./ryanair-fake');
const fakeFetch = (asked, backFrom, backTo) => ryanairFetch({ NUE: [row('NUE', 'IST', '02', 50)], IST: [row('IST', 'FCO', '05', 30)] },
  { [backFrom + '>' + backTo]: { '09': 60 } }, asked);
const opts = { from: 'NUE', last: 'FCO', stops: 1, outFrom: '2027-01-01', outTo: '2027-01-03', latest: '2027-01-14', minN: 3, maxN: 5, currency: 'EUR' };

test('open jaw: the trip ends at B, not back home', async () => {
  const asked = [];
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch(asked, 'FCO', 'BCN'), URL });
  const r = await MULTI.viaLoop({ ...opts, end: 'BCN' });
  assert.strictEqual(r.itineraries.length, 1);
  assert.deepStrictEqual(Array.from(r.itineraries[0].legs, l => l.to), ['IST', 'FCO', 'BCN']);
  assert.strictEqual(r.itineraries[0].total, 140);
  assert.ok(!asked.includes('FCO>NUE'), 'no flight home is looked up');
});

test('open jaw: no flight from the last stop to B says so', async () => {
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch([], 'FCO', 'NUE'), URL });
  const r = await MULTI.viaLoop({ ...opts, end: 'BCN' });
  assert.strictEqual(r.itineraries.length, 0);
  assert.match(r.note, /Barcelona/);
});

test('without B the route still flies home', async () => {
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch([], 'FCO', 'NUE'), URL });
  const r = await MULTI.viaLoop(opts);
  assert.deepStrictEqual(Array.from(r.itineraries[0].legs, l => l.to), ['IST', 'FCO', 'NUE']);
});

/* 🌍 Anywhere in the last stop, in B, and in "must visit" */
const anyFetch = asked => ryanairFetch({ NUE: [row('NUE', 'IST', '02', 50), row('NUE', 'FCO', '02', 80)], IST: [row('IST', 'FCO', '05', 30)],
  FCO: [row('FCO', 'BCN', '09', 40), row('FCO', 'NUE', '08', 10)] }, { 'FCO>NUE': { '09': 60 } }, asked);

test('last stop = Anywhere: any city with a direct flight home can be the last stop', async () => {
  const { MULTI } = load('airports.js', 'common.js', { fetch: anyFetch([]), URL });
  const r = await MULTI.viaLoop({ ...opts, last: 'ANY' });
  assert.strictEqual(r.itineraries.length, 1);
  assert.deepStrictEqual(Array.from(r.itineraries[0].legs, l => l.to), ['IST', 'FCO', 'NUE']);
  assert.strictEqual(r.itineraries[0].total, 140);
});

test('B = Anywhere: the last flight goes on to the cheapest other place, never back home', async () => {
  const { MULTI } = load('airports.js', 'common.js', { fetch: anyFetch([]), URL });
  const r = await MULTI.viaLoop({ ...opts, end: 'ANY' });
  assert.strictEqual(r.itineraries.length, 1);
  assert.deepStrictEqual(Array.from(r.itineraries[0].legs, l => l.to), ['IST', 'FCO', 'BCN']);
  assert.strictEqual(r.itineraries[0].legs[2].city, 'Barcelona');
  assert.strictEqual(r.itineraries[0].total, 120);
});

test('last stop and B both Anywhere still find a route', async () => {
  const { MULTI } = load('airports.js', 'common.js', { fetch: anyFetch([]), URL });
  const r = await MULTI.viaLoop({ ...opts, last: 'ANY', end: 'ANY' });
  assert.ok(r.itineraries.some(it => Array.from(it.legs, l => l.to).join() === 'IST,FCO,BCN'));
  assert.ok(r.itineraries.every(it => it.legs[it.legs.length - 1].to !== 'NUE'));
});

test('must visit = Anywhere means no limit', async () => {
  const { MULTI } = load('airports.js', 'common.js', { fetch: fakeFetch([], 'FCO', 'NUE'), URL });
  const r = await MULTI.viaLoop({ ...opts, must: 'ANY' });
  assert.strictEqual(r.itineraries.length, 1);
});
