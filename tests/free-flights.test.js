/* Live price, free first: Google Flights itself (no key), then SerpApi, Scrape.do and HasData.
   Fixtures: real Google Flights pages (23 Dec 2026) cut down to a few itineraries; the paid answers follow each service's documented shape. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
delete process.env.NO_GFREE;
const fresh = () => { delete require.cache[require.resolve('../server.js')]; const S = require('../server.js');
  Object.assign(S.GF, { gap: 0, retryWait: 0, log: () => {} }); return S; };            // its caches, counters and breaker start empty
const FIX = f => fs.readFileSync(path.join(__dirname, 'fixtures', f), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const keys = () => Object.assign(process.env, { SERPAPI_KEY: 'serp-key', SCRAPEDO_KEY: 'sd-key', HASDATA_KEY: 'hd-key' });
const page = (body, status = 200, location = null) => ({ ok: status < 300, status, headers: { get: k => k === 'location' ? location : null }, text: async () => body });
const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const ONEWAY = 'GhoSCjIwMjctMDItMTJqBRIDTlVFcgUSA0JDTkIBAUgBmAEC';                  // NUE→BCN 12 Feb 2027, 1 adult, economy: answered by Google
const RT_DIRECT = 'GhwSCjIwMjctMDUtMTUoAGoFEgNOVUVyBRIDQVlUGhwSCjIwMjctMDUtMjIoAGoFEgNBWVRyBRIDTlVFQgEBSAGYAQE=';   // NUE⇄AYT 15–22 May, direct: answered too

/* a fake network: routes by service; every call is recorded */
function net(routes){
  const calls = [];
  global.fetch = async (url, o = {}) => { const u = new URL(String(url));
    const host = u.hostname === 'www.google.com' ? 'google' : u.hostname === 'serpapi.com' ? 'serpapi' : u.hostname === 'api.scrape.do' ? 'scrapedo' : u.hostname === 'api.hasdata.com' ? 'hasdata' : u.hostname;
    calls.push({ host, url: u, o });
    if (!routes[host]) throw new Error('not expected: ' + u.hostname);
    return routes[host](u, calls.filter(c => c.host === host).length); };
  return { calls, n: h => calls.filter(c => c.host === h).length, hosts: () => calls.map(c => c.host) };
}
const live = (S, o) => S.flightLive(new URLSearchParams({ from: 'NUE', to: 'BCN', dep: '2027-02-12', adults: '1', currency: 'EUR', ...o }));
const body = r => JSON.parse(r.body);

/* protobuf reader for the tfs checks */
function pb(buf){
  const out = []; let i = 0;
  const v = () => { let x = 0, m = 1, b; do { b = buf[i++]; x += (b & 127) * m; m *= 128; } while (b & 128); return x; };
  while (i < buf.length) { const tag = v(), f = Math.floor(tag / 8), w = tag % 8;
    if (w === 0) out.push([f, v()]); else if (w === 2) { const n = v(); out.push([f, buf.subarray(i, i + n)]); i += n; } else throw new Error('wire type ' + w); }
  return out;
}
function readTfs(tfs){
  const info = pb(Buffer.from(tfs, 'base64')), one = (m, f) => (m.find(x => x[0] === f) || [])[1];
  return { ways: info.filter(x => x[0] === 3).map(x => { const w = pb(x[1]);
      return { date: String(one(w, 2)), stops: one(w, 5), from: String(one(pb(one(w, 13)), 2)), to: String(one(pb(one(w, 14)), 2)) }; }),
    passengers: [...one(info, 8)], seat: one(info, 9), trip: one(info, 19) };
}

