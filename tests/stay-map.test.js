/* Stay map: places with coordinates go on the map, with their distance to the city centre. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const server = require('../server.js');

test('coordinates are read from either hotel source and junk is ignored', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  assert.deepStrictEqual(Array.from(STAYS.ll({ gps: { latitude: 41.38, longitude: 2.17 } })), [41.38, 2.17]);
  assert.deepStrictEqual(Array.from(STAYS.ll({ gps: { latitude: '38.72', longitude: '-9.14' } })), [38.72, -9.14]);
  assert.strictEqual(STAYS.ll({ gps: null }), null);
  assert.strictEqual(STAYS.ll({}), null);
  assert.strictEqual(STAYS.ll({ gps: { latitude: 120, longitude: 2 } }), null);
  assert.strictEqual(STAYS.ll({ gps: { latitude: 'x', longitude: 2 } }), null);
  assert.strictEqual(STAYS.ll({ gps: { latitude: 0, longitude: 0 } }), null);        // "null island" is a missing value
});

test('distance to the centre is in km', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  assert.equal(STAYS.km([41.3874, 2.1686], [41.3874, 2.1686]), 0);
  const d = STAYS.km([41.3874, 2.1686], [41.4036, 2.1744]);                          // Plaça de Catalunya → Sagrada Família
  assert.ok(d > 1.7 && d < 2.0, d);
});

test('without a known centre, the middle of the places is used', () => {
  const { STAYS } = load('airports.js', 'common.js', 'stays.js');
  const g = (a, b) => ({ gps: { latitude: a, longitude: b } });
  assert.deepStrictEqual(Array.from(STAYS.mid([g(41.0, 2.0), g(41.2, 2.2), g(41.4, 2.4), g(45, 9), {}])), [41.3, 2.3]);
  assert.strictEqual(STAYS.mid([{}, { gps: null }]), null);
});

test('the server finds a city centre and refuses bad requests', async () => {
  const real = global.fetch, asked = [];
  global.fetch = async (url) => { asked.push(String(url)); return { json: async () => [{ lat: '41.3828', lon: '2.1769' }] }; };
  try {
    const r = await server.cityGeo(new URLSearchParams({ q: 'Barcelona' }));
    assert.equal(r.status, 200);
    assert.deepStrictEqual(JSON.parse(r.body), { ok: true, lat: 41.3828, lon: 2.1769 });
    assert.match(asked[0], /^https:\/\/nominatim\.openstreetmap\.org\/search\?/);
    await server.cityGeo(new URLSearchParams({ q: 'barcelona ' }));                  // cached: no second request
    assert.equal(asked.length, 1);
    assert.equal((await server.cityGeo(new URLSearchParams({ q: '' }))).status, 400);
    global.fetch = async () => ({ json: async () => [] });
    assert.deepStrictEqual(JSON.parse((await server.cityGeo(new URLSearchParams({ q: 'Nowhereville' }))).body), { ok: true, lat: null, lon: null });
  } finally { global.fetch = real; }
});

/* a fake MapLibre and DOM, enough for drawStayMap */
function fakeMapWorld() {
  const maps = [], markers = [];
  class Map { constructor(o) { this.o = o; this.removed = false; this.touchZoomRotate = { disableRotation() {} }; maps.push(this); }
    remove() { this.removed = true; } addControl() {} setStyle(s) { this.style = s; } }
  class Marker { constructor(o) { this.o = o; markers.push(this); } setLngLat(ll) { this.ll = ll; return this; } addTo() { return this; } }
  class LngLatBounds { constructor(a) { this.pts = [a]; } extend(p) { this.pts.push(p); return this; } }
  const maplibregl = { Map, Marker, LngLatBounds, NavigationControl: class {} };
  const el = () => ({ addEventListener() {}, style: {} });
  const extra = { window: { maplibregl }, MutationObserver: class { observe() {} disconnect() {} },
    document: { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: el, documentElement: { dataset: {} } } };
  const box = () => { const cls = new Set(['hidden']);
    return { isConnected: true, firstElementChild: {}, innerHTML: '', classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), contains: (c) => cls.has(c) } }; };
  return { extra, maps, markers, box };
}

test('two stay maps on one page do not remove each other', async () => {
  const w = fakeMapWorld();
  const { drawStayMap } = load('airports.js', 'common.js', 'stays.js', w.extra);
  const grid = { isConnected: true, querySelector: () => null };
  const list = [{ name: 'A', tot: 100, gps: { latitude: 41.38, longitude: 2.17 } }];
  const a = w.box(), b = w.box();
  await drawStayMap(a, grid, list, { nights: 2 }, { cur: 'EUR' }, null, false);
  await drawStayMap(b, grid, list, { nights: 2 }, { cur: 'EUR' }, null, false);
  assert.equal(w.maps.length, 2);
  assert.equal(w.maps[0].removed, false, 'the first map was removed by the second');
  assert.ok(!a.classList.contains('hidden') && !b.classList.contains('hidden'));
  await drawStayMap(a, grid, list, { nights: 2 }, { cur: 'EUR' }, null, false);   // redrawing a box replaces its own map
  assert.equal(w.maps[0].removed, true);
  assert.equal(w.maps[1].removed, false);
});

test('a stay map stays hidden when no place has coordinates', async () => {
  const w = fakeMapWorld();
  const { drawStayMap } = load('airports.js', 'common.js', 'stays.js', w.extra);
  const a = w.box();
  await drawStayMap(a, { isConnected: true }, [{ name: 'A', tot: 100 }], { nights: 2 }, { cur: 'EUR' }, null, false);
  assert.ok(a.classList.contains('hidden'));
  assert.equal(w.maps.length, 0);
});

test('stay map pins use [lng,lat] and the map fits every place', async () => {
  const w = fakeMapWorld();
  const { drawStayMap } = load('airports.js', 'common.js', 'stays.js', w.extra);
  const grid = { isConnected: true, querySelector: () => null };
  await drawStayMap(w.box(), grid, [{ name: 'A', tot: 100, gps: { latitude: 41.38, longitude: 2.17 } }], { nights: 2 }, { cur: 'EUR' }, [41.4, 2.2], true);
  assert.equal(JSON.stringify(w.markers.map(m => m.ll)), '[[2.2,41.4],[2.17,41.38]]');   // arrays come from the sandbox
  assert.equal(JSON.stringify(w.maps[0].o.bounds.pts.slice(1)), '[[2.17,41.38],[2.2,41.4]]');
  assert.match(w.maps[0].o.style, /openfreemap\.org\/styles\/positron$/);
});
