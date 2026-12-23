/* Hotels, stay planner and Things bugs found in the 2026-12-23 review, each pinned by a test. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { load } = require('./load');

function storage(init = {}){
  const m = new Map(Object.entries(init).map(([k, v]) => ['heybe.' + k, JSON.stringify(v)]));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m };
}
const http = { protocol: 'http:', search: '', hash: '' };

test('two identical stay searches at once share one request (each "🏨 Stays" click cost 2 SerpApi searches)', async () => {
  const calls = [];
  const fetch = async url => { const u = new URL(String(url), 'http://h'); calls.push(u.pathname);
    await new Promise(r => setTimeout(r, 30));
    const body = u.pathname === '/tp/health' ? { hotels: true, freeHotels: true } : { ok: true, at: Date.now(), properties: [{ name: 'Inn ' + u.pathname, night: 80, total: 320 }] };
    return { ok: true, status: 200, json: async () => body }; };
  const { STAYS } = load('airports.js', 'common.js', 'stays.js', { fetch, localStorage: storage(), location: http, QUOTA: { refresh(){} } });
  const c = { city: 'Lisbon', ci: '2027-03-01', co: '2027-03-05' };
  const [a, b] = await Promise.all([STAYS.search(c, 2, 'EUR'), STAYS.search({ ...c, code: 'LIS' }, 2, 'EUR')]);
  assert.equal(calls.filter(p => p === '/hotels/search').length, 1);
  assert.equal(calls.filter(p => p === '/hotels/free').length, 1);
  assert.equal(a.length, 2); assert.equal(b.length, 2);
  a[0].tot = 1; assert.equal(b[0].tot, undefined, 'each caller gets its own copy');
});

test('hotels named only in Greek or Cyrillic are not merged into one place', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js', { localStorage: storage() });
  const list = STAYS.merge([{ name: 'Ξενοδοχείο Ακρόπολη', night: 40 }, { name: 'Ξενώνας Πλάκα', night: 90 }], [{ name: 'Хотел София', night: 55 }]);
  assert.equal(list.length, 3);
  assert.equal(STAYS.merge([{ name: 'Hotel Roma', night: 50 }], [{ name: 'hotel roma', night: 45 }]).length, 1);   // the same place still merges
});

test('Things: a country as the destination is not a "city"', () => {
  const ls = storage({ trip: { to: 'C:ES', city: 'Spain' } });
  const { THINGS } = load('airports.js', 'common.js', 'stays.js', 'things.js', { localStorage: ls });
  assert.ok(!THINGS.cities().some(c => /^spain$/i.test(c.city)), JSON.stringify(THINGS.cities()));
  ls.setItem('heybe.trip', JSON.stringify({ to: 'C:ES', city: 'Barcelona' }));   // a city picked from the deals still counts
  assert.ok(THINGS.cities().some(c => c.city === 'Barcelona'));
});

test('Things: a city whose bare name is a disambiguation page is looked up with its country', async () => {
  const titles = [];
  const fetch = async url => { const u = new URL(String(url));
    if (u.searchParams.get('titles')) { const t = u.searchParams.get('titles'); titles.push(t);
      return { ok: true, status: 200, json: async () => ({ query: { pages: [t === 'Faro' ? { title: 'Faro' } : { title: t, coordinates: [{ lat: 37.02, lon: -7.93 }] }] } }) }; }
    return { ok: true, status: 200, json: async () => ({ query: { pages: [] } }) }; };
  const { THINGS } = load('airports.js', 'common.js', 'stays.js', 'things.js', { fetch, localStorage: storage() });
  await THINGS.top('Faro', null, 'PT');
  assert.deepStrictEqual(titles, ['Faro', 'Faro, Portugal']);
});

test('Hotels: a change of travellers on the trip reaches the hotel search', () => {
  const ls = storage();
  const { H } = load('airports.js', 'common.js', { localStorage: ls });
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'hotels.js'), 'utf8');
  const initState = new Function('H', src.slice(src.indexOf('function initState(){'), src.indexOf('const save=()')) + ';return initState;')(H);
  H.save('trip', { city: 'Lisbon', start: '2027-03-01', end: '2027-03-05', adults: 2, children: 0, rooms: 1 });
  H.save('hotel', initState());
  H.setTrip({ adults: 4, children: 2, rooms: 2 });
  const S = initState();
  assert.deepStrictEqual([S.adults, S.children, S.rooms], [4, 2, 2]);
});

test('a map that is still loading is not drawn over a newer search', async () => {
  let release; const gate = new Promise(r => { release = r; });
  const cls = () => { const s = new Set(['hidden']); return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c) }; };
  const map = { isConnected: true, classList: cls(), innerHTML: '', firstElementChild: {} };
  const grid = { isConnected: true, querySelector: () => null };
  class GMap { constructor(){ this.touchZoomRotate = { disableRotation(){} }; } addControl(){} remove(){} setStyle(){} on(){} fitBounds(){} }
  const gl = { Map: GMap, LngLatBounds: class { extend(){} }, NavigationControl: class {}, Marker: class { setLngLat(){ return this; } addTo(){ return this; } } };
  const document = { addEventListener(){}, querySelector: () => null, querySelectorAll: () => [], documentElement: { dataset: {} }, createElement: () => ({ addEventListener(){}, style: {} }) };
  const { STAYS, drawStayMap } = load('airports.js', 'common.js', 'stays.js', { document, MutationObserver: class { observe(){} disconnect(){} } });
  STAYS.maplibre = () => gate.then(() => gl);
  map.classList.remove('hidden');
  const p = drawStayMap(map, grid, [{ name: 'Lisbon Inn', tot: 300, gps: { latitude: 38.7, longitude: -9.1 } }], { nights: 3 }, { cur: 'EUR' }, [38.7, -9.1], true);
  STAYS.mapGone(map);                                              // hotels.js: a new search hides the map
  map.classList.add('hidden');
  release(); await p;
  assert.equal(map.classList.contains('hidden'), true);
  assert.ok(!map._map, 'the old city is not drawn');
});
