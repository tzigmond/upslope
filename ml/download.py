"""Step B, part 1: download measurements and forecasts.

    python ml/download.py measured    station temperatures from USDA
    python ml/download.py forecast    old forecasts from Open-Meteo (slow), 40 stations
    python ml/download.py ahead       the same, made 2 to 7 days ahead (very slow)

Every finished piece is saved, so stopping and restarting loses nothing.
"""
import json, os, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
from config import FORECAST_VARS, INPUTS, RAW, ROOT, SEASONS, TRAIN_SEASONS

USDA = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/"
METEO = "https://previous-runs-api.open-meteo.com/v1/forecast?"
SPENT = {"cost": 0.0}       # how much of today's free limit this run has used


def get(url, tries=8, timeout=60):
    """Fetch JSON, waiting out rate limits and retrying short failures."""
    for n in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as r:
                data = json.load(r)
                # Open-Meteo says what each request cost. The free limit is 600
                # a minute, so each of our two workers stays under 250.
                cost = float(r.headers.get("X-RateLimit-Cost") or 0)
                SPENT["cost"] += cost
                time.sleep(cost * 60 / 250)
                return data
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")[:200]
            if e.code == 429:
                # Over a free limit. The message says which: minute, hour or day.
                if "aily" in body:
                    raise SystemExit("Daily limit reached. Run this again tomorrow.")
                # "Too many concurrent requests" means its queue for us is full, so wait
                # longer each time instead of knocking every minute.
                wait = 600 if "ourly" in body else min(600, 65 * (n + 1)) if "concurrent" in body else 65
                print(" ", time.strftime("%H:%M"), body[24:90], "| waiting", wait, "s", flush=True)
                time.sleep(wait)
            elif e.code >= 500:
                time.sleep(5 * (n + 1))
            else:
                raise RuntimeError(f"{e.code} {body}")
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            print("  no answer, trying again:", e, flush=True)
            time.sleep(5 * (n + 1))
    raise RuntimeError("gave up on " + url[:120])


def save(df, path):
    """Write to a side file, then rename. A half-written file can never be
    mistaken for a finished one, so it is always safe to stop and restart."""
    side = path.with_name(path.name + ".part")
    df.to_csv(side, index=False, compression="gzip")
    os.replace(side, path)


def stations():
    """Every active Colorado SNOTEL station with hourly air temperature."""
    path = RAW / "stations.csv"
    if not path.exists():
        rows = get(USDA + "stations?stationTriplets=*:CO:SNTL&elements=TOBS&durations=HOURLY&activeOnly=true")
        # The hour alignment depends on this, so check it instead of trusting it.
        assert all(r["dataTimeZone"] == -8 for r in rows)
        pd.DataFrame([{"id": r["stationTriplet"], "name": r["name"], "lat": r["latitude"],
                       "lon": r["longitude"], "feet": r["elevation"]} for r in rows]).to_csv(path, index=False)
    return pd.read_csv(path)


def measured_one(job):
    season, sid = job
    path = RAW / "measured" / season / (sid.split(":")[0] + ".csv.gz")
    if path.exists():
        return
    a, b = SEASONS[season]
    q = urllib.parse.urlencode({"stationTriplets": sid, "elements": "TOBS", "duration": "HOURLY",
                                "beginDate": a + " 00:00", "endDate": b + " 23:00", "returnFlags": "true"})
    d = get(USDA + "data?" + q)
    values = d[0]["data"][0]["values"] if d and d[0]["data"] else []
    df = pd.DataFrame(values, columns=["date", "value", "qcFlag", "qaFlag"])
    save(df, path)


def measured():
    st = stations()
    for s in SEASONS:
        (RAW / "measured" / s).mkdir(parents=True, exist_ok=True)
    jobs = [(s, i) for s in SEASONS for i in st["id"]]
    # Four at a time is quick without leaning on a free public service.
    with ThreadPoolExecutor(4) as pool:
        for n, _ in enumerate(pool.map(measured_one, jobs), 1):
            if n % 60 == 0:
                print(n, "of", len(jobs), flush=True)


