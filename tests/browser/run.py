"""Browser checks for Heybe (Playwright for Python, no npm packages).

    npm run test:browser            layout and page checks; requests to other sites are blocked, so it is quick and steady
    npm run test:browser -- --live  also real searches (Ryanair, Kiwi.com, FlixBus, Transitous): slower, needs internet

Needs once:  pip install playwright  and  python -m playwright install chromium
Starts its own server (server.js) on a free port and stops it at the end. Exit code 1 when a check fails.
"""
import datetime, json, os, socket, subprocess, sys, time, urllib.request
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sys.exit('Playwright for Python is missing: pip install playwright && python -m playwright install chromium')

ROOT = Path(__file__).resolve().parents[2]
LIVE = '--live' in sys.argv
WIDTHS = {'desktop': 1280, 'tablet': 820, 'phone': 390}
TABS = ['rt', 'ow', 'mc', 'via', 'open', 'meet', 'legs', 'route']
PAGES = ['index.html', 'bus.html', 'train.html', 'hotels.html', 'things.html', 'calendar.html', 'daysoff.html', 'ideas.html', 'help.html']
results = []
sys.stdout.reconfigure(encoding='utf-8')   # Windows console: names with ✕, → and — would crash the run


def check(name, ok, info=''):
    results.append(ok)
    print(('PASS ' if ok else 'FAIL ') + name + (f'  ({info})' if info and not ok else ''))


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return s.getsockname()[1]


def start_server():
    port = free_port()
    env = {**os.environ, 'PORT': str(port), 'NO_OPEN': '1'}
    proc = subprocess.Popen(['node', 'server.js'], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    base = f'http://127.0.0.1:{port}'
    for _ in range(50):
        try:
            urllib.request.urlopen(base + '/tp/health', timeout=1)
            return proc, base
        except Exception:
            time.sleep(0.2)
    proc.kill()
    sys.exit('server.js did not start')


def new_page(browser, base, width, storage=None, height=900):
    ctx = browser.new_context(viewport={'width': width, 'height': height})
    if not LIVE:   # only this site: no live prices, weather or maps, so the checks do not depend on the network
        ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(base) else r.abort())
    if storage:
        ctx.add_init_script('(' + json.dumps(storage) + ').forEach(([k,v])=>localStorage.setItem(k,JSON.stringify(v)))')
    page = ctx.new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    return ctx, page


# the search form: no field over another, nothing sideways, Search at the right end of its row
LAYOUT = r"""() => {
  const f = document.querySelector('#f'), vis = e => { const s = getComputedStyle(e); return s.display !== 'none' && s.visibility !== 'hidden' && e.offsetWidth > 0; };
  const items = [...f.querySelectorAll('.frow > *, :scope > .legs-only, :scope > .route-only')].filter(vis), bad = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i].getBoundingClientRect(), b = items[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
      bad.push((items[i].innerText || items[i].className).split('\n')[0] + ' / ' + (items[j].innerText || items[j].className).split('\n')[0]); }
  const btn = f.querySelector('button[type=submit]').getBoundingClientRect(), row = btn && f.getBoundingClientRect();
  const tabs = [...document.querySelectorAll('#tripType button')], h = tabs.map(b => b.offsetHeight);
  return { overlaps: bad, sideways: document.documentElement.scrollWidth > innerWidth + 1,
           searchRight: Math.abs(btn.right - row.right) < 3, tabsSame: Math.max(...h) - Math.min(...h) < 4 }; }"""


def flights_form(browser, base):
    for wn, w in WIDTHS.items():
        ctx, page = new_page(browser, base, w)
        for t in TABS:
            page.goto(f'{base}/index.html?trip={t}')
            page.wait_for_selector('#f button[type=submit]')
            m = page.evaluate(LAYOUT)
            name = f'flights form {t} @ {wn}'
            check(name + ': no field over another', not m['overlaps'], m['overlaps'])
            check(name + ': no sideways scroll', not m['sideways'])
            check(name + ': Search at the right end', m['searchRight'])
            if wn == 'tablet':
                check(name + ': trip tabs keep whole words (same height)', m['tabsSame'])
            check(name + ': no script errors', not page.errors, page.errors[:2])
            page.errors.clear()
        ctx.close()


def pages_load(browser, base):
    for wn in ('desktop', 'tablet', 'phone'):
        ctx, page = new_page(browser, base, WIDTHS[wn])
        for p in PAGES:
            page.goto(f'{base}/{p}')
            page.wait_for_load_state('load')
            page.wait_for_timeout(300)
            sideways = page.evaluate('document.documentElement.scrollWidth > innerWidth + 1')
            check(f'{p} @ {wn}: loads without script errors', not page.errors, page.errors[:2])
            check(f'{p} @ {wn}: no sideways scroll', not sideways)
            page.errors.clear()
        ctx.close()


def search_button_end(browser, base):
    """Buses and Trains: Search sits at the right end, one way and round trip."""
    for p in ('bus.html', 'train.html'):
        ctx, page = new_page(browser, base, WIDTHS['desktop'])
        page.goto(f'{base}/{p}')
        for trip in ('One way', 'Round trip'):
            page.get_by_role('button', name=trip, exact=True).click()
            page.wait_for_timeout(200)
            ok = page.evaluate("""() => { const f = document.querySelector('#f'), b = f.querySelector('button[type=submit]');
              return Math.abs(b.getBoundingClientRect().right - f.getBoundingClientRect().right) < 3; }""")
            check(f'{p} {trip}: Search at the right end', ok)
        ctx.close()


def trip_cost(browser, base):
    costs = [{'id': 'a', 'kind': 'bus', 'title': 'Berlin → Munich', 'sub': 'FlixBus', 'price': 80, 'cur': 'EUR', 'pp': False},
             {'id': 'b', 'kind': 'train', 'title': 'München Hbf → Augsburg Hbf', 'sub': 'FlixTrain', 'price': 10, 'cur': 'EUR', 'pp': True},
             {'id': 'c', 'kind': 'other', 'title': 'Taxi', 'sub': '', 'price': 30, 'cur': 'GBP', 'pp': False}]
    trip = {'adults': 2, 'children': 0, 'currency': 'EUR'}
    # no stay plan: a Trip cost card with the costs alone (80 + 2 × 10; the GBP taxi stays out)
    ctx, page = new_page(browser, base, WIDTHS['desktop'], [['heybe.tripCosts', costs], ['heybe.trip', trip]])
    page.goto(f'{base}/hotels.html')
    box = page.locator('#stayWizard')
    box.wait_for(state='visible')
    check('trip cost card: shown without a stay plan', 'Trip cost' in box.inner_text())
    check('trip cost card: total counts per-person prices for everyone', 'EUR 100' in box.locator('.grand').inner_text(), box.locator('.grand').inner_text())
    check('trip cost card: other currency is marked, not added', 'other currency' in box.inner_text())
    box.locator('#costAdd input[name=title]').fill('Airport transfer')
    box.locator('#costAdd input[name=price]').fill('25,50')
    box.locator('#costAdd button').click()
    check('trip cost card: a cost added by hand is in the total', 'EUR 126' in box.locator('.grand').inner_text(), box.locator('.grand').inner_text())
    box.locator('[data-cost-del="a"]').click()
    check('trip cost card: ✕ removes a cost', 'Berlin → Munich' not in box.inner_text() and 'EUR 46' in box.locator('.grand').inner_text())
    check('trip cost card: no script errors', not page.errors, page.errors[:2])
    ctx.close()
    # with a stay plan: stays + buses/trains + flights in one total
    plan = {'cities': [{'city': 'Munich', 'cc': 'DE', 'code': 'MUC', 'ci': '2027-03-01', 'co': '2027-03-04', 'nights': 3}],
            'flightPP': 100, 'cur': 'EUR', 'label': 'Munich', 'flights': [], 'booked': {}, 'adults': 2, 'children': 0,
            'picks': [{'name': 'Hotel X', 'total': 300}], 'step': 1, 'kind': 'both'}
    ctx, page = new_page(browser, base, WIDTHS['desktop'], [['heybe.tripCosts', costs[:2]], ['heybe.trip', trip], ['heybe.stayPlan', plan]])
    page.goto(f'{base}/hotels.html')
    box = page.locator('#stayWizard')
    box.wait_for(state='visible')
    t = box.locator('.st-total').inner_text()
    # 300 stays + 100 buses/trains + 200 flights
    check('stay planner total: stays + buses & trains + flights', 'Buses, trains' in t and 'EUR 600' in t and 'EUR 300 per person' in t, t.replace('\n', ' '))
    check('stay planner total: no script errors', not page.errors, page.errors[:2])
    ctx.close()


