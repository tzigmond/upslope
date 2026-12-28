"""The National Weather Service's own hourly forecast, to score beside ours.

    python ml/nws.py        once: find which forecast square each of our 40 stations is in

Free and open to use for any purpose, with no key. Forecasters adjust it by hand, so it is
a harder opponent than a plain computer forecast, and a fairer test for us.

Their forecast is for the average height of a 1.5 mile square. A station can sit hundreds
of feet above or below that, which would make them look worse than they are. So we also
adjust for height at the usual 3.6 F per 1,000 feet, the same rule the plain forecast uses.
Both numbers are scored. This was decided before looking at any result.
"""
import json, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np, pandas as pd
from config import ROOT

API = "https://api.weather.gov/"
PER_FOOT = 6.5 * 1.8 / 3280.84      # 6.5 C colder per km, as F per foot


def ask(url, tries=3):
    req = urllib.request.Request(url, headers={"User-Agent": "ski-conditions/1.0 (free, non-commercial; 40 stations once a day)"})
    for n in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.load(r)["properties"]
        except Exception as e:
            if n == tries - 1:
                raise
            time.sleep(6)           # their limit clears within about 5 seconds


def read_day(d, day, hours, feet):
    """One station's forecast at each hour of a day: as published, and adjusted for height."""
    at = {p["startTime"][11:13]: p["temperature"] for p in d["periods"] if p["startTime"][:10] == day and p["temperatureUnit"] == "F"}
    raw = [at.get(f"{h:02}") for h in hours]
    if None in raw:
        return None                 # all nine hours, or nothing
    shift = (d["elevation"]["value"] * 3.28084 - feet) * PER_FOOT
    return {"nws_raw": raw, "nws": [round(t + shift, 1) for t in raw]}


def tomorrow(stations, day, hours):
    """{station: forecasts}. A station that fails is left out, and never stops the rest."""
    grid = pd.read_csv(ROOT / "nws_grid.csv", dtype={"place": str}).set_index("place")["square"]
    def one(s):
        try:
            return s.place, read_day(ask(f"{API}gridpoints/{grid[s.place]}/forecast/hourly"), day, hours, s.feet)
        except Exception as e:
            print("no weather service forecast for", s.place, e)
            return s.place, None
    with ThreadPoolExecutor(3) as pool:             # three at a time is quick, and still polite
        return {place: got for place, got in pool.map(one, stations.itertuples()) if got}


if __name__ == "__main__":
    st, rows = pd.read_csv(ROOT / "live_stations.csv", dtype={"place": str}), []
    for s in st.itertuples():
        p = ask(f"{API}points/{s.lat:.4f},{s.lon:.4f}")
        assert p["timeZone"] == "America/Denver"        # read_day trusts their local hours
        rows.append({"place": s.place, "square": f"{p['gridId']}/{p['gridX']},{p['gridY']}"})
        time.sleep(.3)
    pd.DataFrame(rows).to_csv(ROOT / "nws_grid.csv", index=False)
    print(len(rows), "stations found")