def forecast_one(job):
    season, r = job
    path = RAW / "forecast" / season / (r.station + ".csv.gz")
    if path.exists():
        return
    a, b = SEASONS[season]
    d = get(METEO + urllib.parse.urlencode({
        "latitude": r.lat, "longitude": r.lon,
        # Without the station's own height the forecast is for the wrong altitude.
        "elevation": round(r.feet / 3.28084),
        "hourly": ",".join(FORECAST_VARS), "start_date": a, "end_date": b,
        "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "precipitation_unit": "inch",
        "timezone": "Etc/GMT+8"}))          # UTC-8 all year, same as the stations
    assert d["utc_offset_seconds"] == -8 * 3600
    save(pd.DataFrame(d["hourly"]), path)


def forecast():
    st = stations()
    st["station"] = st["id"].str.split(":").str[0]
    split = json.loads((ROOT / "split.json").read_text())
    st = st[st["station"].isin(split["group"])]
    first = st[st["station"].isin(split["download_first"])]
    stages = [("first 40", first, TRAIN_SEASONS), ("test season", first, ["test"])]
    for name, group, seasons in stages:
        jobs = [(s, r) for r in group.itertuples() for s in seasons]
        for s in seasons:
            (RAW / "forecast" / s).mkdir(parents=True, exist_ok=True)
        jobs = [j for j in jobs if not (RAW / "forecast" / j[0] / (j[1].station + ".csv.gz")).exists()]
        print(name, "to fetch:", len(jobs), flush=True)
        # Two at a time: more than that and this free server starts to hang.
        with ThreadPoolExecutor(2) as pool:
            for n, _ in enumerate(pool.map(forecast_one, jobs), 1):
                if n % 10 == 0 or n == len(jobs):
                    print(" ", name, n, "of", len(jobs), flush=True)


def ahead():
    """Wind, cloud, humidity and the rest, as forecast 2 to 7 days earlier, 40 stations.

    We already have temperature for those days. A model for day 5 may only see what was
    forecast 5 days earlier, so it needs its own copy of everything else.

    One small file per day ahead, season and station, nearest days first. Stop it at any
    time and run it again: finished files are skipped. It asks one thing at a time,
    because this free server hangs otherwise, and stops at 7,500 of the 10,000 daily
    limit, so people on this network can still open the website.
    """
    st = stations()
    st["station"] = st["id"].str.split(":").str[0]
    first = json.loads((ROOT / "split.json").read_text())["download_first"]
    st = st[st["station"].isin(first)]
    jobs = [(n, s, r) for n in range(2, 8) for s in SEASONS for r in st.itertuples()]
    where = lambda n, s, r: RAW / "ahead" / f"day{n}" / s / (r.station + ".csv.gz")
    todo = [j for j in jobs if not where(*j).exists()]
    print("to fetch:", len(todo), "of", len(jobs), flush=True)
    began = time.time()
    for done, (n, s, r) in enumerate(todo, 1):
        if SPENT["cost"] > 7500:
            raise SystemExit("Stopping here to leave some of today's limit. Run this again tomorrow.")
        names = [f"{v}_previous_day{n}" for v in INPUTS if v != "temperature_2m"]
        d = get(METEO + urllib.parse.urlencode({
            "latitude": r.lat, "longitude": r.lon, "elevation": round(r.feet / 3.28084),
            "hourly": ",".join(names), "start_date": SEASONS[s][0], "end_date": SEASONS[s][1],
            "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "precipitation_unit": "inch",
            "timezone": "Etc/GMT+8"}), timeout=300, tries=60)
        assert d["utc_offset_seconds"] == -8 * 3600
        path = where(n, s, r)
        path.parent.mkdir(parents=True, exist_ok=True)
        save(pd.DataFrame(d["hourly"]), path)
        if done < 4 or done % 10 == 0 or done == len(todo):
            print(time.strftime("%H:%M"), done, "of", len(todo), f"day {n} {s}, {(time.time() - began) / done:.0f} s each, used {SPENT['cost']:.0f} of the limit", flush=True)


if __name__ == "__main__":
    RAW.mkdir(exist_ok=True)
    {"measured": measured, "forecast": forecast, "ahead": ahead}[sys.argv[1]]()
