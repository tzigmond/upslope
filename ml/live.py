"""Step 4: use the locked model every day, and keep score in public.

    python ml/live.py places     once per new mountain: describe its village and summit
    python ml/live.py report     did we get it right? For us, not the website
    python ml/live.py            twice a day, run by .github/workflows/update.yml

It writes three things into live/, which the workflow keeps on the "data" branch:
  correction.json    degrees to add to tomorrow's forecast, for the website
  guesses/DATE.json  tomorrow's forecast, our version, version 2 and the National
                     Weather Service at 40 stations, saved the evening before, so nobody can change a guess afterwards
  scores.json        how those guesses did once the stations have reported

Winter 2026-27 is only ever scored here. Nothing in this file trains or tunes.
"""
import datetime as dt, hashlib, json, os, sys, urllib.parse
from zoneinfo import ZoneInfo
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "8")
import joblib, numpy as np, pandas as pd
import nws
from clean import MIN_HOURS, add_local_time, clean
from config import INPUTS, ROOT
from download import USDA, get
from train import D1

LIVE = ROOT.parent / "live"
FORECAST = "https://previous-runs-api.open-meteo.com/v1/forecast?"
HOURS = list(range(8, 17))
FREEZE = 16                 # from 4pm the day before, station guesses are saved and never touched again
CHECK = 40                  # hours after a day begins until it is scored: 4pm the day after, so late readings are in
now = dt.datetime.now(ZoneInfo("America/Denver"))
read = lambda p, other: json.loads(p.read_text(encoding="utf-8")) if p.exists() else other


def write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")


def locked_model(name="model"):
    """Refuses to run if the model file is not exactly the one that was locked."""
    lock = json.loads((ROOT / f"{name}_lock.json").read_text())
    assert hashlib.sha256((ROOT / f"{name}.joblib").read_bytes()).hexdigest() == lock["sha256"], "this is not the locked model"
    return joblib.load(ROOT / f"{name}.joblib"), lock


