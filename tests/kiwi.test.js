/* Kiwi.com (free, keyless GraphQL): only real one-booking trips, the city list, per-day fares, caching, and how it mixes with Ryanair.
   Fake fetch only: no real searches. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const { make, tick } = require('./flights-page');

const fmt = d => d.toISOString().slice(0, 10);
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return fmt(d); };
const ok = data => ({ ok: true, status: 200, json: async () => data });
const NAMES = { FR: 'Ryanair', W6: 'Wizz Air', PC: 'Pegasus', U2: 'easyJet', VY: 'Vueling', LH: 'Lufthansa' };
const seg = (c, from, to, dep, layover = null) => ({ segment: { code: '100', carrier: { code: c, name: NAMES[c] }, source: { localTime: dep, station: { code: from } },
  destination: { localTime: dep.slice(0, 11) + '23:00:00', station: { code: to } } }, layover });
const leg = (...s) => ({ sectorSegments: s });
const trip = (price, out, back, { vi = false, url = '/en/booking/?direct=true&passengers=1-0-0&token=T' + price } = {}) =>
  ({ price: { amount: String(price) }, travelHack: { isVirtualInterlining: vi }, bookingOptions: { edges: [{ node: { bookingUrl: url } }] }, ...(back ? { outbound: out, inbound: back } : { sector: out }) });
const RECHECK = { isBaggageRecheck: true, isStationChange: false }, CHANGE = { isBaggageRecheck: false, isStationChange: true }, PLAIN = { isBaggageRecheck: false, isStationChange: false };

/* a fake fetch for Kiwi: handler(featureName, variables) → the field's value (or a Response) */
function kiwiFetch(handler, other = () => null){
  const f = async (url, o = {}) => { url = String(url); f.urls.push(url);
    if (url.startsWith('https://api.skypicker.com/')) {
      const name = new URL(url).searchParams.get('featureName'), body = JSON.parse(o.body); f.kiwi.push({ name, v: body.variables, q: body.query, referrer: o.referrerPolicy });
      const r = await handler(name, body.variables); if (r && r.json) return r;
      const field = (body.query.match(/\{(\w+)\(search/) || [])[1];
      return ok({ data: { [field]: r } }); }
    const m = other(url); if (m) return m;
    return { ok: false, status: 500, json: async () => ({}) }; };
  f.urls = []; f.kiwi = []; return f;
}
const its = list => ({ __typename: 'Itineraries', itineraries: list });

test('a trip is kept only when it is one real booking: no bag re-check, no airport change, no glued tickets', () => {
  const { KIWI } = load('common.js');
  const d = '2027-02-12T10:00:00', b = '2027-02-16T18:00:00';
  const good = KIWI.norm(trip(58, leg(seg('W6', 'NUE', 'SKP', d)), leg(seg('W6', 'SKP', 'NUE', b))), 'eur', 1);
  assert.equal(good.src, 'kiwi'); assert.equal(good.origin, 'NUE'); assert.equal(good.dest, 'SKP'); assert.equal(good.pp, 58); assert.equal(good.cur, 'EUR');
  assert.equal(good.airline, 'W6'); assert.equal(good.inAirline, undefined); assert.equal(good.stops, 0); assert.equal(good.rstops, 0);
  assert.equal(good.outDep, d); assert.equal(good.inDep, b); assert.equal(good.outFlight, 'W6100');
  assert.equal(good.link, 'https://www.kiwi.com/en/booking/?direct=true&passengers=1-0-0&token=T58');
  const via = layover => KIWI.norm(trip(40, leg(seg('U2', 'NUE', 'MXP', d), seg('VY', 'MXP', 'BCN', d, layover)), leg(seg('VY', 'BCN', 'NUE', b))), 'EUR', 1);
  assert.equal(via(RECHECK), null, 'bags must be collected and checked in again');
  assert.equal(via(CHANGE), null, 'another airport for the connection');
  assert.equal(KIWI.norm(trip(40, leg(seg('PC', 'NUE', 'SAW', d)), leg(seg('PC', 'SAW', 'NUE', b)), { vi: true }), 'EUR', 1), null, 'tickets glued by Kiwi');
  const conn = via(PLAIN);
  assert.equal(conn.dest, 'BCN'); assert.equal(conn.stops, 1); assert.equal(conn.airline, 'U2');
  assert.equal(conn.inAirline, 'VY'); assert.equal(conn.alName, 'easyJet', 'the return airline is shown on its own, not twice');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(conn.carriers)), ['U2', 'VY']);
  const ow = KIWI.norm(trip(30, leg(seg('PC', 'NUE', 'SAW', d))), 'EUR', 1);
  assert.equal(ow.inDep, null); assert.equal(ow.dest, 'SAW');
});