SIDEWAYS = 'document.documentElement.scrollWidth > innerWidth + 1'


# small and short screens: the smallest Android phone (320 wide) and a phone turned sideways (844 x 390)
def small_screens(browser, base):
    for pg in PAGES:
        ctx, page = new_page(browser, base, 320, height=640)
        page.goto(f'{base}/{pg}')
        cut = page.evaluate("(() => { const u = document.querySelector('.nav ul'); return u.scrollWidth - u.clientWidth; })()")
        check(f'{pg} @ 320: every menu item and the theme button fit', cut <= 1, f'{cut}px cut off')
        page.wait_for_timeout(300)
        check(f'{pg} @ 320: no sideways scroll', not page.evaluate(SIDEWAYS))
        ctx.close()
    ctx, page = new_page(browser, base, 320, height=640)
    page.goto(f'{base}/index.html')
    fit = page.evaluate("(() => { const i = document.querySelector('#f input[name=from]') || document.querySelector('.w-from input'); return i.scrollWidth - i.clientWidth; })()")
    check('index.html @ 320: "NUE — Nuremberg, Germany" fits its field', fit <= 1, f'{fit}px cut off')
    ctx.close()
    ctx, page = new_page(browser, base, 844, height=390)
    for pg in PAGES:
        page.goto(f'{base}/{pg}')
        page.wait_for_timeout(300)
        top = page.evaluate("(document.querySelector('main .card, .lift .card, .card') || document.querySelector('main')).getBoundingClientRect().top")
        check(f'{pg} @ phone sideways: the first card starts on the first screen', top < 390 - 60, f'card top {round(top)}')
        check(f'{pg} @ phone sideways: no sideways scroll', not page.evaluate(SIDEWAYS))
    page.goto(f'{base}/index.html')
    room = page.evaluate("""(() => { const s = document.querySelector('select[name=cabin]'); s.value = 'premium_economy';
        const c = document.createElement('canvas').getContext('2d'), st = getComputedStyle(s); c.font = st.font;
        return s.clientWidth - c.measureText(s.options[s.selectedIndex].text).width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight) - 20; })()""")
    check('index.html @ phone sideways: Cabin shows "Premium eco." in full', room >= 0, f'{round(room)}px short')
    ctx.close()


def live_searches(browser, base):
    ctx, page = new_page(browser, base, WIDTHS['desktop'])
    page.goto(f'{base}/index.html?trip=mc')
    page.click('#f button[type=submit]')
    page.wait_for_selector('#mcPicks .pick, #multiMode .empty', timeout=60000)
    txt = page.inner_text('#multiMode')
    check('live multi-city: routes, no "Could not load flights"', 'Could not load flights' not in txt and page.locator('#mcPicks .pick').count() > 0)
    page.goto(f'{base}/index.html?trip=meet')
    page.fill('#meetFrom', 'Berlin'); page.wait_for_timeout(700); page.keyboard.press('Enter')
    page.click('#f button[type=submit]')
    page.wait_for_selector('#meetPicks .pick, #meetMode .empty', timeout=90000)
    check('live meet up: places to meet', 'Could not load flights' not in page.inner_text('#meetMode') and page.locator('#meetPicks .pick').count() > 0)
    ctx.close()

    ctx, page = new_page(browser, base, WIDTHS['desktop'])
    page.goto(f'{base}/bus.html')
    ins = page.locator('#f input:not([type=date]):not([type=number])')
    ins.nth(0).fill('Berlin'); page.wait_for_timeout(1500); page.keyboard.press('Enter')
    ins.nth(1).fill('Munich'); page.wait_for_timeout(1500); page.keyboard.press('Enter')
    page.click('#f button[type=submit]')
    page.wait_for_selector('#rides .cost-add', timeout=30000)
    page.locator('#rides .cost-add').first.click()
    saved = page.evaluate("JSON.parse(localStorage.getItem('heybe.tripCosts')||'[]').length")
    check('live buses: rides shown, ➕ Trip cost saves one', saved == 1)
    ctx.close()

    ctx, page = new_page(browser, base, WIDTHS['desktop'])
    page.goto(f'{base}/train.html')
    ins = page.locator('#f input:not([type=date]):not([type=time])')
    ins.nth(0).fill('Munich'); page.wait_for_timeout(1500); page.keyboard.press('Enter')
    ins.nth(1).fill('Berlin'); page.wait_for_timeout(1500); page.keyboard.press('Enter')
    page.click('#f button[type=submit]')
    page.wait_for_selector('#trips .deal', timeout=60000)
    head = page.locator('#trips .hint').first.inner_text()
    check('live trains: a town leaves from its main station', 'München Hbf' in head or 'Hbf' in head, head)
    ctx.close()


# a returning visitor whose saved data is broken (older version, hand edits): every page still loads
def broken_storage(browser, base):
    bad = [['heybe.shortlist', {'a': 1}], ['heybe.thingsCities', 'Rome'], ['heybe.stayPlan', {}], ['heybe.tripCosts', 'x'],
           ['heybe.plans', [1, 2]], ['heybe.trip', {}], ['heybe.fares', 'x'], ['heybe.tabs', {}]]
    ctx, page = new_page(browser, base, WIDTHS['desktop'], bad)
    for p in PAGES:
        page.goto(f'{base}/{p}')
        page.wait_for_load_state('load')
        page.wait_for_timeout(300)
        check(f'{p} with broken saved data: no script errors', not page.errors, page.errors[:2])
        page.errors.clear()
    ctx.close()


# 1 adult and 2 children are written that way, in the summary and in a date's detail
def party_words(browser, base):
    ctx, page = new_page(browser, base, WIDTHS['desktop'])
    page.goto(f'{base}/hotels.html')
    f = page.locator('#f')
    f.locator('input[name=city]').fill('Barcelona'); f.locator('input[name=ci]').fill('2027-05-01'); f.locator('input[name=co]').fill('2027-05-05')
    f.locator('input[name=adults]').fill('1'); f.locator('input[name=children]').fill('2'); f.locator('button[type=submit]').click()
    page.locator('#matrix td[data-k]').first.click()
    t = page.inner_text('#sub') + ' | ' + page.inner_text('#dSub')
    check('hotels: "1 adult" and "2 children", not "1 adults" / "2 child"', '1 adults' not in t and '2 child ' not in t and '1 adult' in t and '2 children' in t, t)
    ctx.close()
    for trip in ('ow', 'mc'):
        ctx, page = new_page(browser, base, WIDTHS['desktop'])
        page.goto(f'{base}/index.html?trip={trip}')
        f = page.locator('#f')
        f.locator('[name=children]').evaluate("e => { e.value = '2'; e.dispatchEvent(new Event('change', {bubbles: true})); }")
        f.locator('button[type=submit]').click()
        page.wait_for_function("document.querySelector('#routeSub').textContent.length > 0")
        t = page.inner_text('#routeSub')
        check(f'flights {trip}: "2 children", not "2 child"', '2 children' in t, t)
        ctx.close()


