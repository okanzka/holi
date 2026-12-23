/* Flights page bugs found in the 2026-12-23 review, each pinned by a test (tests/flights-page.js runs the page in a fake DOM). */
const test = require('node:test');
const assert = require('node:assert');
const { make, tick } = require('./flights-page');
const { load } = require('./load');

const fmt = d => d.toISOString().slice(0, 10);
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return fmt(d); };
const trip = o => JSON.stringify({ from: 'NUE', to: 'ANY', tripType: 'rt', start: day(20), end: day(27), flex: 0, nearby: false, direct: false,
  minNights: 0, budget: 0, cabin: 'economy', adults: 2, children: 0, currency: 'EUR', ...o });
const ok = data => ({ ok: true, status: 200, json: async () => data });

/* Ryanair round trips (a list of [code, city, country, price]), the local server's health, Explore and free hotels */
function fakeFetch({ fares = [['BCN', 'Barcelona', 'Spain', 100]], health = { explore: false }, explore = [], hotelNight = c => (c === 'TRY' ? 2500 : 60), perDay } = {}){
  const f = async url => { url = String(url); f.urls.push(url); const u = new URL(url, 'http://localhost'), q = u.searchParams, cur = q.get('currency');
    if (url.includes('roundTripFares')) return ok({ fares: fares.filter(x => !q.get('arrivalAirportIataCode') || x[0] === q.get('arrivalAirportIataCode'))
      .filter(x => !x[4] || x[4].includes(q.get('departureAirportIataCode'))).map(([code, city, country, p]) => ({
      outbound: { arrivalAirport: { iataCode: code, city: { name: city }, countryName: country }, departureDate: q.get('outboundDepartureDateFrom') + 'T06:00:00', arrivalDate: q.get('outboundDepartureDateFrom') + 'T08:00:00', flightNumber: 'FR1' },
      inbound: { departureDate: q.get('inboundDepartureDateTo') + 'T09:00:00', arrivalDate: q.get('inboundDepartureDateTo') + 'T11:00:00', flightNumber: 'FR2' },
      summary: { price: { value: cur === 'TRY' ? p * 40 : p, currencyCode: cur } } })) });
    if (url.includes('cheapestPerDay') && perDay) return perDay(q, u.pathname);
    if (url.includes('ryanair')) return ok({ fares: [] });
    if (u.pathname === '/tp/health') return ok(health);
    if (u.pathname === '/flights/explore') return ok({ ok: true, currency: 'EUR', at: Date.now(), deals: explore.map(d => ({ dep: q.get('dep'), ret: q.get('ret'), ...d })) });
    if (u.pathname === '/hotels/free') { const n = hotelNight(cur); return ok({ ok: true, properties: [{ night: n }, { night: n }, { night: n }] }); }
    return { ok: false, status: 500, json: async () => ({}) };
  };
  f.urls = []; return f;
}
const page = (o, f) => { const store = new Map([['heybe.trip', trip(o)]]); const h = make({ fetch: f || fakeFetch(), store }); h.start(); return h; };
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const SAW = { dest: 'SAW', city: 'Istanbul', country: 'Türkiye', price: 120, airline: 'Pegasus', code: 'PC', stops: 0, link: 'https://www.google.com/travel/explore?tfs=one-adult' };

test('the stay prices of the budget are asked again in another currency', async () => {
  const h = page({ budget: 2000 }, fakeFetch({ health: { explore: false, freeHotels: true } })); await tick(400);
  h.form.currency.value = 'TRY'; h.form.budget.value = '40000';
  h.form.onsubmit({ preventDefault(){} }); await tick(400);
  const curs = h.ctx.fetch.urls.filter(u => u.includes('/hotels/free')).map(u => new URL(u, 'http://x').searchParams.get('currency'));
  assert.ok(curs.includes('TRY'), 'asked in TRY, got ' + curs);
  assert.ok(!/TRY 420\b/.test(text(h.$('#anyPicks').innerHTML)), 'a EUR night is not shown as TRY');
});

test('from a country to an airport in that country, the flights are shown', async () => {
  const h = page({ from: 'C:ES', to: 'PMI' }, fakeFetch({ fares: [['PMI', 'Palma', 'Spain', 50, ['MAD', 'BCN', 'VLC']]] })); await tick(300);
  assert.match(text(h.$('#anyPicks').innerHTML), /Palma|PMI/);
  assert.ok(!h.ctx.fetch.urls.some(u => u.includes('roundTripFares') && new URL(u).searchParams.get('departureAirportIataCode') === 'PMI'), 'Palma is not asked as a departure');
});

test('MCP find_deals: from a country to an airport in it', async () => {
  const { RYANAIR, TP, HEYBE_TOOLS } = load('airports.js', 'common.js', 'visa.js', 'assistant-tools.js', { localStorage: { getItem: () => null, setItem(){}, removeItem(){} } });
  TP.available = async () => false;
  RYANAIR.roundTrips = async ({ from, to }) => (['MAD', 'BCN'].includes(from) ? [{ origin: from, dest: to, destCity: 'Palma', country: 'Spain', outDep: '2027-05-02T06:00:00', inDep: '2027-05-06T09:00:00', pp: 50, cur: 'EUR' }] : []);
  const r = await HEYBE_TOOLS.run('find_deals', { from: 'C:ES', to: 'PMI', depart_from: '2027-05-01', depart_to: '2027-05-03', return_from: '2027-05-05', return_to: '2027-05-07' });
  assert.ok(r.deals.length >= 1, JSON.stringify(r).slice(0, 200));
});