test('every Kiwi search asks for real trips only: no self-transfer, no airport change, no tricks; direct only means no stop', async () => {
  const f = kiwiFetch(() => its([]));
  const { KIWI } = load('common.js', { fetch: f });
  await KIWI.trips({ from: 'NUE', to: 'C:ES', outFrom: '2027-02-11', outTo: '2027-02-13', inFrom: '2027-02-15', inTo: '2027-02-17', minN: 3, currency: 'TRY', cabin: 'business', direct: true });
  const { v, name } = f.kiwi[0];
  assert.equal(name, 'SearchReturnItinerariesQuery');
  assert.deepStrictEqual(v.f, { limit: 20, maxStopsCount: 0, transportTypes: ['FLIGHT'], enableSelfTransfer: false, allowDifferentStationConnection: false, enableThrowAwayTicketing: false, enableTrueHiddenCity: false });
  assert.deepStrictEqual(v.s.itinerary.destination, { ids: ['Country:ES'] });
  assert.deepStrictEqual(v.s.itinerary.source, { ids: ['Station:airport:NUE'] });
  assert.deepStrictEqual(v.s.itinerary.nightsCount, { start: 3, end: 60 });
  assert.deepStrictEqual(v.s.itinerary.inboundDepartureDate, { start: '2027-02-15T00:00:00', end: '2027-02-17T23:59:59' });
  assert.equal(v.s.passengers.adults, 1, 'the price per person, like Ryanair');
  assert.equal(v.s.cabinClass.cabinClass, 'BUSINESS');
  assert.equal(v.o.currency, 'try'); assert.equal(v.o.sortBy, 'PRICE');
  await KIWI.trips({ from: 'NUE', to: 'SAW', outFrom: '2027-02-11', outTo: '2027-02-11', currency: 'EUR' });
  assert.equal(f.kiwi[0].referrer, 'no-referrer', 'Kiwi answers a browser that sends the page address with no trips at all');
  assert.equal(f.kiwi[1].name, 'SearchOneWayItinerariesQuery'); assert.equal(f.kiwi[1].v.f.maxStopsCount, 1);
  assert.equal(f.kiwi[1].v.s.itinerary.inboundDepartureDate, undefined);
});

test('the same Kiwi search within 10 minutes is answered from memory; a failed one is asked again', async () => {
  let fail = true;
  const f = kiwiFetch(() => fail ? { ok: false, status: 503, json: async () => ({}) } : its([]));
  const { KIWI } = load('common.js', { fetch: f });
  const ask = () => KIWI.trips({ from: 'NUE', to: 'SAW', outFrom: '2027-02-11', outTo: '2027-02-11', currency: 'EUR' });
  await assert.rejects(ask(), /Kiwi 503/);
  fail = false; await ask(); await ask();
  assert.equal(f.kiwi.length, 2, 'the failure was not kept, the answer was');
  const g = kiwiFetch(() => ({ __typename: 'AppError', code: 'X', message: 'bad search' }));
  const K2 = load('common.js', { fetch: g }).KIWI;
  await assert.rejects(K2.trips({ from: 'NUE', to: 'SAW', outFrom: '2027-02-11', outTo: '2027-02-11' }), /bad search/);
});

test('a cancelled search stops waiting, and the next search uses the same Kiwi answer', async () => {
  let release; const gate = new Promise(r => { release = r; });
  const f = kiwiFetch(async () => { await gate; return its([trip(30, leg(seg('PC', 'NUE', 'SAW', '2027-02-11T08:00:00')))]); });
  const { KIWI } = load('common.js', { fetch: f });
  const ctl = new AbortController();
  const first = KIWI.trips({ from: 'NUE', to: 'SAW', outFrom: '2027-02-11', outTo: '2027-02-11', signal: ctl.signal });
  ctl.abort(); await assert.rejects(first, /cancelled/);
  release();
  const again = await KIWI.trips({ from: 'NUE', to: 'SAW', outFrom: '2027-02-11', outTo: '2027-02-11' });
  assert.equal(again[0].pp, 30); assert.equal(f.kiwi.length, 1);
});