# an open dropdown (visa, airlines, place suggestions) is on top of everything under it and stays on screen
COVERED = r"""(pop) => { const r = pop.getBoundingClientRect(), bad = [];
  if (r.width < 10 || r.height < 10) return ['not open'];
  if (r.left < -1 || r.right > innerWidth + 1) bad.push('off screen sideways');
  for (const fx of [0.1, 0.5, 0.9]) for (const fy of [0.1, 0.5, 0.9]) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy;
    if (y < 0 || y > innerHeight) continue;
    const e = document.elementFromPoint(x, y);
    if (e && !pop.contains(e)) bad.push(`covered at ${Math.round(fx*100)}%,${Math.round(fy*100)}% by ${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]}#${e.id}`); }
  return [...new Set(bad)]; }"""


def dropdowns(browser, base):
    for wn in ('desktop', 'tablet', 'phone'):
        ctx, page = new_page(browser, base, WIDTHS[wn])
        for t in TABS:
            page.goto(f'{base}/index.html?trip={t}')
            page.wait_for_selector('#f button[type=submit]')
            for host in ('#visaMs', '#alMs'):
                h = page.locator(host)
                if not h.is_visible():
                    continue
                h.locator('.ms-btn').scroll_into_view_if_needed()
                h.locator('.ms-btn').click()
                page.wait_for_timeout(450)
                bad = h.locator('.ms-pop').evaluate(COVERED)
                check(f'{host} open on {t} @ {wn}: on top, on screen', not bad, bad[:3])
                page.mouse.click(2, 2)
                page.wait_for_timeout(200)
            for inp in page.locator('#f input[data-ac], #mcMust').all():
                if not inp.is_visible():
                    continue
                inp.scroll_into_view_if_needed()
                inp.fill('')
                inp.type('Ber', delay=20)
                page.wait_for_timeout(450)
                pop = page.locator('.ac.open')
                if pop.count():
                    nm = inp.get_attribute('name') or inp.get_attribute('id')
                    bad = pop.first.evaluate(COVERED)
                    check(f'suggestions for {nm} on {t} @ {wn}: on top, on screen', not bad, bad[:3])
                page.keyboard.press('Escape')
                inp.fill('')
                page.mouse.click(2, 2)
            page.errors.clear()
        for pg in ('bus.html', 'train.html', 'hotels.html', 'things.html'):
            page.goto(f'{base}/{pg}')
            page.wait_for_load_state('load')
            for inp in page.locator('form input:not([type=date]):not([type=time]):not([type=number]):not([type=checkbox])').all():
                if not inp.is_visible():
                    continue
                inp.scroll_into_view_if_needed()
                inp.fill('')
                inp.type('Ber', delay=20)
                page.wait_for_timeout(900)
                pop = page.locator('.ac.open')
                if pop.count():
                    nm = inp.get_attribute('name') or inp.get_attribute('id')
                    bad = pop.first.evaluate(COVERED)
                    check(f'{pg} suggestions for {nm} @ {wn}: on top, on screen', not bad, bad[:3])
                page.keyboard.press('Escape')
                inp.fill('')
                page.mouse.click(2, 2)
        ctx.close()


# 🔗 Share: the menu is on top and on screen, also at the bottom edge; copies the message; Escape, a click outside and a second click close it
def share_menu(browser, base):
    plan = {'cities': [{'code': 'PMI', 'city': 'Palma', 'cc': 'ES', 'ci': '2027-06-12', 'co': '2027-06-19', 'nights': 7}], 'flightPP': 84, 'cur': 'EUR', 'label': 'NUE → Palma',
            'flights': [{'from': 'NUE', 'to': 'PMI', 'dep': '2027-06-12', 'ret': '2027-06-19', 'url': 'https://www.ryanair.com/x'}], 'booked': {}, 'adults': 2, 'children': 0,
            'picks': [{'name': 'Hotel Sol', 'total': 300, 'link': 'https://h.test/sol'}], 'step': 1, 'kind': 'both'}
    for wn, w in {**WIDTHS, 'small phone': 320}.items():
        ctx, page = new_page(browser, base, w, [['heybe.stayPlan', plan]])
        page.goto(f'{base}/hotels.html#stays')
        b, pop = page.locator('[data-share]'), page.locator('.share-pop')
        for where in ('start', 'center', 'end'):
            b.evaluate('(e,w)=>e.scrollIntoView({block:w,behavior:"instant"})', where)
            if where == 'start':
                page.evaluate('scrollBy({top:-80,behavior:"instant"})')   # clear of the menu bar
            b.click()
            page.wait_for_timeout(250)
            bad = pop.evaluate(COVERED)
            check(f'share menu, button at {where} @ {w}: on top, on screen', not bad, bad[:3])
            b.click()
            check(f'share menu closes on a second click ({where} @ {w})', pop.count() == 0)
        b.click()
        page.keyboard.press('Escape')
        check(f'share menu closes on Escape @ {w}', pop.count() == 0)
        b.click()
        href = pop.locator('a[href^="https://api.whatsapp.com"]').get_attribute('href')
        check(f'share menu links to WhatsApp with the plan @ {w}', href.startswith('https://api.whatsapp.com/send?text=') and 'Hotel%20Sol' in href, href[:80])
        # like the home server (http, no clipboard API): the old copy command must do it
        page.evaluate('''() => { Object.defineProperty(navigator, 'clipboard', {value: undefined, configurable: true}); window.__c = '';
            document.addEventListener('copy', () => { window.__c = document.activeElement.value; }); }''')
        pop.get_by_text('Copy').click()
        page.wait_for_timeout(150)
        check(f'share menu copies without https @ {w}', 'Hotel Sol' in page.evaluate('window.__c') and 'Copied' in page.locator('.toast').inner_text())
        # the phone's own share sheet, where the browser has one
        more = pop.get_by_text('More apps')
        page.evaluate("Object.defineProperty(navigator, 'share', {value: undefined, configurable: true})")
        b.click()
        check(f'share menu: no "More apps" without a share sheet @ {w}', more.count() == 0)
        b.click()
        page.evaluate('''() => { window.__s = null; Object.defineProperty(navigator, 'share', {configurable: true,
            value: d => { window.__s = d.text; return Promise.resolve(); }}); }''')
        b.click()
        more.click()
        page.wait_for_timeout(150)
        check(f'share menu opens the share sheet with the plan @ {w}', 'Hotel Sol' in (page.evaluate('window.__s') or '') and pop.count() == 0)
        # when the sheet fails: copy instead
        page.evaluate('''() => { window.__c = ''; Object.defineProperty(navigator, 'share', {configurable: true,
            value: () => Promise.reject(new DOMException('no', 'NotAllowedError'))}); }''')
        b.click()
        more.click()
        page.wait_for_timeout(150)
        check(f'share sheet not allowed: copies instead @ {w}', 'Hotel Sol' in page.evaluate('window.__c') and 'Copied' in page.locator('.toast').last.inner_text())
        # 📅 add to calendar: a Google Calendar link for the whole trip, and an .ics file with the flights and the stay
        b.click()
        g = pop.locator('a[data-k="gcal"]')
        gh = g.get_attribute('href') or ''
        check(f'share menu: Google Calendar link for the trip @ {w}', gh.startswith('https://calendar.google.com/calendar/render?') and 'dates=20270612%2F20270620' in gh
              and g.get_attribute('target') == '_blank', gh[:120])
        with page.expect_download() as dl:
            pop.locator('[data-k="ics"]').click()
        d = dl.value
        body = open(d.path(), encoding='utf-8').read()
        check(f'share menu: calendar file with the flights and the stay @ {w}', d.suggested_filename == 'heybe-NUE-PMI-2027-06-12.ics' and body.startswith('BEGIN:VCALENDAR')
              and body.count('BEGIN:VEVENT') == 3 and 'Hotel Sol' in body, d.suggested_filename)
        check(f'share menu closes after the calendar file, with a note @ {w}', pop.count() == 0 and 'Calendar file saved' in page.locator('.toast').last.inner_text())
        check(f'no script errors while sharing @ {w}', not page.errors, page.errors[:2])
        ctx.close()


