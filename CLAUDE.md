# Upslope

**Names.** "Upslope" is the everyday name: logo, headings, menus, text. "Upslope Snow" is the official name: page titles, search and link previews, README title, footer. Both are set once, at the top of `index.html`. The site used to be called Brr. Only mention Brr to say the name changed. Saved favorites use the key `Upslope`; renaming it resets them.
- The logo is a slope with a ski run down it, colored from a warm village to a cold summit, beside the name in our own font. The symbol is drawn in the header of `index.html`, and `img/icon.svg` and `img/icon.png` are the tab and phone icons. Do not stretch, recolor or flip it. Nothing that looks like a beer brand.
- Footer: "Upslope Snow. Not affiliated with Upslope Brewing Company, Ikon, Epic or any ski resort."

A free website that tells skiers and snowboarders what tomorrow will really feel like on the mountain. It uses machine learning to correct the weather forecast with measurements from real mountain stations.

## What matters, in order
1. **Conditions**: temperature, wind and snow at the village, mid-mountain and summit, hour by hour
2. **What to wear**, in one plain line
3. **Which mountain** looks best

All three should be easy to see on a phone in a few seconds.

## Scope
- **Now:** 24 Colorado mountains, on Ikon, Epic or neither. Left out: Silverton (experts only) and Cuchara, Hesperus, Howelson Hill and Kendall (tiny or rarely open).
- **Next:** Ikon and Epic mountains in other states. Our correction only counts in Colorado until it is tested elsewhere.
- One mountain = one entry in `mountains.json`. Adding one should never need code changes. Afterwards run `python ml/live.py places` for the model, `tools/snow_stations.py` for its nearby snow stations, `tools/drive_times.py` for its drive times, `tools/map_points.py` for its 3D labels, `tools/trails.py`, `tools/trail_places.py` and `tools/forest.py` for its trail map, `tools/stills.mjs` for its pictures, a `webcams` address if the resort has a camera page, `tools/preview.mjs` for its link preview, and `npm run build` for its page.
- **Later, do not build yet:** too cold / good / too hot buttons, AI written morning report, I-70 traffic, crowds, phone app.

## Rules
- Free to host on GitHub Pages. No server, no paid APIs, no secret keys. Open-Meteo is free for non-commercial use only, so no ads or charging.
- Python for data and ML, plain HTML/CSS/JS for the site. One file per page in `pages/`, with the shared pieces in `pages/shared.js`.
- **Every page has a real address** (`mountains/copper-mountain-co/`), saved as its own file so search engines can read it. After changing `index.html`, `pages/text.js`, `tools/how.html` or `mountains.json`, run `npm run build`. The tests fail if you forget. Visitors' browsers still need no build.
- Run `npm test` and `npm run format` before every commit. After changing anything in `ml/`, also run `python -m unittest discover tests`.
- Never show an accuracy claim that did not come from the held-out test.
- Credit Open-Meteo, USDA NRCS and OpenStreetMap. Say the site is not affiliated with Upslope Brewing Company, Ikon, Epic or any ski resort.
- No em dashes in anything written for the site or README.

## How to work with me
Speed first: make sensible choices and keep moving. I want to learn as we go, mostly the ML.
- Comment code thoroughly and explain why, not just what.
- After each ML step, add a short plain-English entry to `LEARN.md`: what we did, why, what could go wrong, and one interview question with its answer.
- Tell me when a result is weak. Do not dress it up.

## Build order
**1. Launch the site (this week).** Start from `index.html`, which already works. Move the mountains into `mountains.json`, cut to the 9 above, and hide the pass and state filters until they are needed. Keep favorites. Publish with GitHub Pages.

**2. Get the data.** For each station, pair the forecast made one day earlier with what was measured.
- Forecast: `previous-runs-api.open-meteo.com/v1/forecast`, variable `temperature_2m_previous_day1`, starts January 2024. Set `elevation` (meters) to the station's height.
- Get all the history available, from January 2024 on.
- **No leakage:** every weather input must be a value that was forecast ahead of time, never what actually happened. Tomorrow's model uses forecasts made one day earlier (`_previous_day1`), day 3 uses three days earlier (`_previous_day3`), and so on. This covers wind, cloud and humidity too, not just temperature.
- Train and test on the 40 stations in `download_first` (`ml/split.json`). Do not look at any 2025-26 result until all 40 have their 2025-26 forecasts.
- Check that each input is really available that way, and drop any that are not. Also check that `temperature_2m_previous_day2` to `_previous_day7` are available.
- Measured: USDA AWDB API, `wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data`, element `TOBS`, duration `HOURLY`.
- Station times are UTC-8 all year. Request the forecast in `Etc/GMT+8` or the hours will not line up.
- Remove broken sensor readings before training.

