/* Buses, trains, place boxes and Ideas bugs found in the second 2026-12-23 review, each pinned by a test (fake fetch). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { makePage } = require('./page-dom');
const { load } = require('./load');
const REPO = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const fmt = d => d.toISOString().slice(0, 10), day = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return fmt(d); };
const ok = body => ({ ok: true, status: 200, json: async () => body });

function input(attrs = {}){
  const L = {}, cls = new Set();
  const e = { value: '', dataset: {}, style: {}, innerHTML: '', attrs,
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, f) => { (f === undefined ? !cls.has(c) : f) ? cls.add(c) : cls.delete(c); } },
    setAttribute(){}, hasAttribute: a => a in attrs, addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); }, dispatchEvent(ev){ (L[ev.type] || []).forEach(f => f(ev)); },
    key(k){ const ev = { type: 'keydown', key: k, prevented: false, preventDefault(){ ev.prevented = true; } }; (L.keydown || []).forEach(f => f(ev)); return ev; },
    fire(t){ (L[t] || []).forEach(f => f({ type: t, preventDefault(){} })); },
    insertBefore(){}, appendChild(){}, select(){}, getBoundingClientRect: () => ({ left: 0 }), offsetWidth: 0,
    querySelectorAll(sel){ if (sel !== 'li[data-i]') return []; const n = (e.innerHTML.match(/<li data-i=/g) || []).length; return Array.from({ length: n }, () => ({ classList: { toggle(){} } })); } };
  e.parentNode = e; return e;
}
function boxes(){
  const document = { addEventListener(){}, querySelector: () => null, querySelectorAll: () => [], createElement: () => input(), documentElement: { clientWidth: 400 }, activeElement: null };
  const ctx = vm.createContext({ console, Intl, Date, Math, JSON, URLSearchParams, setTimeout, clearTimeout, AbortController, Promise, document,
    location: { protocol: 'file:', search: '' }, Event: function(t){ this.type = t; }, localStorage: { getItem: () => null, setItem(){} } });
  vm.runInContext(['airports.js', 'common.js'].map(f => fs.readFileSync(path.join(REPO, 'js', f), 'utf8')).join('\n;\n') + ';this.__x={placeBox,attachAutocomplete,setAirport};', ctx);
  return { document, ...ctx.__x };
}

test('Enter right after typing does not pick the suggestion of what was typed before ("Ber" → "Bergamo" gave Berlin)', async () => {
  const { document, placeBox } = boxes();
  const a = input(); document.activeElement = a;
  placeBox(a, async q => { if (q !== 'Ber') await sleep(400); return [{ id: q, name: q === 'Ber' ? 'Berlin' : 'Bergamo', country: q === 'Ber' ? 'DE' : 'IT' }]; });
  a.fire('focus'); a.value = 'Ber'; a.fire('input'); await sleep(300);
  a.value = 'Bergamo'; a.fire('input');
  const ev = a.key('Enter');
  assert.ok(!(a.place && a.place.name === 'Berlin'), 'not Berlin');
  assert.equal(ev.prevented, false, 'the form goes on and looks the typed name up');
  a.value = 'Ber'; a.fire('input'); await sleep(300); a.key('Enter');
  assert.equal(a.place && a.place.name, 'Berlin', 'a list that answers what is typed is still picked with Enter');
});

test('Enter in a filled airport box keeps that airport, not 🌍 Anywhere', () => {
  const { attachAutocomplete, setAirport } = boxes();
  const b = input({ 'data-anywhere': '' }); attachAutocomplete(b); setAirport(b, 'BCN');
  b.fire('focus'); b.key('Enter');
  assert.equal(b.dataset.code, 'BCN');
});

test('Trains from a My flights gap: "Venice" is the one in the country of the airport, not Venice, Florida', async () => {
  const GEO = { Venice: [{ type: 'PLACE', name: 'Venice', country: 'US', tz: 'America/New_York', lat: 27.09, lon: -82.44, areas: [] }, { type: 'PLACE', name: 'Venice', country: 'IT', tz: 'Europe/Rome', lat: 45.44, lon: 12.33, areas: [] }],
    Milan: [{ type: 'PLACE', name: 'Milan', country: 'IT', tz: 'Europe/Rome', lat: 45.46, lon: 9.19, areas: [] }] };
  const fetch = async u => { u = String(u); const U = new URL(u);
    if (u.includes('/geocode')) return ok(U.searchParams.get('type') === 'STOP' ? [] : (GEO[U.searchParams.get('text')] || []));
    if (u.includes('/plan')) return ok({ itineraries: [] });
    return ok([]); };
  const P = makePage(['airports.js', 'common.js', 'train.js'], { fetch, search: '?from=Venice&to=Milan&date=' + day(20) + '&fc=IT&tc=IT' });
  P.fire('DOMContentLoaded'); await sleep(300);
  assert.equal(JSON.parse(P.store['heybe.train']).from.country, 'IT');
  const src = fs.readFileSync(path.join(REPO, 'js', 'flights.js'), 'utf8');
  assert.match(src.slice(src.indexOf('const groundLinks')).split('\n')[0], /fc=/, 'My flights links name the countries');
});

test('a restored round trip by train does not come back the moment it leaves', async () => {
  const st = n => ({ name: n, lat: 52.5, lon: 13.4, tz: 'Europe/Berlin', country: 'DE', kind: 'Station' });
  const store = { 'heybe.train': JSON.stringify({ from: st('Berlin Hbf'), to: { ...st('Hamburg Hbf'), lat: 53.55, lon: 10 }, date: day(-3), time: '08:00', backDate: day(7), backTime: '08:00', trip: 'rt' }) };
  const P = makePage(['airports.js', 'common.js', 'train.js'], { fetch: async () => ok({ itineraries: [] }), store });
  P.fire('DOMContentLoaded'); await sleep(100);
  const s = JSON.parse(P.store['heybe.train']);
  assert.ok(s.backDate > s.date, s.date + ' / ' + s.backDate);
});

test('Buses Anywhere, there and back: FlixBus\'s booking fee is counted once (Book opens one booking)', async () => {
  const ride = (date, total, withFee) => ({ trips: [{ results: { x: { status: 'available', departure: { date: date + 'T08:00:00+01:00' }, arrival: { date: date + 'T11:00:00+01:00' }, duration: { hours: 3, minutes: 0 },
    price: { total, total_with_platform_fee: withFee }, legs: [{ means_of_transport: 'bus' }], available: { seats: 9 } } } }] });
  const fetch = async u => { u = String(u); const U = new URL(u);
    if (u.includes('reachable')) return ok({ result: [{ uuid: 'ham', name: 'Hamburg', country: 'DE', price: { EUR: { min: 9, avg: 15 } }, transportation_category: ['bus'] }] });
    if (u.includes('/search/service')) { const [d, m, y] = U.searchParams.get('departure_date').split('.'); return ok(ride(`${y}-${m}-${d}`, 41.96, 43.35)); }
    return ok([]); };
  const store = { 'heybe.bus': JSON.stringify({ from: { id: 'ber', name: 'Berlin', country: 'DE' }, to: { any: true, name: 'Anywhere' }, date: day(20), back: day(23), trip: 'rt', flex: 0, adults: 2 }) };
  const P = makePage(['airports.js', 'common.js', 'bus.js'], { fetch, store });
  P.fire('DOMContentLoaded'); await sleep(300);
  const price = (P.els['#anyPicks'].innerHTML.match(/class="price">([^<]+)/) || [])[1] || '';
  assert.match(price.replace(/\s/g, ''), /85[,.]31/, price);             // 43.35 + 43.35 − 1.39
});

test('Ideas: no Google search when its trips cannot fit, and a tab coming back reuses Google\'s answer for an hour', async () => {
  const urls = [];
  const fetch = async u => { u = String(u); urls.push(u); const U = new URL(u, 'http://l');
    if (U.pathname === '/tp/health') return ok({ explore: true });
    if (U.pathname === '/flights/explore') return ok({ ok: true, currency: 'EUR', at: Date.now(), deals: [] });
    return ok({}); };
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js', { fetch });
  const n = () => urls.filter(u => u.includes('/flights/explore')).length;
  await IDEAS.google('NUE', { outFrom: day(1), outTo: day(3), inFrom: day(5), inTo: day(7), minN: 4, maxN: 6 }, 'EUR');
  assert.equal(n(), 0, 'one-week trips do not fit 4–6 nights');
  const w = { outFrom: day(1), outTo: day(20), inFrom: day(3), inTo: day(30), minN: 2, maxN: 7 };
  await IDEAS.google('NUE', w, 'EUR'); await IDEAS.google('NUE', w, 'EUR', null, true);
  assert.equal(n(), 1);
  assert.deepStrictEqual(Array.from(await IDEAS.google('NUE', w, 'USD', null, true)), [], 'automatic: no new search');
  assert.equal(n(), 1);
  const src = fs.readFileSync(path.join(REPO, 'js', 'ideas.js'), 'utf8');
  assert.match(src, /visibilitychange/, 'Ideas asks again when an open tab comes back');
});