test('anywhere: the city list, then the cheapest cities searched one by one for the airline; a city with only re-check trips is dropped', async () => {
  const d = '2027-02-12T10:00:00', b = '2027-02-16T18:00:00';
  const f = kiwiFetch((name, v) => {
    if (name === 'SearchReturnOnePerCityItinerariesQuery') return { __typename: 'OnePerCityItineraries', itineraries: [
      { price: { amount: '90' }, source: { station: { code: 'MUC' } }, destination: { station: { code: 'BCN' } } },
      { price: { amount: '40' }, source: { station: { code: 'NUE' } }, destination: { station: { code: 'SAW' } } },
      { price: { amount: '20' }, source: { station: { code: 'NUE' } }, destination: { station: { code: 'MUC' } } },   // one of the departure airports
      { price: { amount: '60' }, source: { station: { code: 'NUE' } }, destination: { station: { code: 'MXP' } } },
      { price: { amount: '99' }, source: { station: { code: 'NUE' } }, destination: { station: { code: 'LIS' } } }] };
    const to = v.s.itinerary.destination.ids[0].split(':').pop(), from = v.s.itinerary.source.ids[0].split(':').pop();
    if (to === 'SAW') return its([trip(42, leg(seg('PC', from, 'SAW', d)), leg(seg('PC', 'SAW', from, b)))]);
    if (to === 'MXP') return its([trip(60, leg(seg('U2', from, 'LHR', d), seg('BA', 'LHR', 'MXP', d, RECHECK)), leg(seg('U2', 'MXP', from, b)))]);
    if (to === 'BCN') return its([trip(95, leg(seg('VY', from, 'BCN', d)), leg(seg('VY', 'BCN', from, b)))]);
    return its([]); });
  const { KIWI } = load('common.js', { fetch: f });
  const out = await KIWI.anywhere({ from: ['NUE', 'MUC'], to: null, outFrom: '2027-02-11', outTo: '2027-02-13', inFrom: '2027-02-15', inTo: '2027-02-17', minN: 2, currency: 'EUR', deep: 3 });
  const asked = f.kiwi.slice(1).map(x => x.v.s.itinerary.destination.ids[0]).sort();
  assert.deepStrictEqual(asked, ['Station:airport:BCN', 'Station:airport:MXP', 'Station:airport:SAW'], 'the 3 cheapest cities, not a departure airport, not the 4th');
  const bcn = f.kiwi.slice(1).find(x => x.v.s.itinerary.destination.ids[0].endsWith('BCN'));
  assert.deepStrictEqual(bcn.v.s.itinerary.source.ids, ['Station:airport:MUC'], 'each city is searched from the airport that had it');
  assert.deepStrictEqual(bcn.v.s.itinerary.outboundDepartureDate, { start: '2027-02-11T00:00:00', end: '2027-02-13T23:59:59' });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(out.map(x => x.dest + ' ' + x.pp + ' ' + x.airline).sort())), ['BCN 95 VY', 'SAW 42 PC'], 'Milan needed a bag re-check: dropped');
  assert.deepStrictEqual(f.kiwi[0].v.s.itinerary.source.ids, ['Station:airport:NUE', 'Station:airport:MUC']);
  assert.deepStrictEqual(f.kiwi[0].v.s.itinerary.destination.ids, [], 'anywhere');
});

