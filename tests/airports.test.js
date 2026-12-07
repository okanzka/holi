const test = require('node:test');
const assert = require('node:assert');
const { load } = require('./load');
const { H, AP, AIRLINES } = load('airports.js', 'common.js');

const first = q => AP.search(q, 5)[0]?.code;
const codes = q => AP.search(q, 8).map(a => a.code);

test('city names are the city people travel to, not the airport village', () => {
  const want = { BNX: 'Banja Luka', MXP: 'Milan', BGY: 'Bergamo', TIA: 'Tirana', SAW: 'Istanbul', CDG: 'Paris',
    ORY: 'Paris', LYS: 'Lyon', NCE: 'Nice', VCE: 'Venice', ATH: 'Athens', KRK: 'Krakow', MLA: 'Malta', FLR: 'Florence', ADB: 'Izmir', FRA: 'Frankfurt', LJU: 'Ljubljana' };
  for (const [code, city] of Object.entries(want)) assert.strictEqual(H.cityOf(code), city, code);
});

test('city clean-up keeps accents and the full Palma de Mallorca', () => {
  assert.strictEqual(H.cityOf('AGP'), 'Málaga');
  assert.strictEqual(H.cityOf('GDN'), 'Gdańsk');
  assert.strictEqual(H.cityOf('PMI'), 'Palma de Mallorca');
  assert.strictEqual(H.cityOf('QSR'), 'Salerno');
  assert.strictEqual(H.cityOf('KSC'), 'Košice');
});

test('autocomplete puts the obvious city first', () => {
  assert.strictEqual(first('Palma'), 'PMI');
  assert.strictEqual(first('Kos'), 'KGS');
  assert.strictEqual(first('Venice'), 'VCE');
  assert.strictEqual(first('Lyon'), 'LYS');
  assert.strictEqual(first('Tirana'), 'TIA');
  assert.strictEqual(first('Nador'), 'NDR');
  assert.strictEqual(first('Antalya'), 'AYT');
  assert.strictEqual(first('NUE'), 'NUE');
  assert.strictEqual(first('Frankfurt'), 'FRA');
  assert.strictEqual(first('Izmir'), 'ADB');
  assert.ok(codes('Milan').slice(0, 3).includes('MXP'));
});

test('old airport place names still find the airport', () => {
  assert.ok(codes('Pendik').includes('SAW'));
  assert.ok(codes('Valletta').includes('MLA'));
  assert.ok(codes('Orio al Serio').includes('BGY'));
});

test('common airlines have names', () => {
  for (const c of ['EY', 'UX']) assert.ok(AIRLINES[c], c);
});

test('big cities are found by their Turkish and German names, not a look-alike airport', () => {
  const { AP } = load('airports.js', 'common.js');
  const want = { Mailand: 'Milan', 'Münih': 'Munich', Wien: 'Vienna', Viyana: 'Vienna', Genf: 'Geneva', Cenevre: 'Geneva',
    'Zürih': 'Zurich', Londra: 'London', Lizbon: 'Lisbon', Lissabon: 'Lisbon', Kopenhag: 'Copenhagen', Kopenhagen: 'Copenhagen',
    'Brüksel': 'Brussels', Roma: 'Rome', Rom: 'Rome', Atina: 'Athens', Venedig: 'Venice', Venedik: 'Venice', Florenz: 'Florence',
    Floransa: 'Florence', Neapel: 'Naples', Napoli: 'Naples', Warschau: 'Warsaw', 'Varşova': 'Warsaw', Moskau: 'Moscow',
    Moskova: 'Moscow', 'Bükreş': 'Bucharest', Bukarest: 'Bucharest', Selanik: 'Thessaloniki', Sevilla: 'Seville', Nizza: 'Nice',
    Marsilya: 'Marseille', Kahire: 'Cairo', Kairo: 'Cairo', Tiflis: 'Tbilisi', 'Bakü': 'Baku', Beyrut: 'Beirut', 'Lefkoşa': 'Nicosia',
    Saraybosna: 'Sarajevo', 'Üsküp': 'Skopje', Rodos: 'Rhodes', Girit: 'Heraklion', Korfu: 'Corfu', Krakau: 'Krakow',
    Mallorca: 'Palma de Mallorca', Mailan: 'Milan' };
  const wrong = Object.entries(want).map(([q, city]) => [q, city, (AP.search(q, 1)[0] || {}).city]).filter(([, c, got]) => got !== c);
  assert.deepStrictEqual(wrong, []);
  assert.equal(AP.search('Prag', 1)[0].city, 'Prague');      // what already worked still works
  assert.equal(AP.search('Paris', 1)[0].city, 'Paris');
  assert.equal(AP.search('Kos', 1)[0].code, 'KGS');
});
