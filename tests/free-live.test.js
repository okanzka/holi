/* "Live price" on the Flights page: opening a date pair asks Google Flights for free by itself; the paid backups only by the button,
   and only when the free check did not answer. Fake fetch only: no real searches. */
const test = require('node:test');
const assert = require('node:assert');
const { make, tick } = require('./flights-page');
const fmt = d => d.toISOString().slice(0, 10);
const day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return fmt(d); };
const ok = data => ({ ok: true, status: 200, json: async () => data });
const trip = o => new Map([['heybe.trip', JSON.stringify({ from: 'NUE', to: 'IST', tripType: 'rt', start: day(20), end: day(27), flex: 0, nearby: false, direct: false,
  minNights: 0, budget: 0, cabin: 'economy', adults: 1, children: 0, currency: 'EUR', ...o })]]);
const FLIGHTS = { ok: true, flights: [{ price: 321, airlines: ['Pegasus'], stops: 0, legs: [{ dep: '2027-01-12 06:00', arr: '2027-01-12 10:00' }] }], roundTrip: true, at: Date.now(), source: 'google' };

function page(live, protocol = 'http:', o = {}){
  const f = async url => { url = String(url); f.urls.push(url); const u = new URL(url, 'http://localhost');
    if (u.pathname === '/flights/live') { f.live.push(Object.fromEntries(u.searchParams)); return live(u.searchParams); }
    if (u.pathname === '/serpapi/usage') return ok({ ok: true, left: 120, limit: 250 });
    if (url.includes('ryanair')) return ok({ fares: [], outbound: { fares: [] } });
    return { ok: false, status: 500, json: async () => ({}) }; };
  f.urls = []; f.live = [];
  const h = make({ fetch: f, store: trip(o), protocol });
  const picks = h.$('#picks');
  picks.querySelectorAll = s => s !== '[data-pick]' ? [] : (picks._b = [...picks.innerHTML.matchAll(/data-pick="([^"]+)"/g)].map(m => ({ dataset: { pick: m[1] } })));
  h.start();
  h.open = () => picks._b.find(b => b.dataset.pick.startsWith(day(20))).onclick();
  return { h, f };
}

test('opening a date pair asks Google Flights for free by itself, once, and shows the flights', async () => {
  const { h, f } = page(() => ok(FLIGHTS), 'http:', { direct: true });
  await tick(100); h.open(); await tick(30);
  assert.equal(f.live.length, 1);
  assert.equal(f.live[0].free, '1'); assert.equal(f.live[0].direct, '1');
  assert.match(h.$('#liveRes').innerHTML, /Pegasus/);
  assert.ok(h.$('#liveBtn').classList.contains('hidden'), 'nothing to press');
  h.open(); await tick(30);
  assert.equal(f.live.length, 1, 'the same dates again: the answer is kept');
});

test('the free check did not answer and a paid source is ready: the button asks the paid ones (not free=1)', async () => {
  let n = 0;
  const { h, f } = page(q => q.get('free') === '1' ? { ok: false, status: 503, json: async () => ({ error: 'Google Flights did not answer the free search.', paid: true }) }
    : (n++, ok({ ...FLIGHTS, source: 'serpapi' })));
  await tick(100); h.open(); await tick(30);
  const btn = h.$('#liveBtn');
  assert.ok(!btn.classList.contains('hidden')); assert.match(btn.textContent, /Live price/);
  assert.match(h.$('#liveQuota').textContent, /paid search/);
  h.open(); await tick(30);
  assert.equal(f.live.length, 1, 'a free check that failed is not asked again by itself');
  await btn.onclick(); await tick(30);
  assert.equal(n, 1); assert.equal(f.live[1].free, undefined);
  assert.match(h.$('#liveRes').innerHTML, /via SerpApi/);
});

test('the free check did not answer and nothing paid is ready: the button tries the free check again, never a paid search', async () => {
  const { h, f } = page(() => ({ ok: false, status: 503, json: async () => ({ error: 'Free Google Flights prices are paused for a while.', paid: false }) }));
  await tick(100); h.open(); await tick(30);
  const btn = h.$('#liveBtn');
  assert.match(btn.textContent, /free check again/); assert.match(h.$('#liveRes').innerHTML, /paused/);
  await btn.onclick(); await tick(30);
  assert.deepStrictEqual(f.live.map(x => x.free), ['1', '1']);
});

test('outside the local server (Streamlit, a file) nothing is asked by itself', async () => {
  const { h, f } = page(() => ok(FLIGHTS), 'about:');
  await tick(100); h.open(); await tick(30);
  assert.equal(f.live.length, 0);
  assert.ok(!h.$('#liveBtn').classList.contains('hidden'));
});