test('Anywhere totals follow a change of travellers', async () => {
  const h = page({ adults: 2 }); await tick(150);
  h.form.adults.value = '3';
  h.lists['#tripType button'][2].onclick(); await tick(100);       // another tab and back: the saved deals are drawn again
  h.lists['#tripType button'][0].onclick(); await tick(100);
  assert.match(text(h.$('#anyPicks').innerHTML), /≈ EUR 300 for 3 travellers/);
});

test('Google deals respect the shortest stay; no Explore search when the dates are shorter', async () => {
  const h = page({ minNights: 10 }, fakeFetch({ health: { explore: true }, explore: [SAW] })); await tick(200);
  assert.ok(!/Istanbul/.test(h.$('#deals').innerHTML), '7-night Google trip hidden when 10+ nights are asked');
  assert.ok(!h.ctx.fetch.urls.some(u => u.includes('/flights/explore')), 'no SerpApi search spent');
});

test('"hidden by the visa filter" counts only what the visa filter hides', async () => {
  const h = page({}, fakeFetch({ fares: [['BCN', 'Barcelona', 'Spain', 100], ['STN', 'London', 'United Kingdom', 40]], health: { explore: true }, explore: [SAW] })); await tick(200);
  h.$('#alChips').querySelector('[data-nory]').onclick(); await tick(20);
  assert.ok(!/hidden by the visa filter/.test(h.$('#anySub').textContent), h.$('#anySub').textContent);
});

test('Book on a Google deal opens a search for all travellers', async () => {
  const h = page({ adults: 2, children: 1 }, fakeFetch({ fares: [], health: { explore: true }, explore: [SAW] })); await tick(200);
  const book = (h.$('#deals').innerHTML.match(/href="([^"]+)"[^>]*>Book/) || [])[1] || '';
  assert.ok(book && !book.includes('one-adult'), 'not the 1-adult Explore link: ' + book);
});

test('one way, one route: three top picks like a round trip', async () => {
  const f = fakeFetch({ perDay: () => ok({ outbound: { fares: [] } }) });
  const h = page({ to: 'IST', tripType: 'ow', flex: 2 }, f); await tick(150);
  assert.equal((h.$('#picks').innerHTML.match(/class="pick"/g) || []).length, 3);
});

test('a month that fails to load offers "try again"; the month that loaded shows its fares', async () => {
  // a week strip across a month end: the second month fails, only on the way out
  const first = new Date(); first.setDate(1); first.setMonth(first.getMonth() + 2); first.setHours(12);
  const last = new Date(first); last.setDate(0);                       // the last day of next month
  const bad = fmt(first).slice(0, 7), dep = fmt(last), back = fmt(new Date(+first + 5 * 864e5));
  const f = fakeFetch({ perDay: (q, p) => p.includes('/NUE/BCN/') && q.get('outboundMonthOfDate').startsWith(bad) ? { ok: false, status: 503, json: async () => ({}) }
    : ok({ outbound: { fares: [{ day: dep, price: { value: 25, currencyCode: 'EUR' }, departureDate: dep + 'T07:00:00', arrivalDate: dep + 'T09:00:00' }] } }) });
  const h = page({ to: 'BCN', start: dep, end: back, flex: 0 }, f); await tick(300);
  const html = Object.values(h.els).map(e => e.innerHTML || '').join(' ');
  assert.match(html, /data-retry/, 'the failed month offers a retry');
  assert.match(html, /EUR\s*25|€\s*25|>25</, 'the loaded month still shows its fare');
});

test('typing a 3-letter place name finds that place, not an airport code elsewhere', () => {
  const { H } = load('airports.js', 'common.js');
  const code = v => H.codeOf({ value: v, dataset: {} });
  assert.equal(code('Kos'), 'KGS');
  assert.equal(code('BER'), 'BER');
  assert.equal(code('IST'), 'IST');
  assert.equal(code('Nürnberg'), 'NUE');
});

test('Ryanair per-day fares are asked again after 10 minutes, not kept for the whole page load', async () => {
  let n = 0;
  const fetch = async () => { n++; return ok({ outbound: { fares: [{ day: '2027-01-10', price: { value: n === 1 ? 19.99 : 89.99, currencyCode: 'EUR' } }] } }); };
  const { RYANAIR } = load('airports.js', 'common.js', { fetch });
  assert.equal((await RYANAIR.perDay('NUE', 'PMI', ['2027-01-01'], 'EUR'))['2027-01-10'].price, 19.99);
  assert.equal((await RYANAIR.perDay('NUE', 'PMI', ['2027-01-01'], 'EUR'))['2027-01-10'].price, 19.99);   // within 10 minutes: kept
  assert.equal(n, 1);
  RYANAIR._pd.forEach(v => { v.t -= 11 * 60e3; });                   // 11 minutes later
  assert.equal((await RYANAIR.perDay('NUE', 'PMI', ['2027-01-01'], 'EUR'))['2027-01-10'].price, 89.99);
  assert.equal(n, 2);
});
