/* Every airline, live, for "Anywhere": Google Flights Explore through SerpApi, one search per departure airport. */
const test = require('node:test');
const assert = require('node:assert');
const { flightExplore } = require('../server.js');
const { load } = require('./load');

const dest = (code, price, o = {}) => ({ name: 'City ' + code, country: 'Somewhere', destination_airport: { code }, start_date: '2027-01-16', end_date: '2027-01-20',
  flight_price: price, flight_duration: 120, number_of_stops: 0, airline: 'Pegasus', airline_code: 'PC', link: 'https://www.google.com/travel/explore?x=' + code, ...o });
const SAMPLE = { destinations: [
  dest('SAW', 112, { airline: 'AJet', airline_code: 'VF' }),
  dest('CDG', 143, { airline: 'Lufthansa and Lufthansa City Airlines', airline_code: 'multi', number_of_stops: 1 }),
  dest('STN', 58, { airline: 'Ryanair', airline_code: 'FR' }),
  dest('BRS', 372), dest('BRS', 300),                       // the same airport twice: the cheaper one stays
  dest('XX1', 50), dest('ATH', 0), { name: 'Broken' },     // no airport, no price, nothing at all
] };
const ACCOUNT = { this_month_usage: 30, searches_per_month: 250, total_searches_left: 220 };

function mockFetch(){
  const f = async url => { const u = String(url); f.urls.push(u);
    return { ok: true, status: 200, json: async () => u.includes('account.json') ? ACCOUNT : SAMPLE }; };
  f.urls = []; return f;
}
const searches = f => f.urls.filter(u => u.includes('search.json')).map(u => new URL(u).searchParams);
const q = o => new URLSearchParams({ from: 'NUE', dep: '2027-01-16', ret: '2027-01-20', currency: 'EUR', ...o });

test('one search gives the cheapest flight to every airport, all airlines, without the key', async () => {
  process.env.SERPAPI_KEY = 'secret-key';
  global.fetch = mockFetch();
  const r = await flightExplore(q());
  assert.equal(r.status, 200);
  assert.ok(!r.body.includes('secret-key'));
  const j = JSON.parse(r.body);
  assert.deepStrictEqual(j.deals.map(d => d.dest), ['STN', 'SAW', 'CDG', 'BRS']);
  assert.equal(j.deals[3].price, 300);
  assert.equal(j.deals[1].code, 'VF');
  assert.equal(j.deals[2].code, null);                      // "multi" is not an airline code
  assert.equal(j.deals[2].stops, 1);
  assert.equal(j.deals[0].ret, '2027-01-20');
  const [p] = searches(global.fetch);
  assert.equal(p.get('engine'), 'google_travel_explore');
  assert.equal(p.get('departure_id'), 'NUE');
  assert.equal(p.get('type'), '1');
  assert.equal(p.get('outbound_date'), '2027-01-16');
  assert.equal(p.get('return_date'), '2027-01-20');
  assert.equal(p.get('adults'), '1');                       // per person, like Ryanair
});

test('the same search within the hour does not use the quota again; one way, weekends, direct and cabin are passed on', async () => {
  process.env.SERPAPI_KEY = 'secret-key';
  global.fetch = mockFetch();
  await flightExplore(q({ dep: '2027-02-01', ret: '', direct: '1', cabin: 'business' }));
  await flightExplore(q({ dep: '2027-02-01', ret: '', direct: '1', cabin: 'business' }));
  await flightExplore(new URLSearchParams({ from: 'MUC', month: '1', dur: '1' }));
  const [ow, wk, more] = searches(global.fetch);
  assert.equal(more, undefined, 'the repeat came from the cache');
  assert.equal(ow.get('type'), '2'); assert.equal(ow.get('return_date'), null);
  assert.equal(ow.get('stops'), '1'); assert.equal(ow.get('travel_class'), '3');
  assert.equal(wk.get('month'), '1'); assert.equal(wk.get('travel_duration'), '1'); assert.equal(wk.get('outbound_date'), null);
});

test('bad input is refused before calling SerpApi', async () => {
  process.env.SERPAPI_KEY = 'secret-key';
  global.fetch = mockFetch();
  for (const o of [{ from: 'NUE,MUC' }, { dep: 'soon' }, { ret: '2027-01-01' }]) assert.equal((await flightExplore(q(o))).status, 400);
  assert.equal((await flightExplore(new URLSearchParams({ from: 'NUE', month: '13', dur: '1' }))).status, 400);
  assert.equal((await flightExplore(new URLSearchParams({ from: 'NUE', month: '1', dur: '9' }))).status, 400);
  assert.equal(global.fetch.urls.length, 0);
});