# a multi-city stop with the longest weather badge (typical + sea) stays inside its card, and the badge is no second pill
def weather_in_chain(browser, base):
    for w in (1280, 390, 320):
        ctx, page = new_page(browser, base, w)
        page.goto(f'{base}/index.html')
        r = page.evaluate('''() => {
            const badge = '<span class="wx">' + WX.inner({i:'🌦️',t:27,typ:true},{t:24,typ:true}) + '</span>';
            const box = document.createElement('div'); box.className = 'picks';
            box.innerHTML = '<div class="pick"><div class="chain"><span>NUE</span><i>✈</i><span>Palma de Mallorca <small>5n</small> ' + badge + ' <span>✅</span></span><i>✈</i><span>NUE</span></div></div>';
            document.querySelector('main .card').appendChild(box);
            const right = box.querySelector('.pick').getBoundingClientRect().right, sea = box.querySelector('.sea'), bg = e => getComputedStyle(e).backgroundColor;
            return { out: Math.round(Math.max(...[...box.querySelectorAll('.chain *')].map(e => e.getBoundingClientRect().right)) - right), bg: [bg(sea), bg(box.querySelector('.wx'))] }; }''')
        check(f'weather and sea stay inside a multi-city card @ {w}', r['out'] <= -8, r)
        check(f'weather in a multi-city stop is plain text @ {w}', r['bg'] == ['rgba(0, 0, 0, 0)'] * 2, r)
        ctx.close()


# every flights place field offers 🌍 Anywhere (except the exact tickets of My flights and the friend's home)
def anywhere_choices(browser, base):
    ctx, page = new_page(browser, base, WIDTHS['phone'])
    for t, sel in (('via', '#viaLast'), ('open', '#viaLast'), ('open', '#viaEnd'), ('mc', '#mcMust'), ('route', '#routeRows input'), ('route', '#routeEnd'), ('rt', '#f [name=from]'), ('rt', '#f [name=to]')):
        page.goto(f'{base}/index.html?trip={t}')
        page.wait_for_selector('#f button[type=submit]')
        inp = page.locator(sel).first
        inp.scroll_into_view_if_needed()
        inp.fill('')
        inp.type('any', delay=20)
        page.wait_for_timeout(450)
        pop = page.locator('.ac.open li.any')
        check(f'{sel} on {t} offers Anywhere', pop.count() > 0)
        if pop.count():
            pop.first.click()
            check(f'{sel} on {t} takes Anywhere', 'Anywhere' in inp.input_value(), inp.input_value())
        page.mouse.click(2, 2)
    ctx.close()


# Build a route: stops from a link, add and remove stops (at most 5), a tab switch keeps them, the results name them in order
def route_tab(browser, base):
    for wn in ('desktop', 'phone'):
        ctx, page = new_page(browser, base, WIDTHS[wn])
        page.goto(f'{base}/index.html?trip=route&stops=PMI,MLA,ANY&back=NUE&nights=5,2,')
        page.wait_for_selector('#routeRows .route-row')
        rows = lambda: page.locator('#routeRows .route-row input[data-ac]').evaluate_all('a => a.map(i => i.value)')
        nights = lambda: page.locator('#routeRows .route-row .nights').evaluate_all('a => a.map(i => i.value)')
        v = rows()
        check(f'route @ {wn}: stops come from the link in order', len(v) == 3 and 'Palma' in v[0] and 'Malta' in v[1] and 'Anywhere' in v[2], v)
        check(f'route @ {wn}: nights per city come from the link', nights() == ['5', '2', ''], nights())
        check(f'route @ {wn}: the result title names every stop', page.locator('#mcTitle').inner_text().count('→') == 4, page.locator('#mcTitle').inner_text())
        for _ in range(4):
            page.click('#routeAdd')
        check(f'route @ {wn}: at most 5 stops', len(rows()) == 5, len(rows()))
        page.locator('#routeRows .route-row').nth(4).locator('.x').click()
        check(f'route @ {wn}: ✕ removes a stop', len(rows()) == 4)
        page.click('#tripType button[data-v=rt]')
        page.click('#tripType button[data-v=route]')
        check(f'route @ {wn}: a tab switch keeps the stops', len(rows()) == 4 and 'Malta' in rows()[1], rows())
        check(f'route @ {wn}: a tab switch keeps the nights', nights()[:2] == ['5', '2'], nights())
        page.check('#routeAnyOrder')
        page.wait_for_timeout(200)
        check(f'route @ {wn}: Any order searches again and says so', 'any order' in page.locator('#mcTitle').inner_text(), page.locator('#mcTitle').inner_text())
        page.goto(f'{base}/index.html?trip=route&stops=PMI,MLA&order=any')
        page.wait_for_selector('#routeRows .route-row')
        check(f'route @ {wn}: order=any in the link ticks Any order', page.is_checked('#routeAnyOrder'))
        sideways = page.evaluate(SIDEWAYS)
        check(f'route @ {wn}: no sideways scroll', not sideways)
        check(f'route @ {wn}: no script errors', not page.errors, page.errors[:2])
        ctx.close()


# the top menu: every page and the theme button on screen (the menu scrolls sideways, so a cut-off item is easy to miss)
def nav_fits(browser, base):
    js = """() => { const n = document.querySelector('nav.nav'), u = n.querySelector('ul').getBoundingClientRect();
      return [...n.querySelectorAll('a.link, .theme-btn')].filter(a => { const r = a.getBoundingClientRect();
        return r.right > Math.min(innerWidth, a.closest('ul') ? u.right : innerWidth) + 1 || r.left < -1; }).map(a => a.getAttribute('href') || 'theme'); }"""
    for w in (320, 360, 390, 412, 430, 480, 561, 740, 820, 900, 1040, 1041, 1280):
        ctx, page = new_page(browser, base, w)
        for pg in ('index.html', 'help.html', 'things.html', 'daysoff.html'):
            page.goto(f'{base}/{pg}')
            page.wait_for_selector('nav.nav .theme-btn')
            cut = page.evaluate(js)
            check(f'menu on {pg} @ {w}px: every page and the theme button on screen', not cut, cut)
        ctx.close()


