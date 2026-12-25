/* Multi-city, ? → last stop, Build a route, Meet up and My flights: every leg a direct flight, live from Ryanair AND from Kiwi.com
   (Kiwi asked without the Ryanair group, so the two never overlap). "Without Ryanair" asks Kiwi only. Fake fetch only. */
const test = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { load } = require('./load');
const { seg, leg, trip, kiwiFetch, its, city, cities } = require('./kiwi-fake');
const { ryanairFetch, row } = require('./ryanair-fake');
const { make } = require('./flights-page');

const D = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const J = x => JSON.parse(JSON.stringify(x));
const inWin = (t, v) => { const w = v.s.itinerary.outboundDepartureDate, s = String(t).slice(0, 10); return s >= w.start.slice(0, 10) && s <= w.end.slice(0, 10); };
const station = ids => (ids.ids[0] || '').split(':').pop();

/* Kiwi answers from two tables: KC[from] = the city list, KT['A>B'] = trips; Ryanair from ryanair-fake (rows, days).
   one: the city list keeps only the cheapest flight per city in the days asked, as Kiwi's does */
const cheapestPer = L => [...L.reduce((m, c) => { const k = c.destination.station.code, o = m.get(k); if (!o || +c.price.amount < +o.price.amount) m.set(k, c); return m; }, new Map()).values()];
function world({ KC = {}, KT = {}, rows = {}, days = {}, one = false } = {}){
  const ry = ryanairFetch(rows, days);
  const f = kiwiFetch((name, v) => {
    const from = station(v.s.itinerary.source), to = station(v.s.itinerary.destination);
    if (name.includes('OnePerCity')) { const L = (KC[from] || []).filter(c => inWin(c.source.localTime, v)); return cities(one ? cheapestPer(L) : L); }
    return its((KT[from + '>' + to] || []).filter(t => inWin(t.sector.sectorSegments[0].segment.source.localTime, v)));
  }, url => ry(url));
  f.ry = ry; return f;
}
const lib = f => load('airports.js', 'common.js', 'visa.js', 'assistant-tools.js', { fetch: f, URL, localStorage: { getItem: () => null, setItem(){}, removeItem(){} } });

test('the Kiwi city list: one search, direct only, without the Ryanair group; each city with its departure and arrival', async () => {
  const f = world({ KC: { NUE: [city('NUE', 'SKP', D(3) + 'T09:00:00', D(3) + 'T11:10:00', 30)] } });
  const { KIWI, H } = lib(f);
  const r = await KIWI.cities({ from: 'NUE', outFrom: D(2), outTo: D(9), currency: 'EUR', direct: true, exclude: H.RY });
  assert.equal(f.kiwi.length, 1);
  assert.match(f.kiwi[0].name, /OnePerCity/);
  assert.deepStrictEqual(f.kiwi[0].v.f.excludeCarriers, J(H.RY));
  assert.equal(f.kiwi[0].v.f.maxStopsCount, 0);
  assert.deepStrictEqual(J(r), [{ src: 'kiwi', origin: 'NUE', dest: 'SKP', destCity: 'Skopje', country: 'North Macedonia', outDep: D(3) + 'T09:00:00', outArr: D(3) + 'T11:10:00',
    pp: 30, cur: 'EUR', airline: null, alName: '', stops: 0, at: r[0].at }]);
});

test('multi-city legs: Ryanair and Kiwi side by side; the same day keeps the cheaper with the other as .alt, other days both stay', async () => {
  const f = world({
    rows: { NUE: [row('NUE', 'BCN', D(3), 20), row('NUE', 'VLC', D(3), 25), row('NUE', 'STN', D(4), 15)] },
    KC: { NUE: [city('NUE', 'BCN', D(3) + 'T07:00:00', D(3) + 'T09:00:00', 35), city('NUE', 'VLC', D(5) + 'T07:00:00', D(5) + 'T09:30:00', 40),
      city('NUE', 'SKP', D(3) + 'T09:00:00', D(3) + 'T11:00:00', 30)] } });
  const { MLEGS } = lib(f);
  const r = await MLEGS.oneWays({ from: 'NUE', outFrom: D(2), outTo: D(9), currency: 'EUR' });
  const by = d => r.filter(x => x.dest === d);
  assert.equal(by('BCN').length, 1); assert.equal(by('BCN')[0].src, 'ryanair'); assert.equal(by('BCN')[0].alt.src, 'kiwi'); assert.equal(by('BCN')[0].alt.pp, 35);
  assert.deepStrictEqual(J(by('VLC').map(x => [x.src, x.outDep.slice(0, 10)]).sort()), [['kiwi', D(5)], ['ryanair', D(3)]]);
  assert.equal(by('SKP')[0].src, 'kiwi'); assert.equal(by('SKP')[0].airline, null);
  assert.equal(by('STN')[0].airline, 'FR');
  assert.equal(f.kiwi.length, 1, 'one Kiwi search');
});

