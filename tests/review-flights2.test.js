/* Flights bugs found in the second 2026-12-23 review, each pinned by a test (fake fetch, no real searches). */
const test = require('node:test');
const assert = require('node:assert');
const { make, tick } = require('./flights-page');
const fmt = d => d.toISOString().slice(0, 10);
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return fmt(d); };
const ok = data => ({ ok: true, status: 200, json: async () => data });
const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const trip = o => new Map([['heybe.trip', JSON.stringify({ from: 'NUE', to: 'ANY', tripType: 'rt', start: day(20), end: day(27), flex: 0, nearby: false, direct: false,
  minNights: 0, budget: 0, cabin: 'economy', adults: 1, children: 0, currency: 'EUR', ...o })]]);
const bcn = (q, cur = 'EUR', price = 90) => ({ fares: [{ outbound: { arrivalAirport: { iataCode: 'BCN', city: { name: 'Barcelona' }, countryName: 'Spain' }, departureDate: q.get('outboundDepartureDateFrom') + 'T06:00:00', arrivalDate: q.get('outboundDepartureDateFrom') + 'T08:00:00', flightNumber: 'FR1', price: { value: price, currencyCode: cur } },
  inbound: { departureDate: q.get('inboundDepartureDateTo') + 'T09:00:00', arrivalDate: q.get('inboundDepartureDateTo') + 'T11:00:00', flightNumber: 'FR2' },
  summary: { price: { value: price, currencyCode: cur } } }] });
const explore = q => ok({ ok: true, currency: q.get('currency'), at: Date.now(), deals: [{ dest: 'SAW', city: 'Istanbul', country: 'Türkiye', price: q.get('currency') === 'EUR' ? 45 : 2200, airline: 'Pegasus', code: 'PC', stops: 0, dep: q.get('dep'), ret: q.get('ret') || null }] });

function fake(more = () => null){
  const f = async url => { url = String(url); f.urls.push(url); const u = new URL(url, 'http://localhost'), q = u.searchParams;
    const m = more(url, u, q); if (m) return m;
    if (url.includes('roundTripFares')) return ok(bcn(q));
    if (url.includes('oneWayFares') && !url.includes('cheapestPerDay')) return ok(bcn(q));
    if (url.includes('ryanair')) return ok({ fares: [], outbound: { fares: [] } });
    if (u.pathname === '/tp/health') return ok({ explore: true });
    if (u.pathname === '/flights/explore') return explore(q);
    if (u.pathname === '/serpapi/usage') return ok({ ok: true, left: 200, limit: 250 });
    return { ok: false, status: 500, json: async () => ({}) }; };
  f.urls = []; f.n = p => f.urls.filter(u => u.includes(p)).length; return f;
}

test('one way with a "Shortest stay" still shows every airline (that field is for round trips)', async () => {
  const f = fake(); const h = make({ fetch: f, store: trip({ tripType: 'ow', minNights: 3 }) }); h.start(); await tick(300);
  assert.equal(f.n('/flights/explore'), 1);
  assert.match(h.$('#deals').innerHTML, /Istanbul/);
});

test('Ryanair answering in EUR for TRY: Google is asked in EUR too, so prices compare; the TRY budget is not applied to EUR', async () => {
  const f = fake((url, u, q) => url.includes('roundTripFares') ? ok(bcn(q, 'EUR', 90)) : null);
  const h = make({ fetch: f, store: trip({ currency: 'TRY', budget: 10000, adults: 2 }) }); h.start(); await tick(400);
  const asked = f.urls.filter(x => x.includes('/flights/explore')).map(x => new URL(x, 'http://l').searchParams.get('currency'));
  assert.deepStrictEqual(asked, ['EUR']);
  const picks = text(h.$('#anyPicks').innerHTML);
  assert.ok(picks.indexOf('Istanbul') < picks.indexOf('Barcelona'), 'EUR 45 is cheaper than EUR 90: ' + picks.slice(0, 200));
  assert.doesNotMatch(picks, /budget/i, 'a TRY budget is not shown as a EUR budget');
  assert.match(h.$('#anySub').textContent, /no prices in TRY/);
});

test('the fare calendar does not stay on "loading" after a Search while it loaded', async () => {
  const dep = day(20), back = day(27);
  const errs = []; const onErr = e => errs.push(String(e)); process.on('unhandledRejection', onErr);
  const f = fake((url, u, q) => {
    if (!url.includes('cheapestPerDay')) return null;
    const m = q.get('outboundMonthOfDate').slice(0, 7), days = [dep, back].filter(d => d.startsWith(m));
    const body = ok({ outbound: { fares: days.map(d => ({ day: d, price: { value: 25, currencyCode: 'EUR' }, departureDate: d + 'T07:00:00', arrivalDate: d + 'T09:00:00' })) } });
    return u.pathname.includes('BCN') ? new Promise(r => setTimeout(() => r(body), 300)) : body; });
  const h = make({ fetch: f, store: trip({ to: 'BCN', start: dep, end: back }) }); h.start(); await tick(50);
  const go = code => { h.form.to.value = code; h.form.to.dataset = {}; h.form.onsubmit({ preventDefault(){} }); };
  go('STN'); await tick(600); go('BCN'); await tick(600);
  process.off('unhandledRejection', onErr);
  assert.deepStrictEqual(errs, []);
  assert.doesNotMatch(h.$('#calOut').innerHTML, /pr load/);
});

test('"Live price" asks for adults and children, and an old answer is not shown after Search', async () => {
  let price = 111;
  const f = fake((url, u) => u.pathname === '/flights/live'
    ? ok({ ok: true, flights: [{ price, airlines: ['Pegasus'], stops: 0, legs: [{ dep: '2027-01-12T06:00' }] }], roundTrip: true, at: Date.now() }) : null);
  const h = make({ fetch: f, store: trip({ to: 'IST', adults: 2, children: 2 }) });
  const picks = h.$('#picks');
  picks.querySelectorAll = s => s !== '[data-pick]' ? [] : (picks._b = [...picks.innerHTML.matchAll(/data-pick="([^"]+)"/g)].map(m => ({ dataset: { pick: m[1] } })));
  h.start(); await tick(100);
  const open = () => picks._b.find(b => b.dataset.pick.startsWith(day(20))).onclick();
  open(); await tick(20); await h.$('#liveBtn').onclick(); await tick(20);
  const q = new URL(f.urls.find(x => x.includes('/flights/live')), 'http://l').searchParams;
  assert.deepStrictEqual([q.get('adults'), q.get('children')], ['2', '2']);
  price = 222; h.form.onsubmit({ preventDefault(){} }); await tick(100);
  open(); await tick(20);
  assert.doesNotMatch(h.$('#liveRes').innerHTML, /111/);
});

test('coming back to an open tab refreshes Ryanair but does not spend Google searches again within the hour', async () => {
  const f = fake(); const h = make({ fetch: f, store: trip({}) }); h.start(); await tick(300);
  assert.equal(f.n('/flights/explore'), 1);
  const now = Date.now; Date.now = () => now() + 11 * 60e3;
  try { h.fire('visibilitychange'); await tick(300); } finally { Date.now = now; }
  assert.equal(f.n('/flights/explore'), 1, 'no new Google search');
  assert.ok(f.n('roundTripFares') >= 2, 'Ryanair asked again');
  assert.match(h.$('#deals').innerHTML, /Istanbul/, 'the Google deals stay');
});