# 🏖️ Days off: holidays of a country and state (Nager answers from a fixture), joined with weekends into long breaks
def days_off(browser, base):
    def nager(route):
        u = route.request.url
        if u.endswith('/AvailableCountries'):
            return route.fulfill(json=[{'countryCode': 'DE', 'name': 'Germany'}, {'countryCode': 'FR', 'name': 'France'}])
        y = u.rstrip('/').split('/')[-2]
        rows = [(f'{y}-01-01', "New Year's Day", None), (f'{y}-01-06', 'Epiphany', ['DE-BW', 'DE-BY', 'DE-ST']), (f'{y}-05-01', 'Labour Day', None),
                (f'{y}-10-03', 'German Unity Day', None), (f'{y}-10-31', 'Reformation Day', ['DE-BB', 'DE-SN']), (f'{y}-12-25', 'Christmas Day', None), (f'{y}-12-26', "St. Stephen's Day", None)]
        route.fulfill(json=[{'date': d, 'name': n, 'localName': n, 'types': ['Public'], 'counties': c, 'global': c is None} for d, n, c in rows])
    for wn, w in {'phone': 390, 'small phone': 320, 'desktop': 1280}.items():
        ctx, page = new_page(browser, base, w)
        page.route('https://date.nager.at/**', nager)
        page.goto(f'{base}/daysoff.html')
        page.wait_for_selector('.do-card')
        check(f'days off @ {wn}: long breaks listed, Bavaria picked first', page.locator('.do-card').count() > 0 and page.eval_on_selector('#doRegion', 'e => e.value') == 'BY')
        check(f'days off @ {wn}: no sideways scroll', not page.evaluate(SIDEWAYS))
        epi = lambda: page.locator('#doHols li', has_text='Epiphany').count()
        has_epi = epi()
        page.select_option('#doRegion', 'BE')
        check(f'days off @ {wn}: another state, its own days (Berlin: no Epiphany)', has_epi >= 1 and epi() == 0, f'{has_epi} -> {epi()}')
        page.select_option('#doRegion', 'BY')
        first = lambda: page.locator('.do-opt').first.locator('.do-head b').inner_text()
        d0 = int(first().split()[0])
        page.click('#doBefore .chip[data-v="1"]')
        check(f'days off @ {wn}: +1 day before makes the breaks longer', int(first().split()[0]) > d0, f'{d0} -> {first()}')
        page.click('#doBefore .chip[data-v="0"]')
        href = page.locator('.do-opt a.btn').first.get_attribute('href') or ''
        check(f"days off @ {wn}: Find flights opens Flights with the break's dates", href.startswith('index.html?start=') and '&end=' in href and 'trip=rt' in href, href)
        b = page.locator('.do-opt [data-share]').first
        b.scroll_into_view_if_needed(); b.click()
        pop = page.locator('.share-pop')
        with page.expect_download(timeout=10000) as dl:
            pop.locator('[data-k="ics"]').click()
        body = open(dl.value.path(), encoding='utf-8').read()
        check(f'days off @ {wn}: the break goes to the calendar as an all-day event', body.count('BEGIN:VEVENT') == 1 and 'DTSTART;VALUE=DATE:' in body and dl.value.suggested_filename.startswith('heybe-off-'), dl.value.suggested_filename)
        n0 = page.locator('#doHols input:not(:checked)').count()
        page.locator('#doHols input[type=checkbox]').first.click()
        check(f'days off @ {wn}: a holiday can be unticked', page.locator('#doHols input:not(:checked)').count() == n0 + 1)
        page.locator('#doHols input[type=checkbox]').first.click()
        page.select_option('#doCountry', 'FR')
        page.wait_for_selector('.do-card')
        check(f'days off @ {wn}: a country without states asks for none', page.locator('#doRegionBox').is_hidden())
        check(f'days off @ {wn}: no script errors', not page.errors, page.errors[:2])
        ctx.close()
    ctx, page = new_page(browser, base, 390)   # no connection: a message and a retry button, no script error
    page.goto(f'{base}/daysoff.html')
    page.wait_for_selector('#doRetry')
    check('days off without a connection: says so, with Try again', 'Could not load' in page.inner_text('#doList') and not page.errors, page.errors[:2])
    ctx.close()

# Bugs found by the 20-user test (Dec 2026)
def users_found(browser, base):
    day = "n => H.fmt(H.add(new Date(), n))"
    toast = lambda page: page.evaluate("(document.querySelector('.toast') || {}).innerText || ''")
    trip = lambda page: page.evaluate("JSON.parse(localStorage.getItem('heybe.trip'))")

    # flights: numbers stay inside their limits, also when a ± pill searches
    ctx, page = new_page(browser, base, 1280)
    page.goto(base + '/index.html?from=NUE&to=PMI')
    for field, typed, want in (('adults', '-3', 1), ('adults', '99', 9), ('adults', '2.5', 3), ('children', '-2', 0)):
        page.fill(f'input[name={field}]', typed)
        page.click('#flexPills [data-v="1"]')
        check(f'flights: {typed} {field} becomes {want}', trip(page)[field] == want, trip(page)[field])
    page.evaluate("setAirport(document.querySelector('#f').to, 'NUE')")
    page.click('#f button[type=submit]')
    check('flights: the same From and To gives a message', 'the same' in toast(page) and trip(page)['to'] == 'PMI', trip(page)['to'])
    # the two menus close on Escape
    for host in ('#visaMs', '#alMs'):
        page.click(host + ' .ms-btn')
        opened = page.locator(host + '.open').count()
        page.keyboard.press('Escape')
        check(f'{host}: opens, and Escape closes it', opened == 1 and page.locator(host + '.open').count() == 0)
    # a tab switch keeps "Anywhere" and the party
    page.click('#tripType [data-v=open]')
    page.evaluate("setAirport(document.querySelector('#viaLast'), 'ANY'); setAirport(document.querySelector('#viaEnd'), 'ANY')")
    check('last stop tab, nothing picked: no "null" in the text', 'null' not in page.inner_text('#multiMode'))
    page.fill('input[name=adults]', '4')
    page.click('#tripType [data-v=ow]')
    check('a tab switch keeps the number of adults', page.input_value('input[name=adults]') == '4', page.input_value('input[name=adults]'))
    page.click('#tripType [data-v=open]')
    v = [page.input_value('#viaLast'), page.input_value('#viaEnd')]
    check('a tab switch keeps Last stop and Finish at = Anywhere', all('Anywhere' in x for x in v), v)
    # Search uses the multi-city panel too
    page.click('#tripType [data-v=mc]')
    page.fill('#mcMin', '4')
    page.fill('#mcMax', '6')
    page.click('#f button[type=submit]')
    check('Search uses the nights of the multi-city panel', '4–6 nights' in page.inner_text('#mcWindow'), page.inner_text('#mcWindow'))
    check('20 users, flights: no script errors', not page.errors, page.errors[:2])
    ctx.close()

    # my flights: "+ Add flight" can be pressed again and again
    for wn in ('desktop', 'tablet', 'phone'):
        ctx, page = new_page(browser, base, WIDTHS[wn])
        page.goto(base + '/index.html?trip=legs')
        page.wait_for_selector('#legRows .leg-row')
        try:
            for _ in range(6):
                page.click('#legAdd', timeout=3000)
        except Exception:
            pass
        n = page.locator('#legRows .leg-row').count()
        check(f'my flights @ {wn}: + Add flight six times gives 8 flights', n == 8, n)
        ctx.close()

    # hotels: no check-in in the past; a phone shows the total under the price, not shifted
    ctx, page = new_page(browser, base, 390)
    page.route('**/hotels/**', lambda r: r.fulfill(json={'ok': True, 'properties': [{'name': 'Hotel Sol', 'type': 'Hotel', 'link': 'https://h.test', 'night': 40, 'total': 280, 'rating': 4.1, 'source': 'Booking.com'}]}))
    page.goto(base + '/hotels.html')
    d = [page.evaluate(day, 20), page.evaluate(day, 27)]
    page.fill('#f input[name=city]', 'Palma')
    page.fill('#f input[name=ci]', d[0])
    page.fill('#f input[name=co]', d[1])
    page.click('#f button[type=submit]')
    page.wait_for_selector('#live .item .amt')
    x = page.evaluate("""() => { const left = e => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().left; };
      const a = document.querySelector('#live .item .amt'); return [left(a), left(a.nextElementSibling)]; }""")
    check('hotels @ phone: the total starts under the price', abs(x[0] - x[1]) < 2, x)
    page.fill('#f input[name=ci]', page.evaluate(day, -20))
    page.fill('#f input[name=co]', page.evaluate(day, -15))
    page.click('#f button[type=submit]')
    check('hotels: a check-in date in the past gives a message', 'from today' in toast(page), toast(page))
    check('20 users, hotels: no script errors', not page.errors, page.errors[:2])
    ctx.close()

    # buses, round trip with ± days: the way back is after the way there, however cheap an earlier day is
    place = lambda i, n: {'id': i, 'name': n, 'country': 'DE'}
    ctx, page = new_page(browser, base, 390)
    page.goto(base + '/bus.html')
    d = [page.evaluate(day, n) for n in range(18, 26)]          # leave on d[2], back on d[3], ±2 days
    page.evaluate("b => { H.save('bus', b); }", {'from': place('a', 'Berlin'), 'to': place('b', 'Munich'), 'date': d[2], 'back': d[3], 'trip': 'rt', 'flex': 2, 'adults': 1})
    page.reload()
    page.evaluate("""d => { FLIX.search = async q => q.from === 'b' && q.date === d[3] ? [] : [{ dep: q.date + 'T08:00:00+01:00', arr: q.date + 'T15:00:00+01:00', mins: 420,
      price: q.from === 'b' && q.date <= d[2] ? 5 : 30, cur: 'EUR', transfers: 0, seats: 9, modes: ['bus'], fromSt: 'A', toSt: 'B', url: 'https://x.test' }]; }""", d)
    page.fill('#adults', '2')
    page.click('#f button[type=submit]')
    page.wait_for_selector('#ridesBack .deal')
    days = "() => [...document.querySelectorAll('#days .on, #daysBack .on')].map(b => b.dataset.d)"
    on = page.evaluate(days)
    check('bus round trip: the day back is after the day there', len(on) == 2 and on[1] > on[0], on)
    check('bus round trip: days back before leaving cannot be picked', page.locator(f'#daysBack [data-d="{d[1]}"]').is_disabled())
    page.locator(f'#days [data-d="{d[4]}"]').click()
    on = page.evaluate(days)
    check('bus round trip: a later day there moves the day back', on[0] == d[4] and on[1] > on[0], on)
    x = page.evaluate("""() => { const l = s => document.querySelector('#rides .deal ' + s).getBoundingClientRect().left; return [l('.cost-add'), l('.amt')]; }""")
    check('bus @ phone: "Trip cost" starts under the price', abs(x[0] - x[1]) < 2, x)
    check('20 users, buses: no script errors', not page.errors, page.errors[:2])
    ctx.close()

    # small phone: cards stay inside the box they are in
    ctx, page = new_page(browser, base, 320)
    page.goto(base + '/bus.html')
    out = page.evaluate("""() => ['picks', 'st-grid'].map(c => { const box = document.createElement('div'); box.className = c; box.innerHTML = '<div class="pick">x</div>';
      document.querySelector('.card').append(box); const w = box.firstChild.getBoundingClientRect().right - box.getBoundingClientRect().right; box.remove(); return Math.round(w); })""")
    check('cards @ 320: not wider than their box', max(out) <= 0, out)
    # phone: the live-search counter goes away with the top of the page, so it never covers a field
    page.evaluate("document.querySelector('nav.nav').classList.add('scrolled')")
    shown = page.evaluate("(e => e ? getComputedStyle(e).display : 'none')(document.querySelector('.quota'))")
    check('phone, scrolled down: the live-search counter covers no field', shown == 'none', shown)
    ctx.close()


