/* Share button: the message for a flight, a multi-city trip and a whole plan (Turkish), and the button's markup. */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const { SHARE } = load('airports.js', 'common.js');
const YEAR = 2026;

test('dates in Turkish: one month, two months, two years, one way', () => {
  assert.equal(SHARE.dates('2026-06-12', '2026-06-19', YEAR), '12–19 Haziran');
  assert.equal(SHARE.dates('2026-06-28', '2026-07-03', YEAR), '28 Haziran – 3 Temmuz');
  assert.equal(SHARE.dates('2027-06-12', '2027-06-19', YEAR), '12–19 Haziran 2027');
  assert.equal(SHARE.dates('2026-12-29', '2027-01-03', YEAR), '29 Aralık 2026 – 3 Ocak 2027');
  assert.equal(SHARE.dates('2026-06-12', null, YEAR), '12 Haziran');
});

test('flight: cities, flag, nights, price per person and the booking link', () => {
  const t = SHARE.flight({ from: 'NUE', to: 'PMI', dep: '2026-06-12', ret: '2026-06-19', pp: 84.4, cur: 'EUR', url: 'https://www.ryanair.com/x?a=1&b=2' }, YEAR);
  assert.equal(t, '✈️ Nürnberg → Palma de Mallorca 🇪🇸\n12–19 Haziran · 7 gece · kişi başı 84 €\nRezervasyon: https://www.ryanair.com/x?a=1&b=2');
});

test('flight: one way, and without a price', () => {
  assert.match(SHARE.flight({ from: 'NUE', to: 'AYT', dep: '2026-06-12', ret: null, pp: 1250, cur: 'TRY', url: 'https://x.test/' }, YEAR), /12 Haziran · tek yön · kişi başı 1\.250 ₺/);
  const t = SHARE.flight({ from: 'NUE', to: 'AYT', dep: '2026-06-12', ret: null, pp: null, cur: 'EUR', url: 'javascript:alert(1)' }, YEAR);
  assert.doesNotMatch(t, /kişi başı|Rezervasyon|javascript/);
});

test('multi-city: the whole route, then one line and link per flight', () => {
  const t = SHARE.trip({ pp: 120, cur: 'EUR', nights: 9, legs: [
    { from: 'NUE', to: 'PMI', dep: '2026-06-12T10:00', url: 'https://a.test/1' },
    { from: 'PMI', to: 'MLA', dep: '2026-06-17T10:00', url: 'https://a.test/2' },
    { from: 'MLA', to: 'NUE', dep: '2026-06-21T10:00', url: 'https://a.test/3' }] }, YEAR);
  assert.equal(t.split('\n')[0], '✈️ Nürnberg → Palma de Mallorca 🇪🇸 → Malta 🇲🇹 → Nürnberg');
  assert.equal(t.split('\n')[1], '12–21 Haziran · 9 gece · kişi başı 120 €');
  assert.match(SHARE.trip({ pp: 1, cur: 'EUR', nights: 1, legs: [{ from: 'NUE', to: 'PMI', dep: '2027-06-12', url: '' }, { from: 'PMI', to: 'NUE', dep: '2027-06-13', url: '' }] }, YEAR), /12–13 Haziran 2027[\s\S]*• 12 Haziran · Nürnberg/);   // the year once
  assert.match(t, /• 17 Haziran · Palma de Mallorca → Malta: https:\/\/a\.test\/2/);
});

const PLAN = { cur: 'EUR', adults: 2, children: 0, cities: [{ code: 'PMI', city: 'Palma', cc: 'ES', ci: '2026-06-12', co: '2026-06-17', nights: 5 }, { code: 'MLA', city: 'Malta', cc: 'MT', ci: '2026-06-17', co: '2026-06-21', nights: 4 }],
  flights: [{ from: 'NUE', to: 'PMI', dep: '2026-06-12', url: 'https://a.test/1' }], picks: [{ name: 'Hotel Sol', total: 300, link: 'https://h.test/sol' }] };

test('plan: flights, chosen stays, the total; a city without a stay is named as missing', () => {
  const t = SHARE.plan(PLAN, 640, YEAR);
  assert.match(t, /^🧳 Palma de Mallorca 🇪🇸 → Malta 🇲🇹\n12–21 Haziran · 9 gece · 2 kişi/);
  assert.match(t, /✈️ Nürnberg → Palma de Mallorca · 12 Haziran: https:\/\/a\.test\/1/);
  assert.match(t, /🏨 Hotel Sol \(Palma de Mallorca, 5 gece\): https:\/\/h\.test\/sol/);
  assert.match(t, /🏨 Malta, 4 gece: henüz seçilmedi/);
  assert.match(t, /💶 Şu ana kadar: 640 € · kişi başı 320 €/);
  assert.match(SHARE.plan({ ...PLAN, picks: [PLAN.picks[0], { name: 'No booking needed', total: 0 }] }, 640, YEAR), /🏨 Malta, 4 gece: rezervasyon gerekmiyor[\s\S]*💶 Toplam: 640 €/);
});

test('button: the message is escaped in the page and complete in the WhatsApp link', () => {
  const t = 'a "b" <c>\nhttps://x.test/?a=1&b=2';
  assert.match(SHARE.btn(t), /data-share="a &quot;b&quot; &lt;c&gt;\nhttps:\/\/x\.test\/\?a=1&amp;b=2"/);
  assert.match(SHARE.wa(t), /^https:\/\/api\.whatsapp\.com\/send\?text=/);   // wa.me turns emoji into \uFFFD
  assert.equal(new URL(SHARE.wa(t)).searchParams.get('text'), t);
});
