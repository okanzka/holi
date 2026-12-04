/* Hotels page: type a country, get its cities ranked by what a night costs there. */
const test = require('node:test');
const assert = require('node:assert');
const { hotelCountry, countryCities } = require('../server.js');

const q = o => new URLSearchParams({ q: 'Türkiye', ci: '2027-03-10', co: '2027-03-13', adults: '2', currency: 'EUR', ...o });
// a stand-in for the free city search: nightly prices per city
const fakeSearch = prices => { const f = async p => { const c = p.get('q'); f.asked.push([c, p.get('limit')]);
  if (prices[c] === 'fail') return { status: 502, body: JSON.stringify({ error: 'down' }) };
  return { status: 200, body: JSON.stringify({ ok: true, properties: (prices[c] || []).map((n, i) => ({ name: c + i, night: n })) }) }; };
  f.asked = []; return f; };

test('a country is known by its English, Turkish and local name', () => {
  for (const n of ['Turkey', 'Türkiye', 'turkiye']) assert.ok(countryCities(n).cities.includes('Istanbul'), n);
  assert.ok(countryCities('İspanya').cities.includes('Barcelona'));
  assert.ok(countryCities('España').cities.includes('Madrid'));
  assert.ok(countryCities('Almanya').cities.includes('Munich'));
  assert.equal(countryCities('Barcelona'), null);                     // a city is not a country
  assert.equal(countryCities(''), null);
});

test('cities come back cheapest first, by the typical night there, and a city without prices goes last', async () => {
  const search = fakeSearch({ Istanbul: [80, 60, 100], Antalya: [40, 200, 50], Izmir: [], Bodrum: 'fail', Marmaris: [70, null, 90], Ankara: [55, 65] });
  const r = await hotelCountry(q(), search);
  assert.equal(r.status, 200);
  const j = JSON.parse(r.body);
  assert.equal(j.country, 'Türkiye');
  assert.deepStrictEqual(j.cities.map(c => c.city), ['Antalya', 'Ankara', 'Istanbul', 'Marmaris', 'Izmir', 'Bodrum']);
  assert.deepStrictEqual(j.cities[0], { city: 'Antalya', cheapest: 40, typical: 50, priced: 3 });
  assert.deepStrictEqual(j.cities[1], { city: 'Ankara', cheapest: 55, typical: 60, priced: 2 });   // even count: middle two averaged
  assert.equal(j.cities[4].typical, null);
  assert.ok(search.asked.every(([, limit]) => limit === '6'), 'a quick look per city, not the full search');
});

test('not a country: says so without searching anything', async () => {
  const search = fakeSearch({});
  const j = JSON.parse((await hotelCountry(q({ q: 'Barcelona' }), search)).body);
  assert.deepStrictEqual([j.ok, j.country], [true, null]);
  assert.equal(search.asked.length, 0);
});

test('bad dates are refused', async () => {
  assert.equal((await hotelCountry(q({ co: '2027-03-01' }), fakeSearch({}))).status, 400);
});