# 🏨 on every kind of Flights result opens the stay planner on Hotels with that option's place, nights and travellers.
# The sources are stand-ins and the server's paid routes are blocked: no SerpApi search is spent
STAY_MOCK = r"""() => {
  const day = n => H.fmt(H.add(new Date(), n)), at = (d, h) => d + 'T' + h + ':00', next = d => H.fmt(H.add(H.parse(d), 1));
  // every day a night flight: it lands the next day, so the stay starts then
  FARES.perDay = async () => { const o = {}; for (let n = 1; n < 120; n++) { const d = day(n); o[d] = { price: 20 + n % 5, cur: 'EUR', dep: at(d, '22:00'), arr: at(next(d), '00:30'), src: 'ryanair' }; } return o; };
  const f = (from, to, d) => ({ from, to, day: d, dep: at(d, '09:00'), arr: at(d, '11:00'), price: 45, cur: 'EUR', src: 'ryanair' });
  LEGS.search = async () => ({ packages: [{ label: 'Cheapest', flights: [f('NUE', 'BCN', day(30)), f('BCN', 'NUE', day(34))], total: 90, cur: 'EUR' }], missing: [] });
  const v = d => ({ day: d, dep: at(d, '09:00'), arr: at(d, '11:00'), price: 50, cur: 'EUR', src: 'ryanair' });
  MEET.search = async () => ({ checked: 1, results: [{ dest: 'BCN', a: { out: v(day(30)), back: v(day(34)) }, b: { out: v(day(31)), back: v(day(35)) },
    gapOut: 1, gapBack: 1, gap: 2, together: 3, total: 200, cur: 'EUR' }] });
  const deal = { origin: 'NUE', dest: 'PMI', destCity: 'Palma', country: 'Spain', outDep: at(day(30), '08:00'), outArr: at(day(30), '10:00'),
    inDep: at(day(34), '11:00'), inArr: at(day(34), '13:00'), pp: 60, cur: 'EUR', outFlight: 'FR1', inFlight: 'FR2' };
  RYANAIR.roundTrips = async ({ from }) => from === 'NUE' ? [deal] : [];
  KIWI.anywhere = async () => [];
  EXPLORE.available = async () => false;
}"""


def stays_everywhere(browser, base):
    day = lambda n: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
    plan = lambda page: page.evaluate("JSON.parse(localStorage.getItem('heybe.stayPlan'))")
    paid = ('/flights/', '/hotels/', '/tp/', '/serpapi/', '/geo/')
    trip = {'from': 'NUE', 'to': 'PMI', 'start': day(30), 'end': day(34), 'adults': 2, 'children': 0, 'currency': 'EUR', 'flex': 0, 'nearby': False}
    cases = [  # tab, extra trip fields, button, what the plan must hold
        ('rt', {}, '#picks [data-stay]', lambda P: P['cities'][0]['code'] == 'PMI' and P['cities'][0]['ci'] == day(31) and P['cities'][0]['co'] == day(34) and P['flights'][0]['ret'] == day(34)),
        ('rt', {}, '#calStays', lambda P: P['cities'][0]['ci'] == day(31) and P['cities'][0]['co'] == day(34) and len(P['flights']) in (1, 2)),
        ('ow', {}, '#picks [data-stay]', lambda P: P['cities'][0]['ci'] == day(31) and P['cities'][0]['nights'] == 4 and not P['flights'][0]['ret']),
        ('ow', {}, '#calStays', lambda P: P['cities'][0]['ci'] == day(31) and P['cities'][0]['nights'] == 4 and len(P['flights']) == 1),
        ('rt', {'to': 'ANY'}, '#anyPicks [data-hotel]', lambda P: P['cities'][0]['code'] == 'PMI' and P['cities'][0]['ci'] == day(30) and P['cities'][0]['co'] == day(34)),
        ('legs', {'legs': [{'from': 'NUE', 'to': 'BCN'}, {'from': 'BCN', 'to': 'NUE'}]}, '#legsPicks [data-legstay]',
            lambda P: [(c['code'], c['ci'], c['co']) for c in P['cities']] == [('BCN', day(30), day(34))] and len(P['flights']) == 2 and P['flightPP'] == 90),
        ('meet', {'to': 'ANY', 'meetFrom': 'STN'}, '#meetPicks [data-meetstay]',
            lambda P: [(c['code'], c['ci'], c['co']) for c in P['cities']] == [('BCN', day(30), day(35))] and P['adults'] == 2 and P['flightPP'] == 100 and len(P['flights']) == 4),
        ('meet', {'to': 'ANY', 'meetFrom': 'STN'}, '#meetList [data-meetstay]', lambda P: P['cities'][0]['code'] == 'BCN' and P['adults'] == 2),
    ]
    for wn in ('desktop', 'phone'):
        for tab, extra, btn, ok in cases:
            ctx, page = new_page(browser, base, WIDTHS[wn], [['heybe.trip', {**trip, 'tripType': tab, **extra}]])
            page.route('**/*', lambda r: r.abort() if any(x in r.request.url for x in paid) else r.fallback())
            page.goto(base + '/index.html')
            page.wait_for_selector('#f button[type=submit]')
            page.evaluate(STAY_MOCK)
            page.click('#f button[type=submit]')
            name = f'🏨 {tab} {btn.split()[0]} @ {wn}'
            try:
                page.wait_for_selector(btn, timeout=8000)
                b = page.locator(btn).first
                b.scroll_into_view_if_needed()
                box = b.bounding_box()
                check(name + ': the button is inside the screen', box and box['x'] >= 0 and box['x'] + box['width'] <= WIDTHS[wn] + 1, box)
                b.click()
                page.wait_for_url('**/hotels.html#stays', timeout=8000)
                P = plan(page)
                check(name + ': opens the stay planner with its place and nights', bool(P) and ok(P), json.dumps(P)[:300])
            except Exception as e:
                check(name + ': opens the stay planner', False, str(e).split('\n')[0])
            check(name + ': no script errors', not page.errors, page.errors[:2])
            ctx.close()


