"""Step B, part 1: download measurements and forecasts.

    python ml/download.py measured    station temperatures from USDA
    python ml/download.py forecast    old forecasts from Open-Meteo (slow)

Every finished piece is saved, so stopping and restarting loses nothing.
"""
import json, sys, time, urllib.error, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
import pandas as pd
from config import FORECAST_VARS, RAW, SEASONS, TRAIN_SEASONS

USDA = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/"
METEO = "https://previous-runs-api.open-meteo.com/v1/forecast?"


def get(url, tries=8, timeout=60):
    """Fetch JSON, waiting out rate limits and retrying short failures."""
    for n in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=timeout) as r:
                data = json.load(r)
                # Open-Meteo says what each request cost. The free limit is 600
                # a minute, so pausing in proportion keeps us near 450.
                time.sleep(float(r.headers.get("X-RateLimit-Cost") or 0) * 60 / 450)
                return data
        except urllib.error.HTTPError as e:
            body = e.read().decode(errors="replace")[:200]
            if e.code == 429:
                # Over a free limit. The message says which: minute, hour or day.
                if "aily" in body:
                    raise SystemExit("Daily limit reached. Run this again tomorrow.")
                wait = 600 if "ourly" in body else 65
                print("  limit reached, waiting", wait, "s", flush=True)
                time.sleep(wait)
            elif e.code >= 500:
                time.sleep(5 * (n + 1))
            else:
                raise RuntimeError(f"{e.code} {body}")
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            print("  no answer, trying again:", e, flush=True)
            time.sleep(5 * (n + 1))
    raise RuntimeError("gave up on " + url[:120])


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
    df.to_csv(path, index=False)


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


def forecast():
    st = stations()
    # Skip stations with almost no training measurements before asking for forecasts.
    def hours(sid):
        return sum(pd.read_csv(RAW / "measured" / s / (sid.split(":")[0] + ".csv.gz"))["value"].notna().sum() for s in TRAIN_SEASONS)
    st = st[[hours(i) >= 2000 for i in st["id"]]]
    print(len(st), "stations have enough measurements to bother with", flush=True)
    for season, (a, b) in SEASONS.items():
        folder = RAW / "forecast" / season
        folder.mkdir(parents=True, exist_ok=True)
        todo = [r for r in st.itertuples() if not (folder / (r.id.split(":")[0] + ".csv.gz")).exists()]
        # One station at a time. Asking for several at once made the server hang.
        for n, r in enumerate(todo, 1):
            d = get(METEO + urllib.parse.urlencode({
                "latitude": r.lat, "longitude": r.lon,
                # Without the station's own height the forecast is for the wrong altitude.
                "elevation": round(r.feet / 3.28084),
                "hourly": ",".join(FORECAST_VARS), "start_date": a, "end_date": b,
                "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "precipitation_unit": "inch",
                "timezone": "Etc/GMT+8"}))          # UTC-8 all year, same as the stations
            assert d["utc_offset_seconds"] == -8 * 3600
            pd.DataFrame(d["hourly"]).to_csv(folder / (r.id.split(":")[0] + ".csv.gz"), index=False)
            if n % 10 == 0 or n == len(todo):
                print(season, n, "of", len(todo), flush=True)


if __name__ == "__main__":
    RAW.mkdir(exist_ok=True)
    {"measured": measured, "forecast": forecast}[sys.argv[1]]()
