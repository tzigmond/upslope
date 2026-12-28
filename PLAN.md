# Upslope progress

- [x] Renamed from Brr to Upslope, December 27, 2026. Official name: Upslope Snow
- [ ] Before an app, a paid logo or charging money: search "upslope" at uspto.gov and ask a trademark lawyer

The checklist. `CLAUDE.md` holds the rules and the reasons behind them.

## 1. Launch the site
- [x] Move the mountains into `mountains.json` and cut to the 9 Colorado Ikon mountains
- [x] Hide the pass and state filters until they are needed
- [x] Keep favorites
- [x] Check it at phone and desktop width
- [x] Put the code on GitHub
- [x] Turn on GitHub Pages
- [x] Check the live site on a real phone
- [x] Write a short README with credits

- [x] Estimate recent snow from station depth instead of the forecast

## 2. Get the data
- [x] Check which forecast inputs are available 1 to 7 days ahead, and drop the rest
- [x] Pick more Colorado SNOTEL stations, mostly at ski area elevations
- [ ] Look for something closer to the Aspen mountains
- [x] Download both training winters for the 40 stations (99 have arrived, but we use 40)
- [x] Download the 2025-26 forecasts for the 40 stations, needed for the test (2026-27 is never downloaded)
- [x] Line up the hours (stations are UTC-8 all year)
- [x] Remove broken sensor readings (first 40 stations)
- [x] Add a `LEARN.md` entry

## Design pass
- [x] Mock up 2 different looks and choose one from screenshots
- [x] Test which free terrain source loads faster on a phone
- [x] Map style and terrain addresses in one config file
- [x] Home: dark Colorado map with feels-like markers, plus the list
- [x] Mountain page: 3D terrain with village and summit labels
- [x] Below it: hourly chart, wind, snow, what to wear, with room for the packing list after it
- [x] Check that the list still works when the map fails
- [x] Credits for OpenStreetMap, OpenFreeMap and the terrain source
- [x] Add a `LEARN.md` entry on the map and 3D terrain
- [x] Try the 3D map on a real phone

## Home page
- [x] Menu: Home, Map, Mountains, How it works, with room for "Sign in"
- [x] Headline with the reason, favorites, sortable table, 3D preview, how it works
- [x] Still pictures of the 3D view for phones, made by `tools/stills.mjs`
- [x] Say "ranked without snow data", and never make such a mountain the top pick
- [x] Count the drive in the ranking, from Denver unless changed
- [x] Approve the screenshots, then publish
- [x] Name only as the headline, A to Z table, °F / °C switch, no dragging pictures
- [x] "Tomorrow's pick" label, and a °F / °C switch that stays in the corner
- [x] Say why the pick won, explain a village colder than the summit, use one 3 day snow number, and move lifts and runs off the table
- [x] Declutter: six columns, tap a row for the rest, and shorter words up top
- [x] Table: stars with favorites on top, pass, last 3 days and next 7 days of snow as bars

## 3. Train the temperature fixer
- [x] Set aside 2025-26 and three whole groups of stations before training
- [x] Score the raw forecast (first 40 stations)
- [x] Try subtracting the average miss (it did not help)
- [x] Work out terrain features from height data
- [x] Try linear regression (worse than the plain forecast in 2024-25)
- [x] Try gradient boosted trees (better in both winters, also at never-seen stations)
- [x] Test whether adding fall and spring data helps, tuning only on data before 2025-26 (no clear difference for the trees)
- [x] Run the 2025-26 test once, and report unseen stations separately (never-seen: 2.79 F down to 2.51 F)
- [x] Ship tomorrow's correction (also checked at 14 airports and passes: valleys 4.19 F down to 3.63 F, ridges 2.59 F down to 2.16 F)
- [x] Lock the final model (`ml/model_lock.json`, December 27, 2026)
- [x] Repeat for days 2 to 6, judging each day on its own (`ml/ahead.py`, `ml/ahead_test.json`). Days 2, 3, 4 and 6 passed, day 5 did not. Day 7 is skipped because the site never shows it
- [ ] Decide which of those days go on the site. Day 6 got worse in both practice winters, so its pass may be luck
- [x] Retrain on everything through 2025-26, then lock the model (tomorrow only)
- [x] Add a `LEARN.md` entry for each step so far
- [x] Look into why the model runs warm, using only winters before 2025-26 (`ml/lean.py`). The forecast itself changed between winters. Adding the last 30 days' average miss fixes most of it. That is now version 2 (`ml/final2.py`), scored live beside the locked model and not shown to visitors
- [x] Score the National Weather Service forecast live too, on the same hours, adjusted for height (`ml/nws.py`)

## 4. Put it on the site
- [x] GitHub Action that runs the model and saves a small JSON file
- [ ] Check that the action starts by itself on its schedule, now twice a day (as of December 27, 2026 it has only been started by hand)
- [x] Show corrected and original forecasts, with a "give or take" range
- [ ] Show 7 days ahead (the site shows today plus 6 now)
- [x] Show how certain each height is (villages turned out less certain than summits)
- [x] Base frostbite warnings on the colder forecast
- [x] Score 2026-27 live with the locked model, shown on How it works. Counts only days after the lock, scored the evening after

