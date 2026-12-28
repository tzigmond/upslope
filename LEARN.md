# What I learned building Upslope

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

## 5. Training the first models

**What we did.** We taught models to predict the forecast's miss (measured minus forecast) for tomorrow, 8am to 4pm. The inputs are the forecast itself, the time, the height, and new terrain numbers worked out from height data: is this spot in a dip or on a bump, how far below the ridge is it, how steep is it, and which way does it face?

We trained on one winter and scored the other. We scored "new places" by leaving out whole neighborhoods of stations, because no ski village or summit on our site has a station of its own.

| Average error on new places, 29 stations | Early 2024 | Winter 2024-25 |
|---|---|---|
| Plain forecast | 3.27 F | 2.93 F |
| Straight line, with terrain | 2.91 F | 3.57 F, worse |
| Trees, no terrain | 2.90 F | 2.80 F |
| Trees, with terrain | 2.80 F | 2.77 F |
| **Trees, with terrain, plus fall and spring data** | **2.82 F** | **2.75 F** |

After choosing the last one, we scored the 11 never-seen stations: 2.82 F against 3.45 F in early 2024, and 2.87 F against 3.23 F in 2024-25.

**Why.** Boosted trees are hundreds of tiny flowcharts, each fixing a bit of what the earlier ones got wrong. They can learn "if it is clear, calm and in a dip, then...", which a straight line cannot. The straight line also failed for a simpler reason: early 2024 has no November or December, so it guessed wildly about months it had never seen. Adding fall and spring days mostly cured that. For the trees, those extra days made no clear difference.

**What could go wrong.**
- **It runs too warm in the second winter.** In 2024-25 its predictions were 1.0 F too warm on average, and 1.4 F too warm in November. It learned from early 2024 that the forecast runs cold, and that was no longer true. Too warm is the unsafe direction, so frostbite warnings must keep using the colder forecast.
- **It makes some places worse:** 6 of the 40, by up to 0.5 F.
- **It tried 8 recipes.** The best of 8 always looks a little better than it is. The 2025-26 winter is the fair test.
- **The gain is modest:** about 0.2 to 0.6 F. It helped on 80% of days.

**Interview question.** *Your model is great on a random test split but poor in real use. What might be wrong?*
Leakage between rows that look separate but are not. Two hours of the same day, or two stations under the same storm, are nearly copies. A random split puts one copy in training and the other in the test, so the model is rewarded for memory. Split the way the model will be used: train on the past and test on the future, and hold out whole places if it must work in new ones.

## 6. The real test, used once

**What we did.** We locked the recipe and wrote down the pass mark, then opened winter 2025-26 for the first time. The model had learned from the two earlier winters at 29 stations.

| Tomorrow, 8am to 4pm, average error | Plain forecast | Model | Better by (95% range) |
|---|---|---|---|
| **11 stations it never saw** | 2.79 F | **2.51 F** | 0.28 F (0.21 to 0.36) |
| 29 stations it learned from | 2.58 F | 2.11 F | 0.47 F (0.40 to 0.54) |

The pass mark was that the whole range for the never-seen stations had to be above zero. It is, so tomorrow's correction passes. The first row is the honest one for our site, because no village or summit has a station.

**Why it matters.** The gain is real but small, about 10%. The model does more to prevent bad misses: over all 40 stations, hours that were off by more than 5 F fell from 13.3% to 8.9%. When the forecast was below 10 F, its error fell from 3.2 F to 2.1 F.

**What could go wrong.**
- **It still runs warm.** At the never-seen stations it was 0.5 to 1.3 F too warm in every month. The plain forecast was closer to neutral. Too warm is the unsafe direction, so frostbite warnings must use whichever forecast is colder.
- **It is not better everywhere.** It was worse at 4 of the 40 stations, though only slightly at the two never-seen ones.
- **The stations sit lower than most summits,** so summit corrections are less certain than these numbers.
- **We cannot use this winter as a test again.** Fixing the warm lean now and scoring 2025-26 again would be cheating. The next fair test is 2026-27, scored live.
- January to March 2026 at 5 stations was used early on for a rough baseline, so the winter was not perfectly untouched.

**Interview question.** *Why can you only use a test set once?*
Each time you look at the score and change something, you are fitting to the test a little. After enough tries, something will look good by luck. Decide the model and the pass mark first, look once, and report what you get. If you need to keep trying ideas, do it on separate validation data.

## 7. Locking the model, and checking it where people actually are

**What we did.** We retrained the tested recipe on all three winters at all 40 stations and locked it. The file has a fingerprint (a hash), and the daily job refuses to run if the file changes. Every evening it saves its guesses for tomorrow at the 40 stations. Two days later it checks them against what was measured.

Before shipping, one thing looked wrong: the model wanted to cool some villages by 7 to 11 F in the morning. Our stations are on mountainsides and villages are on valley floors, so the model could have been stretching past what it knew. We tested the same recipe on winter 2025-26 at 14 airports and passes it had never seen.