test('per day: a week at a time, a full week asked again day by day for the days it left out, Ryanair best keeps the other airline as .alt', async () => {
  const start = day(10), end = day(19);   // 10 days: two weeks
  const f = kiwiFetch((name, v) => {
    const a = v.s.itinerary.outboundDepartureDate.start.slice(0, 10), b = v.s.itinerary.outboundDepartureDate.end.slice(0, 10);
    if (a === start && b === day(16)) {   // the first week: 50 trips, all on its first day
      const list = Array.from({ length: 48 }, (_, i) => trip(100 + i, leg(seg('W6', 'NUE', 'SKP', a + 'T10:00:00'))));
      list.push(trip(30, leg(seg('FR', 'NUE', 'SKP', a + 'T06:00:00'))), trip(45, leg(seg('W6', 'NUE', 'SKP', a + 'T09:00:00'))));
      return its(list); }
    if (a === b) return its(a === day(12) ? [trip(70, leg(seg('LH', 'NUE', 'FRA', a + 'T08:00:00'), seg('LH', 'FRA', 'SKP', a + 'T12:00:00', PLAIN)))] : []);
    return its([trip(55, leg(seg('W6', 'NUE', 'SKP', a + 'T11:00:00')))]); });
  const { KIWI } = load('common.js', { fetch: f });
  const p = await KIWI.perDay('NUE', 'SKP', start, end, 'EUR', false, 'economy');
  const weeks = f.kiwi.filter(x => x.v.s.itinerary.outboundDepartureDate.start.slice(0, 10) !== x.v.s.itinerary.outboundDepartureDate.end.slice(0, 10));
  assert.deepStrictEqual(weeks.map(x => [x.v.s.itinerary.outboundDepartureDate.start.slice(0, 10), x.v.s.itinerary.outboundDepartureDate.end.slice(0, 10)]), [[start, day(16)], [day(17), end]]);
  assert.equal(f.kiwi.length - weeks.length, 6, 'the 6 days the full week left out');
  assert.equal(p[start].price, 30); assert.equal(p[start].airline, 'FR'); assert.equal(p[start].src, 'kiwi');
  assert.equal(p[start].alt.price, 45); assert.equal(p[start].alt.airline, 'W6');
  assert.equal(p[day(12)].price, 70); assert.equal(p[day(12)].stops, 1);
  assert.equal(p[day(17)].price, 55); assert.equal(p[day(11)], undefined, 'no flight that day');
  assert.equal(p[day(17)].dep, day(17) + 'T11:00:00');
});

test('per day never asks Kiwi for days that have passed', async () => {
  const f = kiwiFetch(() => its([]));
  const { KIWI } = load('common.js', { fetch: f });
  await KIWI.perDay('NUE', 'SKP', day(-10), day(3), 'EUR');
  assert.equal(f.kiwi[0].v.s.itinerary.outboundDepartureDate.start.slice(0, 10), fmt(new Date()));
});

test('the booking link is for your travellers; after an hour it becomes a Kiwi search for the same days', () => {
  const { KIWI } = load('common.js');
  const d = { origin: 'NUE', dest: 'SAW', outDep: '2027-02-12T10:00:00', inDep: '2027-02-16T18:00:00', link: 'https://www.kiwi.com/en/booking/?direct=true&passengers=1-0-0&token=T', at: Date.now() };
  assert.equal(KIWI.book(d, 2, 1), 'https://www.kiwi.com/en/booking/?direct=true&passengers=2-1-0&token=T');
  assert.equal(KIWI.book({ ...d, at: Date.now() - 2 * 3600e3 }, 2, 1), 'https://www.kiwi.com/en/search/results/NUE/SAW/2027-02-12/2027-02-16?adults=2&children=1&sortBy=price');
  assert.equal(KIWI.book({ ...d, link: null, inDep: null }), 'https://www.kiwi.com/en/search/results/NUE/SAW/2027-02-12/no-return?adults=1&children=0&sortBy=price');
});

/* Ryanair per-day fares for the FARES tests */
const ryDays = days => url => url.includes('cheapestPerDay') ? ok({ outbound: { fares: Object.entries(days).filter(([d]) => url.includes('outboundMonthOfDate=' + d.slice(0, 7))).map(([d, p]) =>
  ({ day: d, price: { value: p, currencyCode: 'EUR' }, departureDate: d + 'T06:00:00', arrivalDate: d + 'T08:00:00' })) } }) : null;

test('per-day fares: Ryanair keeps its own flights and ties, a cheaper other airline wins, a resold Ryanair fare is ignored', async () => {
  const [d1, d2, d3] = [day(20), day(21), day(22)];
  const f = kiwiFetch((name, v) => {
    const a = v.s.itinerary.outboundDepartureDate.start.slice(0, 10);
    return its([
      trip(25, leg(seg('FR', 'NUE', 'STN', d1 + 'T06:00:00'))), trip(40, leg(seg('W6', 'NUE', 'LTN', d1 + 'T09:00:00'))),   // d1: Ryanair 30 is the real price
      trip(40, leg(seg('U2', 'NUE', 'LGW', d2 + 'T09:00:00'))),                                                            // d2: cheaper than Ryanair 50
      trip(35, leg(seg('FR', 'NUE', 'STN', d3 + 'T06:00:00'))),                                                            // d3: Ryanair has no fare that day
    ].filter(t => t.sector.sectorSegments[0].segment.source.localTime >= a)); }, ryDays({ [d1]: 30, [d2]: 50 }));
  const { FARES } = load('common.js', { fetch: f });
  const p = await FARES.perDay('NUE', 'STN', [d1.slice(0, 8) + '01', d3.slice(0, 8) + '01'].filter((x, i, a) => a.indexOf(x) === i), 'EUR', false, undefined, { kiwi: [d1, d3] });
  assert.equal(p[d1].src, 'ryanair'); assert.equal(p[d1].price, 30); assert.equal(p[d1].alt.airline, 'W6'); assert.equal(p[d1].alt.price, 40);
  assert.equal(p[d2].src, 'kiwi'); assert.equal(p[d2].airline, 'U2'); assert.equal(p[d2].price, 40); assert.equal(p[d2].alt, undefined);
  assert.equal(p[d3].src, 'kiwi'); assert.equal(p[d3].airline, 'FR');
});