test('tfs: the searches Google answered, and a family round trip in business', () => {
  const S = fresh();
  assert.strictEqual(S.gfTfs({ from: 'NUE', to: 'BCN', dep: '2027-02-12', adults: 1, children: 0, seat: 1 }), ONEWAY);
  assert.strictEqual(S.gfTfs({ from: 'NUE', to: 'AYT', dep: '2027-05-15', ret: '2027-05-22', adults: 1, children: 0, seat: 1, direct: true }), RT_DIRECT);
  assert.deepStrictEqual(readTfs(S.gfTfs({ from: 'NUE', to: 'AYT', dep: '2027-05-15', ret: '2027-05-22', adults: 2, children: 1, seat: 3, direct: true })), {
    ways: [{ date: '2027-05-15', stops: 0, from: 'NUE', to: 'AYT' }, { date: '2027-05-22', stops: 0, from: 'AYT', to: 'NUE' }],
    passengers: [1, 1, 2], seat: 3, trip: 1 });
  const nine = readTfs(S.gfTfs({ from: 'NUE', to: 'BCN', dep: '2027-02-12', adults: 3, children: 6, seat: 1 }));
  assert.deepStrictEqual(nine.passengers, [1, 1, 1, 2, 2, 2, 2, 2, 2]);
  assert.strictEqual(nine.trip, 2); assert.strictEqual(nine.ways[0].stops, undefined, 'any number of stops');
});