test('"Without Ryanair": Kiwi only, and not one Ryanair request', async () => {
  const f = world({ rows: { NUE: [row('NUE', 'BCN', D(3), 20)] }, KC: { NUE: [city('NUE', 'SKP', D(3) + 'T09:00:00', D(3) + 'T11:00:00', 30)] } });
  const { MLEGS } = lib(f);
  const r = await MLEGS.oneWays({ from: 'NUE', outFrom: D(2), outTo: D(9), currency: 'EUR', noRy: true });
  assert.deepStrictEqual(J(r.map(x => [x.dest, x.src])), [['SKP', 'kiwi']]);
  assert.equal(f.ry.urls.length, 0);
});

test('in TRY Ryanair answers in EUR, so Kiwi is asked in EUR too and a trip never adds up two currencies; Kiwi alone keeps TRY', async () => {
  const f = world({ rows: { NUE: [row('NUE', 'BCN', D(3), 20)] } });
  const { MLEGS } = lib(f);
  await MLEGS.oneWays({ from: 'NUE', outFrom: D(2), outTo: D(9), currency: 'TRY' });
  assert.equal(f.kiwi[0].v.o.currency, 'eur');
  await MLEGS.oneWays({ from: 'NUE', outFrom: D(2), outTo: D(9), currency: 'TRY', noRy: true });
  assert.equal(f.kiwi[1].v.o.currency, 'try');
});

test('Ryanair down: the Kiwi legs still come; both down: an error, not an empty list', async () => {
  const bad = { ok: false, status: 500, json: async () => ({}) };
  const kiwiOnly = kiwiFetch(() => cities([city('NUE', 'SKP', D(3) + 'T09:00:00', D(3) + 'T11:00:00', 30)]), () => bad);
  assert.deepStrictEqual(J((await lib(kiwiOnly).MLEGS.oneWays({ from: 'NUE', outFrom: D(2), outTo: D(9), currency: 'EUR' })).map(x => x.dest)), ['SKP']);
  const none = kiwiFetch(() => bad, () => bad);
  await assert.rejects(lib(none).MLEGS.oneWays({ from: 'NUE', outFrom: D(2), outTo: D(9), currency: 'EUR' }));
});

test('daily fares of a leg: Kiwi asked once for the whole window, Ryanair group left out; merged day by day', async () => {
  const f = world({ days: { 'BCN>NUE': { [D(6)]: 20 } },
    KT: { 'BCN>NUE': [trip(30, leg(seg('VY', 'BCN', 'NUE', D(6) + 'T10:00:00'))), trip(45, leg(seg('VY', 'BCN', 'NUE', D(8) + 'T10:00:00')))] } });
  const { MLEGS } = lib(f);
  const p = await MLEGS.perDay('BCN', 'NUE', [D(2).slice(0, 8) + '01'], 'EUR', undefined, false, [D(2), D(12)]);
  assert.equal(f.kiwi.length, 1, 'one Kiwi search for the whole window');
  const v = f.kiwi[0].v;
  assert.deepStrictEqual([v.s.itinerary.outboundDepartureDate.start.slice(0, 10), v.s.itinerary.outboundDepartureDate.end.slice(0, 10)], [D(2), D(12)]);
  assert.ok(v.f.excludeCarriers && v.f.excludeCarriers.includes('FR')); assert.equal(v.f.maxStopsCount, 0);
  assert.equal(p[D(6)].src, 'ryanair'); assert.equal(p[D(6)].alt.airline, 'VY');
  assert.equal(p[D(8)].src, 'kiwi'); assert.equal(p[D(8)].airline, 'VY'); assert.equal(p[D(8)].price, 45);
  const n = f.ry.urls.length;
  const q = await MLEGS.perDay('BCN', 'NUE', [D(2).slice(0, 8) + '01'], 'EUR', undefined, true, [D(2), D(12)]);
  assert.equal(f.ry.urls.length, n, 'Without Ryanair: Ryanair is not asked');
  assert.deepStrictEqual(Object.keys(q).sort(), [D(6), D(8)].sort());
  assert.ok(Object.values(q).every(x => x.src === 'kiwi'));
});

test('the Flights calendar in TRY: Kiwi is asked in EUR, the currency Ryanair answers in, so the days compare', async () => {
  const f = world({ days: { 'NUE>BCN': { [D(6)]: 20 } } });
  const { FARES } = lib(f);
  await FARES.perDay('NUE', 'BCN', [D(6).slice(0, 8) + '01'], 'TRY', false, undefined, { kiwi: [D(6), D(6)] });
  assert.equal(f.kiwi[0].v.o.currency, 'eur');
});