test('per-day fares: Kiwi failing leaves Ryanair as it was; without o.kiwi Kiwi is not asked', async () => {
  const d1 = day(20);
  const f = kiwiFetch(() => ({ ok: false, status: 500, json: async () => ({}) }), ryDays({ [d1]: 30 }));
  const { FARES, NET } = load('common.js', { fetch: f });
  const p = await FARES.perDay('NUE', 'STN', [d1.slice(0, 8) + '01'], 'EUR', false, undefined, { kiwi: [d1, d1] });
  assert.equal(p[d1].price, 30); assert.equal(p[NET.FAILED], undefined);
  const n = f.kiwi.length; await FARES.perDay('NUE', 'BCN', [d1.slice(0, 8) + '01'], 'EUR', true);
  assert.equal(f.kiwi.length, n, 'multi-city and meet-up legs stay as they were');
});

/* ---------- the Flights page: Anywhere ---------- */
const store = o => new Map([['heybe.trip', JSON.stringify({ from: 'NUE', to: 'ANY', tripType: 'rt', start: day(20), end: day(27), flex: 0, nearby: false, direct: false,
  minNights: 0, budget: 0, cabin: 'economy', adults: 1, children: 0, currency: 'EUR', ...o })]]);
const ryRound = (q, cur = 'EUR', price = 90) => ({ fares: [{ outbound: { arrivalAirport: { iataCode: 'BCN', city: { name: 'Barcelona' }, countryName: 'Spain' }, departureDate: q.get('outboundDepartureDateFrom') + 'T06:00:00',
  arrivalDate: q.get('outboundDepartureDateFrom') + 'T08:00:00', flightNumber: 'FR1' }, inbound: { departureDate: q.get('inboundDepartureDateTo') + 'T09:00:00', arrivalDate: q.get('inboundDepartureDateTo') + 'T11:00:00', flightNumber: 'FR2' },
  summary: { price: { value: price, currencyCode: cur } } }] });
const page = (kiwi, ryCur = 'EUR') => kiwiFetch(kiwi, url => {
  const u = new URL(url, 'http://localhost'), q = u.searchParams;
  if (url.includes('roundTripFares')) return ok(ryRound(q, ryCur));
  if (url.includes('ryanair')) return ok({ fares: [], outbound: { fares: [] } });
  if (u.pathname === '/tp/health') return ok({ explore: true });
  if (u.pathname === '/flights/explore') return ok({ ok: true, currency: q.get('currency'), at: Date.now(), deals: [{ dest: 'AYT', city: 'Antalya', country: 'Türkiye', price: 70, airline: 'SunExpress', code: 'XQ', stops: 0, dep: q.get('dep'), ret: q.get('ret') }] });
  if (u.pathname === '/serpapi/usage') return ok({ ok: true, left: 200, limit: 250 });
  return null; });
const kiwiAnywhere = (name, v) => {
  const dep = v.s.itinerary.outboundDepartureDate.start.slice(0, 10), ret = v.s.itinerary.inboundDepartureDate.start.slice(0, 10);
  if (name.includes('OnePerCity')) return { __typename: 'OnePerCityItineraries', itineraries: [
    { price: { amount: '45' }, source: { station: { code: 'NUE' } }, destination: { station: { code: 'SAW' } } },
    { price: { amount: '20' }, source: { station: { code: 'NUE' } }, destination: { station: { code: 'BCN' } } }] };
  const to = v.s.itinerary.destination.ids[0].split(':').pop();
  return its([to === 'SAW' ? trip(45, leg(seg('PC', 'NUE', 'SAW', dep + 'T07:00:00')), leg(seg('PC', 'SAW', 'NUE', ret + 'T20:00:00')))
    : trip(20, leg(seg('FR', 'NUE', 'BCN', dep + 'T06:00:00')), leg(seg('FR', 'BCN', 'NUE', ret + 'T09:00:00')))]); };

