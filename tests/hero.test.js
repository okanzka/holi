/* Header photos: a different one on every opening, the same one while moving between pages. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const ALL = fs.readdirSync(path.join(root, 'background-image')).filter(f => /^hero-\d+\.webp$/.test(f)).map(f => +f.match(/\d+/)[0]).sort((a, b) => a - b);
const code = fs.readFileSync(path.join(root, 'js/hero.js'), 'utf8');

const storage = () => { const m = {}; return { getItem: k => k in m ? m[k] : null, setItem: (k, v) => { m[k] = String(v); } }; };
function open({ local, session, type = 'navigate', parent } = {}){
  const w = { document: { documentElement: { dataset: {} } }, performance: { getEntriesByType: () => [{ type }] } };
  const blocked = { get(){ throw new Error('blocked'); } };
  Object.defineProperty(w, 'localStorage', local ? { value: local } : blocked);
  Object.defineProperty(w, 'sessionStorage', session ? { value: session } : blocked);
  w.window = w; w.parent = parent || w;
  vm.runInNewContext(code, w);
  return w.document.documentElement.dataset.photo;
}

test('every opening shows another photo, and all of them come up', () => {
  const local = storage(), seen = new Set(); let last = 0;
  for (let i = 0; i < 2000; i++) { const n = open({ local, session: storage() }); assert.notStrictEqual(n, last); seen.add(last = n); }
  assert.deepStrictEqual([...seen].sort((a, b) => a - b), ALL);
});
test('moving between pages keeps the photo, a reload changes it', () => {
  const local = storage(), session = storage(), n = open({ local, session });
  for (let i = 0; i < 20; i++) assert.strictEqual(open({ local, session }), n);
  assert.notStrictEqual(open({ local, session, type: 'reload' }), n);
});
test('Streamlit: kept while its shell is open, new after that', () => {
  const local = storage(), session = storage(), parent = { __go(){} }, n = open({ local, session, parent });
  for (let i = 0; i < 20; i++) assert.strictEqual(open({ local, session, parent }), n);
  assert.notStrictEqual(open({ local, session, parent: { __go(){} } }), n);
});
test('blocked storage or a broken stored value still gives a photo', () => {
  assert.ok(ALL.includes(open()));
  const session = storage(); session.setItem('heybe.photo', '99');
  assert.ok(ALL.includes(open({ local: storage(), session })));
});
test('every photo is used, and every page picks one before its stylesheet', () => {
  const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
  const used = [...css.matchAll(/url\("\.\.\/background-image\/([^"]+)"\)/g)].map(m => m[1]);
  assert.deepStrictEqual([...used].sort(), ALL.map(n => `hero-${n}.webp`).sort());
  for (const f of used) assert.ok(fs.statSync(path.join(root, 'background-image', f)).size < 400 * 1024, f);
  for (const f of fs.readdirSync(root).filter(f => /^[a-z][\w-]*\.html$/.test(f))) {
    const html = fs.readFileSync(path.join(root, f), 'utf8');
    if (!/class="hero[^"]*photo/.test(html)) continue;
    const i = html.indexOf('<script src="js/hero.js"></script>');
    assert.ok(i > 0 && i < html.indexOf('css/style.css'), f);
  }
});