def predict(places, model, lock):
    """Tomorrow's forecast and the model's correction, 8am to 4pm, for each place."""
    day, parts = (now.date() + dt.timedelta(days=1)).isoformat(), []
    for i in range(0, len(places), 20):
        group = places.iloc[i:i + 20]
        join = lambda x: ",".join(map(str, x))
        d = get(FORECAST + urllib.parse.urlencode({
            "latitude": join(group["lat"]), "longitude": join(group["lon"]), "elevation": join((group["feet"] / 3.28084).round().astype(int)),
            "hourly": ",".join(INPUTS + ["temperature_2m_previous_day2"]), "forecast_days": 3,
            "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "precipitation_unit": "inch", "timezone": "Etc/GMT+8"}, safe=","))
        for row, x in zip(group.to_dict("records"), d if isinstance(d, list) else [d]):
            parts.append(pd.DataFrame(x["hourly"]).assign(**row))
    p = pd.concat(parts, ignore_index=True)
    # In training, "previous_day1" meant the forecast made about a day ahead. For
    # tomorrow, today's newest forecast IS the one made about a day ahead.
    p = p.rename(columns={v: v + "_previous_day1" for v in INPUTS})
    p = add_local_time(p.assign(date=pd.to_datetime(p["time"])))
    p = p[(p["day"] == day) & p["hour"].isin(HOURS)].copy()
    # The same feature recipe as load() in train.py.
    for name, x, size in [("hour", p["hour"], 24), ("year", p["day_of_year"], 365.25)]:
        p[name + "_sin"], p[name + "_cos"] = np.sin(2 * np.pi * x / size), np.cos(2 * np.pi * x / size)
    p["changed"] = p[D1] - p["temperature_2m_previous_day2"]
    p["clear_calm"] = (1 - p["cloud_cover_previous_day1"] / 100) * np.exp(-p["wind_speed_10m_previous_day1"] / 5)
    p = p.dropna(subset=lock["inputs"])
    p["add"] = model.predict(p[lock["inputs"]])
    full = p.groupby("place")["hour"].transform("size") == len(HOURS)    # all nine hours, or nothing
    return day, p[full].sort_values(["place", "hour"])


def give_or_take(lock):
    """4 out of 5 misses were smaller than this. Tomorrow's numbers come from the airport
    check (villages.py), because valley towns are much harder to forecast than ridges.
    Mid-mountain uses our never-seen stations, which sit at about that height."""
    v = json.loads((ROOT / "villages_report.json").read_text())
    return lock["give_or_take_f"] | {"1": {"village": v["valley"]["off_by_80pct"], "mid": lock["give_or_take_f"]["1"], "summit": v["ridge"]["off_by_80pct"]}}


def recent_miss(scores, day, days=30, least=10):
    """Version 2 only: how far off it has been lately, before this was added. The same
    rule as recent() in lean.py. Zero until enough days have been scored."""
    first = (dt.date.fromisoformat(day) - dt.timedelta(days=2 + days)).isoformat()
    last = [d["v2_base_lean"] for d in scores["days"] if d["day"] >= first and "v2_base_lean" in d]
    return round(float(np.mean(last)), 2) if len(last) >= least else 0.0


def extras(real, saved):
    """The other forecasts saved for one day, each compared with ours on exactly the same
    hours, so nobody wins by skipping a hard station."""
    out = {}
    for name in ("nws", "nws_raw", "v2", "v2_base"):
        miss = {k: [] for k in ("theirs", "plain", "ours")}
        for place, r in real.items():
            g = saved[place]
            if name in g:
                ok = r.notna().to_numpy()
                for k, guess in (("theirs", g[name]), ("plain", g["forecast"]), ("ours", g["ours"])):
                    miss[k] += list((r.to_numpy() - np.array(guess, dtype=float))[ok])
        if not miss["theirs"]:
            continue
        if name == "v2_base":
            out["v2_base_lean"] = round(float(np.mean(miss["theirs"])), 3)
        else:
            out[name] = {"hours": len(miss["theirs"]), "lean": round(float(np.mean(miss["theirs"])), 3)} | {k: round(float(np.abs(v).mean()), 3) for k, v in miss.items()}
    return out


def score(lock):
    """Scores every saved day that is old enough and has not been scored yet."""
    out = read(LIVE / "scores.json", {"locked": lock["locked"], "days": []})
    done = {d["day"] for d in out["days"]}
    due = [f for f in sorted((LIVE / "guesses").glob("*.json")) if f.stem not in done
           and now >= dt.datetime.combine(dt.date.fromisoformat(f.stem), dt.time(), now.tzinfo) + dt.timedelta(hours=CHECK)]
    # The site and CLAUDE.md define the season as November to April, 8am to 4pm.
    due = [f for f in due if int(f.stem[5:7]) in (11, 12, 1, 2, 3, 4)]
    if not due:
        return out
    st = pd.read_csv(ROOT / "live_stations.csv", dtype={"place": str})
    start = dt.date.fromisoformat(due[0].stem) - dt.timedelta(days=30)
    rows = []
    for i in range(0, len(st), 10):
        for s in get(USDA + "data?" + urllib.parse.urlencode({"stationTriplets": ",".join(st["place"].iloc[i:i + 10] + ":CO:SNTL"), "elements": "TOBS", "duration": "HOURLY",
                                                              "beginDate": f"{start} 00:00", "endDate": f"{now.date()} 23:00", "returnFlags": "true"})):
            for v in (s["data"][0]["values"] if s["data"] else []):
                rows.append({"station": s["stationTriplet"].split(":")[0], "date": v["date"], "value": v.get("value"), "qcFlag": v.get("qcFlag"), "qaFlag": v.get("qaFlag")})
    m = pd.DataFrame(rows).assign(date=lambda d: pd.to_datetime(d["date"]), value=lambda d: d["value"].astype(float)).sort_values(["station", "date"], ignore_index=True)
    m, _ = clean(m, set(st["place"]))                   # the same rules for broken sensors as in training
    m = add_local_time(m.dropna(subset=["value"]))
    m = m[m["hour"].isin(HOURS)]                        # on the day clocks go back, 1am happens twice
    m = m.set_index(["day", "station", "hour"])["value"]
    new = set(st.loc[st["unseen"], "place"])
    for f in due:
        plain, ours, stations, reals = [], [], 0, {}
        saved = json.loads(f.read_text())["places"]
        for place, g in saved.items():
            real = m.get(f.stem, pd.Series(dtype=float)).get(place, pd.Series(dtype=float)).reindex(HOURS)
            if real.notna().sum() < MIN_HOURS:
                continue
            stations += 1
            reals[place] = real
            plain += list((real - np.array(g["forecast"])).dropna()); ours += list((real - np.array(g["ours"])).dropna())
        if stations < 20:
            continue                                    # most stations are silent, so try again later
        a, b = np.abs(plain), np.abs(ours)
        out["days"].append({"day": f.stem, "stations": stations, "hours": len(a), "plain": round(a.mean(), 3), "ours": round(b.mean(), 3),
                            "plain_over5": int((a > 5).sum()), "ours_over5": int((b > 5).sum()), "plain_lean": round(np.mean(plain), 3), "ours_lean": round(np.mean(ours), 3)} | extras(reals, saved))
    out["days"].sort(key=lambda d: d["day"])
    d = pd.DataFrame(out["days"])
    if len(d):
        n = d["hours"].sum(); avg = lambda c: round(float((d[c] * d["hours"]).sum() / n), 2)
        out["total"] = {"days": len(d), "hours": int(n), "plain": avg("plain"), "ours": avg("ours"), "plain_over5": round(d["plain_over5"].sum() / n, 3),
                        "ours_over5": round(d["ours_over5"].sum() / n, 3), "days_better": int((d["ours"] < d["plain"]).sum())}
    for name in ("nws", "nws_raw", "v2"):
        has = [x[name] for x in out["days"] if name in x]
        if has:
            n = sum(x["hours"] for x in has)
            out[name] = {"days": len(has), "hours": n} | {k: round(sum(x[k] * x["hours"] for x in has) / n, 2) for k in ("theirs", "plain", "ours")}
    return out


def report(scores):
    """Did we get it right? A private check for us, one line per day. It shows up on the
    run's own page on GitHub (Actions > Update live data), never on the website.
    Run it here with:  python ml/live.py report"""
    rows = ["## Did we get it right?", "", "Average miss from 8am to 4pm, in degrees F, at our 40 stations.", "",
            "| Day | Normal forecast | Ours | Weather Service | Version 2 | We ran | Closest |", "|---|---|---|---|---|---|---|"]
    for d in sorted(scores["days"], key=lambda d: d["day"], reverse=True)[:14]:
        # The other two are compared on the hours they share with ours, so these can differ a little.
        tried = {"Normal forecast": d["plain"], "Ours": d["ours"]} | {n: d[k]["theirs"] for k, n in (("nws", "Weather Service"), ("v2", "Version 2")) if k in d}
        lean = -d["ours_lean"]                          # saved as measured minus forecast
        cells = [f"{tried[n]:.1f}" if n in tried else "" for n in ("Normal forecast", "Ours", "Weather Service", "Version 2")]
        rows.append(f"| {d['day']} | " + " | ".join(cells) + f" | {abs(lean):.1f} too {'warm' if lean > 0 else 'cold'} | {min(tried, key=tried.get)} |")
    if not scores["days"]:
        rows.append("| none yet | | | | | | |")
    elif t := scores.get("total"):
        rows += ["", f"All {t['days']} days: normal forecast {t['plain']:.2f}, ours {t['ours']:.2f}. Ours was closer on {t['days_better']}."
                 + (" That is too few days to judge by." if t["days"] < 20 else "")]
    text = "\n".join(rows) + "\n"
    print(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
            f.write(text)


def places():
    """Works out the ground shape at each village, middle and summit, from heights only."""
    from terrain import TERRAIN, describe
    def middle(m):
        """The spot between village and summit whose height is closest to halfway up."""
        want = (m["village_ft"] + m["summit_ft"]) / 2
        (a, b), (c, d) = m["village"], m["summit"]
        spots = [(a + (c - a) * k / 20, b + (d - b) * k / 20) for k in range(3, 18)]
        return min(spots, key=lambda s: abs(describe(*s)["ground_m"] * 3.28084 - want)), want
    rows = []
    for m in json.loads((ROOT.parent / "mountains.json").read_text(encoding="utf-8")):
        mid, mid_ft = middle(m)
        for end, spot, feet in (("village", m["village"], m["village_ft"]), ("mid", mid, mid_ft), ("summit", m["summit"], m["summit_ft"])):
            d = describe(*spot)
            # The site asks for weather at one point per mountain, so this does too.
            rows.append({"place": f"{m['name']}|{m['state']}|{end}", "lat": m["lat"], "lon": m["lon"], "feet": feet, **{k: round(d[k], 3) for k in TERRAIN}})
            print(rows[-1]["place"], "listed", feet, "ft, map says", round(d["ground_m"] * 3.28084))
    pd.DataFrame(rows).to_csv(ROOT / "live_places.csv", index=False)


if __name__ == "__main__":
    if "places" in sys.argv:
        sys.exit(places())
    if "report" in sys.argv:                            # the newest scores, straight from GitHub
        sys.exit(report(get("https://raw.githubusercontent.com/tzigmond/upslope/data/scores.json")))
    model, lock = locked_model()
    day, p = predict(pd.read_csv(ROOT / "live_places.csv"), model, lock)
    # If this run fails, the last file stays, and the site ignores it once it is old.
    write(LIVE / "correction.json", {"made": now.isoformat(timespec="minutes"), "day": day, "hours": HOURS, "give_or_take_f": give_or_take(lock),
                                     "add": {k: [round(float(x), 1) for x in g["add"]] for k, g in p.groupby("place")}})
    path = LIVE / "guesses" / f"{day}.json"
    if now.hour >= FREEZE and not path.exists():
        st = pd.read_csv(ROOT / "live_stations.csv", dtype={"place": str})
        _, s = predict(st, model, lock)
        tidy = lambda a: [round(float(x), 1) for x in a]
        saved = {k: {"forecast": tidy(g[D1]), "ours": tidy(g[D1] + g["add"])} for k, g in s.groupby("place")}
        # Two more are saved the same evening, to be scored later. Neither is shown as
        # our forecast, and neither may stop the main guess from being saved.
        lately = None
        try:
            model2, lock2 = locked_model("model2")
            lately = recent_miss(read(LIVE / "scores.json", {"days": []}), day)
            s["v2_base"] = s[D1] + model2.predict(s[lock2["inputs"]])
            for k, g in s.groupby("place"):
                saved[k] |= {"v2_base": tidy(g["v2_base"]), "v2": tidy(g["v2_base"] + lately)}
        except Exception as e:
            print("::warning::version 2 failed:", e)
        try:
            for k, x in nws.tomorrow(st[st["place"].isin(saved)], day, HOURS).items():
                saved[k] |= x
        except Exception as e:
            print("::warning::weather service failed:", e)
        write(path, {"saved": now.isoformat(timespec="minutes"), "model": lock["sha256"][:12], "v2_recent_miss": lately, "places": saved})
    scores = score(lock)
    write(LIVE / "scores.json", scores)
    report(scores)
    print(day, "corrected", p["place"].nunique(), "places; average change", round(p["add"].mean(), 1), "F; guesses saved:", path.exists())
