# Brr progress

The checklist. `CLAUDE.md` holds the rules and the reasons behind them.

## 1. Launch the site
- [x] Move the mountains into `mountains.json` and cut to the 9 Colorado Ikon mountains
- [x] Hide the pass and state filters until they are needed
- [x] Keep favorites
- [x] Check it at phone and desktop width
- [x] Put the code on GitHub
- [x] Turn on GitHub Pages
- [ ] Check the live site on a real phone
- [x] Write a short README with credits

- [x] Estimate recent snow from station depth instead of the forecast

## 2. Get the data
- [x] Check which forecast inputs are available 1 to 7 days ahead, and drop the rest
- [x] Pick more Colorado SNOTEL stations, mostly at ski area elevations
- [ ] Look for something closer to the Aspen mountains
- [ ] Download 40 priority stations, then the rest, then the test season (2026-27 is never downloaded)
- [ ] Clean again with every station in before the final training
- [x] Line up the hours (stations are UTC-8 all year)
- [x] Remove broken sensor readings (first 40 stations)
- [ ] Add a `LEARN.md` entry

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
- [ ] Try the 3D map on a real phone

## 3. Train the temperature fixer
- [x] Set aside 2025-26 and three whole groups of stations before training
- [x] Score the raw forecast (first 40 stations)
- [x] Try subtracting the average miss (it did not help)
- [ ] Try linear regression
- [ ] Try gradient boosted trees
- [ ] Test whether adding fall and spring data helps, tuning only on data before 2025-26
- [ ] Run the 2025-26 test once, and report unseen stations separately
- [ ] Decide: does tomorrow's correction ship?
- [ ] Repeat for days 2 to 7, judging each day on its own
- [ ] Retrain on everything through 2025-26, then lock the model
- [ ] Add a `LEARN.md` entry for each step

## 4. Put it on the site
- [ ] Daily GitHub Action that runs the model and saves a small JSON file
- [ ] Show corrected and original forecasts, with a "give or take" range
- [ ] Show 7 days ahead (the site shows today plus 6 now)
- [ ] Label summit corrections as less certain
- [ ] Base frostbite warnings on the colder forecast
- [ ] Accuracy page, scoring 2026-27 live with the locked model

## Later
Do not build these yet. The packing list comes first, after the design pass.
- [ ] Packing list: built from the mountain, day and weather, plus basics like pass, helmet, boots and goggles. Check items off, saved on the phone. A share link gives friends the same list, with no accounts or server.
- [ ] I-70 traffic: check whether Colorado's public road data is free to use and works without a server or secret key
- [ ] Links to each resort's official webcams
- [ ] The rest of the Ikon mountains, then Epic and the rest of the US

## Not doing for now
Live lift lines and user video clips. Both need lots of users and a server.