test('Anywhere: Kiwi adds every airline for free, so Google (250 searches a month) is not asked; Ryanair keeps its own price', async () => {
  const f = page(kiwiAnywhere);
  const h = make({ fetch: f, store: store() }); h.start(); await tick(400);
  assert.equal(f.urls.filter(u => u.includes('/flights/explore')).length, 0);
  const html = h.$('#deals').innerHTML;
  assert.match(html, /Istanbul/); assert.match(html, /Kiwi\.com/);
  assert.match(html, /kiwi\.com\/en\/booking\/\?direct=true&amp;passengers=1-0-0/);
  assert.match(html, /Barcelona/);
  const txt = html.replace(/<[^>]+>/g, ' ');
  assert.match(txt, /EUR 90 per person/, 'Ryanair answered for NUE: its live price');
  assert.doesNotMatch(txt, /EUR 20/, 'not the same Ryanair flights resold by Kiwi');
});

test('Anywhere: Kiwi down or empty → Google Explore fills in, as before', async () => {
  for (const kiwi of [() => ({ ok: false, status: 500, json: async () => ({}) }), name => name.includes('OnePerCity') ? { __typename: 'OnePerCityItineraries', itineraries: [] } : its([])]) {
    const f = page(kiwi);
    const h = make({ fetch: f, store: store() }); h.start(); await tick(400);
    assert.equal(f.urls.filter(u => u.includes('/flights/explore')).length, 1);
    assert.match(h.$('#deals').innerHTML, /Antalya/);
  }
});

test('Anywhere in TRY: Ryanair answers in EUR, so Kiwi is asked again in EUR and the prices compare', async () => {
  const f = page(kiwiAnywhere);
  const h = make({ fetch: f, store: store({ currency: 'TRY' }) }); h.start(); await tick(500);
  const cities = f.kiwi.filter(x => x.name.includes('OnePerCity')).map(x => x.v.o.currency);
  assert.deepStrictEqual(cities, ['try', 'eur']);
  assert.match(h.$('#deals').innerHTML, /Istanbul/);
});

/* ---------- Ideas ---------- */
const ideasFetch = (kiwiCities, ryCur = 'EUR') => kiwiFetch((name, v) => {
  const dep = v.s.itinerary.outboundDepartureDate.start.slice(0, 10), ret = v.s.itinerary.inboundDepartureDate.end.slice(0, 10);
  if (name.includes('OnePerCity')) return { __typename: 'OnePerCityItineraries', itineraries: kiwiCities.map(([to, p]) => ({ price: { amount: String(p) }, source: { station: { code: 'NUE' } }, destination: { station: { code: to } } })) };
  const to = v.s.itinerary.destination.ids[0].split(':').pop(), c = to === 'BCN' ? 'FR' : 'PC';
  return its([trip(kiwiCities.find(x => x[0] === to)[1], leg(seg(c, 'NUE', to, dep + 'T07:00:00')), leg(seg(c, to, 'NUE', ret + 'T08:00:00')))]); }, url => {
  const u = new URL(url, 'http://localhost'), q = u.searchParams;
  if (url.includes('roundTripFares')) return ok(ryRound(q, ryCur, 60));
  if (u.pathname === '/tp/health') return ok({ explore: true });
  if (u.pathname === '/flights/explore') return ok({ ok: true, currency: q.get('currency'), at: Date.now(), deals: [] });
  return null; });

test('Ideas: Kiwi brings the other airlines; Google is not asked, and a resold Ryanair trip does not beat Ryanair', async () => {
  const f = ideasFetch([['SAW', 45], ['BCN', 20]]);
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js', { fetch: f });
  const list = await IDEAS.find('NUE', IDEAS.window(null, { k: '7-15' }, 2));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(list.map(d => d.dest + ' ' + d.pp + ' ' + d.src))), ['SAW 45 kiwi', 'BCN 60 ryanair']);
  assert.equal(f.urls.filter(u => u.includes('/flights/explore')).length, 0);
});

