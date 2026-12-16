/* Visit counter: people are counted once, bots and raw IPs stay out, old days are deleted, the log is never served. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('node:child_process');
const { cookieFor, visit, record, summary, deviceOf, isBot } = require('../stats.js');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const TABLET = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'heybe-visits-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const cookieOf = setCookie => setCookie.split(';')[0];
// what the browser sends when an opened page loads js/common.js
const opened = (ua, page, id, more) => ({ 'user-agent': ua, referer: 'https://heybe.example/' + page, cookie: 'hv=' + id, ...more });
const A = 'a'.repeat(16), B = 'b'.repeat(16);

test('devices and bots are told apart', () => {
  assert.deepStrictEqual([IPHONE, ANDROID, TABLET, PC].map(deviceOf), ['phone', 'phone', 'tablet', 'computer']);
  for (const ua of [IPHONE, ANDROID, TABLET, PC]) assert.strictEqual(isBot(ua), false, ua);
  for (const ua of [undefined, '', 'curl/8.5.0', 'WhatsApp/2.24.1 A', 'TelegramBot (like TwitterBot)', 'facebookexternalhit/1.1',
    'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', PC.replace('Chrome/', 'HeadlessChrome/')]) assert.strictEqual(isBot(ua), true, ua);
});

test('the same person is counted once, whatever their IP address', t => {
  const dir = tmp(t), now = new Date(2026, 11, 16, 12);
  record(opened(IPHONE, '', A, { 'x-forwarded-for': '203.0.113.7' }), dir, now);
  record(opened(IPHONE, 'bus.html?from=NUE', A, { 'x-forwarded-for': '198.51.100.9' }), dir, now);
  record(opened(PC, 'index.html', B), dir, now);
  record(opened('WhatsApp/2.24.1 A', 'index.html', 'c'.repeat(16)), dir, now);
  const s = summary(7, dir, now);
  assert.strictEqual(s.people, 2); assert.strictEqual(s.views, 3);
  assert.deepStrictEqual(s.via, [{ name: 'link', people: 1, views: 2 }, { name: 'home', people: 1, views: 1 }]);
  assert.deepStrictEqual(s.page, [{ name: 'index.html', people: 2, views: 2 }, { name: 'bus.html', people: 1, views: 1 }]);
  const raw = fs.readFileSync(path.join(dir, '2026-12-16.jsonl'), 'utf8');
  assert.ok(!/203\.0\.113\.7|198\.51\.100\.9/.test(raw), 'no IP address on disk');
});

test('the public link is told apart from home and from own Tailscale devices', () => {
  const via = more => visit(opened(PC, '', A, more), new Date()).via;
  assert.strictEqual(via({}), 'home');
  assert.strictEqual(via({ 'x-forwarded-for': '203.0.113.7', 'tailscale-funnel-request': '?1' }), 'link');
  assert.strictEqual(via({ 'x-forwarded-for': '100.64.0.2', 'tailscale-user-login': 'me@example.com' }), 'home');
});

test('a scanner that only downloads the page, a prefetch and forged headers are not counted', () => {
  const now = new Date();
  assert.strictEqual(visit({ 'user-agent': PC }, now), null, 'no cookie came back');
  assert.strictEqual(visit({ 'user-agent': PC, cookie: 'hv=' + A }, now), null, 'not loaded by a page');
  assert.strictEqual(visit(opened(PC, 'no-such-page.html', A), now), null);
  assert.strictEqual(visit(opened(PC, '', '<script>'), now), null);
  assert.strictEqual(visit(opened(PC, '', A, { 'sec-purpose': 'prefetch' }), now), null);
  assert.match(cookieFor({ 'user-agent': PC, cookie: 'hv=<script>' }), /^hv=[a-f0-9]{16}; /);
  assert.strictEqual(cookieOf(cookieFor({ 'user-agent': PC, cookie: 'x=1; hv=' + A })), 'hv=' + A, 'a known visitor keeps the code');
});

test('only the asked days are counted, broken lines are skipped and old days are deleted', t => {
  const dir = tmp(t), now = new Date(2026, 11, 16, 12);
  const line = v => JSON.stringify({ v, p: 'index.html', d: 'phone', via: 'link' }) + '\n';
  fs.writeFileSync(path.join(dir, '2026-12-10.jsonl'), line('a') + '{"v":"hal');       // first day of the week
  fs.writeFileSync(path.join(dir, '2026-12-09.jsonl'), line('b'));                    // one day too early
  fs.writeFileSync(path.join(dir, '2026-09-01.jsonl'), line('c'));                    // past 90 days
  assert.strictEqual(summary(7, dir, now).people, 1);
  assert.strictEqual(summary(8, dir, now).people, 2);
  record(opened(PC, '', A), dir, now);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['2026-12-09.jsonl', '2026-12-10.jsonl', '2026-12-16.jsonl']);
});

test('no log yet gives zero, and a log that cannot be written does not throw', t => {
  const dir = tmp(t), file = path.join(dir, 'a-file');
  assert.strictEqual(summary(7, path.join(dir, 'missing')).people, 0);
  fs.writeFileSync(file, '');
  t.mock.method(console, 'error', () => {});
  assert.doesNotThrow(() => record(opened(PC, '', A), file));
  assert.strictEqual(console.error.mock.callCount(), 1);
});

test('the real server counts pages only, sets the cookie and never serves the log', async t => {
  const dir = tmp(t), port = 18000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT: port, HOST: '127.0.0.1', NO_OPEN: '1', VISITS_DIR: dir } });
  t.after(() => child.kill());
  await new Promise((ok, no) => { child.stdout.once('data', ok); child.once('exit', () => no(new Error('server stopped'))); });
  const base = `http://127.0.0.1:${port}`;
  const get = (p, cookie, referer) => fetch(base + p, { headers: { 'user-agent': PC, ...(cookie && { cookie }), ...(referer && { referer: base + referer }) } });
  const open = async (p, cookie) => {                                      // like a browser: the page, then its script
    const r = await get(p, cookie), c = cookieOf(r.headers.get('set-cookie'));
    assert.strictEqual(r.status, 200);
    assert.strictEqual((await get('/js/common.js', c, p)).status, 200);
    return c;
  };
  const cookie = await open('/');
  await open('/bus.html', cookie);
  await get('/');                                                          // a scanner: the page only
  assert.strictEqual((await get('/css/style.css')).headers.get('set-cookie'), null);
  assert.strictEqual((await get('/nope.html')).status, 404);
  const s = summary(7, dir);
  assert.strictEqual(s.people, 1); assert.strictEqual(s.views, 2);
  assert.deepStrictEqual(s.page.map(p => p.name).sort(), ['bus.html', 'index.html']);
  const { resolveFile } = require('../server.js');
  for (const p of ['/stats.js', '/visits/' + s.to + '.jsonl']) assert.strictEqual(resolveFile(p), null, p);
});

test('every page of the site loads the script that is counted', () => {
  const root = path.join(__dirname, '..');
  for (const f of fs.readdirSync(root).filter(f => /^[a-z][\w-]*\.html$/.test(f))) {
    const html = fs.readFileSync(path.join(root, f), 'utf8');
    if (!/http-equiv="refresh"/.test(html)) assert.ok(html.includes('src="js/common.js"'), f);   // flights.html only redirects
  }
});
