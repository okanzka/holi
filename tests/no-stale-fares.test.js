/* Travelpayouts only knows fares other people saw days ago (NUE→VLC 22 Dec: €66 seen 6 days earlier, sold out).
   Heybe shows live prices only, so the server must never pass those fares on, even with a token in place. */
const test = require('node:test');
const assert = require('node:assert');
process.env.TRAVELPAYOUTS_TOKEN = 'some-token';
const { tpGet } = require('../server.js');

test('the server does not hand out cached Travelpayouts fares', async () => {
  let asked = 0;
  global.fetch = async () => { asked++; return { ok: true, status: 200, text: async () => '{"success":true,"data":[{"price":66}]}' }; };
  const h = JSON.parse((await tpGet('/health', '')).body);
  assert.strictEqual(h.token, false, 'pages must not think other-airline cached fares are available');
  assert.strictEqual(h.freeHotels, true, 'hotel flags still reported');
  const r = await tpGet('/aviasales/v3/prices_for_dates', '?origin=NUE&destination=VLC&departure_at=2026-12-22');
  assert.notStrictEqual(r.status, 200);
  assert.ok(!r.body.includes('"price"'));
  assert.strictEqual(asked, 0, 'Travelpayouts is never asked');
});