test('Ideas: Kiwi finds nothing → Google Explore is asked, in the currency Ryanair answered in', async () => {
  const f = ideasFetch([], 'EUR');
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js', { fetch: f, localStorage: { getItem: k => k === 'heybe.trip' ? JSON.stringify({ currency: 'TRY' }) : null, setItem(){} } });
  await IDEAS.find('NUE', IDEAS.window(null, { k: '7-15' }, 2));
  const asked = f.urls.filter(u => u.includes('/flights/explore')).map(u => new URL(u, 'http://l').searchParams.get('currency'));
  assert.deepStrictEqual(asked, ['EUR']);
  assert.deepStrictEqual(f.kiwi.filter(x => x.name.includes('OnePerCity')).map(x => x.v.o.currency), ['try', 'eur']);
});

/* ---------- MCP tools ---------- */
const mcpTools = f => { const m = new Map(), localStorage = { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  return load('airports.js', 'common.js', 'visa.js', 'assistant-tools.js', { localStorage, fetch: f, URL }).HEYBE_TOOLS; };

test('MCP find_deals: other airlines come from Kiwi with a booking link; Ryanair keeps its own price', async () => {
  const T = mcpTools(page(kiwiAnywhere));
  const r = await T.run('find_deals', { from: 'NUE', depart_from: day(20), depart_to: day(20), return_from: day(27), return_to: day(27) });
  const saw = r.deals.find(d => d.to === 'SAW'), bcn = r.deals.find(d => d.to === 'BCN');
  assert.equal(saw.airline, 'Pegasus'); assert.equal(saw.price_per_person, 45); assert.match(saw.price_type, /Kiwi/);
  assert.ok(saw.book.startsWith(`https://www.kiwi.com/en/booking/?direct=true&passengers=${r.travellers}-0-0&token=`), 'for the travellers: ' + saw.book);
  assert.equal(bcn.price_per_person, 90); assert.match(bcn.price_type, /Ryanair/);
  assert.match(r.airline, /Kiwi/);
});

test('MCP route_calendar: each day has its price, airline and stops, from Ryanair and Kiwi', async () => {
  const d1 = day(20), d2 = day(21);
  const f = kiwiFetch(() => its([trip(40, leg(seg('U2', 'NUE', 'LGW', d2 + 'T09:00:00')))]), ryDays({ [d1]: 30 }));
  const T = mcpTools(f);
  const r = await T.run('route_calendar', { from: 'NUE', to: 'LON', months: [d1.slice(0, 7)] });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(r.outbound[d1])), { price: 30, airline: 'Ryanair', stops: 0 });
  if (d2.slice(0, 7) === d1.slice(0, 7)) assert.deepStrictEqual(JSON.parse(JSON.stringify(r.outbound[d2])), { price: 40, airline: 'easyJet', stops: 0 });
  assert.equal(f.kiwi[0].v.s.itinerary.outboundDepartureDate.end.slice(0, 7), d1.slice(0, 7), 'Kiwi asked to the end of the month');
});

test('MCP find_deals names both airlines of a mixed trip (Ryanair out, Eurowings back), not only the first', async () => {
  const mixed = (name, v) => {
    if (name.includes('OnePerCity')) return { __typename: 'OnePerCityItineraries', itineraries: [{ price: { amount: '134' }, source: { station: { code: 'NUE' } }, destination: { station: { code: 'PMI' } } }] };
    const dep = v.s.itinerary.outboundDepartureDate.start.slice(0, 10), ret = v.s.itinerary.inboundDepartureDate.start.slice(0, 10);
    return its([trip(134, leg(seg('FR', 'NUE', 'PMI', dep + 'T06:00:00')), leg({ ...seg('EW', 'PMI', 'NUE', ret + 'T19:00:00'), segment: { ...seg('EW', 'PMI', 'NUE', ret + 'T19:00:00').segment, carrier: { code: 'EW', name: 'Eurowings' } } }))]); };
  const T = mcpTools(page(mixed));
  const r = await T.run('find_deals', { from: 'NUE', depart_from: day(20), depart_to: day(20), return_from: day(27), return_to: day(27) });
  const pmi = r.deals.find(d => d.to === 'PMI');
  assert.equal(pmi.airline, 'Ryanair + Eurowings');
  assert.equal(r.deals.find(d => d.to === 'BCN').airline, 'Ryanair');
});