## Code quality
- [x] Tests for the math and the rules, plus a browser check of every page (`npm test`)
- [x] Split the page code into one file per page, and format it
- [x] Preview picture for shared links
- [x] Confirm the tests pass on GitHub after the first push
- [x] Tests for the Python side: lining up hours, cleaning, and scoring

## Resort data
Checked December 27, 2026. Each site's robots.txt and terms were read.
- [x] Copper: open feed, robots.txt allows it, its site links to no terms of use, and it points programs to its snow feed
- [ ] Eldora: the same kind of feed, but its site links to Powdr's terms, which ban automated collection. Ask first
- [ ] Winter Park, Steamboat, A-Basin: Alterra's terms ban bots. Ask first
- [ ] The four Aspen mountains: terms allow personal use only. Ask first
- [x] ski-run-scraper on GitHub: its README says MIT. We read its published file, credit it, and never use its resort access token

## Accounts (after the 2025-26 test, plan only for now)
Optional. The whole site must work without one.
- [ ] Supabase free plan with Google sign-in only, so we never see or store a password
- [ ] Favorites stay saved on the phone. Signing in also copies them to the account and merges the two lists, so nothing is lost.
- [ ] Store as little as possible: favorites and "I run cold / hot". Supabase also keeps the email address from Google.
- [ ] Row level security on every table: people can read and change only their own rows. Test it with two accounts before launch.
- [ ] Only the public Supabase key goes in the site. It is meant to be public, and is only safe because of row level security. The secret key never goes in the repo.
- [ ] A "Delete my account" button that removes the rows and the login. It needs a small Supabase function, because a browser must not hold the key that can delete users.
- [ ] A short privacy page: what is stored, why, where, and how to delete it
- [ ] If Supabase is down or paused, the site carries on with what is saved on the phone. Check the free plan's current limits first, including whether it pauses quiet projects.

## Later
Do not build these yet. The packing list comes first, after the design pass.
- [x] 3D trail map: lifts and runs from OpenStreetMap on the 3D terrain, tap one for its name, difficulty and status. Copper shows open and closed. The other 8 say the status is not available. Names that don't match are in `data/trails/names-to-check.md`
- [x] Packing list: basics plus what the mountain, day and weather call for. Check items off, add your own, share a link. Saved on the device only, no accounts or server
- [ ] I-70 traffic: check whether Colorado's public road data is free to use and works without a server or secret key
- [x] Webcams page: links to each resort's official cameras, plus the state's road cameras. Echo Mountain has none that we found
- [x] Best day this week, on Home and on each mountain's page
- [x] 15 more Colorado mountains, 24 in all, with an All, Ikon, Epic filter
- [x] Private check of yesterday's forecast, on the live job's page on GitHub or with `python ml/live.py report`
- [x] Clearer trail maps for all 24: snow and forest, lift names, villages, lodges, bowls and peaks, a list with search and an Open or All switch
- [x] Open or closed for 9 mountains, 8 of them through Ski Run Scraper
- [x] Works without signal: the last forecast, and any trail map someone has opened
- [x] The week on each mountain's page: temperature, snow and gusts
- [x] With a mouse, pointing at a run or lift shows its name, difficulty and status
- [x] Resorts' own snow numbers for 11 more mountains, Aspen's three included, from Ski Run Scraper's `data/latest-snow.json`
- [x] Say when a trail map is saved for use without signal, and save all 24 with one button
- [x] Lifts, runs, new snow and base at the top of the trail map's list, and heights on the peaks
- [ ] Share button, and how to add the site to a phone's home screen
- [ ] On the mountain: name the nearest run or lift next to the "where am I" dot
- [ ] Whereweskiing's code is public but has no license (checked December 27, 2026), so take ideas only, never code or map data
- [ ] Aspen, Snowmass, Winter Park, Eldora and Loveland still have no open or closed status
- [ ] Best hours to ski. Needs a real source for crowds or traffic first, so the reason is not a guess
- [ ] Drive times to far mountains (Crested Butte, Telluride) look up to an hour too long. Check them against another source
- [ ] The rest of the Ikon mountains, then Epic and the rest of the US. The other 41 are prepared on the local branch `ikon-mountains`; its `IKON.md` lists what to decide first

## Later: a real app
Wanted on the App Store and Google Play, not started.
- [ ] First: a web manifest, so phones can install the site from the browser. Free, and Google Play's route needs it
- [ ] Google Play: wrap the site as it is
- [ ] App Store: needs a Mac build and more than a wrapped website, or Apple can refuse it
- [ ] Before either: a privacy page, and check that Open-Meteo's free plan and Ski Run Scraper's data are fine in a store app

## Not doing for now
Live lift lines and user video clips. Both need lots of users and a server.