| Average error | Normal | Model |
|---|---|---|
| 8 valley airports | 4.19 F | **3.63 F** |
| 6 ridges and passes | 2.59 F | **2.16 F** |
| Valley hours it cooled by more than 6 F | 9.64 F | **4.68 F** |

The big cooling was right. Cold air really does pool there.

**What could go wrong.**
- It got worse at Buena Vista (3.64 to 4.03 F).
- Valleys are still hard: 1 forecast in 5 there misses by more than about 6 F.
- The model learned from forecasts made about a day ahead. The website uses the newest one, which can be a few hours fresher.
- If Open-Meteo changes its weather model, our correction could slowly go stale. The live score is how we would notice.

**Interview question.** *Your model does well on the test set. What else do you check before shipping?*
Whether the test set looks like the place it will be used. Ours was all mountainside stations, but half our predictions are for valley towns. So we found separate data for valleys and checked there too. This difference between training and real use is called distribution shift.

## 8. Why search engines could not see our mountains

**What we did.** Every mountain used to live at an address like `/#copper-mountain-co`. Now each has a real page, `/mountains/copper-mountain-co/`, with its own title, description and facts already in the file. Clicking around still swaps the words without reloading, so the 3D map is only made once.

**Why.** Browsers never send the part after a `#` to the server, and search engines ignore it. To Google, all our mountains were one page. That page also arrived nearly empty, because our code filled it in later. Google can run code, but it does so later and not always, and most link previews never do.

**What could go wrong.** The saved pages can fall out of step with the code. One file of text feeds both, and a test fails if the saved pages are old. A page can also be technically perfect and still not rank: new sites with few links often wait months.

**Interview question.** *What is the difference between rendering on the server, in the browser, and ahead of time?*
In the browser, the server sends an empty shell and code fills it in: simple hosting, but slow to first words and weak for search. On the server, every visit builds a full page: always fresh, but you need a server. Ahead of time, you build the pages once and save them: fast and free to host, but only good for things that rarely change. We mix them. Facts about a mountain are saved ahead of time, and tomorrow's numbers are filled in by the browser.

## 9. Sharing a list without a server

**What we did.** The packing list can be shared with a link, and no one signs in. The list itself is written into the link, after a `#`, as short codes: `#pack=2027-01-16.helmet.boots`.

**Why.** We have no server to store lists on, and we don't want one. Browsers keep the part after `#` to themselves and never send it to a website. So a friend's browser can read the list, and we never see it.

**What could go wrong.** Anyone can write a link by hand, so it can't be trusted. Unknown codes are dropped, long text is cut, and words are only ever shown as plain text. If we put them into the page as HTML, someone could send a link that runs their code on our site. That attack is called cross-site scripting. Also, codes must never be renamed, or old links would show the wrong thing.

**Interview question.** *How do you safely show text that came from a stranger?*
Treat it as text, never as code. Put it in with `textContent` instead of `innerHTML`, accept only what you expect, and limit the length. Test it with something nasty, such as `<b>hi</b>`, and check that it shows up as those exact letters.

## 10. Matching names from two sources

**What we did.** The trail map joins two lists. OpenStreetMap knows where each run is. Copper's report knows if it is open. The only link between them is the name, and the names differ: "Oh No (U)" and "Upper Oh No", or "Marvin Garden" and "Marvin Gardens". We clean both names the same way, then look for an exact match. 153 of 171 runs and 23 of 24 lifts matched.

**Why not match names that are only close?** A computer can score how alike two names are, and that would match a few more. But "Upper Far West" and "Lower Far West" are very alike and are different places. A wrong match could send someone to a closed run. A missing match only says "the resort does not list its status". So we choose to miss some.

**What could go wrong.** The resort can rename a run at any time, and it would quietly lose its status. `node tools/trail_names.mjs` lists every name that doesn't match, so a person can look.

**Interview question.** *You are joining two datasets with no shared ID. How do you decide how strict the match should be?*
Compare what each kind of mistake costs. Here a false match is a safety problem and a missed match is a small gap, so we want high precision and accept lower recall. Then measure both, and keep a list of what did not match.

## 11. Testing the code that keeps score

**What we did.** We wrote tests for hour matching, sensor cleaning and scoring. They use made-up readings where we already know the answer. For example, the truth is set to exactly 2 degrees above the forecast, so the score must be exactly 2. Then we broke the real code on purpose in 10 ways, to see if the tests notice.

**Why.** A website bug is easy to see. A scoring bug is not. If hours were off by one, everything would still run and print a believable number, and it would be wrong.

**What we found.** A real bug. On November 1 the clocks go back, so 1am happens twice in Colorado. The live scoring crashed on that day. Also, one of our 10 deliberate mistakes was missed at first, so we added a test for it. And once, all 10 looked "caught" only because the tests were failing already. Always check that the tests pass before you break something.