test('free Google Flights: its results in the usual shape, no paid source asked', async () => {
  const S = fresh(); keys();
  const N = net({ google: () => page(FIX('gflights-oneway.html')) });
  const r = await live(S);
  assert.strictEqual(r.status, 200);
  const j = body(r);
  assert.strictEqual(j.source, 'google');
  assert.deepStrictEqual(j.flights.map(f => f.price), [121, 121, 135, 141, 141], 'sorted; a repeat and a flight without a fare left out');
  assert.deepStrictEqual(j.flights[0], { price: 121, duration: 530, stops: 1, airlines: ['Air France'], logo: 'https://www.gstatic.com/flights/airline_logos/70px/AF.png',
    legs: [{ from: 'NUE', to: 'CDG', dep: '2027-02-12 10:30', arr: '2027-02-12 12:05', airline: 'Air France', no: 'AF 1011' },
           { from: 'CDG', to: 'BCN', dep: '2027-02-12 17:30', arr: '2027-02-12 19:20', airline: 'Air France', no: 'AF 1048' }] });
  assert.strictEqual(j.flights[2].legs[0].dep, '2027-02-12 06:00', '[6] is 06:00');
  assert.strictEqual(j.roundTrip, false);
  assert.strictEqual(j.level, 'typical'); assert.deepStrictEqual(j.typical, [70, 190]);
  assert.ok(j.at > 0);
  const link = new URL(j.link);
  assert.strictEqual(link.origin + link.pathname, 'https://www.google.com/travel/flights');
  assert.strictEqual(link.searchParams.get('tfs'), ONEWAY); assert.strictEqual(link.searchParams.get('curr'), 'EUR'); assert.ok(!link.searchParams.has('tfu'));
  assert.deepStrictEqual(N.hosts(), ['google']);
  const ask = N.calls[0];
  assert.strictEqual(ask.url.searchParams.get('tfs'), ONEWAY); assert.strictEqual(ask.url.searchParams.get('tfu'), 'EgQIABABIgA');
  assert.match(ask.o.headers.cookie, /^SOCS=/); assert.match(ask.o.headers['user-agent'], /Chrome\//); assert.strictEqual(ask.o.redirect, 'manual');
});

test('times Google shortens, and a flight landing after midnight', () => {
  const S = fresh(), r = S.gfParse(FIX('gflights-late.html'));
  assert.deepStrictEqual(r.flights[1].legs.map(l => [l.no, l.dep, l.arr]), [['PC 1028', '2027-05-15 15:25', '2027-05-15 19:05'], ['PC 2030', '2027-05-15 23:00', '2027-05-16 00:20']]);
  assert.strictEqual(r.flights[0].legs[1].dep, '2027-05-15 22:00');
  assert.strictEqual(r.level, 'high');                                     // €242 over the typical €85–210, as Google's page said
});

test('a round trip for a family: outbound flights at the round-trip price, children and cabin sent to Google', async () => {
  const S = fresh(); keys();
  const N = net({ google: () => page(FIX('gflights-roundtrip.html')) });
  const j = body(await S.flightLive(new URLSearchParams({ from: 'NUE', to: 'AYT', dep: '2027-05-15', ret: '2027-05-22', adults: '2', children: '1', cabin: 'business', direct: '1', currency: 'EUR' })));
  assert.strictEqual(j.roundTrip, true);
  assert.deepStrictEqual(j.flights.map(f => [f.price, f.stops, f.legs[0].from, f.legs[f.legs.length - 1].to]), [[510, 0, 'NUE', 'AYT'], [510, 0, 'NUE', 'AYT'], [514, 0, 'NUE', 'AYT'], [534, 0, 'NUE', 'AYT']]);
  const t = readTfs(N.calls[0].url.searchParams.get('tfs'));
  assert.deepStrictEqual(t.passengers, [1, 1, 2]); assert.strictEqual(t.seat, 3); assert.strictEqual(t.trip, 1);
  assert.deepStrictEqual(t.ways.map(w => [w.from, w.to, w.date, w.stops]), [['NUE', 'AYT', '2027-05-15', 0], ['AYT', 'NUE', '2027-05-22', 0]]);
  assert.strictEqual(readTfs(new URL(j.link).searchParams.get('tfs')).trip, 1, 'Book opens the same round trip');
});

test('free=1 never asks a paid source; the page learns whether one is ready', async () => {
  let S = fresh(); keys();
  let N = net({ google: () => page('', 302, 'https://consent.google.com/ml?continue=x') });
  let r = await live(S, { free: '1' });
  assert.strictEqual(r.status, 503); assert.strictEqual(body(r).paid, true);
  assert.deepStrictEqual(N.hosts(), ['google']);
  S = fresh();
  for (const p of Object.values(S.PAID)) p.ready = () => false;           // no key, or no credits left
  N = net({ google: () => page('<html><body>Our systems have detected unusual traffic from your computer network.</body></html>') });
  r = await live(S, { free: '1' });
  assert.strictEqual(r.status, 503); assert.strictEqual(body(r).paid, false);
  r = await live(S, { dep: '2027-02-13' });
  assert.strictEqual(r.status, 503); assert.strictEqual(body(r).paid, false);
});

test('when free Google fails: SerpApi, then Scrape.do, then HasData', async () => {
  let S = fresh(); keys();
  const serp = { best_flights: [{ price: 99, total_duration: 150, flights: [{ airline: 'Vueling', flight_number: 'VY 1885', airline_logo: 'https://logo/vy.png',
    departure_airport: { id: 'NUE', time: '2027-02-12 07:20' }, arrival_airport: { id: 'BCN', time: '2027-02-12 09:50' } }] }],
    search_metadata: { google_flights_url: 'https://www.google.com/travel/flights?serp=1' }, price_insights: { price_level: 'low', typical_price_range: [120, 200] } };
  let N = net({ google: () => page('', 500), serpapi: () => json(serp) });
  let j = body(await live(S));
  assert.deepStrictEqual([j.source, j.flights[0].price, j.link, j.level], ['serpapi', 99, 'https://www.google.com/travel/flights?serp=1', 'low']);
  assert.deepStrictEqual(N.hosts(), ['google', 'serpapi']);

  S = fresh(); keys();
  N = net({ google: () => page('', 500), serpapi: () => json({ error: 'Your account has run out of searches.' }, 429),
    scrapedo: () => json({ error: 'upstream error' }, 502),
    hasdata: () => json({ requestMetadata: { status: 'ok' },                 // https://hasdata.com/apis/google-flights-api: camelCase, hours not always padded
      bestFlights: [{ price: 640, type: 'Round trip', totalDuration: 150, airlineLogo: 'https://logo/vy.png',
        flights: [{ departureAirport: { id: 'NUE', name: 'Nuremberg Airport', time: '2027-02-12 7:20' }, arrivalAirport: { id: 'BCN', name: 'Barcelona', time: '2027-02-12 9:50' },
          duration: 150, airline: 'Vueling', flightNumber: 'VY 1885', travelClass: 'Business' }] }],
      otherFlights: [{ price: 590, totalDuration: 300, layovers: [{ id: 'FRA', name: 'Frankfurt', duration: 70 }],
        flights: [{ departureAirport: { id: 'NUE', time: '2027-02-12 6:20' }, arrivalAirport: { id: 'FRA', time: '2027-02-12 7:15' }, airline: 'Lufthansa', flightNumber: 'LH 147' },
                  { departureAirport: { id: 'FRA', time: '2027-02-12 8:25' }, arrivalAirport: { id: 'BCN', time: '2027-02-12 10:40' }, airline: 'Lufthansa', flightNumber: 'LH 1132' }] }],
      priceInsights: { lowestPrice: 590, priceLevel: 'typical', typicalPriceRange: [500, 810] } }) });
  const r = await live(S, { ret: '2027-02-19', adults: '2', children: '1', cabin: 'business' });
  j = body(r);
  assert.deepStrictEqual(N.hosts(), ['google', 'serpapi', 'scrapedo', 'hasdata']);
  assert.strictEqual(j.source, 'hasdata'); assert.strictEqual(j.roundTrip, true);
  assert.deepStrictEqual(j.flights.map(f => [f.price, f.stops, f.airlines.join()]), [[590, 1, 'Lufthansa'], [640, 0, 'Vueling']]);
  assert.deepStrictEqual(j.flights[0].legs[0], { from: 'NUE', to: 'FRA', dep: '2027-02-12 06:20', arr: '2027-02-12 07:15', airline: 'Lufthansa', no: 'LH 147' });
  assert.deepStrictEqual([j.level, j.typical], ['typical', [500, 810]]);
  assert.strictEqual(new URL(j.link).hostname, 'www.google.com', 'Book opens Google Flights');
  const sd = N.calls.find(c => c.host === 'scrapedo').url.searchParams, hd = N.calls.find(c => c.host === 'hasdata');
  assert.deepStrictEqual(Object.fromEntries(['token', 'departure_id', 'arrival_id', 'outbound_date', 'return_date', 'type', 'adults', 'children', 'travel_class', 'currency'].map(k => [k, sd.get(k)])),
    { token: 'sd-key', departure_id: 'NUE', arrival_id: 'BCN', outbound_date: '2027-02-12', return_date: '2027-02-19', type: '1', adults: '2', children: '1', travel_class: '3', currency: 'EUR' });
  assert.strictEqual(hd.o.headers['x-api-key'], 'hd-key');
  assert.deepStrictEqual(Object.fromEntries(['departureId', 'arrivalId', 'outboundDate', 'returnDate', 'type', 'adults', 'children', 'travelClass', 'currency'].map(k => [k, hd.url.searchParams.get(k)])),
    { departureId: 'NUE', arrivalId: 'BCN', outboundDate: '2027-02-12', returnDate: '2027-02-19', type: 'roundTrip', adults: '2', children: '1', travelClass: 'business', currency: 'EUR' });
  for (const k of ['serp-key', 'sd-key', 'hd-key']) assert.ok(!r.body.includes(k), 'no key in the answer');
});

test('a sure "no flights" from a paid source ends the chain: no credits spent asking again', async () => {
  const S = fresh(); keys();
  const N = net({ google: () => page('', 500), serpapi: () => json({ error: "Google Flights hasn't returned any results for this query." }) });
  const r = await live(S);
  assert.strictEqual(r.status, 200); assert.deepStrictEqual(body(r).flights, []); assert.strictEqual(body(r).source, 'serpapi');
  assert.deepStrictEqual(N.hosts(), ['google', 'serpapi']);
});

test('Scrape.do and HasData stop at their free credits; an error answer costs none', async () => {
  const S = fresh(); keys(); process.env.NO_GFREE = '1';
  try {
    S.PAID_FREE.scrapedo = 2; S.PAID_FREE.hasdata = 1;
    const ok = { best_flights: [{ price: 80, flights: [{ airline: 'Vueling', departure_airport: { id: 'NUE', time: '2027-02-12 07:20' }, arrival_airport: { id: 'BCN', time: '2027-02-12 09:50' } }] }] };
    const N = net({ serpapi: () => json({ error: 'Your account has run out of searches.' }, 429),
      scrapedo: (u, n) => n === 1 ? json({ error: 'request failed' }, 502) : json(ok),
      hasdata: () => json({ bestFlights: [{ price: 85, flights: [{ airline: 'Vueling', departureAirport: { id: 'NUE', time: '2027-02-12 7:20' }, arrivalAirport: { id: 'BCN', time: '2027-02-12 9:50' } }] }] }) });
    const src = [];
    for (let d = 10; d <= 15; d++) { const r = await live(S, { dep: '2027-03-' + d }); src.push(r.status === 200 ? body(r).source : r.status); }
    assert.deepStrictEqual(src, ['hasdata', 'scrapedo', 'scrapedo', 429, 429, 429], 'then only SerpApi is left (and out of searches)');
    assert.strictEqual(N.n('scrapedo'), 3, 'the error answer gave its credit back: two searches after it');
    assert.strictEqual(N.n('hasdata'), 1);
    const h = JSON.parse((await S.tpGet('/health', '')).body);
    assert.deepStrictEqual([h.scrapedo, h.hasdata], [false, false]);
  } finally { delete process.env.NO_GFREE; }
});

test('circuit breaker: after 3 failures in a row, Google is left alone for a while', async () => {
  const S = fresh(); keys(); S.GF.pause = 150;
  for (const p of Object.values(S.PAID)) p.ready = () => false;
  let down = true;
  const N = net({ google: () => down ? page('', 429) : page(FIX('gflights-oneway.html')) });
  const health = async () => JSON.parse((await S.tpGet('/health', '')).body).gfree;
  assert.strictEqual(await health(), true);
  for (const d of ['01', '02']) await live(S, { dep: '2027-03-' + d, free: '1' });
  down = false; assert.strictEqual(body(await live(S, { dep: '2027-03-03', free: '1' })).source, 'google', 'a success starts the count again');
  down = true;
  for (const d of ['04', '05', '06']) await live(S, { dep: '2027-03-' + d, free: '1' });
  assert.strictEqual(N.n('google'), 6);
  assert.strictEqual(await health(), false);
  const r = await live(S, { dep: '2027-03-07', free: '1' });
  assert.strictEqual(r.status, 503); assert.match(body(r).error, /paused/);
  assert.strictEqual(N.n('google'), 6, 'not asked while paused');
  await sleep(200); down = false;
  assert.strictEqual(await health(), true);
  assert.strictEqual(body(await live(S, { dep: '2027-03-07', free: '1' })).source, 'google');
});

test('the same search at once is asked once; its answer is kept for every kind of request', async () => {
  const S = fresh(); keys();
  const N = net({ google: async () => { await sleep(30); return page(FIX('gflights-oneway.html')); } });
  const [a, b] = await Promise.all([live(S, { free: '1' }), live(S, { free: '1' })]);
  assert.deepStrictEqual([a.status, b.status], [200, 200]);
  assert.strictEqual((await live(S)).body, a.body, 'the full chain gets the free answer from the cache');
  assert.strictEqual(N.n('google'), 1);
});

test('a search that just failed for free goes straight to the paid sources when asked', async () => {
  const S = fresh(); keys();
  const N = net({ google: () => page('', 500), serpapi: () => json({ best_flights: [{ price: 99, flights: [] }] }) });
  assert.strictEqual((await live(S, { free: '1' })).status, 503);
  assert.strictEqual(body(await live(S)).source, 'serpapi');
  assert.deepStrictEqual(N.hosts(), ['google', 'serpapi']);
});

test('an empty Google answer is asked once more; empty twice is "no flights", not a failure', async () => {
  let S = fresh(); keys();
  let N = net({ google: (u, n) => page(FIX(n === 1 ? 'gflights-empty.html' : 'gflights-oneway.html')) });
  assert.strictEqual(body(await live(S, { free: '1' })).flights.length, 5);
  assert.strictEqual(N.n('google'), 2);
  S = fresh(); keys();
  N = net({ google: () => page(FIX('gflights-empty.html')) });
  for (const d of ['01', '02', '03']) {
    const r = await live(S, { dep: '2027-03-' + d });
    assert.strictEqual(r.status, 200); assert.deepStrictEqual([body(r).flights, body(r).source], [[], 'google']);
  }
  assert.strictEqual(N.n('google'), 6); assert.strictEqual(N.n('serpapi'), 0, 'no paid search to confirm nothing flies');
  assert.strictEqual(JSON.parse((await S.tpGet('/health', '')).body).gfree, true, 'not counted as failures');
});

test("one Google request at a time, a gap between them; Google's own redirect followed, its consent page a failure", async () => {
  let S = fresh(); keys(); S.GF.gap = 80;
  const runs = [];
  net({ google: async () => { const r = { start: Date.now() }; runs.push(r); await sleep(20); r.end = Date.now(); return page(FIX('gflights-oneway.html')); } });
  await Promise.all([live(S, { dep: '2027-03-01', free: '1' }), live(S, { dep: '2027-03-02', free: '1' })]);
  assert.ok(runs[1].start - runs[0].end >= 75, JSON.stringify(runs));
  S = fresh(); keys();
  let N = net({ google: (u, n) => n === 1 ? page('', 302, '/travel/flights/search?tfs=' + encodeURIComponent(ONEWAY)) : page(FIX('gflights-oneway.html')) });
  assert.strictEqual(body(await live(S, { free: '1' })).source, 'google');
  assert.strictEqual(N.calls[1].url.pathname, '/travel/flights/search');
  S = fresh(); keys();
  N = net({ google: () => page('', 302, 'https://consent.google.com/ml?continue=x') });
  assert.strictEqual((await live(S, { free: '1' })).status, 503);
  assert.strictEqual(N.n('google'), 1, 'the consent page is not followed');
});

test('health tells the page which live sources are on', async () => {
  const S = fresh(); keys();
  let h = JSON.parse((await S.tpGet('/health', '')).body);
  assert.deepStrictEqual([h.gfree, h.scrapedo, h.hasdata], [true, true, true]);
  process.env.NO_GFREE = '1';
  try { h = JSON.parse((await S.tpGet('/health', '')).body); assert.strictEqual(h.gfree, false); } finally { delete process.env.NO_GFREE; }
});

test("SerpApi's last searches are kept for hotels: Scrape.do and HasData go first then", async () => {
  const S = fresh(); keys();
  const ok = { best_flights: [{ price: 80, flights: [{ airline: 'Vueling', departure_airport: { id: 'NUE', time: '2027-02-12 07:20' }, arrival_airport: { id: 'BCN', time: '2027-02-12 09:50' } }] }] };
  const N = net({ serpapi: u => json(u.pathname === '/account.json' ? { total_searches_left: 5 } : ok), google: () => page('', 500), scrapedo: () => json(ok) });
  assert.strictEqual((await S.flightExplore(new URLSearchParams({ from: 'NUE', month: '3', dur: '1' }))).status, 429);   // learns: 5 left
  assert.strictEqual(body(await live(S)).source, 'scrapedo');
  assert.deepStrictEqual(N.hosts(), ['serpapi', 'google', 'scrapedo'], 'the account page, then no SerpApi search');
});