| Station | ID | Feet | Mountain |
|---|---|---|---|
| Copper Mountain | 415:CO:SNTL | 10,500 | Copper |
| Grizzly Peak | 505:CO:SNTL | 11,110 | A-Basin |
| Lake Eldora | 564:CO:SNTL | 9,700 | Eldora |
| Berthoud Summit | 335:CO:SNTL | 11,300 | Winter Park |
| Dry Lake | 457:CO:SNTL | 8,240 | Steamboat |

These five are the start. Add more Colorado SNOTEL stations, mostly at ski area elevations, so the model learns about mountains instead of memorizing a few stations.

The Aspen mountains have no station within 10 miles. Castle Peak (1326:CO:SNTL) is the closest at about 11. Look for something better, such as Aspen airport records.

**Design pass (after step 2, before step 3).** The feel: a dark map, big clear numbers, simple tabs. Do not copy anyone's layout, logo or branding.
- Use the installed design skills that fit, such as frontend-design and dataviz.
- **Chosen look: "First light"**, the hour before sunrise. Indigo valleys, snowy peaks in pink light, Bricolage Grotesque type, and the best pick as one big name. Keep new work in this style.
- **Home page:** everything at a quick look, phone first. A small "Tomorrow's pick" sits above just the mountain's name, never "X looks best", then temperatures, one line each for snow and wind, what to wear and why it won, and the drive, over our own 3D view (a still picture on phones). The numbers behind the pick sit under "More about this pick".
- **The table on Home shows only six things:** mountain, summit, village, new snow, next 7 days and drive. A tap opens the rest (daily snow bars, gusts, depth, snowpack, pass). Before adding a column, ask if people need it to choose. It starts A to Z with favorites always on top. "~" marks our own snow estimate.
- Never use the Ikon or Epic logos: they are trademarks. How it works is its own page, not on Home. Tomorrow's conditions must show on a phone without scrolling.
- **The pick explains itself:** one line compares it with the runner-up, taken from the real score. The headline and the table must show the same 3 day snow number. Lifts and runs go on the mountain page, not in the table, until most mountains have a source.
- **Big numbers** are the average from 9am to noon. Warnings and clothes use the coldest hour.
- **The drive counts in the ranking**, from Denver unless the person changes it, because most people go up for the day. Times come from `tools/drive_times.py` and are saved in `mountains.json`. Never ask for someone's location unless they choose it, and never send or save it.
- **Never pick a small hill** (under 1,000 ft of rise). It is listed and ranked, but most people would not drive for it.
- **Which pass** (All, Ikon, Epic) limits the pick, the best day, the table and the map.
- **Best day this week** uses the same score for tomorrow and the 5 days after. A later day must be clearly better, and 4 or more days out says to check again.
- **Webcams** are links to the resorts' own pages. Never copy or frame their pictures.
- **Never pick a mountain without snow data** as the best one. Label it "ranked without snow data" in the ranked list on the Map page, and "no data" under New snow in the table.
- **Temperatures** are in Fahrenheit with a °F / °C switch. Work everything out in Fahrenheit and convert only what is shown.
- **Map page:** a dark map of Colorado with every mountain. Crowded ones share a pin that zooms in when tapped. Each marker shows the summit "feels like" number, colored by temperature, and changes with the day. The list sits beside the map on a computer and below it on a phone.
- **Mountain page:** 3D terrain that flies to the mountain, with village and summit labeled with their feels-like temperatures. This is the feature people should remember. Below it: hourly village vs summit chart, wind, snow, what to wear.
- **Tools:** MapLibre GL JS with OpenFreeMap, styled dark. 3D terrain from free elevation tiles with no key, such as AWS Terrain Tiles or Mapterhorn; test which loads faster on a phone. No account, token or paid service. Keep the map style and terrain addresses in one config file.
- Phone first: conditions must be readable in a few seconds without touching the map.
- Load the list first, then the map. If the map fails, the list must still work.
- Create one map and reuse it, so phones stay fast.
- Never rely on color alone. Always show the number too.
- Show the credits required for OpenStreetMap, OpenFreeMap and the terrain source.
- Add a `LEARN.md` entry on how the map and 3D terrain work, with one interview question and answer.

**3. Train the temperature fixer.** Predict the forecast's miss (measured minus forecast).
- Features to try: forecast temperature, wind, cloud, humidity, hour, day of year, elevation. All weather features must be forecast ahead of time (see No leakage in step 2).
- Never use station name or ID as a feature.
- Compare, simplest first: raw forecast, subtracting the average miss, linear regression, gradient boosted trees.
- Split by time, never randomly. Train on January 2024 up to the 2025-26 season, and hold out the whole 2025-26 season as the main test. Look at it once, at the end.
- Be honest that January to March 2026 was already used to get the 2.6 F baseline, so that test is not perfectly untouched.
- Also report results on stations the model never saw, since that is the real question for new mountains.
- Once the model passes, retrain the final version on everything through the 2025-26 season.
- **Untouched test:** score the 2026-27 season live. Lock the model before scoring it. Never train or tune on 2026-27 data, and do not look at those results before the lock.
- Start with tomorrow, then extend to days 2 to 7. Judge each day separately against the normal forecast for that same day.
- Score: average error in degrees F, 8am to 4pm, November to April.
- **Baseline to beat:** about 2.6 F average daytime error (quick check, January to March 2026, 5 stations, 2.4 to 2.8). Subtracting the average miss barely helped, so the model must learn when the forecast misses.
- **Fuller baseline, first 40 stations, training winters only:** 3.27 F in early 2024 and 2.93 F in 2024-25 for tomorrow (never-seen stations 3.45 and 3.23), rising to about 5.4 F at 7 days. Compare models with this, on the same days and stations.
- **Version 2** (`ml/final2.py`) is scored live beside version 1 and never shown to visitors. So is the National Weather Service forecast (`ml/nws.py`), which the How it works page does show.
- Ship it only if it beats the raw forecast on held-out data, one day at a time. A day that does not beat it keeps the normal forecast. If not, say so and write up why.

