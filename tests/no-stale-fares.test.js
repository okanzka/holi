/* Travelpayouts only knew fares other people saw days ago (NUE→VLC 22 Dec: €66 seen 6 days earlier, sold out).
   Heybe shows live prices only: that source was removed, and nothing on the server may hand out cached fares again. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { health } = require('../server.js');

test('the server has no cached fare source left', () => {
  const h = JSON.parse(health().body);
  assert.ok(!('token' in h), 'pages must not think cached fares of other airlines exist');
  assert.strictEqual(h.freeHotels, true, 'the other flags are still reported');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!src.includes('api.travelpayouts.com'), 'the Travelpayouts proxy is gone');
});

test('the pages no longer ask for cached fares', () => {
  for (const f of ['common.js', 'flights.js', 'ideas.js', 'assistant-tools.js']) {
    const src = fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
    assert.ok(!/\bTP\.|\/tp\/aviasales/.test(src), f);
  }
});
