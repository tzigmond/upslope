# What I learned building Brr

## 1. Choosing the 2 inch cutoff for new snow

**What we did.** Stations measure how deep the snow is, not how much fell. We estimate new snow by adding up the days when the depth went up, but only count a day if it rose 2 inches or more.

**Why.** A depth sensor wobbles even when nothing falls. To see how much, we took stations near our mountains from December 2024 to March 2025 and kept only the dry days, when neither the snow's water content nor the rain and snow gauge went up. On those 1,535 station-days:

| Daily change in depth | Share of dry days |
|---|---|
| No change or a drop | about 97% |
| Up 1 inch | 2.5% |
| Up 2 inches or more | 0.4% |

So a 1 inch rise is often noise, while a 2 inch rise almost never is. At the same time, when the water content clearly went up (0.2 inches or more), the depth rose at least 2 inches on 63% of days.

**What could go wrong.** The cutoff trades one mistake for another. It rarely invents snow, but it misses slow storms that add an inch a day. Snow also packs down while it falls, so the estimate can run low. And "dry" was decided by other sensors at the same station, which have errors of their own.

**Interview question.** *How would you choose a threshold for a noisy sensor?*
Measure the noise first. Find times when you know nothing happened, look at how often the sensor still moves, and pick a cutoff where false alarms are rare enough. Then check the other side: how many real events that cutoff misses. Which mistake matters more depends on the use. Here, telling someone there is fresh snow when there is none is worse than undercounting a light dusting.

## 2. Why cleaning never looks at the forecast

**What we did.** Before training, we remove broken temperature readings: values USDA flagged, impossible numbers, one-hour spikes, sensors stuck for 12 hours, and readings 30 F or more away from what other stations showed. No rule compares a reading with the forecast.

**Why.** It is tempting to say "the forecast said 20 and the station said 45, so the station is broken." But the model's whole job is to learn when the forecast is wrong. If we delete the biggest misses, we delete the best lessons. Worse, we would delete them from the test too, so the score would improve without the model getting any better.

**What could go wrong.** Some broken readings will slip through, because a sensor can be wrong in a believable way. The opposite can happen as well: a real pocket of cold air can look odd next to other stations, so that rule is set wide, at 30 F.

**Interview question.** *You find large outliers in your target variable. Should you remove them?*
Only if you can show they are measurement errors using evidence that does not depend on your model or its baseline. Removing points because the prediction was far off is a form of leakage: it bakes the answer into the data and makes the test look better than real life. Decide the rules before looking at scores, apply the same rules to training and test data, and report how much was removed.

## 3. How the map and the 3D terrain work

**What we did.** The home page has a dark map with a pin for each mountain. Opening a mountain flies the same map into a 3D view, with labels standing on the village and the summit.

**How it works.**
- **Tiles.** The world is cut into small squares, with a new set for every zoom level. The browser only downloads the squares on screen, so a map of the whole planet still loads on a phone.
- **Two kinds of tiles.** Roads, lakes and lifts arrive as shapes (vector tiles from OpenFreeMap), so we choose the colors ourselves. Ground height arrives as pictures (from Mapterhorn), where each pixel's color is a code for a height: `red * 256 + green + blue / 256 - 32768` meters.
- **3D.** MapLibre turns those heights into a mesh, like a sheet draped over the mountains, and the phone's graphics chip draws it. The pink light is the same height data again: steep ground facing the rising sun gets the light color, and ground facing away gets the dark one.
- **Where the labels go.** We knew how high each village and summit is, but not where. Ski lifts start at the village and end near the summit, so we looked up the height of both ends of every lift nearby and kept the best matches. All 18 points landed within about 105 feet of the known heights.
- **Keeping it fast.** The list comes first and the map second. There is only ever one map, and the 3D is switched off on the home page.

**What we measured.** On a simulated slow phone, the numbers appeared after about 1.2 seconds and the full 3D view after about 7.5. The other free height source, AWS Terrain Tiles, took about 8.5. That is only three clean runs each on one computer, so it is a hint, not proof.

**What could go wrong.** The map depends on three free services that could slow down or disappear, so their addresses sit in one file, and the page works without them. The ground is drawn 25% taller than it is, so slopes look steeper than real life. This is scenery, not a tool for judging terrain.

**Interview question.** *Your page needs a heavy component, like a 3D map. How do you keep the page fast?*
Decide what the visitor came for and send that first. Here it is a few numbers, so the list never waits for the map. Load the heavy part afterwards, make it once and reuse it, and turn off what is not on screen. Then plan for it to fail: block it on purpose and check the page still does its job. Measure on a slow phone, not on your own laptop.

## 4. Setting the bar: how good is the plain forecast?

**What we did.** Before training anything, we scored the plain forecast on 40 stations, 8am to 4pm, in the two training winters. Then we tried the simplest possible fix: work out the forecast's average miss in one winter and subtract it in the other.

| Tomorrow's forecast, average error | Early 2024 | Winter 2024-25 |
|---|---|---|
| Plain forecast | 3.27 F | 2.93 F |
| Minus its average miss | 3.27 F | 3.10 F |
| Minus its average miss for each hour | 3.25 F | 3.14 F |

These are the stations the model may learn from. On the never-seen ones the plain forecast missed by 3.45 F and 3.23 F. In 2024-25 the error grew from about 2.9 F one day ahead to 5.4 F seven days ahead.

**Why.** A model score means nothing by itself. "Off by 2.8 F" is good only if the free forecast is worse than that. The simple fix failed for a reason worth knowing: in early 2024 the forecast ran 1.3 F too cold on average, and the next winter it had no average miss at all. Last year's correction was wrong for this year.

**What could go wrong.** The forecast itself changes as weather services update their models, so the model may learn habits that no longer exist. One sign of that: in February and March 2024, the forecast made one day ahead was worse than the one made two days ahead. Also, 278 days is not many, and 40 stations under the same storm are closer to one lesson than to 40, so the error ranges are worked out by redrawing whole days, not single readings.

**Interview question.** *Why build a baseline before a machine learning model?*
It tells you whether the model earns its place. A baseline is cheap, hard to get wrong, and shows how much room there is to improve. It can also expose problems in the data before a complex model hides them. If a fancy model cannot clearly beat the simple one on data it has not seen, ship the simple one.
