"""Tests for the Python side: hour matching, sensor cleaning and scoring.

    python -m unittest discover tests

A mistake in these places would not crash. It would quietly give a wrong accuracy
number, which is worse. Everything here uses made-up readings with a known right
answer, so it needs no internet and never touches the real winters.
"""
import datetime as dt, json, sys, tempfile, unittest
from pathlib import Path
from unittest import mock
from zoneinfo import ZoneInfo
import numpy as np, pandas as pd

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT / "ml"))
import clean, live, nws, train                                               # noqa: E402

DENVER = ZoneInfo("America/Denver")


def readings(days=20, stations=9, start="2025-01-01"):
    """Believable temperatures: a daily wave, shared weather, small differences."""
    t = pd.date_range(start, periods=days * 24, freq="h")
    rng, rows = np.random.default_rng(1), []
    shared = np.cumsum(rng.normal(0, .5, len(t)))
    for s in range(stations):
        v = 20 - s + 8 * np.sin((t.hour - 9) / 24 * 2 * np.pi) + shared + rng.normal(0, .3, len(t))
        rows.append(pd.DataFrame({"station": str(s), "date": t, "value": np.round(v, 2), "qcFlag": "V", "qaFlag": "P"}))
    return pd.concat(rows, ignore_index=True)


class Hours(unittest.TestCase):
    def local(self, *times):
        return clean.add_local_time(pd.DataFrame({"date": pd.to_datetime(list(times))}))

    def test_winter_station_time_is_one_hour_behind_colorado(self):
        d = self.local("2025-01-15 07:00", "2025-01-15 15:00", "2025-01-15 16:00", "2025-01-15 06:00")
        self.assertEqual(list(d["hour"]), [8, 16, 17, 7])
        self.assertEqual(list(d["ski"]), [True, True, False, False])     # 8am to 4pm, both ends counted

    def test_summer_time_moves_it_to_two_hours(self):
        d = self.local("2025-04-01 06:00", "2025-04-01 14:00", "2025-04-01 15:00")
        self.assertEqual(list(d["hour"]), [8, 16, 17])
        self.assertEqual(list(d["ski"]), [True, True, False])

    def test_the_day_changes_at_midnight_in_colorado(self):
        d = self.local("2025-01-15 22:00", "2025-01-15 23:00")
        self.assertEqual(list(d["day"]), ["2025-01-15", "2025-01-16"])

    def test_only_november_to_april_counts_as_ski_season(self):
        d = self.local(*[f"2025-{m:02}-10 11:00" for m in range(1, 13)])
        self.assertEqual(list(d.loc[d["ski"], "month"]), [1, 2, 3, 4, 11, 12])

    def test_a_shift_between_forecast_and_station_is_noticed(self):
        d = readings(stations=1).rename(columns={"value": "true"})
        for shift in (0, 1, -2):
            p = d.assign(value=d["true"], temperature_2m_previous_day1=d["true"].shift(-shift))
            self.assertEqual(clean.check_hours(p.dropna()).iloc[0], -shift, shift)


class Cleaning(unittest.TestCase):
    def setUp(self):
        self.d = readings()
        self.keep = set(self.d["station"])

    def damage(self, station, at, value):
        """Change some of one station's readings. Returns which rows were changed."""
        rows = self.d.index[self.d["station"] == station][at]
        self.d.loc[rows, "value"] = value
        return rows

    def cleaned(self):
        return clean.clean(self.d, self.keep)

    def test_good_readings_are_left_alone(self):
        out, count = self.cleaned()
        self.assertEqual(sum(count.values()), 0, count)
        pd.testing.assert_series_equal(out["value"], self.d["value"])

    def test_each_kind_of_broken_reading_is_removed_and_nothing_else(self):
        bad = {
            "impossible value": self.damage("1", slice(50, 51), -99.9),
            "one-hour spike": self.damage("2", slice(100, 101), 75),
            "stuck for 12+ hours": self.damage("3", slice(200, 215), 21.3),
        }
        flagged = self.d.index[self.d["station"] == "4"][60:63]
        self.d.loc[flagged, "qcFlag"] = "S"
        bad["flagged by USDA"] = flagged
        out, count = self.cleaned()
        for why, rows in bad.items():
            self.assertTrue(out.loc[rows, "value"].isna().all(), why)
            self.assertEqual(count[why], len(rows), why)
        self.assertEqual(out["value"].isna().sum(), sum(map(len, bad.values())))

    def test_eleven_equal_hours_are_kept(self):
        self.damage("3", slice(200, 211), 21.3)
        self.assertEqual(self.cleaned()[1]["stuck for 12+ hours"], 0)

    def test_two_stations_with_the_same_number_are_not_one_long_stuck_run(self):
        self.damage("5", slice(-7, None), 15.0)
        self.damage("6", slice(0, 7), 15.0)
        self.assertEqual(self.cleaned()[1]["stuck for 12+ hours"], 0)

    def test_a_station_far_from_all_the_others_is_removed(self):
        rows = self.damage("7", slice(300, 320), self.d["value"][self.d["station"] == "7"].to_numpy()[300:320] + 45)
        out, count = self.cleaned()
        self.assertTrue(out.loc[rows, "value"].isna().all())
        self.assertGreater(count["30+ F off from other stations"], 10)

    def test_a_fast_but_real_change_is_kept(self):
        # A cold front: 20 degrees colder within an hour, everywhere, and it stays cold.
        late = self.d["date"] >= "2025-01-10"
        self.d.loc[late, "value"] -= 20
        self.assertEqual(self.cleaned()[0]["value"].isna().sum(), 0)

    def test_steep_steady_warming_is_not_a_spike(self):
        # Up 16 degrees an hour, two hours running, at every station. Far from both
        # neighbors, but in opposite directions, so it is a slope and not a spike.
        for start in ("2025-01-10 10:00", "2025-01-10 11:00"):
            self.d.loc[self.d["date"] >= start, "value"] += 16
        self.assertEqual(self.cleaned()[1]["one-hour spike"], 0)

    def test_the_callers_table_is_not_changed(self):
        self.damage("1", slice(50, 51), -99.9)
        before = self.d.copy()
        self.cleaned()
        pd.testing.assert_frame_equal(self.d, before)


