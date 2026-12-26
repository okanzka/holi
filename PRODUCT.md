# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Today: the owner and people close to them, living in Germany (default home airport Nürnberg), holding Turkish passports, planning short holidays on a budget with flexible dates. Since Dec 2026 the site is also reachable through a public link, so every surface must make sense to a first-time visitor who does not know the owner's habits.

## Product Purpose
Heybe ("saddlebag") packs a whole holiday plan into one place: pick a week, say how flexible you are, find the cheapest flights (including "Anywhere"), add stays city by city, and see the real total. Success = the visitor leaves with a concrete, bookable trip and its total cost, then books on the airline or hotel site.

## Positioning
Three things together that neighbouring tools do not combine:
- Flexible dates (± up to 4 days) and "Anywhere" on either side of the route, with a per-day fare calendar.
- Visa awareness for Turkish passport holders (visa-free, Schengen visa OK, e-visa, on arrival, required).
- Flight + stay total: multi-city and "? → last stop → home" routes, a stay planner per city, buses and trains added to one trip cost.

Heybe is not a booking site: it compares and links out to booking sites with dates filled in.

## Operating Context
- Pages: Flights = home (trip form shared across pages; tabs Round trip, One way, Multi-city, ? → last stop → home/B, Build a route, Meet up, My flights; best deals, every destination, fare calendar, date grid, detail with booking links and the Live price button), Buses (FlixBus), Trains (Transitous timetables, FlixTrain prices, DB links), Hotels (stay dates, live places on a map, country compare, 7 hotel sites, shortlist, trip cost), Stay planner (from 🏨 on any flight), Things to do, Travel ideas, Calendar (Bavaria + Türkiye holidays, own plans), Days off (any country's public holidays, by state where they differ, joined with weekends into long breaks for the fewest leave days, then flights for those dates), How to use.
- Runs via `node server.js` at http://localhost:8080, on the owner's home server (public link), or inside a Streamlit wrapper; can also open as a file. Without the server (file, Streamlit): flights still show every airline (Ryanair + Kiwi.com); no hotel prices or Google Flights check.
- Price sources, live only, free first: Ryanair public fare finder; Kiwi.com GraphQL (every other airline on every flight tab, multi-city legs included; free and keyless, from the browser; one-booking trips with at most 1 stop); Google Flights without a key for one date pair (server, asked when a date pair opens), then SerpApi, Scrape.do, HasData as paid backups; Google Flights Explore via SerpApi only when Kiwi does not answer (250 searches a month, stops below 30 left); Google Hotels via SerpApi (Book finds a place's cheapest offer: one search, stops below 10 left; the public link gets 20 new searches an hour) and Xotelo (free); FlixBus/FlixTrain. Cached fares (Travelpayouts/Aviasales) were removed in Dec 2026 (stale, sold-out fares).
- Used on desktop and iPhone (Safari and the Streamlit app); installable as a home-screen app (PWA).

## Capabilities and Constraints
- Plain static HTML/CSS/vanilla JS, no build step, no npm dependencies; Node ≥ 18 server for API proxying (keys never reach the browser). JS reads class names and DOM ids, so markup contracts must be preserved.
- Everything the visitor types stays in localStorage; no accounts. The visit counter stores only a random cookie code, no names or IPs.
- Share messages (WhatsApp, copy, share sheet) are in Turkish. The share menu also adds the trip to a calendar (.ics file or a Google Calendar link), text in Turkish too.
- Prices are indicative; final price must be confirmed on the booking site. Visa list is as of Dec 2026 and must be checked with the embassy.

## Brand Commitments
- Name: "heybe" (lowercase wordmark). Interface language: English (search accepts English, Turkish, German).
- Logo: a red backpack (inline SVG `.logo-mark` in every page's nav, same mark in `icons/`). Header: one of twelve seasonal photos per visit.

## Evidence on Hand
Real data: live fares, 4,000+ airports, airline logos, country flags, visa list, weather and sea temperature (Open-Meteo), public holidays (Nager.Date, 200+ countries; Türkiye from Diyanet), sights (Wikidata/OpenStreetMap). No testimonials, user counts, press or partner claims exist; do not invent them.

## Product Principles
1. The total trip, not the cheapest single ticket: always lead toward a bookable plan with a total.
2. Honest prices: show source and freshness, never imply a price is guaranteed.
3. Flexibility is the default mode: dates and destinations are ranges, not fixed points.
4. Built for one traveller's real situation (home airport, passport) first, legible to strangers second.

## Accessibility & Inclusion
Must work well on iPhone Safari (no sideways panning, no input zoom) and respect reduced motion. No further standard established.
