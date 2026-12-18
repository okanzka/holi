# 🌴 Heybe: holiday planner

A personal trip planner with a holiday look. Pick a week, say how flexible you are, and it finds the cheapest flights, then helps you with hotels.

## What it does

- **Flights**
  - Round trip, one way, or **Anywhere**, on either side (e.g. Nürnberg → anywhere, or anywhere → Nürnberg).
  - Cities, whole countries and 4,000+ airports, with search in English, Turkish or German.
  - **Fare calendar** (Pegasus-style): the lowest fare per day around your chosen date, in a week or month view.
  - **Multi-city** (home → A → B → home) and **? → last stop → home** routes, built from direct flights.
  - **Visa filter** for Turkish passport holders (visa-free, Schengen visa, e-visa, on arrival…), list as of Dec 2026.
  - Airline logos, an airline filter and a "direct flights only" option.
- **Hotels:** shifted stay dates, 7 hotel sites with your dates filled in, and a shortlist with price per night.
- **Stay planner:** press 🏨 on any flight option. You go city by city with 12 or more hostel and hotel suggestions with real prices (Google Hotels via SerpApi, plus a free source that needs no key: Booking.com, Agoda, Trip.com and other rates through Xotelo), pick one per city, and get the total cost of stays + flights.

## Prices

| Source | Airlines | Freshness |
|---|---|---|
| Ryanair public fare finder | Ryanair group | live |
| Google Flights Explore via [SerpApi](https://serpapi.com/google-travel-explore-api) | all airlines (Pegasus, AJet, easyJet, Lufthansa, Air France…), Anywhere searches and Travel ideas: one search per airport (home + the closest big one) | live, kept 1 hour |
| Google Flights via SerpApi | all airlines for one route and date, the 🔴 Live price button | live, kept 1 hour |

Travelpayouts (Aviasales) is turned off: its fares were often days old and already sold out. Google searches stop when fewer than 30 SerpApi searches are left in the month, so hotels and the Live price button keep working.

Always confirm the final price on the booking site. Visa rules change often too, so check with the embassy before you travel.

## Run it

You need [Node.js](https://nodejs.org) 18 or newer. There are no packages to install.

1. *(Optional, for all airlines and hotel suggestions with prices)* Get a free [SerpApi](https://serpapi.com/manage-api-key) key (250 searches a month) and put it in `serpapi.key`. This file is git-ignored and never sent to the browser.
2. *(Hotels without a key)* Without it, the stay planner still shows suggestions from the free source (fewer places, and it takes 10–20 seconds per city).
3. Double-click **`start.bat`** (Windows), or run `node server.js`.
4. The site opens at **http://localhost:8080**.

You can also open `index.html` directly as a file. That works, but only with Ryanair prices.

**How many people visited?** Run `node stats.js` on the computer that serves the site (last 7 days; `node stats.js 30` for 30). It counts people, page views and devices with a random code in a cookie. No names or IP addresses are stored, and days older than 90 are deleted.

## Photos

Each visit shows one of twelve header photos (`js/hero.js`), free to use under the Pexels and Unsplash licences:

- Winter: [snowy forest](https://www.pexels.com/photo/aerial-photography-of-snow-covered-trees-1438761/), [forest hut](https://unsplash.com/photos/M7OXn7bnY4s), [gondolas](https://unsplash.com/photos/wtBsFPbOmKk)
- Spring: [tulip field](https://unsplash.com/photos/hPvjPxqjowo), [cherry tree](https://www.pexels.com/photo/pink-cherry-tree-blooming-on-the-edge-of-a-mountain-road-18189541/), [Cappadocia balloons](https://unsplash.com/photos/HqwxB80Mzjw)
- Summer: [boat](https://unsplash.com/photos/5viXuBrCagg), [beach umbrellas](https://unsplash.com/photos/VKFHp6UQncE), [blue beach](https://unsplash.com/photos/oxle6lKEGhk)
- Autumn: [lake](https://www.pexels.com/photo/bird-s-eye-view-of-lake-3225523/), [forest road](https://unsplash.com/photos/I1ASdgphUH4), [colourful forest](https://www.pexels.com/photo/aerial-view-of-vibrant-autumn-forest-colors-34198388/)
