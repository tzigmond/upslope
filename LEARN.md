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
