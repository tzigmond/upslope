"""Fill in the "snow_stations" list for every entry in mountains.json.

    python tools/snow_stations.py

Run this after adding a mountain. It finds up to three USDA stations within 10
miles that measure snow depth. A mountain with none gets an empty list, and the
site then says there is no snow reading nearby.
"""
import json, math, urllib.request
from pathlib import Path

MILES, MOST = 10, 3
FILE = Path(__file__).parent.parent / "mountains.json"
URL = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/stations?elements=SNWD&durations=DAILY&activeOnly=true&stationTriplets="


def miles(a, b, c, d):
    r = math.radians
    h = math.sin(r(c - a) / 2) ** 2 + math.cos(r(a)) * math.cos(r(c)) * math.sin(r(d - b) / 2) ** 2
    return 7917.5 * math.asin(math.sqrt(h))


mountains = json.loads(FILE.read_text(encoding="utf-8"))
with urllib.request.urlopen(URL + "*:*:SNTL", timeout=90) as r:
    stations = json.load(r)
for m in mountains:
    near = sorted((miles(m["lat"], m["lon"], s["latitude"], s["longitude"]), s["stationTriplet"], s["name"]) for s in stations)
    m["snow_stations"] = [{"id": i, "name": n, "miles": round(d, 1)} for d, i, n in near if d <= MILES][:MOST]
    print(m["name"], "|", ", ".join(f'{s["name"]} {s["miles"]}' for s in m["snow_stations"]) or "none")
FILE.write_text("[\n" + ",\n".join("  " + json.dumps(m, ensure_ascii=False) for m in mountains) + "\n]\n", encoding="utf-8", newline="\n")
