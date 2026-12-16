/* Visit counter: people are counted once, bots and raw IPs stay out, old days are deleted, the log is never served. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('node:child_process');
const { visit, record, summary, deviceOf, isBot } = require('../stats.js');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const TABLET = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'heybe-visits-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const cookieOf = setCookie => setCookie.split(';')[0];

test('devices and bots are told apart', () => {
  assert.deepStrictEqual([IPHONE, ANDROID, TABLET, PC].map(deviceOf), ['phone', 'phone', 'tablet', 'computer']);
  for (const ua of [IPHONE, ANDROID, TABLET, PC]) assert.strictEqual(isBot(ua), false, ua);
  for (const ua of [undefined, '', 'curl/8.5.0', 'WhatsApp/2.24.1 A', 'TelegramBot (like TwitterBot)', 'facebookexternalhit/1.1',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', PC.replace('Chrome/', 'HeadlessChrome/')]) assert.strictEqual(isBot(ua), true, ua);
});

test('the same person is counted once, whatever their IP address', t => {
  const dir = tmp(t), now = new Date(2026, 11, 16, 12);
  const first = record({ 'user-agent': IPHONE, 'cf-connecting-ip': '203.0.113.7', 'cf-ipcountry': 'DE' }, 'index.html', dir, now);
  record({ 'user-agent': IPHONE, 'cf-connecting-ip': '198.51.100.9', 'cf-ipcountry': 'DE', cookie: 'a=1; ' + cookieOf(first) }, 'flights.html', dir, now);
  record({ 'user-agent': PC }, 'index.html', dir, now);
  record({ 'user-agent': 'WhatsApp/2.24.1 A' }, 'index.html', dir, now);
  const s = summary(7, dir, now);
  assert.strictEqual(s.people, 2); assert.strictEqual(s.views, 3);
  assert.deepStrictEqual(s.via, [{ name: 'link', people: 1, views: 2 }, { name: 'home', people: 1, views: 1 }]);
  assert.deepStrictEqual(s.country, [{ name: 'DE', people: 1, views: 2 }]);
  const raw = fs.readFileSync(path.join(dir, '2026-12-16.jsonl'), 'utf8');
  assert.ok(!/203\.0\.113\.7|198\.51\.100\.9/.test(raw), 'no IP address on disk');
});

test('forged headers cannot get into the log', () => {
  const v = visit({ 'user-agent': PC, cookie: 'hv=<script>', 'cf-ipcountry': 'x"\n' }, 'index.html', new Date());
  assert.match(v.entry.v, /^[a-f0-9]{16}$/);
  assert.ok(!('c' in v.entry));
  assert.strictEqual(visit({ 'user-agent': PC, 'sec-purpose': 'prefetch' }, 'index.html', new Date()), null);
});

test('only the asked days are counted, broken lines are skipped and old days are deleted', t => {
  const dir = tmp(t), now = new Date(2026, 11, 16, 12);
  const line = v => JSON.stringify({ v, p: 'index.html', d: 'phone', via: 'link' }) + '\n';
  fs.writeFileSync(path.join(dir, '2026-12-10.jsonl'), line('a') + '{"v":"hal');       // first day of the week
  fs.writeFileSync(path.join(dir, '2026-12-09.jsonl'), line('b'));                    // one day too early
  fs.writeFileSync(path.join(dir, '2026-09-01.jsonl'), line('c'));                    // past 90 days
  assert.strictEqual(summary(7, dir, now).people, 1);
  assert.strictEqual(summary(8, dir, now).people, 2);
  record({ 'user-agent': PC }, 'index.html', dir, now);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['2026-12-09.jsonl', '2026-12-10.jsonl', '2026-12-16.jsonl']);
});

test('no log yet gives zero, and a log that cannot be written does not throw', t => {
  const dir = tmp(t), file = path.join(dir, 'a-file');
  assert.strictEqual(summary(7, path.join(dir, 'missing')).people, 0);
  fs.writeFileSync(file, '');
  t.mock.method(console, 'error', () => {});
  assert.strictEqual(record({ 'user-agent': PC }, 'index.html', file), null);
});

test('the real server counts pages only, sets the cookie and never serves the log', async t => {
  const dir = tmp(t), port = 18000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: port, HOST: '127.0.0.1', NO_OPEN: '1', VISITS_DIR: dir } });
  t.after(() => child.kill());
  await new Promise((ok, no) => { child.stdout.once('data', ok); child.once('exit', () => no(new Error('server stopped'))); });
  const get = (p, cookie) => fetch(`http://127.0.0.1:${port}${p}`, { headers: { 'user-agent': PC, ...(cookie && { cookie }) } });
  const r = await get('/');
  assert.strictEqual(r.status, 200);
  const cookie = cookieOf(r.headers.get('set-cookie'));
  assert.strictEqual((await get('/flights.html', cookie)).status, 200);
  assert.strictEqual((await get('/css/style.css')).headers.get('set-cookie'), null);
  assert.strictEqual((await get('/nope.html')).status, 404);
  const s = summary(7, dir);
  assert.strictEqual(s.people, 1); assert.strictEqual(s.views, 2);
  assert.deepStrictEqual(s.page.map(p => p.name).sort(), ['flights.html', 'index.html']);
  const { resolveFile } = require('../server.js');
  for (const p of ['/stats.js', '/visits/' + s.to + '.jsonl']) assert.strictEqual(resolveFile(p), null, p);
});
