"""Step B, part 2: remove broken readings and pair the rest with forecasts.

    python ml/clean.py                training seasons only, with whatever has arrived
    python ml/clean.py --with-test    also the 2025-26 test, once all 40 stations are in

A reading is never removed for disagreeing with the FORECAST. Those misses are
exactly what the model has to learn, and dropping them would fake a good score.
"""
import json, sys
import numpy as np, pandas as pd
from config import RAW, ROOT, SEASONS, TRAIN_SEASONS

DAY_HOURS = range(8, 17)      # 8am to 4pm, Colorado time
MIN_HOURS = 7                 # a day needs 7 of its 9 ski hours to count
MIN_DAYS = 60                 # a station needs this many ski-season training days


def load_measured(season):
    parts = []
    for f in sorted((RAW / "measured" / season).glob("*.csv.gz")):
        d = pd.read_csv(f, parse_dates=["date"])
        if len(d):
            parts.append(d.assign(station=f.name.split(".")[0]))
    return pd.concat(parts, ignore_index=True).sort_values(["station", "date"], ignore_index=True)


def clean(d, keep):
    """Blank out bad readings. Returns the kept stations and a count for each reason."""
    count, ours = {}, d["station"].isin(keep)
    def drop(name, bad):
        bad = bad & d["value"].notna()
        count[name] = int((bad & ours).sum())
        d.loc[bad, "value"] = np.nan

    d = d.copy()
    count["missing to begin with"] = int((d["value"].isna() & ours).sum())
    # USDA's own marks: edited, estimated, suspect, or no usable profile.
    drop("flagged by USDA", d["qcFlag"].isin(list("EBKXSN")))
    drop("impossible value", ~d["value"].between(-60, 95) & d["value"].notna())
    # A one-hour spike: far from the hour before AND after, in the same direction.
    g = d.groupby("station")["value"]
    back, ahead = d["value"] - g.shift(1), d["value"] - g.shift(-1)
    drop("one-hour spike", (back.abs() > 15) & (ahead.abs() > 15) & (back * ahead > 0))
    # A frozen sensor repeats the same number. Real air does not do that for 12 hours.
    run = (d.groupby("station")["value"].diff() != 0).cumsum()
    drop("stuck for 12+ hours", d.groupby(run)["value"].transform("size") >= 12)
    # Compare each station with the state's middle value at that hour, after
    # allowing for how much warmer or colder that station usually is.
    wide = d.pivot(index="date", columns="station", values="value")
    gap = wide.sub(wide.median(axis=1), axis=0)
    gap = gap - gap.rolling(24 * 30, center=True, min_periods=200).median()
    far = gap.abs().gt(30).stack()
    far = far[far].index
    drop("30+ F off from other stations", pd.MultiIndex.from_frame(d[["date", "station"]]).isin(far))
    return d[ours], count


def arrived(seasons):
    """Stations whose forecasts are complete for every season asked for."""
    have = [{f.name.split(".")[0] for f in (RAW / "forecast" / s).glob("*.csv.gz")} for s in seasons]
    # We train and test on the 40 chosen stations, even if more have been downloaded.
    return set.intersection(*have) & set(json.loads((ROOT / "split.json").read_text())["download_first"])


def load_forecast(season):
    parts = [pd.read_csv(f, parse_dates=["time"]).assign(station=f.name.split(".")[0])
             for f in sorted((RAW / "forecast" / season).glob("*.csv.gz"))]
    return pd.concat(parts, ignore_index=True).rename(columns={"time": "date"})


def add_local_time(d):
    """Data is in UTC-8. Skiers live in Colorado time, which also shifts in spring."""
    local = d["date"].dt.tz_localize("Etc/GMT+8").dt.tz_convert("America/Denver")
    d["hour"], d["month"], d["day"] = local.dt.hour, local.dt.month, local.dt.strftime("%Y-%m-%d")
    d["day_of_year"] = local.dt.dayofyear
    d["ski"] = d["month"].isin([11, 12, 1, 2, 3, 4]) & d["hour"].isin(DAY_HOURS)
    return d


def check_hours(p):
    """If the hours line up, temperature changes match best with no shift at all."""
    best = {}
    for s, g in p.groupby("station"):
        g = g.set_index("date").sort_index()
        f, m = g["temperature_2m_previous_day1"].diff(), g["value"].diff()
        best[s] = max(range(-3, 4), key=lambda k: f.corr(m.shift(k)))
    return pd.Series(best)


if __name__ == "__main__":
    seasons, have = list(TRAIN_SEASONS), arrived(TRAIN_SEASONS)
    if "--with-test" in sys.argv:
        everyone = set(json.loads((ROOT / "split.json").read_text())["download_first"])
        missing = everyone - arrived(SEASONS)
        # The test may be opened once. Refuse while any station is still missing.
        assert not missing, f"{len(missing)} stations are not downloaded yet"
        seasons = list(SEASONS)
    report, pairs = {"stations with forecasts so far": len(have)}, []
    for season in seasons:
        # Clean with ALL stations, so each one is compared with the whole state,
        # then keep the ones whose forecasts have arrived.
        m, count = clean(load_measured(season), have)
        p = m.merge(load_forecast(season), on=["date", "station"], how="inner")
        p = add_local_time(p).assign(season=season)
        fc = [c for c in p if c.endswith("_previous_day1")]
        count["readings"] = len(m)
        count["hours with no forecast"] = int(p[fc].isna().any(axis=1).sum())
        p = p.dropna(subset=["value"] + fc)
        report[season] = count
        pairs.append(p.drop(columns=["qaFlag"]))
    p = pd.concat(pairs, ignore_index=True)

    # Whole days only, so a station that reports only at noon cannot skew the score.
    ski = p[p["ski"]]
    n = ski.groupby(["season", "station", "day"]).size()
    good = n[n >= MIN_HOURS].reset_index()[["season", "station", "day"]]
    train_days = good[good["season"].isin(TRAIN_SEASONS)].groupby("station").size()
    keep = sorted(train_days[train_days >= MIN_DAYS].index)
    good = good[good["station"].isin(keep)]
    p = p[p["station"].isin(keep)].merge(good.assign(full_day=True), on=["season", "station", "day"], how="left")
    p["full_day"] = p["full_day"].eq(True)

    st = pd.read_csv(RAW / "stations.csv")
    st["station"] = st["id"].str.split(":").str[0]
    p = p.merge(st[["station", "name", "lat", "lon", "feet"]], on="station")
    p["miss"] = p["value"] - p["temperature_2m_previous_day1"]

    shift = check_hours(p[p["season"].isin(TRAIN_SEASONS)])
    report["stations kept"] = len(keep)
    report["best hour shift, number of stations"] = {str(k): int(v) for k, v in shift.value_counts().items()}
    for s, g in good.groupby("season"):
        report[s] |= {"calendar days": int(g["day"].nunique()), "first day": g["day"].min(), "last day": g["day"].max(),
                      "stations": int(g["station"].nunique()), "station-days": len(g)}
    p.to_pickle(RAW / "pairs.pkl")
    (ROOT / "data_report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))
