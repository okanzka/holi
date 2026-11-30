/* Nav badge: how much of the current tab's API quota is used (SerpApi on Flights/Hotels, free APIs elsewhere). */
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');

const res = (status, data) => async () => ({ ok: status < 400, status, json: async () => data });

test('each tab names the API it is metered by', () => {
  const { QUOTA } = load('airports.js', 'common.js');
  assert.strictEqual(QUOTA.PAGES.flights, 'serp');
  assert.strictEqual(QUOTA.PAGES.hotels, 'serp');
  for (const p of ['bus', 'train', 'things']) assert.strictEqual(QUOTA.PAGES[p], 'free');
  assert.ok(!('help' in QUOTA.PAGES));                // nothing to show on How to use
});

test('labels: used from limit per month, or Unlimited', () => {
  const { QUOTA } = load('airports.js', 'common.js');
  assert.strictEqual(QUOTA.text({ used: 123, limit: 250 }), 'Used: 123 from 250/Month');
  assert.strictEqual(QUOTA.short({ used: 123, limit: 250 }), '123/250');
  assert.strictEqual(QUOTA.text(null), 'Unlimited');
  assert.strictEqual(QUOTA.short(null), 'Unlimited');
});

test('SerpApi usage: counts, no key = Unlimited, error = unknown', async () => {
  let { QUOTA } = load('airports.js', 'common.js', { fetch: res(200, { ok: true, used: 7, limit: 250, left: 243 }) });
  assert.deepStrictEqual({ ...await QUOTA.usage('serp') }, { used: 7, limit: 250 });
  ({ QUOTA } = load('airports.js', 'common.js', { fetch: res(200, { ok: true, limit: 250, left: 200 }) }));
  assert.deepStrictEqual({ ...await QUOTA.usage('serp') }, { used: 50, limit: 250 });   // used worked out from what is left
  ({ QUOTA } = load('airports.js', 'common.js', { fetch: res(503, { error: 'No SerpApi key.' }) }));
  assert.strictEqual(await QUOTA.usage('serp'), null);                                   // live search off: only free APIs run
  ({ QUOTA } = load('airports.js', 'common.js', { fetch: async () => { throw new Error('refused'); } }));
  assert.strictEqual(await QUOTA.usage('serp'), null);                                   // no local server: same
  ({ QUOTA } = load('airports.js', 'common.js', { fetch: res(502, { error: 'SerpApi unreachable' }) }));
  assert.strictEqual(await QUOTA.usage('serp'), undefined);                              // cannot tell: hide the badge
  assert.strictEqual(await QUOTA.usage('free'), null);
});