/* ---------- in the page ---------- */
const ROWS = [
  { dest: 'SAW', city: 'Istanbul', country: 'Türkiye', dep: '2027-01-16', ret: '2027-01-20', price: 112, airline: 'AJet', code: 'VF', stops: 0, link: 'https://g/saw' },
  { dest: 'CDG', city: 'Paris', country: 'France', dep: '2027-01-16', ret: '2027-01-20', price: 143, airline: 'Lufthansa and Lufthansa City Airlines', code: null, stops: 1, link: 'https://g/cdg' },
  { dest: 'STN', city: 'London', country: 'UK', dep: '2027-01-16', ret: '2027-01-20', price: 58, airline: 'Ryanair', code: 'FR', stops: 0, link: 'https://g/stn' },
  { dest: 'NAP', city: 'Naples', country: 'Italy', dep: '2027-01-16', ret: '2027-01-20', price: 125, airline: 'Air Nowhere, KLM', code: null, stops: 1, link: null },
];
function pageFetch(health = { explore: true }){
  const f = async url => { const u = String(url); f.urls.push(u);
    const body = u.includes('/tp/health') ? health : u.includes('/flights/explore') ? { ok: true, currency: 'EUR', at: 1, deals: ROWS } : {};
    return { ok: true, status: 200, json: async () => body }; };
  f.urls = []; return f;
}

test('Google rows become deals like Ryanair ones: per person, airline code for the logo, Google link to book', async () => {
  const fetch = pageFetch();
  const { EXPLORE, H } = load('airports.js', 'common.js', { fetch });
  const list = await EXPLORE.deals({ from: 'NUE', dep: '2027-01-16', ret: '2027-01-20', currency: 'EUR' });
  const by = c => list.find(d => d.dest === c);
  assert.equal(by('SAW').airline, 'VF');
  assert.equal(by('CDG').airline, 'LH');                    // first airline of "Lufthansa and …"
  assert.equal(by('NAP').airline, 'Air Nowhere');           // unknown: its name
  assert.equal(by('SAW').src, 'google'); assert.equal(by('SAW').origin, 'NUE');
  assert.equal(by('SAW').outDep, '2027-01-16'); assert.equal(by('SAW').inDep, '2027-01-20'); assert.equal(by('SAW').pp, 112);
  assert.equal(H.isRyanair(by('SAW')), false);
  assert.equal(H.isRyanair(by('STN')), true);               // Ryanair found by Google is still Ryanair ("Hide Ryanair")
  assert.equal(H.isRyanair({ dest: 'BCN', outFlight: 'FR 1' }), true);   // live Ryanair fares carry no src
  const u = new URL(fetch.urls.find(x => x.includes('/flights/explore')));
  assert.equal(u.searchParams.get('ret'), '2027-01-20');
});

test('an airline without a code shows its name, not a broken logo', () => {
  const { H } = load('airports.js', 'common.js');
  const html = H.alLogo('Air Nowhere');
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('<b>Air Nowhere</b>'));
  assert.ok(H.alLogo('PC').includes('pics.avs.io/64/64/PC.png'));
});

test('ask the home airport, and with nearby the closest big airport (Nürnberg → Munich)', () => {
  const { EXPLORE } = load('airports.js', 'common.js');
  assert.deepStrictEqual(Array.from(EXPLORE.origins('NUE', false)), ['NUE']);
  assert.deepStrictEqual(Array.from(EXPLORE.origins('NUE', true)), ['NUE', 'MUC']);
});

test('without the local server Google is not asked', async () => {
  const fetch = pageFetch({ explore: false });
  const { EXPLORE } = load('airports.js', 'common.js', { fetch });
  assert.equal(await EXPLORE.available(), false);
});

test('Travel ideas: Google weekend trips join, only inside the 30-day window', async () => {
  const fetch = pageFetch();
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js', { fetch });
  const w = { outFrom: '2026-12-28', outTo: '2027-01-17', inFrom: '2026-12-31', inTo: '2027-01-19' };
  const g = await IDEAS.google('NUE', w, 'EUR');
  assert.deepStrictEqual(g.map(d => d.dest), []);           // back on the 20th: after the window
  const g2 = await IDEAS.google('NUE', { ...w, inTo: '2027-01-21' }, 'EUR');
  assert.deepStrictEqual(g2.map(d => d.dest).sort(), ['CDG', 'NAP', 'SAW', 'STN']);
  const u = new URL(fetch.urls.find(x => x.includes('/flights/explore')));
  assert.equal(u.searchParams.get('month'), '1'); assert.equal(u.searchParams.get('dur'), '1');
  assert.equal(IDEAS.pick(g2, 'NUE')[0].dest, 'STN');
});

test('Travel ideas with 4+ nights ask Google for one-week trips, not weekends', async () => {
  const fetch = pageFetch();
  const { IDEAS } = load('airports.js', 'common.js', 'ideas.js', { fetch });
  await IDEAS.google('NUE', { outFrom: '2026-12-28', outTo: '2027-01-13', inFrom: '2027-01-01', inTo: '2027-01-17', minN: 4, maxN: 20 }, 'EUR');
  assert.equal(new URL(fetch.urls.find(x => x.includes('/flights/explore'))).searchParams.get('dur'), '2');
});
