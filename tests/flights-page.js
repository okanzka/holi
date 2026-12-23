/* A small fake DOM that runs js/flights.js under node, so the Flights page can be tested without a browser. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const REPO = path.join(__dirname, '..');

class CL { constructor(){ this.s = new Set(); } add(...c){ c.forEach(x => this.s.add(x)); } remove(...c){ c.forEach(x => this.s.delete(x)); }
  toggle(c, f){ if (f === undefined) f = !this.s.has(c); f ? this.s.add(c) : this.s.delete(c); return f; } contains(c){ return this.s.has(c); } }
class El {
  constructor(sel, created){ this.sel = sel; this.created = created; this._v = ''; this.checked = false; this.textContent = ''; this.innerHTML = '';
    this.dataset = {}; this.style = {}; this.classList = new CL(); this.parentNode = { style: {}, insertBefore(){}, }; this._q = {}; this._attrs = {}; this.offsetWidth = 0; }
  get value(){ return this._v; } set value(v){ this._v = String(v ?? ''); }
  querySelector(s){ return this._q[s] || (this._q[s] = new El(this.sel + ' ' + s, this.created)); }
  querySelectorAll(s){ if (this.created && s === 'input') return this._ins || (this._ins = [new El('i0'), new El('i1'), new El('i2')]); return []; }
  closest(){ return this._c || (this._c = new El('closest')); }
  focus(){} scrollIntoView(){} addEventListener(){} removeEventListener(){} setAttribute(k, v){ this._attrs[k] = v; } removeAttribute(){} hasAttribute(k){ return k in this._attrs; }
  appendChild(){} prepend(){} select(){} dispatchEvent(){} remove(){} getBoundingClientRect(){ return { left: 0, right: 0, top: 0, bottom: 0 }; }
}

function make({ fetch, store = new Map(), protocol = 'http:' } = {}){
  const els = {}, handlers = [], on = {};
  const btns = (vals) => vals.map(v => { const b = new El('btn'); b.dataset.v = String(v); return b; });
  const lists = { '#tripType button': btns(['rt', 'ow', 'mc', 'via', 'open', 'meet', 'legs', 'route']), '#flexPills button': btns([0, 1, 2, 3, 4]), '#calView button': btns(['week', 'month']) };
  const form = new El('#f');
  ['from', 'to', 'start', 'end', 'adults', 'children', 'cabin', 'currency', 'minNights', 'budget', 'nearby', 'direct'].forEach(k => form[k] = new El('f.' + k));
  els['#f'] = form;
  const document = {
    addEventListener(t, fn){ if (t === 'DOMContentLoaded') handlers.push(fn); else (on[t] = on[t] || []).push(fn); },
    visibilityState: 'visible',
    querySelector(s){ return els[s] || (els[s] = new El(s)); },
    querySelectorAll(s){ return lists[s] || []; },
    getElementById(id){ return this.querySelector('#' + id); },
    createElement(t){ return new El('<' + t + '>', true); },
    body: new El('body'), head: new El('head'), documentElement: { dataset: {}, clientWidth: 400 }, activeElement: null,
  };
  document.body.dataset.page = 'flights';
  const localStorage = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const location = { protocol, search: '', hash: '', href: '' };
  const toasts = [];
  const ctx = vm.createContext({ console, Intl, Date, Math, JSON, URLSearchParams, URL, setTimeout, clearTimeout, AbortController, Promise, Symbol, Object, Array, Set, Map,
    document, location, localStorage, fetch, window: { scrollTo(){}, open(){ return {}; }, addEventListener(){}, scrollY: 0 }, navigator: {}, scrollX: 0, scrollY: 0, innerHeight: 800,
    Event: class { constructor(t){ this.type = t; } }, self: {}, top: {}, confirm: () => true, prompt: () => null, alert(){} });
  const files = ['airports.js', 'common.js', 'visa.js', 'stays.js', 'budget.js', 'weather.js', 'flights.js'];
  const src = files.map(f => fs.readFileSync(path.join(REPO, 'js', f), 'utf8')).join('\n;\n');
  vm.runInContext(src + '\n;this.__x={H,AP,RYANAIR,NET,FARES,EXPLORE,STAYS,WX,VISA,BUDGET};', ctx);
  const X = ctx.__x;

  X.H.toast = m => toasts.push(m);
  return { ctx, X, els, form, lists, $: s => document.querySelector(s), start(){ handlers[handlers.length - 1](); }, toasts, store,
    fire: t => (on[t] || []).forEach(f => f({ type: t })), document };
}
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
module.exports = { make, El, tick, REPO };