**Interview question.** *How do you test a machine learning pipeline when you don't know the right answer?*
Make small fake data where you do know it. Test the parts that can be exact: time zones, joins, cleaning rules and the score itself. Then break the code on purpose, and see if a test fails.

## 12. Why the model runs warm

**What we did.** We asked why its predictions come out too warm. We only used the two winters before 2025-26, because that one was already spent as the test. We wrote down four ideas before looking at any result (`ml/lean.py`).

**What we found.** The model is not broken. The forecast it corrects changed. In early 2024 the plain forecast ran 0.5 to 2.0 F too cold, depending on the month. In 2024-25 it was mostly neutral. The model learned "add a bit of warmth" from the first winter and kept doing it in the next, so it ended 0.9 F too warm. In the other direction it ended 1.2 F too cold. So the lean is last winter's average, carried into a winter where it no longer fits.

| Idea | Lean 2023-24 | Lean 2024-25 | Error 2023-24 | Error 2024-25 |
|---|---|---|---|---|
| As it is | +1.22 | -0.94 | 2.82 | 2.75 |
| No time of year | +1.46 | -0.86 | 2.92 | 2.76 |
| Learn the average, not the middle | +1.26 | -0.94 | 2.82 | 2.77 |
| Remove each winter's average first | +1.19 | +0.37 | 2.80 | 2.67 |
| Add the last 30 days' average miss | +0.17 | -0.04 | 2.68 | 2.72 |
| Last two together | +0.17 | +0.04 | 2.66 | 2.68 |

Below 0 means too warm. The last two ideas together nearly remove the lean. They cut the error by 0.16 F in one winter and 0.07 F in the other, which is a small gain.

**What could go wrong.** We compared six versions on the same two winters, so the best one probably looks a little better than it really is. Two winters is also very few when the problem is "winters differ". And the 30 day idea needs fresh station readings every day, so it does nothing in the first weeks of a season. The locked model has not changed. This becomes version 2, and only new days can judge it.

**Interview question.** *Your model was fine last year and is biased this year. What do you check first?*
Check whether the inputs changed, before blaming the model. Here the forecast itself had shifted. This is called drift. Ways to handle it are to learn patterns that do not depend on the yearly average, to correct with recent errors, and to keep watching the live score.

## 13. Scoring a rival model fairly

**What we did.** Every evening we now save two more forecasts next to ours: the National Weather Service's, and our version 2. They are scored on the same stations and the same hours, once the readings arrive.

**Why.** Beating a plain computer forecast is a low bar. People at the Weather Service adjust theirs by hand. If they beat us, we want to know, and the How it works page will say so.

**What could go wrong.** A comparison can be unfair by accident. If one forecast is missing at a hard station, its average looks better, so we only compare hours that both have. And the Weather Service forecasts for a square 1.5 miles wide, at its average height. A station 500 feet higher would make them look wrong when they aren't, so we adjust for height and also keep the unadjusted score. We chose these rules before seeing any result.

**Interview question.** *You have a new model that might be better than the one in use. How do you find out without risking users?*
Run it in the shadows. It makes a prediction every day, the predictions are saved before the answer is known, and nobody sees them. After enough days, compare both on the same cases. This is called shadow testing.

## 14. Correcting days further ahead

**What we did.** We trained a separate correction for each day from 2 to 6 days ahead. Each one learned only from forecasts made that many days early. We chose the recipe on the two training winters, saved the choice, then opened winter 2025-26 once.

**Why separate models.** A forecast made five days early misses in a different way than one made the night before. Training on the wrong kind would teach the wrong lesson.

**What we found,** at the 11 stations the model never saw:

| Days ahead | Normal forecast | Ours | Gain | 95% range | Passes |
|---|---|---|---|---|---|
| 2 | 2.99 | 2.80 | 0.20 | 0.13 to 0.27 | yes |
| 3 | 3.23 | 3.06 | 0.17 | 0.09 to 0.25 | yes |
| 4 | 3.54 | 3.42 | 0.12 | 0.01 to 0.24 | barely |
| 5 | 4.21 | 4.19 | 0.02 | -0.16 to 0.20 | no |
| 6 | 5.11 | 4.87 | 0.24 | 0.05 to 0.46 | yes, but see below |

The gains are small. Most of the miss that far ahead comes from the weather itself being uncertain, and no correction can fix that.

**What could go wrong.** Day 6 passed the test but got worse in both practice winters, so its pass may be luck. With five tests, one lucky or unlucky result is not surprising. The correction also came out warmer than the measurements, by 0.3 to 0.8 F, which was more than the normal forecast on every day. That is the same warm lean as in entry 12.

**Interview question.** *A model passes its final test but failed in practice runs. Do you ship it?*
Not on that alone. One pass can be chance, more so when several models are tested. I would keep it out of sight, score it on new days, and ship it if it keeps winning.