# a tab left open (phone, home-screen app) must not show old prices as live: coming back after a while searches again
def stale_tabs(browser, base):
    day = "n => H.fmt(H.add(new Date(), n))"
    later ="m => { const real = Date.now; Date.now = () => real() + m * 60e3; document.dispatchEvent(new Event('visibilitychange')); }"
    place = lambda i, n: {'id': i, 'name': n, 'country': 'DE'}
    ctx, page = new_page(browser, base, 390)
    page.goto(base + '/bus.html')
    d = page.evaluate(day, 20)
    page.evaluate("b => { H.save('bus', b); }", {'from': place('a', 'Berlin'), 'to': place('b', 'Munich'), 'date': d, 'back': d, 'trip': 'ow', 'flex': 0, 'adults': 1})
    page.reload()
    page.evaluate("""() => { window.asked = 0; FLIX.search = async q => { window.asked++; return [{ dep: q.date + 'T08:00:00+01:00', arr: q.date + 'T15:00:00+01:00',
      mins: 420, price: 30, cur: 'EUR', transfers: 0, seats: 9, modes: ['bus'], fromSt: 'A', toSt: 'B', url: 'https://x.test' }]; }; }""")
    page.click('#f button[type=submit]')
    page.wait_for_selector('#rides .deal')
    n = page.evaluate('window.asked')
    page.evaluate(later, 5); page.wait_for_timeout(400)
    check('bus: back to the tab after 5 minutes: no new search', page.evaluate('window.asked') == n, page.evaluate('window.asked'))
    page.evaluate(later, 11); page.wait_for_timeout(600)
    check('bus: back to the tab after 11 minutes: the prices are asked again', page.evaluate('window.asked') > n, [n, page.evaluate('window.asked')])
    check('stale tabs, buses: no script errors', not page.errors, page.errors[:2])
    ctx.close()

    ctx, page = new_page(browser, base, 390)
    asked = []
    page.route('**/hotels/**', lambda r: (asked.append(1), r.fulfill(json={'ok': True, 'at': int(time.time() * 1000), 'properties': [
        {'name': 'Hotel Sol', 'type': 'Hotel', 'night': 40, 'total': 280, 'rating': 4.1, 'source': 'Booking.com'}]})))
    page.goto(base + '/hotels.html')
    page.fill('#f input[name=city]', 'Palma')
    page.fill('#f input[name=ci]', page.evaluate(day, 20))
    page.fill('#f input[name=co]', page.evaluate(day, 27))
    page.click('#f button[type=submit]')
    page.wait_for_selector('#live .item .amt')
    check('hotels: the line above the places says when their prices were checked', 'prices checked' in page.inner_text('#liveSub'), page.inner_text('#liveSub'))
    n = len(asked)
    page.evaluate(later, 61); page.wait_for_timeout(800)
    check('hotels: back to the tab after an hour: the prices are asked again', len(asked) > n, [n, len(asked)])
    check('stale tabs, hotels: no script errors', not page.errors, page.errors[:2])
    ctx.close()


# a saved price says how old it is; a past stay says so; "over budget" only compares the same currency; the place window says city tax is extra
def saved_prices(browser, base):
    day = "n => H.fmt(H.add(new Date(), n))"
    ctx, page = new_page(browser, base, 390)
    page.route('**/hotels/**', lambda r: r.fulfill(json={'ok': True, 'properties': [{'name': 'Hotel Sol', 'type': 'Hotel', 'night': 40, 'total': 280, 'rating': 4.1, 'source': 'Booking.com'}]}))
    page.goto(base + '/hotels.html')
    page.fill('#f input[name=city]', 'Palma')
    page.fill('#f input[name=ci]', page.evaluate(day, 20))
    page.fill('#f input[name=co]', page.evaluate(day, 27))
    page.click('#f button[type=submit]')
    page.wait_for_selector('#live .item .amt')
    page.locator('#live [data-open]').first.click()
    page.wait_for_selector('dialog[open] .pd-price')
    check('place window: says city tax is not in the price', 'city tax' in page.inner_text('dialog[open] .pd-price'), page.inner_text('dialog[open] .pd-price'))
    page.keyboard.press('Escape')
    page.evaluate("""d => { const now = Date.now(); H.save('hotel', { ...H.load('hotel', {}), budget: '50' }); H.save('shortlist', [
      { id: now - 3 * 864e5, city: 'Palma', name: 'Casa Pound', site: 'Live price', price: 300, nights: 3, cur: 'GBP', ci: d[0], co: d[1], link: 'https://x.test' },
      { id: now, at: now, city: 'Palma', name: 'Casa Past', site: 'Live price', price: 120, nights: 3, cur: 'EUR', ci: d[2], co: d[3], link: 'https://x.test' }]); }""",
      [page.evaluate(day, 20), page.evaluate(day, 23), page.evaluate(day, -5), page.evaluate(day, -2)])
    page.reload()
    page.wait_for_selector('#shortlist .item')
    rows = page.eval_on_selector_all('#shortlist .item', 'els => els.map(e => e.innerText.replace(/\\s+/g, " "))')
    pound = next((r for r in rows if 'Casa Pound' in r), ''); past = next((r for r in rows if 'Casa Past' in r), '')
    check('shortlist: a saved price says how old it is', 'saved 3 days ago' in pound, pound)
    check('shortlist: a stay whose dates have passed says so', 'dates passed' in past, past)
    check('shortlist: "over budget" only when the price is in the budget\'s currency', 'over budget' not in pound, pound)
    check('saved prices: no script errors', not page.errors, page.errors[:2])
    ctx.close()


# Travel ideas: when to travel (quick choices and own dates)
def ideas_when(browser, base):
    ctx, page = new_page(browser, base, 320, height=700)
    page.route('**/flights/explore**', lambda r: r.abort())   # no SerpApi searches from the checks
    page.goto(f'{base}/ideas.html')
    page.wait_for_selector('[data-when="30"].on')
    check('ideas: "Next 30 days" is the default, own dates hidden', page.evaluate("document.querySelector('.idea-dates').hidden"))
    page.click('[data-when="7-15"]')
    check('ideas: a quick choice is pressed and remembered',
          page.evaluate("document.querySelector('[data-when=\"7-15\"]').getAttribute('aria-pressed')==='true' && JSON.parse(localStorage.getItem('heybe.ideas.when')).k==='7-15'"))
    page.click('[data-when="dates"]')
    check('ideas: Pick dates shows the date fields', not page.evaluate("document.querySelector('.idea-dates').hidden"))
    # a wrong pair of dates gets our message, not the browser's own form check
    day = lambda n: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
    page.fill('[name=start]', day(10))                                     # as a person does: the end's calendar now starts after it
    page.evaluate(f"document.querySelector('[name=end]').value = '{day(8)}'")
    page.click('#ideaFrom button.primary')
    page.wait_for_timeout(200)
    toast = page.evaluate("(document.querySelector('.toast') || {}).textContent || ''")
    check('ideas: back before leaving says so', 'after' in toast, toast)
    check('ideas @ 320: no sideways scroll with the date fields open', not page.evaluate('document.documentElement.scrollWidth > innerWidth + 1'))
    check('ideas: no script errors', not page.errors, page.errors[:2])
    ctx.close()


# Hotels: one photo on each place; a tap opens the place window (all photos and details). Made-up places, no real search.
PNG = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010806000000'
                    '1f15c4890000000d49444154789c63f8cfc0f01f0005000201a0f3b3e30000000049454e44ae426082')
