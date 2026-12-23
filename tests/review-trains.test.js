/* Trains, place boxes and Ideas bugs found in the 2026-12-23 review, each pinned by a test. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { makePage } = require('./page-dom');
const REPO = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* an input that keeps its listeners, for the two place boxes */
function input(attrs = {}){
  const L = {}, cls = new Set();
  const e = { value: '', dataset: {}, style: {}, innerHTML: '', attrs,
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, f) => { (f === undefined ? !cls.has(c) : f) ? cls.add(c) : cls.delete(c); } },
    setAttribute(){}, hasAttribute: a => a in attrs, addEventListener: (t, f) => { (L[t] = L[t] || []).push(f); }, dispatchEvent(ev){ (L[ev.type] || []).forEach(f => f(ev)); },
    fire(t, ev = {}){ (L[t] || []).forEach(f => f({ type: t, preventDefault(){}, ...ev })); },
    insertBefore(){}, appendChild(){}, select(){}, getBoundingClientRect: () => ({ left: 0 }), offsetWidth: 0,
    querySelectorAll(sel){ if (sel !== 'li[data-i]') return []; const n = (e.innerHTML.match(/<li data-i=/g) || []).length; return Array.from({ length: n }, () => ({ classList: { toggle(){} } })); } };
  e.parentNode = e; return e;
}
function boxes(){
  const document = { addEventListener(){}, querySelector: () => null, querySelectorAll: () => [], createElement: () => input(), documentElement: { clientWidth: 400 }, activeElement: null };
  const ctx = vm.createContext({ console, Intl, Date, Math, JSON, URLSearchParams, setTimeout, clearTimeout, AbortController, Promise, document,
    location: { protocol: 'file:', search: '' }, Event: function(t){ this.type = t; }, localStorage: { getItem: () => null, setItem(){} } });
  vm.runInContext(['airports.js', 'common.js'].map(f => fs.readFileSync(path.join(REPO, 'js', f), 'utf8')).join('\n;\n') + ';this.__x={placeBox,attachAutocomplete,H};', ctx);
  return { document, ...ctx.__x };
}

test('Enter on a typed place starting with "A" picks that place, not Anywhere', async () => {
  const { document, placeBox, attachAutocomplete } = boxes();
  const a = input(); document.activeElement = a;
  placeBox(a, async () => [{ id: 'ams', name: 'Amsterdam', country: 'NL' }], { anywhere: 'The cheapest places FlixBus goes from here' });
  a.fire('focus'); a.value = 'Amsterdam'; a.fire('input'); await sleep(300); a.fire('keydown', { key: 'Enter' });
  assert.equal(a.place && a.place.name, 'Amsterdam');
  const b = input({ 'data-anywhere': '' }); attachAutocomplete(b);
  b.fire('focus'); b.value = 'Antalya'; b.fire('input'); b.fire('keydown', { key: 'Enter' });
  assert.equal(b.dataset.code, 'AYT');
});

test('Anywhere is offered while the words for it are typed, and only then', () => {
  const { H } = boxes();
  for (const q of ['', 'a', 'an', 'Any', 'anywh', 'her', 'Her y', 'heryer', 'ev', 'every', 'wo', 'world']) assert.ok(H.wantsAnywhere(q), q);
  for (const q of ['Am', 'Amsterdam', 'Antalya', 'Ankara', 'Hera', 'Heraklion', 'Evora', 'Wolfsburg']) assert.ok(!H.wantsAnywhere(q), q);
});

const st = (n, lat, lon) => ({ name: n, lat, lon, tz: 'Europe/Berlin', country: 'DE', kind: 'Station' });
const trainStore = () => ({ 'heybe.train': JSON.stringify({ from: st('Berlin Hbf', 52.525, 13.369), to: st('Hamburg Hbf', 53.553, 10.006), date: '2027-01-08', time: '08:00', backDate: '2027-01-11', backTime: '08:00', trip: 'ow' }) });

