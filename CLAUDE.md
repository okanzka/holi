# Heybe (holi): project map

Working rules: `Okan.md`. Product context: `PRODUCT.md`. Users' and developers' guide: `README.md`. In-app guide: `help.html`.

## Stack
Static HTML/CSS/vanilla JS, no build step, no npm dependencies. `server.js` (Node ≥ 18) serves the site and proxies the APIs; keys (`serpapi.key`, `*.key`) are git-ignored and never reach the browser.

## Folders
- `*.html`: one page each (`index.html` = Flights, `bus`, `train`, `hotels`, `things`, `ideas`, `calendar`, `daysoff`, `help`). The nav is copied into every page.
- `js/common.js`: shared helpers and price sources; `js/<page>.js`: page code; `js/stays.js`: stay planner.
- `css/style.css`: all styles, light + dark. `icons/`: PWA icons/manifest. `background-image/`: header photos (`js/hero.js`).
- `server.js`: static files + `/flights/live`, `/flights/explore`, `/hotels/*`, `/geo/city`, `/serpapi/usage`. `stats.js`: visit counter (`visits/`, git-ignored).
- `mcp/holi-mcp.js` + `js/assistant-tools.js`: MCP server. `streamlit_app.py`: Streamlit wrapper (no server: Ryanair + Kiwi.com flights, no hotel prices).
- `tests/*.test.js`: unit tests; `tests/browser/run.py`: Playwright browser checks.

## Commands
- Run: `node server.js` → http://localhost:8080 (env: `PORT`, `HOST`, `NO_OPEN`, `SERPAPI_KEY`).
- Test: `npm test` (no npm: `node --test tests/*.test.js`). Browser: `npm run test:browser` (`-- --live` for real searches). Lint: none.
- Deploy: home server clone in `~/heybe`: `git pull && systemctl --user restart heybe`, after every push.

## Conventions
- Live prices only: cached fares (Travelpayouts) were removed; never bring back a cached fare source.
- Free sources first: `KIWI` in `js/common.js` (browser, no key; it must send no Referer or it returns nothing; it blocks headless Chrome, so live checks need a normal user agent). `/flights/live` tries keyless Google, then SerpApi, Scrape.do, HasData (`*.key` files). Explore only when Kiwi fails.
- SerpApi free plan (250/month): Explore stops when fewer than 30 searches are left; hotel Book (`/hotels/go`) below 10; the public link gets 20 new searches an hour (`LINK_PER_HOUR`).
- A new page: add it to the nav of every page, `PAGES` in `streamlit_app.py` and `tests/browser/run.py`, and `help.html`.
- A new feature: update `help.html`, `README.md` and, if it changes pages or sources, `PRODUCT.md`.
- UI checks: phone widths 320–430px and inside the Streamlit bundle.