class Scoring(unittest.TestCase):
    def test_the_gain_is_the_drop_in_average_error(self):
        days = [f"2025-01-{d:02}" for d in range(1, 21)]
        p = pd.DataFrame({"day": np.repeat(days, 9), "miss": np.tile([4., -4., 2.], 60)})
        g = train.gain(p, pd.Series(np.tile([3., -3., 2.], 60), p.index))
        self.assertAlmostEqual(g["raw"], 10 / 3)
        self.assertAlmostEqual(g["error"], 2 / 3)
        self.assertAlmostEqual(g["better_by"], 8 / 3)
        self.assertTrue(g["low"] <= g["better_by"] <= g["high"])

    def live_score(self, today, silent=0, fewer=0, saved=("2026-12-20",)):
        """Runs the real live scoring on 25 stations. The truth is always exactly 2 degrees
        above the plain forecast, and our version adds 1.5, so the errors are 2 and 0.5."""
        st = [str(300 + i) for i in range(25)]
        d = readings(days=66, stations=25, start="2026-10-20")
        d["station"] = d["station"].map(lambda s: st[int(s)])
        with tempfile.TemporaryDirectory() as folder:
            box = Path(folder)
            local = clean.add_local_time(d.copy())
            local = local[local["hour"].isin(live.HOURS)].set_index(["day", "station", "hour"])["value"].sort_index()
            for day in saved:
                places = {s: {"forecast": [local[day, s, h] - 2 for h in live.HOURS],
                              "ours": [local[day, s, h] - .5 for h in live.HOURS]} for s in st}
                for s in st[:10]:                       # the others only cover 10 stations
                    places[s] |= {"nws": [local[day, s, h] + 1 for h in live.HOURS], "v2_base": [local[day, s, h] - 3 for h in live.HOURS],
                                  "v2": [local[day, s, h] - 1 for h in live.HOURS]}
                live.write(box / "guesses" / f"{day}.json", {"places": places})
            pd.DataFrame({"place": st, "unseen": False}).to_csv(box / "live_stations.csv", index=False)
            # Some stations never report, and some miss the first hours of the day.
            gone = d["station"].isin(st[:silent]) | (d["station"].isin(st[:fewer]) & (d["date"].dt.hour < 11))
            d = d[~gone]

            def usda(url):
                ids = [s for s in st if f"{s}%3ACO%3ASNTL" in url]
                return [{"stationTriplet": f"{s}:CO:SNTL", "data": [{"values": [
                    {"date": str(t), "value": v, "qcFlag": "V", "qaFlag": "P"} for t, v in zip(g["date"], g["value"])]}]}
                    for s, g in d.groupby("station") if s in ids]

            with mock.patch.multiple(live, LIVE=box, ROOT=box, get=usda, now=dt.datetime.fromisoformat(today).replace(tzinfo=DENVER)):
                return live.score({"locked": "test"})

    def test_a_known_miss_gives_the_known_score(self):
        out = self.live_score("2026-12-23T09:00")
        self.assertEqual(out["total"]["days"], 1)
        self.assertEqual(out["days"][0]["hours"], 25 * 9)
        self.assertAlmostEqual(out["total"]["plain"], 2)
        self.assertAlmostEqual(out["total"]["ours"], .5)
        self.assertAlmostEqual(out["days"][0]["plain_lean"], 2)          # measured minus forecast

    def test_others_are_compared_on_the_same_hours_only(self):
        out = self.live_score("2026-12-23T09:00")
        self.assertEqual(out["nws"], {"days": 1, "hours": 90, "theirs": 1, "plain": 2, "ours": .5})
        self.assertAlmostEqual(out["days"][0]["nws"]["lean"], -1)
        self.assertAlmostEqual(out["days"][0]["v2_base_lean"], 3)
        self.assertNotIn("nws_raw", out)

    def test_version_2_only_uses_recent_days_and_waits_for_ten(self):
        day = lambda d, x: {"day": d, "v2_base_lean": x}
        nine = [day(f"2027-01-{d:02}", 2.) for d in range(1, 10)]
        self.assertEqual(live.recent_miss({"days": nine}, "2027-01-15"), 0)
        self.assertEqual(live.recent_miss({"days": nine + [day("2027-01-10", 2.)]}, "2027-01-15"), 2)
        self.assertEqual(live.recent_miss({"days": nine + [day("2027-01-10", 2.), day("2026-11-01", 99.)]}, "2027-01-15"), 2)

    def test_the_weather_service_forecast_is_read_by_local_hour_and_height(self):
        at = lambda d, h, t: {"startTime": f"2027-01-{d:02}T{h:02}:00:00-07:00", "temperature": t, "temperatureUnit": "F"}
        d = {"elevation": {"value": 3000 / 3.28084}, "periods": [at(d, h, 100 * d + h) for d in (15, 16) for h in range(24)]}
        got = nws.read_day(d, "2027-01-16", [8, 9], 4000)
        self.assertEqual(got["nws_raw"], [1608, 1609])
        self.assertEqual(got["nws"], [1604.4, 1605.4])                  # 1,000 feet higher is 3.6 F colder
        self.assertIsNone(nws.read_day(d, "2027-01-17", [8, 9], 4000))

    def test_a_day_is_not_scored_before_late_readings_are_in(self):
        self.assertEqual(self.live_score("2026-12-20T23:00")["days"], [])

    def test_a_day_is_scored_the_evening_after(self):
        self.assertEqual([d["day"] for d in self.live_score("2026-12-21T15:59")["days"]], [])
        self.assertEqual([d["day"] for d in self.live_score("2026-12-21T16:00")["days"]], ["2026-12-20"])

    def test_the_private_report_names_the_closest_forecast(self):
        with mock.patch("builtins.print") as said, mock.patch.dict("os.environ", {"GITHUB_STEP_SUMMARY": ""}):
            live.report(self.live_score("2026-12-23T09:00"))
        self.assertRegex(said.call_args[0][0], r"2026-12-20 \| 2.0 \| 0.5 \| 1.0 .*0.5 too cold \| Ours")

    def test_too_few_stations_means_no_score_yet(self):
        self.assertEqual(self.live_score("2026-12-23T09:00", silent=6)["days"], [])

    def test_a_station_missing_too_many_hours_is_left_out(self):
        self.assertEqual(self.live_score("2026-12-23T09:00", fewer=3)["days"][0]["stations"], 22)

    def test_the_day_the_clocks_go_back_is_scored_too(self):
        # 1am happens twice on November 1, 2026. That used to crash the scoring.
        out = self.live_score("2026-12-23T09:00", saved=("2026-11-01",))
        self.assertAlmostEqual(out["total"]["plain"], 2)

    def test_days_outside_the_season_are_never_scored(self):
        self.assertEqual(self.live_score("2026-12-23T09:00", saved=("2026-10-30",))["days"], [])


class Locked(unittest.TestCase):
    def test_the_model_file_is_the_one_that_was_locked(self):
        _, lock = live.locked_model()
        self.assertEqual(lock["inputs"], [c for c in lock["inputs"] if "station" not in c and c != "id"])

    def test_every_weather_input_was_forecast_ahead_of_time(self):
        lock = json.loads((ROOT / "ml" / "model_lock.json").read_text())
        for c in lock["inputs"]:
            if any(c.startswith(v) for v in train.INPUTS):
                self.assertTrue(c.endswith("_previous_day1"), c)

    def test_a_changed_model_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            box = Path(folder)
            (box / "model.joblib").write_bytes((ROOT / "ml" / "model.joblib").read_bytes() + b"x")
            (box / "model_lock.json").write_text((ROOT / "ml" / "model_lock.json").read_text())
            with mock.patch.object(live, "ROOT", box), self.assertRaises(AssertionError):
                live.locked_model()


if __name__ == "__main__":
    unittest.main()
