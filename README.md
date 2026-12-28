# Upslope Snow

What tomorrow will really feel like on the mountain, and what to wear for it.

**Live site: https://tzigmond.github.io/upslope/**

Upslope shows how cold it will feel at the village, mid-mountain and summit, hour by hour, for 24 Colorado ski mountains. It also ranks them by conditions, suggests what to wear, and shows each mountain in 3D.

## Where it stands
Tomorrow's temperatures are corrected by a machine learning model trained on forecasts and real readings from 40 mountain stations. On winter 2025-26, which it had never seen, it cut the average miss from 2.8 to 2.5°F at new stations. The normal forecast is always shown beside it. A GitHub Action updates the correction, the live score, and lift and run status. Progress is in [PLAN.md](PLAN.md).

## Run it yourself
```
python -m http.server 8000
```
Then open http://localhost:8000. There is nothing to install.

## Tests
```
npm test
```
Needs Node 22 or newer and Chrome, with nothing to install. The tests check the wind chill, snow, clothing, warning and ranking rules, then open every page in Chrome with made-up weather. GitHub runs them on every push. `npm run format` tidies the code.

To add a mountain, add an entry to `mountains.json`, then run `python ml/live.py places` for the model, `python tools/snow_stations.py` to find its nearby snow stations, `python tools/drive_times.py` for drive times, `python tools/map_points.py` to place its village and summit on the 3D map, `python tools/trails.py`, `python tools/trail_places.py` and `python tools/forest.py` for its trail map, `node tools/stills.mjs` to take its pictures, `node tools/preview.mjs` for its link preview, and `npm run build` to write its page. `data/all_us_mountains.json` has the rest of the US ready to copy from.

## Credits
- Weather: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0)
- Snowpack, recent snow and station temperatures: USDA NRCS SNOTEL
- Map: [MapLibre](https://maplibre.org/), [OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), data from [OpenStreetMap](https://www.openstreetmap.org/copyright)
- Live comparison: [National Weather Service](https://www.weather.gov/documentation/services-web-api)
- 3D terrain: [Mapterhorn](https://mapterhorn.com/attribution)
- Forest on the trail maps: © [ESA WorldCover](https://esa-worldcover.org/) project 2021, contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover consortium, CC BY 4.0, changed for this map
- Open lifts and runs, besides Copper: [Ski Run Scraper](https://github.com/jacobschulman/ski-run-scraper) by Jacob Schulman, MIT License
- Mountains: [OpenSkiMap](https://openskimap.org/), © OpenStreetMap contributors

Forecasts can be wrong, and exposed ridges are often windier than shown. Upslope Snow is not affiliated with Upslope Brewing Company, Ikon, Epic or any ski resort.
