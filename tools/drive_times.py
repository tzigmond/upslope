"""Fill in "drive" in mountains.json: minutes by car from each starting city.

    python tools/drive_times.py            only mountains that have no times yet
    python tools/drive_times.py --all      work them all out again

Run it after adding a mountain. The times are saved in the file, so the site never
has to send anyone's location anywhere. They come from OpenStreetMap roads through
the free OSRM demo server, and assume dry roads and no traffic. Ski traffic on I-70
can easily add an hour, so the site must say so.
"""
import json, sys, time, urllib.request
from pathlib import Path

FILE = Path(__file__).parent.parent / "mountains.json"
CITIES = {"Denver": (39.7392, -104.9903), "Boulder": (40.0150, -105.2705), "Fort Collins": (40.5853, -105.0844),
          "Colorado Springs": (38.8339, -104.8214), "Silverthorne": (39.6296, -106.0713),
          "Glenwood Springs": (39.5505, -107.3248), "Grand Junction": (39.0639, -108.5506)}
# The router does not know that some passes close all winter. Independence Pass is
# the short way to Aspen in summer, so Aspen trips are sent through Glenwood Springs.
ASPEN = lambda m: 39.1 < m["lat"] < 39.35 and -107.1 < m["lon"] < -106.7
WEST = ("Glenwood Springs", "Grand Junction")
LEADVILLE, MONTROSE, PONCHA, EMPIRE = (39.2508, -106.2925), (38.4783, -107.8762), (38.5128, -106.0772), (39.7620, -105.6850)


def winter_stops(m, city):
    """Towns the drive must go through so it never uses a road that is closed by snow."""
    if ASPEN(m) and city != "Glenwood Springs":
        return [CITIES["Glenwood Springs"]]
    if m["name"] == "Crested Butte":        # Kebler and Cottonwood passes are closed
        return [MONTROSE] if city in WEST else [PONCHA]
    if m["name"] == "Telluride" and city not in WEST:      # Cottonwood again
        return [PONCHA]
    if m["name"] == "Monarch Mountain" and city == "Glenwood Springs":     # Independence again
        return [LEADVILLE]
    if m["name"] == "Granby Ranch" and city in ("Fort Collins", "Boulder"):    # Trail Ridge Road
        return [EMPIRE]
    return []


def minutes(stops):
    path = ";".join(f"{lon:.5f},{lat:.5f}" for lat, lon in stops)
    req = urllib.request.Request(f"https://router.project-osrm.org/route/v1/driving/{path}?overview=false", headers={"User-Agent": "drive-times-script/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        route = json.load(r)["routes"][0]
    time.sleep(.25)                       # a shared free server, so go gently
    return route["duration"] / 60, route["distance"] / 1609.34


if __name__ == "__main__":
    mts = json.loads(FILE.read_text(encoding="utf-8"))
    for m in [m for m in mts if "--all" in sys.argv or not m.get("drive")]:
        m["drive"], miles = {}, {}
        for city, at in CITIES.items():
            via = winter_stops(m, city)
            t, d = minutes([at, *via, m.get("village") or (m["lat"], m["lon"])])
            m["drive"][city], miles[city] = round(t / 5) * 5, round(d)
        print(m["name"].ljust(18), {c: (m["drive"][c], miles[c]) for c in CITIES}, flush=True)
    # One mountain per line, so the file stays easy to read and edit.
    FILE.write_text("[\n" + ",\n".join("  " + json.dumps(m, ensure_ascii=False) for m in mts) + "\n]\n", encoding="utf-8", newline="\n")
