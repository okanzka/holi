# 🌴 Heybe: holiday planner

A personal trip planner with a holiday look. Pick a week, say how flexible you are, and it finds the cheapest flights, then helps you with buses, trains, hotels, sights and days off. The in-app guide is **🧭 How to use** (`help.html`).

## What it does

- **✈️ Flights** (home page, `index.html`)
  - Round trip, one way, or **🌍 Anywhere**, on either side (e.g. Nürnberg → anywhere, or anywhere → Nürnberg).
  - Cities, whole countries and 4,000+ airports, with search in English, Turkish or German.
  - **Fare calendar** (Pegasus-style): the lowest fare per day around your chosen date, in a week or month view, plus a date grid of departure/return pairs.
  - **Multi-city** (home → A → B → home), **? → last stop → home** and **? → last stop → B** routes, built from direct flights.
  - **🗺️ Build a route**: your own stops in order (or any order), each a city, a country or Anywhere, with its own nights.
  - **👥 Meet up**: two people from two cities find a place both reach by direct flight (in a city, a country or anywhere), with what each city pays.
  - **✈️ My flights**: the direct flights you choose, in order; gaps are covered by train or bus.
  - **Visa filter** for Turkish passport holders (visa-free, Schengen visa, e-visa, on arrival…), list as of Dec 2026.
  - **Weather** on your dates (forecast, or the typical weather of the last 3 years) and 🌊 sea temperature for beach places.
  - Airline logos, an airline filter, "direct flights only", nearby airports, and a **trip budget** (flight + stay as one total).
  - **🔗 Share**: a ready Turkish message for WhatsApp, copy, or the phone's share sheet.
  - **📅 Add to calendar** (in the share menu): a calendar file (.ics) with every flight at the airports' local times and every stay as all-day days, or one Google Calendar event for the whole trip.
  - Each Flights tab keeps its own search.
- **🚌 Buses:** live FlixBus prices, one way or round trip, cheapest day strip, Anywhere from your city.
- **🚆 Trains:** timetables and changes across Europe (Transitous), live FlixTrain prices (also for Anywhere), *Check price* opens Deutsche Bahn with everything filled in.
- **🏨 Hotels:** shifted stay dates, live places with prices on a map (each with a photo; a tap opens its window with up to 8 photos, the price on each site, rating, amenities, check-in times and what is nearby; **Book** opens the cheapest offer straight on its booking site), a country search that compares its cities, 7 hotel sites with your dates filled in, a shortlist, and the **🧾 trip cost** (stays + flights + buses and trains you added + anything else).
- **Stay planner:** press 🏨 on any flight option, in every Flights tab (round trip and one way, the fare calendar, Anywhere, multi-city, My flights, Meet up with one place for both). You go city by city with 12 or more hostel and hotel suggestions with real prices (Google Hotels via SerpApi, plus a free source that needs no key: Booking.com, Agoda, Trip.com and other rates through Xotelo) on a list and a map, pick one per city, get the total of stays + flights, and book everything one by one or at once.
- **🎟️ Things to do:** the top 10 sights of every city in your trip (Wikidata, with OpenStreetMap as a fallback), with Wikipedia and Google Maps links.
- **✨ Travel ideas:** the 6 best round trips from your airport, one country each: in the next 30 days (2–7 nights), or inside days you choose (next 7, in 7–15, in 15–30, or your own dates up to 30 days apart). **Nights** sets the shortest stay: 2+ by default (no 1-night hops), 3+, 4+, 5+, 7+ or any.
- **📅 Calendar:** public holidays in Bavaria and Türkiye (full days off only, Bayram dates through 2030) and your own plans and days off.
- **🏖️ Days off:** the public holidays of any country, and of your state where they differ (Germany, Austria, Switzerland, Spain, the UK, the US…), joined with weekends into long breaks: for every number of leave days the longest break, the best value marked, +1/+2 extra days at either end, flights out the evening before, then *Find flights* with those dates or add the break to your calendar.
- Light and dark mode, and it installs on a phone's home screen (PWA).

Everything you type stays in your browser (localStorage). There are no accounts.

## Prices