**4. Put it on the site.** A daily GitHub Action runs the model and saves a small JSON file. Show corrected and original forecasts, plus a page with the real accuracy score, updated daily.
- Always show all 7 days. Days without a proven correction show the normal forecast.
- Show a "give or take" range for each day, based on real past errors for that day.
- Label how certain each one is. The airport check (`ml/villages.py`) found villages less certain than summits, the opposite of what we expected.

## Recent snow
Do not use Open-Meteo's past snowfall. It showed under 0.5" at Steamboat when the snow report said 4" in 3 days.
- Use the resort's own number first. 12 mountains have one: Copper from its own feed, 11 from Ski Run Scraper's `latest-snow.json`. Resorts report 24 and 48 hours, so the third day is that resort's own report from two days earlier. `tools/status.py` refuses a report when the days don't add up, is older than 36 hours, or has a day missing. Aspen's three report no depth. Without a report, estimate from the water gained at SNOTEL stations (`WTEQ`), 10" of snow per 1" of water, averaged over up to three stations within 10 miles, and label it "estimate". Never say 0" if a station gained water. The ranking uses the same number.
- Name the stations.
- Never say "no new snow" unless the stations support it. With no good station, say "no snow reading nearby".

## Do not fall for this: wind
Do not train wind on these USDA stations. At Berthoud Summit the forecast averaged 20 mph and the station measured 3. The likely reason is that these stations sit in sheltered clearings, not that the ridge is calm. A model trained on them would tell people a brutal summit is calm. Show the forecast wind, and only correct it if we find stations on exposed ridges.

## Lifts, runs and resort reports
- Status is a `feed` in `mountains.json`. Copper's own feed is `dor`. Eleven more use `scraper`: the file published by the Ski Run Scraper project (MIT, credited in the footer). I decided to use it on December 27, 2026. We read that one public file, never those resorts' sites. If a resort or the project objects, delete the feed and the map still works.
- Before adding any other feed, read the resort's terms and robots.txt. Never get around a block, use someone else's token, or scrape OnTheSnow.
- The three Aspen feeds stopped in April 2026. `tools/status.py` refuses reports older than 20 hours, so they show nothing until they start again. Eldora, Winter Park, Snowmass, Loveland and the small mountains have no feed.
- `.github/workflows/update.yml` fetches on a schedule and saves to the `data` branch. Visitors' browsers never contact a resort.
- **Trail map:** OpenStreetMap says where a run is, only the resort says if it is open. Closed is thin, gray and dashed, never color alone. A run missing from the report is pale, so it never looks open. After a resort renames runs, `node tools/trail_names.mjs` lists the ones that no longer match. Do not match them by guessing.
- Never guess lift or run status. Show the source name and the time, mark it old after 14 hours (the job runs twice a day), and drop it after a day. Telluride only reports lifts while they turn, so before 9:15am its lifts are "not running now", not closed.
- **Names on the map** come from `tools/trail_places.py`: villages at the foot of a lift, lodges and peaks from OpenStreetMap, bowls from the middle of their own runs. The snow and forest picture comes from `tools/forest.py` (ESA WorldCover). Never place anything by eye.
- **Without signal:** `sw.js` keeps the pages, and any trail map someone has opened. `weather.js` keeps the last forecast, moves it up to today's date, and says when it was saved. Never show a saved forecast without saying so.
- **Saving trail maps:** `pages/save-maps.js` saves a map when it is opened, and all 24 with one button. Say "saved" only when every piece is there. After adding mountains, run `node tools/map_size.mjs` and update the size on the button.
- With a mouse, pointing at a run shows its label. Phones tap.
- Whereweskiing.com is a good source of ideas. Its code is public but has no license, so never copy its code, map data, words or logo.
- The "where am I" button only asks when tapped. The spot stays on the phone.

## Safety
Warn clearly about frostbite-level wind chill and strong gusts. When unsure, do not make it sound warmer or calmer than the forecast. Base frostbite warnings and what to wear on the coldest hour at the village, middle or summit, using whichever forecast feels colder, original or corrected.
