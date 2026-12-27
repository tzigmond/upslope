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