| Source | What | Freshness |
|---|---|---|
| Ryanair public fare finder | Ryanair group, every day around your dates | live |
| Kiwi.com (the GraphQL API its website uses; free, no key, works in the browser) | every other airline (Pegasus, Wizz Air, easyJet, SunExpress, Lufthansa…): Anywhere and country searches, the fare calendar, Travel ideas, the direct legs of Multi-city, ? → last stop, Build a route, Meet up and My flights (asked without the Ryanair group, so "Without Ryanair" works there), the MCP tools. Only one-booking trips with at most 1 stop: no self-transfer, no airport change, no bag re-check, no hidden-city tricks. Ryanair's own price wins for Ryanair flights | live, kept 10 minutes |
| Google Flights Explore via [SerpApi](https://serpapi.com/google-travel-explore-api) | all airlines for Anywhere searches and Travel ideas, only when Kiwi.com does not answer: one search per airport (home + the closest big one) | live, kept 1 hour |
| Google Flights, free (no key) | all airlines for one route and date: asked by itself when you open a date pair, one request at a time; after 3 failures in a row it rests 30 minutes | live, kept 1 hour |
| Google Flights via SerpApi, [Scrape.do](https://scrape.do/documentation/google-scraper-api/flights/), [HasData](https://hasdata.com/apis/google-flights-api) | the 🔴 Live price button, shown only when the free check fails, in this order; Scrape.do and HasData only with a key in `scrapedo.key` / `hasdata.key` and only within their free credits (100 and 66 searches a month, counted by the server) | live, kept 1 hour |
| Google Hotels via SerpApi, Xotelo (free) | stays in the Hotels page and the stay planner | live |
| FlixBus, FlixTrain | buses and trains | live |

Cached fares (Travelpayouts/Aviasales) were removed: they were often days old and already sold out. Free sources come first everywhere: SerpApi is used for flights only when Kiwi.com or free Google Flights do not answer. Explore searches stop when fewer than 30 SerpApi searches are left in the month, so hotels keep working. **Book** on a Google Hotels place uses one search to find its offers (the same place again within an hour is free); below 10 left it opens the place on Google Hotels instead. The same search asked again while it runs costs one search, and visitors through the public link get at most 20 new Google searches an hour (`LINK_PER_HOUR` in `server.js`). The badge at the top right shows the searches used this month.

Other free services, no key needed: Nager.Date (public holidays of 200+ countries and their states), Open-Meteo (weather, sea temperature), Transitous (train times), Wikidata and OpenStreetMap (sights, city centres), MapLibre with OpenFreeMap (maps).

Always confirm the final price on the booking site. Visa rules change often too, so check with the embassy before you travel.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer. There are no packages to install.

1. *(Optional, for hotel suggestions with prices and as a flight backup)* Get a free [SerpApi](https://serpapi.com/manage-api-key) key (250 searches a month) and put it in `serpapi.key`. More flight backups, also free: a [Scrape.do](https://scrape.do) token in `scrapedo.key`, a [HasData](https://hasdata.com) key in `hasdata.key`. These files are git-ignored and never sent to the browser.
2. *(Hotels without a key)* Without it, the stay planner still shows suggestions from the free source (fewer places, and it takes 10–20 seconds per city).
3. Double-click **`start.bat`** (Windows), or run `npm start` / `node server.js`.
4. The site opens at **http://localhost:8080**.

You can also open `index.html` directly as a file. Flights still show every airline (Ryanair and Kiwi.com); hotel prices and the Google Flights check need the server.

**Server settings** (environment variables): `PORT` (default 8080), `HOST` (default 127.0.0.1; use 0.0.0.0 to serve your network), `NO_OPEN=1` (don't open a browser), `SERPAPI_KEY`, `SCRAPEDO_KEY`, `HASDATA_KEY` (instead of the `.key` files), `NO_GFREE=1` (no free Google Flights), `VISITS_DIR` (where the visit counter writes).

**Share it from your PC:** `start-public.bat` starts the server and a Cloudflare quick tunnel (`winget install --id Cloudflare.cloudflared -e` once). It prints a `https://….trycloudflare.com` address that changes every time.

**Run it on a home server:** clone the repo, copy `serpapi.key`, and run `node server.js` with `HOST=0.0.0.0 NO_OPEN=1` as a service (e.g. a systemd user unit). Update with `git pull` and a restart.

**Streamlit:** `streamlit run streamlit_app.py` (needs `pip install -r requirements.txt`) shows the pages inside one Streamlit app. There is no server there: flights still show every airline (Ryanair and Kiwi.com), hotel prices need the server. A new page must be added to `PAGES` in `streamlit_app.py`.

**How many people visited?** Run `node stats.js` on the computer that serves the site (last 7 days; `node stats.js 30` for 30). It counts people, page views and devices with a random code in a cookie. No names or IP addresses are stored, and days older than 90 are deleted.

## Use it from an AI assistant (MCP)

`mcp/holi-mcp.js` is an MCP server (stdio, no packages) with Heybe's tools: `search_airports`, `find_deals`, `route_calendar`, `find_multi_city`, `get_my_trip` and `make_links`. Add it to Claude Code with:

```
claude mcp add holi -- node <path>/mcp/holi-mcp.js
```

It reads the same keys as `server.js`. Optional: `HOLI_CURRENCY` (default EUR), `HOLI_ADULTS` (default 1).

## Tests

- `npm test`: unit tests (`node --test`, no packages). On a machine without npm: `node --test tests/*.test.js`.
- `npm run test:browser`: browser checks for every page on desktop, tablet and phone (Playwright for Python: `pip install playwright` and `python -m playwright install chromium` once). Add `-- --live` for real searches (slower, needs internet).

## Project layout

| Path | What |
|---|---|
| `*.html` | one file per page: `index.html` (Flights), `bus`, `train`, `hotels`, `things`, `ideas`, `calendar`, `daysoff`, `help` |
| `css/style.css` | all styles, light and dark |
| `js/common.js` | shared helpers: airports search, price sources (Ryanair, Kiwi.com, Google Flights, FlixBus, Transitous), multi-city, trip cost, share, add to calendar, quota badge |
| `js/<page>.js` | the code for each page; `stays.js` stay planner, `budget.js` Anywhere trip budget, `visa.js`, `weather.js`, `hero.js` header photos |
| `js/airports.js`, `data/db-stations.json` | airports and Deutsche Bahn station numbers |
| `server.js` | static files + API proxy (SerpApi, Xotelo, OpenStreetMap), keys stay here |
| `stats.js`, `visits/` | visit counter and its log (git-ignored) |
| `mcp/`, `js/assistant-tools.js` | MCP server and its tools |
| `streamlit_app.py` | Streamlit wrapper |
| `tests/` | unit tests; `tests/browser/run.py` browser checks |
| `icons/` | app icons and the PWA manifest |
| `background-image/` | header photos |

## Photos

Each visit shows one of twelve header photos (`js/hero.js`), three per season, free to use under the Pexels and Unsplash licences:

- Winter: [snowy forest](https://www.pexels.com/photo/aerial-photography-of-snow-covered-trees-1438761/), [forest hut](https://unsplash.com/photos/M7OXn7bnY4s), [gondolas](https://unsplash.com/photos/wtBsFPbOmKk)
- Spring: [tulip field](https://unsplash.com/photos/hPvjPxqjowo), [cherry tree](https://www.pexels.com/photo/pink-cherry-tree-blooming-on-the-edge-of-a-mountain-road-18189541/), [Cappadocia balloons](https://unsplash.com/photos/HqwxB80Mzjw)
- Summer: [boat](https://unsplash.com/photos/5viXuBrCagg), [beach umbrellas](https://unsplash.com/photos/VKFHp6UQncE), [blue beach](https://unsplash.com/photos/oxle6lKEGhk)
- Autumn: [lake](https://www.pexels.com/photo/bird-s-eye-view-of-lake-3225523/), [forest road](https://unsplash.com/photos/I1ASdgphUH4), [colourful forest](https://www.pexels.com/photo/aerial-view-of-vibrant-autumn-forest-colors-34198388/)
