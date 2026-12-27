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
- [ ] Pick more Colorado SNOTEL stations, mostly at ski area elevations
- [ ] Look for something closer to the Aspen mountains
- [ ] Download forecasts and measurements from January 2024 on, keeping 2026-27 out
- [ ] Line up the hours (stations are UTC-8 all year)
- [ ] Remove broken sensor readings
- [ ] Add a `LEARN.md` entry

## Design pass
- [ ] Mock up 2 different looks and choose one from screenshots
- [ ] Test which free terrain source loads faster on a phone
- [ ] Map style and terrain addresses in one config file
- [ ] Home: dark Colorado map with feels-like markers, plus the list
- [ ] Mountain page: 3D terrain with village and summit labels
- [ ] Below it: hourly chart, wind, snow, what to wear
- [ ] Check that the list still works when the map fails
- [ ] Credits for OpenStreetMap, OpenFreeMap and the terrain source
- [ ] Add a `LEARN.md` entry on the map and 3D terrain

## 3. Train the temperature fixer
- [ ] Set aside 2025-26 and a few whole stations before training
- [ ] Score the raw forecast
- [ ] Try subtracting the average miss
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
- [ ] The rest of the Ikon mountains, then Epic and the rest of the US