PLACE = {'name': 'Hotel Testa', 'type': 'hotel', 'night': 80, 'total': 160, 'rating': 4.2, 'reviews': 300, 'stars': 3, 'link': 'https://hotel.test/',
         'image': 'https://img.test/a.png', 'photos': ['https://img.test/a.png', 'https://img.test/b.png', 'https://img.test/c.png'],
         'gps': {'latitude': 41.9, 'longitude': 12.5}, 'amenities': ['Free Wi-Fi', 'Breakfast'], 'source': 'Booking.com',
         'prices': [{'source': 'Booking.com', 'night': 80}, {'source': 'Expedia', 'night': 84}], 'nearby': [{'name': 'Station', 'how': 'Walking 5 min'}]}


def place_window(browser, base):
    for wn, w in (('desktop', 1280), ('phone 320', 320)):
        ctx, page = new_page(browser, base, w, height=800)
        page.route('https://img.test/**', lambda r: r.fulfill(status=200, content_type='image/png', body=PNG))
        page.route('**/hotels/country**', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true}'))
        page.route('**/hotels/search**', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True, 'properties': [PLACE]})))
        page.route('**/hotels/free**', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"properties":[]}'))
        page.route('**/tp/health', lambda r: r.fulfill(status=200, content_type='application/json', body='{"ok":true,"hotels":true,"freeHotels":true}'))
        page.goto(f'{base}/hotels.html')
        day = lambda n: (datetime.date.today() + datetime.timedelta(days=n)).isoformat()
        page.fill('#f [name=city]', 'Testville'); page.fill('#f [name=ci]', day(30)); page.fill('#f [name=co]', day(32))
        page.click('#f button[type=submit]')
        page.wait_for_selector('#live .pl-photo img', timeout=15000)
        check(f'place window @ {wn}: the place shows its photo and 📷 3', page.locator('#live .pl-photo small').inner_text() == '📷 3')
        page.click('#live .pl-photo')
        page.wait_for_selector('#placeDlg[open] .pd-track img')
        page.wait_for_timeout(450)                                         # the window has slid in
        m = page.evaluate("""() => { const d = document.querySelector('#placeDlg'), t = d.querySelector('.pd-track'), r = d.getBoundingClientRect();
          return { top: d.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 40)), dw: d.clientWidth, tw: t.clientWidth,
                   iw: t.querySelector('img').clientWidth, count: d.querySelector('.pd-count').textContent, right: r.right, bottom: r.bottom,
                   sideways: d.scrollWidth > d.clientWidth + 1 }; }""")
        check(f'place window @ {wn}: on top of everything', m['top'])
        check(f'place window @ {wn}: the photo fills the width (no gap)', m['dw'] == m['tw'] == m['iw'], m)
        check(f'place window @ {wn}: on screen, nothing sideways', m['right'] <= w + 1 and m['bottom'] <= 801 and not m['sideways'], m)
        check(f'place window @ {wn}: counter 1 / 3', m['count'] == '1 / 3', m['count'])
        page.keyboard.press('Escape')
        check(f'place window @ {wn}: Escape closes it', not page.evaluate("document.querySelector('#placeDlg').open"))
        check(f'place window @ {wn}: no script errors', not page.errors, page.errors[:2])
        ctx.close()


# what the "no sideways scroll" checks cannot see: the page clips its overflow, so a card can be cut off without scrolling
CUT_OFF = r"""() => [...document.querySelectorAll('main .card, main .card button, main .card input, main .card select')]
  .filter(e => { const r = e.getBoundingClientRect(); if (!e.checkVisibility() || r.width < 2) return false;
    for (let p = e.parentElement; p && !p.matches('main'); p = p.parentElement) if (/auto|scroll/.test(getComputedStyle(p).overflowX)) return false;
    return r.right > innerWidth + 1 || r.left < -1; }).map(e => e.id || e.className).slice(0, 5)"""

# text on a plain background reads at 4.5:1 or more: muted text, price badges, the chosen day
CONTRAST = r"""() => { const box = document.createElement('div'); document.querySelector('main').append(box);
  box.innerHTML = '<div class="empty">muted</div><table class="matrix"><tr><th class="want" style="background:var(--sand)">wanted day</th></tr></table><div class="st-chip ok"><span class="n">1</span></div>'
    + '<div class="mc-leg"><span class="n">1</span></div><div class="day sel">day</div><div class="day sel low">low day</div>'
    + ['great', 'good', 'fair', 'pricey'].map(k => `<div class="pick"><span class="badge b-${k}">${k}</span></div>`).join('');
  const rgb = c => c.match(/[\d.]+/g).slice(0, 3).map(Number);
  const L = c => { const f = rgb(c).map(x => x / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4); return .2126 * f[0] + .7152 * f[1] + .0722 * f[2]; };
  const low = [...box.querySelectorAll('.empty, .want, .n, .day, .badge')].map(e => { const s = getComputedStyle(e), [x, y] = [L(s.color), L(s.backgroundColor)].sort((p, q) => q - p);
    return [e.className + ' ' + e.textContent, +((x + .05) / (y + .05)).toFixed(2)]; }).filter(x => x[1] < 4.5);
  box.remove(); return low; }"""

NO_LABEL = """() => [...document.querySelectorAll('main input, main select, main textarea')].filter(e => e.checkVisibility()
  && !(e.labels && e.labels.length) && !e.getAttribute('aria-label') && !e.getAttribute('aria-labelledby') && !e.title).map(e => e.id || e.name)"""


def ui_basics(browser, base):
    for w in (312, 320, 390):   # 312: a 320px phone inside the Streamlit app
        ctx, page = new_page(browser, base, w, height=640)
        for pg in PAGES:
            page.goto(f'{base}/{pg}')
            page.wait_for_timeout(300)
            cut = page.evaluate(CUT_OFF)
            check(f'{pg} @ {w}: no card or button cut off at the edge', not cut, cut)
            if w == 390:
                bare = page.evaluate(NO_LABEL)
                check(f'{pg}: every field has a name for screen readers', not bare, bare)
        page.goto(f'{base}/calendar.html')
        short = page.evaluate("""() => { const h = document.querySelector('#hcTitle'); h.textContent = 'September 2026'; return h.scrollWidth - h.clientWidth; }""")
        check(f'calendar.html @ {w}: the month name is shown in full', short <= 1, f'{short}px cut off')
        ctx.close()
    for theme in ('light', 'dark'):
        ctx, page = new_page(browser, base, WIDTHS['desktop'])
        page.add_init_script(f"localStorage.setItem('heybe.theme', '{theme}')")
        page.goto(f'{base}/help.html')
        page.add_style_tag(content='*{transition:none!important;animation:none!important}')
        low = page.evaluate(CONTRAST)
        check(f'{theme} theme: muted text and coloured badges are readable (4.5:1)', not low, low)
        ctx.close()


def main():
    proc, base = start_server()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            pages_load(browser, base)
            flights_form(browser, base)
            search_button_end(browser, base)
            trip_cost(browser, base)
            small_screens(browser, base)
            ui_basics(browser, base)
            broken_storage(browser, base)
            party_words(browser, base)
            dropdowns(browser, base)
            share_menu(browser, base)
            weather_in_chain(browser, base)
            anywhere_choices(browser, base)
            route_tab(browser, base)
            nav_fits(browser, base)
            users_found(browser, base)
            ideas_when(browser, base)
            place_window(browser, base)
            stale_tabs(browser, base)
            saved_prices(browser, base)
            days_off(browser, base)
            stays_everywhere(browser, base)
            if LIVE:
                live_searches(browser, base)
            browser.close()
    finally:
        proc.kill()
    failed = results.count(False)
    print(f'\n{len(results) - failed} passed, {failed} failed' + ('' if LIVE else '  (add --live for real searches)'))
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