test('multi-city "Without Ryanair": a route with other airlines, each leg named and booked on Kiwi.com', async () => {
  const f = world({
    KC: { NUE: [city('NUE', 'SKP', D(3) + 'T09:00:00', D(3) + 'T11:00:00', 30)] },
    KT: { 'SKP>NUE': [trip(40, leg(seg('W6', 'SKP', 'NUE', D(7) + 'T12:00:00')))], 'NUE>SKP': [trip(30, leg(seg('W6', 'NUE', 'SKP', D(3) + 'T09:00:00')))] } });
  const { MULTI } = lib(f);
  const r = await MULTI.search({ from: 'NUE', stops: 1, outFrom: D(2), outTo: D(4), latest: D(12), minN: 3, maxN: 5, currency: 'EUR', noRy: true });
  assert.equal(r.itineraries.length, 1);
  const it = r.itineraries[0];
  assert.deepStrictEqual(J(it.legs.map(l => [l.to, l.airline, l.src])), [['SKP', 'W6', 'kiwi'], ['NUE', 'W6', 'kiwi']]);
  assert.equal(it.total, 70);
  assert.match(it.legs[0].link, /^https:\/\/www\.kiwi\.com\//, 'the first leg got its booking link from the day search');
  assert.equal(it.legs[0].cur, 'EUR');
  assert.equal(f.ry.urls.length, 0, 'no Ryanair request');
});

test('? → last stop with 2 stops lists a route once, even when Ryanair and Kiwi both fly to the last stop', async () => {
  const f = world({
    rows: { NUE: [row('NUE', 'IST', D(3), 50)], IST: [row('IST', 'ATH', D(6), 30)], ATH: [row('ATH', 'FCO', D(9), 40)] },
    days: { 'ATH>FCO': { [D(9)]: 40 }, 'FCO>NUE': { [D(12)]: 60 } },
    KC: { ATH: [city('ATH', 'FCO', D(10) + 'T08:00:00', D(10) + 'T09:30:00', 45)] } });
  const { MULTI } = lib(f);
  const r = await MULTI.viaLoop({ from: 'NUE', last: 'FCO', stops: 2, outFrom: D(2), outTo: D(4), latest: D(16), minN: 3, maxN: 3, currency: 'EUR' });
  const keys = r.itineraries.map(it => it.legs.map(l => l.to + l.dep).join() + '|' + it.total);
  assert.ok(keys.length >= 1, JSON.stringify(r.note || r));
  assert.equal(new Set(keys).size, keys.length, 'no route twice: ' + keys.join(' ; '));
});

test('a Kiwi fare without a known airline is nobody\'s: not Ryanair, no Ryanair logo; Ryanair fares without a number stay Ryanair', () => {
  const { H } = lib(world());
  assert.equal(H.alOf({ src: 'kiwi' }), null);
  assert.equal(H.alOf({ src: 'kiwi', outFlight: 'W6100' }), 'W6');
  assert.equal(H.alOf({}), 'FR');
  assert.equal(H.alOf({ src: 'ryanair' }), 'FR');
  assert.equal(H.isRyanair({ src: 'kiwi', airline: null }), false);
});

test('MCP find_multi_city: a Kiwi leg links to Kiwi.com for the travellers and names its airline, never "Ryanair"', async () => {
  const { MULTI, HEYBE_TOOLS } = lib(world());
  const now = Date.now();
  MULTI.search = async () => ({ itineraries: [{ total: 90, cur: 'EUR', stops: 1, nights: [3], legs: [
    { from: 'NUE', to: 'SKP', dep: D(20) + 'T09:00:00', price: 30, src: 'kiwi', airline: 'W6', alName: 'Wizz Air', link: 'https://www.kiwi.com/en/booking/?passengers=1-0-0&token=X', at: now },
    { from: 'SKP', to: 'NUE', dep: D(23) + 'T12:00:00', price: 60, src: 'kiwi', airline: null }] }] });
  const r = await HEYBE_TOOLS.run('find_multi_city', { home: 'NUE', depart_from: D(20), home_by: D(30), stops: 1 });
  const [a, b] = r.routes[0].legs;
  assert.match(a.book, /^https:\/\/www\.kiwi\.com\/en\/booking\/\?passengers=\d+-0-0&token=X/);
  assert.equal(a.airline, 'Wizz Air');
  assert.match(b.book, /^https:\/\/www\.kiwi\.com\/en\/search\/results\/SKP\/NUE\//);
  assert.doesNotMatch(b.airline, /Ryanair/);
  assert.doesNotMatch(r.airline, /Ryanair only/);
});

/* ---------- the Flights page, drawn ---------- */
const { tick } = require('./flights-page');
const pageStore = o => { const t = { from: 'NUE', to: 'ANY', start: D(3), end: D(7), flex: 1, nearby: false, direct: false, minNights: 0, budget: 0, cabin: 'economy',
  adults: 2, children: 0, currency: 'EUR', mcCities: 1, mcMin: 3, mcMax: 5, ...o };
  return new Map([['heybe.trip', JSON.stringify(t)], ['heybe.tabs', JSON.stringify({ [t.tripType]: t })]]); };
const kiwiWorld = () => world({
  KC: { NUE: [city('NUE', 'SKP', D(3) + 'T09:00:00', D(3) + 'T11:00:00', 30)] },
  KT: { 'SKP>NUE': [trip(40, leg(seg('W6', 'SKP', 'NUE', D(7) + 'T12:00:00')))], 'NUE>SKP': [trip(30, leg(seg('W6', 'NUE', 'SKP', D(3) + 'T09:00:00')))] } });
const attr = (html, name) => [...html.matchAll(new RegExp(name + '="([^"]*)"', 'g'))].map(m => m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'));

test('Flights page, multi-city: Kiwi legs book on Kiwi.com for your travellers, with their airline\'s logo, never Ryanair\'s; shares and the calendar get Kiwi\'s search', async () => {
  const h = make({ fetch: kiwiWorld(), store: pageStore({ tripType: 'mc' }) }); h.start(); await tick(600);
  const html = h.$('#mcPicks').innerHTML;
  assert.match(html, /kiwi\.com\/en\/booking\/[^"]*passengers=2-0-0/, 'the leg books on Kiwi.com, for 2 adults');
  assert.match(html, /64\/W6\.png/);
  assert.doesNotMatch(html, /64\/FR\.png/, 'no Ryanair logo on a Kiwi leg');
  const share = attr(html, 'data-share')[0];
  assert.match(share, /kiwi\.com\/en\/search\/results\/NUE\/SKP\//, 'a shared message gets Kiwi\'s search: an exact link ends after an hour');
  assert.doesNotMatch(share, /kiwi\.com\/en\/booking/);
  const cal = JSON.parse(attr(html, 'data-cal')[0]);
  assert.deepStrictEqual(cal.events.map(e => [e.kind, e.from || e.code, e.to || '', String(e.dep || e.ci).slice(0, 10)]),
    [['flight', 'NUE', 'SKP', D(3)], ['stay', 'SKP', '', D(3)], ['flight', 'SKP', 'NUE', D(7)]]);
  assert.equal(cal.events[0].dep, D(3) + 'T09:00:00');
  assert.equal(cal.events[0].airline, 'W6');
  assert.match(cal.events[0].url, /kiwi\.com\/en\/search\/results\/NUE\/SKP\//);
  assert.equal(cal.title, 'Nürnberg → Üsküp → Nürnberg', 'Turkish city names, like the share messages');
});

test('Flights page, My flights: Kiwi flights book on Kiwi.com; the package can be shared and added to a calendar', async () => {
  const h = make({ fetch: kiwiWorld(), store: pageStore({ tripType: 'legs', legs: [{ from: 'NUE', to: 'SKP' }, { from: 'SKP', to: 'NUE' }], legGap: 1 }) }); h.start(); await tick(600);
  const html = h.$('#legsPicks').innerHTML;
  assert.match(html, /kiwi\.com\/en\/booking\/[^"]*passengers=2-0-0/);
  assert.doesNotMatch(html, /64\/FR\.png/);
  const share = attr(html, 'data-share')[0], cal = JSON.parse(attr(html, 'data-cal')[0]);
  assert.match(share, /NUE\/SKP/); assert.match(share, /kiwi\.com\/en\/search\/results/);
  assert.deepStrictEqual(cal.events.map(e => [e.from, e.to, e.dep]), [['NUE', 'SKP', D(3) + 'T09:00:00'], ['SKP', 'NUE', D(7) + 'T12:00:00']]);
});

test('Flights page, multi-city: a pick whose Kiwi.com leg the search did not name (not among the cheapest) gets named once shown, and asked once', async () => {
  const f = kiwiWorld();
  const h = make({ fetch: f, store: pageStore({ tripType: 'mc' }) });
  // the search names the cheapest routes only: here it names none (every search's call is skipped), like a pick outside them;
  // the page names the picks' legs one by one (n = 1)
  vm.runInContext('(() => { const fill = MLEGS.fill; MLEGS.fill = function (its, signal, n) { return n === 1 ? fill.apply(this, arguments) : Promise.resolve(); }; })()', h.ctx);
  h.start(); await tick(900);
  const first = h.$('#mcPicks').innerHTML.split('class="mc-leg"')[1];          // NUE → SKP, from Kiwi's city list
  assert.match(first, /NUE → SKP/);
  assert.match(first, /64\/W6\.png/, 'the first leg is named after it was shown');
  assert.match(first, /kiwi\.com\/en\/booking\/[^"]*passengers=2-0-0/, 'and books its exact trip');
  const asked = f.kiwi.length; await tick(300);
  assert.equal(f.kiwi.length, asked, 'no second round of requests');
});

/* ---------- request count: Kiwi lists far more cities than Ryanair ---------- */
const MANY = ['BCN', 'MAD', 'LIS', 'OPO', 'FCO', 'MXP', 'VCE', 'NAP', 'SKG', 'IST', 'SAW', 'AYT', 'ADB', 'BER', 'HAM', 'CGN', 'FRA', 'VIE', 'ZRH', 'GVA',
  'LYS', 'NCE', 'MRS', 'TLS', 'BOD', 'NTE', 'BRU', 'AMS', 'CPH', 'ARN', 'OSL', 'HEL', 'RIX', 'TLL', 'WAW', 'KRK', 'PRG', 'BUD', 'OTP', 'SOF',
  'BEG', 'ZAG', 'SPU', 'DBV', 'TIA', 'SKP', 'LCA', 'MLA', 'PMI', 'AGP', 'ALC', 'VLC', 'SVQ', 'FAO', 'DUB', 'EDI', 'MAN', 'LGW', 'BHX', 'IBZ'];
/* NUE: 60 Kiwi cities (the further down the list, the dearer), each flying on to 12 of them; Ryanair: NUE → STN, ATH and STN → BCN */
const manyWorld = () => {
  const KC = { NUE: MANY.map((c, i) => city('NUE', c, D(3) + 'T09:00:00', D(3) + 'T11:00:00', 20 + i)) };
  MANY.forEach(a => { KC[a] = MANY.filter(b => b !== a).slice(0, 12).map((b, j) => city(a, b, D(6) + 'T09:00:00', D(6) + 'T11:00:00', 10 + j)); });
  const KT = {}; MANY.forEach(b => { KT[b + '>NUE'] = [trip(50, leg(seg('W6', b, 'NUE', D(9) + 'T12:00:00')))]; });
  return world({ KC, KT, rows: { NUE: [row('NUE', 'STN', D(3), 15), row('NUE', 'ATH', D(3), 18)], STN: [row('STN', 'BCN', D(6), 12)] } });
};
test('multi-city from an airport Kiwi links to 60 cities: the 25 cheapest go on, at most 40 second cities; Ryanair is not asked where it does not fly; Kiwi keeps Ryanair\'s currency', async () => {
  const f = manyWorld();
  const { MULTI } = lib(f);
  const r = await MULTI.search({ from: 'NUE', stops: 2, outFrom: D(2), outTo: D(4), latest: D(14), minN: 3, maxN: 3, currency: 'TRY' });
  assert.ok(r.itineraries.length > 0);
  const kiwiFrom = new Set(f.kiwi.filter(k => k.name.includes('OnePerCity')).map(k => station(k.v.s.itinerary.source)).filter(c => c !== 'NUE'));
  assert.ok(kiwiFrom.size <= 25, `onward from ${kiwiFrom.size} cities`);
  const home = new Set(f.kiwi.filter(k => !k.name.includes('OnePerCity')).map(k => station(k.v.s.itinerary.source) + '>' + station(k.v.s.itinerary.destination)).filter(k => k.endsWith('>NUE')));
  assert.ok(home.size <= 40, `daily fares home from ${home.size} cities`);
  // every city's flight list asks Ryanair too (it may fly on from a city reached with easyJet); daily fares home ask it only from
  // the cities Ryanair has named (NUE → STN, ATH; STN → BCN): the other Kiwi-only cities are not asked
  const ryHome = f.ry.urls.map(u => (new URL(u).pathname.match(/oneWayFares\/(\w+)\/NUE\/cheapestPerDay/) || [])[1]).filter(Boolean);
  assert.deepStrictEqual([...new Set(ryHome)].filter(c => !['STN', 'ATH', 'BCN'].includes(c)), [], 'Ryanair daily fares home only from its own cities: ' + ryHome);
  assert.ok(f.ry.urls.some(u => /departureAirportIataCode=STN/.test(u)), 'a Ryanair city is asked Ryanair');
  assert.deepStrictEqual([...new Set(f.kiwi.map(k => k.v.o.currency))], ['eur'], 'Kiwi in the currency Ryanair answers in, also where Ryanair is not asked');
  assert.ok(f.kiwi.length + f.ry.urls.length < 200, `${f.kiwi.length} Kiwi + ${f.ry.urls.length} Ryanair requests`);
});

test('? → last stop from an airport Kiwi links to 60 cities: the 25 cheapest go on', async () => {
  const KC = { NUE: MANY.map((c, i) => city('NUE', c, D(3) + 'T09:00:00', D(3) + 'T11:00:00', 20 + i)) };
  MANY.forEach(a => { KC[a] = [city(a, 'PMI', D(6) + 'T09:00:00', D(6) + 'T11:00:00', 30)]; });
  const f = world({ KC, KT: { 'PMI>NUE': [trip(50, leg(seg('W6', 'PMI', 'NUE', D(9) + 'T12:00:00')))] } });
  const { MULTI } = lib(f);
  const r = await MULTI.viaLoop({ from: 'NUE', last: 'PMI', stops: 1, outFrom: D(2), outTo: D(4), latest: D(14), minN: 3, maxN: 3, currency: 'EUR' });
  assert.ok(r.itineraries.length > 0, JSON.stringify(r.note));
  const kiwiFrom = new Set(f.kiwi.filter(k => k.name.includes('OnePerCity')).map(k => station(k.v.s.itinerary.source)).filter(c => c !== 'NUE'));
  assert.ok(kiwiFrom.size <= 25, `onward from ${kiwiFrom.size} cities`);
  assert.equal(r.checked.first_stops, 25);
});

test('one source down: its half of a route map is unknown, not "no flights" (Build a route keeps the cities Ryanair found)', async () => {
  const ry = ryanairFetch({ NUE: [row('NUE', 'BCN', D(3), 20)], PMI: [row('PMI', 'BCN', D(5), 15), row('PMI', 'NUE', D(5), 30)] }, { 'BCN>PMI': { [D(7)]: 25 }, 'PMI>NUE': { [D(11)]: 40 } });
  const bad = { ok: false, status: 503, json: async () => ({}) };
  const f = kiwiFetch((name, v) => name.includes('OnePerCity') ? cities(station(v.s.itinerary.source) === 'PMI' ? [city('PMI', 'VIE', D(5) + 'T09:00:00', D(5) + 'T11:00:00', 50)] : []) : its([]),
    url => /oneWayFares\?/.test(url) && /departureAirportIataCode=PMI/.test(url) ? bad : ry(url));
  const { MULTI, MLEGS } = lib(f);
  const pmi = await MLEGS.oneWays({ from: 'PMI', outFrom: D(2), outTo: D(16), currency: 'EUR' });
  assert.deepStrictEqual([pmi.partial, pmi.ryFailed, J(pmi.map(x => x.dest))], [true, true, ['VIE']]);
  const r = await MULTI.route({ from: 'NUE', stops: ['ANY', 'PMI'], outFrom: D(2), outTo: D(4), latest: D(16), minN: 3, maxN: 5, currency: 'EUR' });
  assert.deepStrictEqual(J(r.itineraries.map(it => it.legs.map(l => l.from + '>' + l.to).join(' '))), ['NUE>BCN BCN>PMI PMI>NUE'], JSON.stringify(r.note));
});

test('naming a Kiwi leg takes only the same flight: another flight that day keeps its own airline and link', async () => {
  const f = world({ KT: { 'NUE>SKP': [trip(55, leg(seg('PC', 'NUE', 'SKP', D(3) + 'T18:40:00')))] } });
  const { MLEGS } = lib(f);
  const l = { from: 'NUE', to: 'SKP', dep: D(3) + 'T09:00:00', price: 30, cur: 'EUR', src: 'kiwi', airline: null };
  await MLEGS.fill([{ legs: [l] }]);
  assert.equal(f.kiwi.length, 1, 'asked');
  assert.deepStrictEqual([l.airline, l.link || null, l.price], [null, null, 30], 'no other flight\'s airline or booking link');
});

test('the Airlines menu: a Kiwi leg whose airline is not known yet is no unticked airline, so its route stays', () => {
  const { H } = lib(world());
  const it = { total: 50, cur: 'EUR', start: D(3), end: D(6), nights: [3], legs: [{ src: 'kiwi', airline: null, price: 30, dep: D(3) + 'T09:00:00' }, { src: 'ryanair', airline: 'FR', price: 20, dep: D(6) + 'T09:00:00' }] };
  assert.ok(H.filterTrip(it, H.alFromTicks(['W6', 'FR', 'IB'], ['W6', 'FR'])), 'only Iberia unticked: the route stays');
  assert.equal(H.filterTrip(it, H.alFromTicks(['W6', 'FR', 'IB'], ['W6', 'IB'])), null, 'Ryanair unticked: its leg still goes');
});

test('a city you must visit stays in the search even when it is not among the cheapest', async () => {
  const { MULTI } = lib(manyWorld());
  const r = await MULTI.search({ from: 'NUE', stops: 2, outFrom: D(2), outTo: D(4), latest: D(14), minN: 3, maxN: 3, currency: 'EUR', must: 'IBZ' });
  assert.ok(r.itineraries.some(it => it.legs[0].to === 'IBZ'), 'Ibiza, the dearest first city of 60, as the first stop');
  assert.ok(r.itineraries.every(it => it.legs.slice(0, -1).some(l => l.to === 'IBZ')));
});

test('a city reached on two days (Ryanair one day, Kiwi another): each day asks for its own onward days, so no route is lost', async () => {
  const f = world({
    rows: { NUE: [row('NUE', 'BCN', D(3), 10)] },
    KC: { NUE: [city('NUE', 'BCN', D(4) + 'T09:00:00', D(4) + 'T11:00:00', 12)],
      BCN: [city('BCN', 'LIS', D(6) + 'T09:00:00', D(6) + 'T11:00:00', 30), city('BCN', 'LIS', D(7) + 'T09:00:00', D(7) + 'T11:00:00', 20)] },
    KT: { 'LIS>NUE': [trip(40, leg(seg('TP', 'LIS', 'NUE', D(9) + 'T12:00:00')))] } });
  const { MULTI } = lib(f);
  const r = await MULTI.viaLoop({ from: 'NUE', last: 'LIS', stops: 1, outFrom: D(2), outTo: D(4), latest: D(12), minN: 3, maxN: 3, currency: 'EUR' });
  assert.deepStrictEqual(J(r.itineraries.map(it => it.legs.map(l => l.to + String(l.dep).slice(8, 10)).join(' ') + ' =' + it.total)),
    [`BCN${D(3).slice(8)} LIS${D(6).slice(8)} NUE${D(9).slice(8)} =80`], JSON.stringify(r.note));
});

test('3 cities with a must-visit country: its city stays among the third cities even when it is the dearest of 50', async () => {
  const Cs = MANY.filter(c => c !== 'SKG' && c !== 'DUB').slice(0, 50);
  const KC = { NUE: [city('NUE', 'STN', D(3) + 'T09:00:00', D(3) + 'T11:00:00', 20), ...[...Cs, 'ATH'].map(c => city('NUE', c, D(13) + 'T09:00:00', D(13) + 'T11:00:00', 90))],
    STN: [city('STN', 'DUB', D(6) + 'T09:00:00', D(6) + 'T10:00:00', 15)],
    DUB: [...Cs.map((c, i) => city('DUB', c, D(9) + 'T09:00:00', D(9) + 'T12:00:00', 10 + i)), city('DUB', 'ATH', D(9) + 'T09:00:00', D(9) + 'T13:00:00', 99)] };
  const KT = {}; [...Cs, 'ATH'].forEach(c => { KT[c + '>NUE'] = [trip(40, leg(seg('A3', c, 'NUE', D(12) + 'T12:00:00')))]; });
  const { MULTI } = lib(world({ KC, KT }));
  const r = await MULTI.search({ from: 'NUE', stops: 3, outFrom: D(2), outTo: D(4), latest: D(14), minN: 3, maxN: 3, currency: 'EUR', must: 'C:GR' });
  assert.deepStrictEqual(J(r.itineraries.map(it => it.legs.map(l => l.to).join('>'))), ['STN>DUB>ATH>NUE'], JSON.stringify(r.checked));
});

test('2 cities with a must-visit first city: the second cities are picked among its own routes, not the cheaper ones of other cities', async () => {
  const As = MANY.slice(0, 30), Bs = MANY.slice(30);
  const KC = { NUE: [...As.map((c, i) => city('NUE', c, D(3) + 'T09:00:00', D(3) + 'T11:00:00', 20 + i)), city('NUE', 'OLB', D(3) + 'T09:00:00', D(3) + 'T11:00:00', 99),
    ...[...Bs, 'TFS', 'LPA'].map(c => city('NUE', c, D(13) + 'T09:00:00', D(13) + 'T11:00:00', 90))],
    OLB: [city('OLB', 'TFS', D(6) + 'T09:00:00', D(6) + 'T11:00:00', 30), city('OLB', 'LPA', D(6) + 'T09:00:00', D(6) + 'T11:00:00', 35)] };
  As.forEach(a => { KC[a] = MANY.filter(b => b !== a).map((b, j) => city(a, b, D(6) + 'T09:00:00', D(6) + 'T11:00:00', 10 + j)); });
  const KT = {}; [...MANY, 'TFS', 'LPA'].forEach(c => { KT[c + '>NUE'] = [trip(40, leg(seg('VY', c, 'NUE', D(9) + 'T12:00:00')))]; });
  const { MULTI } = lib(world({ KC, KT }));
  const r = await MULTI.search({ from: 'NUE', stops: 2, outFrom: D(2), outTo: D(4), latest: D(14), minN: 3, maxN: 3, currency: 'EUR', must: 'OLB' });
  assert.deepStrictEqual(J(r.itineraries.map(it => it.legs.map(l => l.to).join('>')).sort()), ['OLB>LPA>NUE', 'OLB>TFS>NUE']);
});

test('the Airlines menu with nothing ticked shows nothing, a route of legs whose airline is not known yet neither', () => {
  const { H } = lib(world());
  const it = { total: 50, cur: 'EUR', start: D(3), end: D(6), nights: [3], legs: [{ src: 'kiwi', airline: null, price: 30, dep: D(3) + 'T09:00:00' }, { src: 'kiwi', airline: null, price: 20, dep: D(6) + 'T09:00:00' }] };
  assert.equal(H.filterTrip(it, H.alFromTicks(['W6', 'FR', 'IB'], [])), null);
  assert.ok(H.filterTrip(it, H.alFromTicks(['W6', 'FR', 'IB'], ['W6'])), 'with an airline ticked it stays until it is named');
});

test('Flights page: naming the shown Kiwi legs asks at most 45 legs a search, and draws only on the multi-city tab', async () => {
  const fs = require('fs'), path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'flights.js'), 'utf8');
  const fn = src.slice(src.indexOf('function nameMcLegs(')).match(/^[\s\S]*?\r?\n}\r?\n/)[0];
  const ctx = vm.createContext({ asked: 0, draws: 0, tab: 'mc', WeakSet, Math, Promise });
  vm.runInContext(`let mc={key:'k',signal:{}}; const T={get tripType(){ return tab; }}; const isMulti=t=>t==='mc'; const quiet=()=>{};
    const MLEGS={ fill: async its => { asked += its[0].legs.length; } };
    const renderMulti=()=>{ draws++; if(draws<50) nameMcLegs(fresh(10)); };   // every draw brings up 10 new unnamed routes (an airline ticked)
    const fresh=n=>Array.from({length:n},()=>({legs:[{src:'kiwi',airline:null},{src:'ryanair',airline:'FR'}]}));
    ${fn}; this.go=()=>nameMcLegs(fresh(10));`, ctx);
  ctx.go(); await new Promise(r => setTimeout(r, 50));
  assert.equal(ctx.asked, 45, 'stops at 45 legs');
  ctx.asked = 0; ctx.draws = 0; ctx.tab = 'rt';
  vm.runInContext('mc={key:"k2",signal:{}}', ctx); ctx.go(); await new Promise(r => setTimeout(r, 20));
  assert.deepStrictEqual([ctx.asked, ctx.draws], [10, 0], 'on another tab: named, but nothing drawn');
});

test('a city reached with another airline is still asked for its Ryanair flights on (Lisbon is a Ryanair base, Ryanair never flies there from home)', async () => {
  const f = world({
    rows: { NUE: [row('NUE', 'STN', D(3), 15)], LIS: [row('LIS', 'BGY', D(6), 20)] },
    KC: { NUE: [city('NUE', 'LIS', D(3) + 'T09:00:00', D(3) + 'T12:00:00', 30), city('NUE', 'BGY', D(13) + 'T09:00:00', D(13) + 'T10:00:00', 90)] },
    KT: { 'BGY>NUE': [trip(30, leg(seg('W6', 'BGY', 'NUE', D(9) + 'T12:00:00')))] } });
  const { MULTI } = lib(f);
  const r = await MULTI.search({ from: 'NUE', stops: 2, outFrom: D(2), outTo: D(4), latest: D(14), minN: 3, maxN: 3, currency: 'EUR' });
  assert.deepStrictEqual(J(r.itineraries.map(it => it.legs.map(l => l.to + ':' + l.src).join(' '))), ['LIS:kiwi BGY:ryanair NUE:kiwi']);
});

test('? → last stop with 2 cities: all 40 second cities get their daily prices on, not just the first 30', async () => {
  const Bs = MANY.filter(c => !['BCN', 'LIS', 'OPO', 'FAO', 'PMI'].includes(c)).slice(0, 35), B31 = Bs[30];
  const rows = {}, KT = { [B31 + '>PMI']: [trip(3, leg(seg('VY', B31, 'PMI', D(9) + 'T09:00:00')))], 'PMI>NUE': [trip(5, leg(seg('VY', 'PMI', 'NUE', D(12) + 'T12:00:00')))] };
  const KC = { NUE: [city('NUE', 'BCN', D(3) + 'T09:00:00', D(3) + 'T11:00:00', 10), ...['LIS', 'OPO', 'FAO', 'PMI'].map(c => city('NUE', c, D(20) + 'T09:00:00', D(20) + 'T11:00:00', 50))],
    BCN: Bs.map((b, i) => city('BCN', b, D(6) + 'T09:00:00', D(6) + 'T11:00:00', 1 + i)) };
  Bs.forEach(b => { KC[b] = [city(b, 'LIS', D(9) + 'T09:00:00', D(9) + 'T11:00:00', 40)]; rows[b] = [row(b, 'OPO', D(18), 5), row(b, 'FAO', D(18), 6)]; });   // three last stops each, none in time
  KC[B31] = [city(B31, 'PMI', D(9) + 'T09:00:00', D(9) + 'T11:00:00', 3)]; rows[B31] = [];                                                                     // the 31st: Palma in time, then home
  const { MULTI } = lib(world({ KC, KT, rows }));
  const r = await MULTI.viaLoop({ from: 'NUE', last: 'ANY', stops: 2, outFrom: D(2), outTo: D(5), latest: D(22), minN: 3, maxN: 3, currency: 'EUR' });
  assert.deepStrictEqual(J(r.itineraries.map(it => it.legs.map(l => l.to).join('>') + ' =' + it.total)), [`BCN>${B31}>PMI>NUE =49`], JSON.stringify(r.note || r.checked));
});

test('B = Anywhere: each day you reach the last stop asks its own days on, so an earlier arrival there does not hide the later one\'s cheapest flight', async () => {
  const f = world({ one: true,
    rows: { BCN: [row('BCN', 'LIS', D(8), 30)] },                                                         // Lisbon on day 8 with Ryanair ...
    KC: { NUE: [city('NUE', 'BCN', D(5) + 'T09:00:00', D(5) + 'T11:00:00', 10)],
      BCN: [city('BCN', 'LIS', D(12) + 'T09:00:00', D(12) + 'T11:00:00', 12)],                              // ... and on day 12 with Kiwi
      LIS: [city('LIS', 'OPO', D(11) + 'T09:00:00', D(11) + 'T10:00:00', 5), city('LIS', 'OPO', D(15) + 'T09:00:00', D(15) + 'T10:00:00', 8)] } });
  const { MULTI } = lib(f);
  const r = await MULTI.viaLoop({ from: 'NUE', last: 'ANY', end: 'ANY', stops: 1, outFrom: D(2), outTo: D(6), latest: D(22), minN: 3, maxN: 7, currency: 'EUR' });
  const day = n => D(n).slice(8);
  assert.deepStrictEqual(J(r.itineraries.map(it => it.legs.map(l => l.to + day0(l)).join(' ') + ' =' + it.total)),
    [`BCN${day(5)} LIS${day(12)} OPO${day(15)} =30`, `BCN${day(5)} LIS${day(8)} OPO${day(11)} =45`]);
  function day0(l){ return String(l.dep).slice(8, 10); }
});
