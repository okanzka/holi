/* Loads the browser scripts into a sandbox so their pure helpers can be unit-tested with node --test. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function load(...files) {
  const noop = () => {};
  const extra = typeof files[files.length - 1] === 'object' ? files.pop() : {};   // optional globals, e.g. a fake fetch
  const ctx = vm.createContext({
    console, Intl, Date, Math, JSON, URLSearchParams, setTimeout, clearTimeout, AbortController, Promise,
    document: { addEventListener: noop, querySelector: () => null, querySelectorAll: () => [] },
    location: { protocol: 'file:', search: '', hash: '' },
    ...extra,                                                                     // may replace document/location too
  });
  const src = files.map(f => fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8')).join('\n;\n');
  // top-level const/let stay in the script scope, so hand them back explicitly
  const names = '({H, AP, SHARE: typeof SHARE !== "undefined" ? SHARE : null, CAL: typeof CAL !== "undefined" ? CAL : null, STAYS: typeof STAYS !== "undefined" ? STAYS : null, AIRLINES,' +
    ' RYANAIR: typeof RYANAIR !== "undefined" ? RYANAIR : null, MULTI: typeof MULTI !== "undefined" ? MULTI : null, MLEGS: typeof MLEGS !== "undefined" ? MLEGS : null,' +
    ' IDEAS: typeof IDEAS !== "undefined" ? IDEAS : null, NET: typeof NET !== "undefined" ? NET : null, EXPLORE: typeof EXPLORE !== "undefined" ? EXPLORE : null, KIWI: typeof KIWI !== "undefined" ? KIWI : null, THINGS: typeof THINGS !== "undefined" ? THINGS : null, FLIGHT_SITES: typeof FLIGHT_SITES !== "undefined" ? FLIGHT_SITES : null,' +
    ' FARES: typeof FARES !== "undefined" ? FARES : null, openAll: typeof openAll !== "undefined" ? openAll : null, HEYBE_TOOLS: typeof HEYBE_TOOLS !== "undefined" ? HEYBE_TOOLS : null, WX: typeof WX !== "undefined" ? WX : null, MEET: typeof MEET !== "undefined" ? MEET : null, LEGS: typeof LEGS !== "undefined" ? LEGS : null, TABS: typeof TABS !== "undefined" ? TABS : null, FLIX: typeof FLIX !== "undefined" ? FLIX : null, TRANSIT: typeof TRANSIT !== "undefined" ? TRANSIT : null, COSTS: typeof COSTS !== "undefined" ? COSTS : null, QUOTA: typeof QUOTA !== "undefined" ? QUOTA : null, HOL: typeof HOL !== "undefined" ? HOL : null, PLANS: typeof PLANS !== "undefined" ? PLANS : null, HOLS: typeof HOLS !== "undefined" ? HOLS : null, BRIDGE: typeof BRIDGE !== "undefined" ? BRIDGE : null, drawStayMap: typeof drawStayMap !== "undefined" ? drawStayMap : null})';
  vm.runInContext(src + '\n;' + names, ctx);
  return vm.runInContext(names, ctx);
}
module.exports = { load };