test('FlixTrain: a slow answer for the last search does not replace the new one', async () => {
  const city = { Berlin: { id: 'ber', name: 'Berlin', country: 'de', location: { lat: 52.52, lon: 13.37 } }, Hamburg: { id: 'ham', name: 'Hamburg', country: 'de', location: { lat: 53.55, lon: 10.0 } }, 'Köln': { id: 'kol', name: 'Köln', country: 'de', location: { lat: 50.94, lon: 6.96 } } };
  const ride = (to, price) => ({ stations: { a: { name: 'Berlin Hbf' }, b: { name: to + ' Hbf' } }, trips: [{ results: { x: { status: 'available', departure: { date: '2027-01-08T08:00:00+01:00', station_id: 'a' }, arrival: { date: '2027-01-08T10:00:00+01:00', station_id: 'b' }, duration: { hours: 2, minutes: 0 }, price: { total: price }, legs: [{ means_of_transport: 'train' }] } } }] });
  const fetch = async u => { u = String(u); const U = new URL(u);
    if (u.includes('autocomplete')) return { ok: true, status: 200, json: async () => [city[U.searchParams.get('q')]].filter(Boolean) };
    if (u.includes('/search/service')) { const ham = U.searchParams.get('to_city_id') === 'ham'; await sleep(ham ? 300 : 30); return { ok: true, status: 200, json: async () => ride(ham ? 'Hamburg' : 'Köln', ham ? 19.99 : 24.99) }; }
    if (u.includes('/plan')) return { ok: true, status: 200, json: async () => ({ itineraries: [] }) };
    return { ok: true, status: 200, json: async () => [] }; };
  const P = makePage(['airports.js', 'common.js', 'train.js'], { fetch, store: trainStore() });
  P.fire('DOMContentLoaded'); await sleep(10);                       // the saved Berlin → Hamburg search starts
  P.els['#to'].place = st('Köln Hbf', 50.943, 6.958); P.els['#from'].place = st('Berlin Hbf', 52.525, 13.369);
  P.els['#date'].value = '2027-01-08'; P.els['#time'].value = '08:00';
  P.els['#f'].onsubmit({ preventDefault(){} });                       // the user searches Köln
  await sleep(600);
  assert.match(P.els['#flixtrain'].innerHTML, /Köln/);
  assert.doesNotMatch(P.els['#flixtrain'].innerHTML, /Hamburg/);
});

test('a failed "Later trains" keeps the trains already shown', async () => {
  let n = 0;
  const it = h => ({ startTime: `2027-01-08T0${h}:00:00Z`, endTime: `2027-01-08T0${h + 2}:00:00Z`, duration: 7200, transfers: 0, legs: [{ mode: 'HIGHSPEED_RAIL', displayName: 'ICE ' + h, from: { name: 'Berlin Hbf' }, to: { name: 'Hamburg Hbf' }, startTime: `2027-01-08T0${h}:00:00Z`, endTime: `2027-01-08T0${h + 2}:00:00Z`, agencyName: 'DB Fernverkehr AG' }] });
  const fetch = async u => { u = String(u);
    if (u.includes('/plan')) { if (++n === 1) return { ok: true, status: 200, json: async () => ({ itineraries: [it(1), it(2), it(3)], nextPageCursor: 'c2' }) }; throw new Error('Request timed out'); }
    return { ok: true, status: 200, json: async () => [] }; };
  const P = makePage(['airports.js', 'common.js', 'train.js'], { fetch, store: trainStore() });
  P.fire('DOMContentLoaded'); await sleep(50);
  const shown = () => (P.els['#trips'].innerHTML.match(/class="deal ride"/g) || []).length;
  assert.equal(shown(), 3);
  P.els['#later'].onclick(); await sleep(50);
  assert.equal(shown(), 3);
  assert.equal(P.els['#later'].classList.contains('hidden'), false, 'Later trains can be tried again');
});

test('no in-page "#…" link that would leave the page inside the Streamlit frame', () => {
  for (const f of fs.readdirSync(path.join(REPO, 'js')).filter(f => f.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(REPO, 'js', f), 'utf8');
    assert.doesNotMatch(src, /href="#[a-z]/i, f);                  // href="#" + preventDefault (Try again) is fine
  }
});

test('Ideas: the When tooltips leave the length to the Nights chips', () => {
  const html = fs.readFileSync(path.join(REPO, 'ideas.html'), 'utf8');
  const tip = w => (html.match(new RegExp(`data-when="${w}" title="([^"]*)"`)) || [])[1] || '';
  assert.doesNotMatch(tip('30'), /2–7 nights/);
  assert.doesNotMatch(tip('dates'), /whatever the day or length/);
});
