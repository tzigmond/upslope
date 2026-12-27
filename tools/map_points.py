"""Find where to plant the village and summit labels for each mountain.

    python tools/map_points.py            only mountains that have no points yet
    python tools/map_points.py --all      work them all out again

mountains.json knows how HIGH the village and summit are, not where. Ski lifts
answer that: people get on in the village and get off at the summit. So this takes
the ends of every nearby lift in OpenStreetMap, looks up the height of each one,
and keeps the two that best match the heights we already have.
"""
import json, math, sys, time, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).parent.parent
FILE = ROOT / "mountains.json"
KM = 5                                    # how far from the middle to look for lifts


def km(a, b):
    p = math.radians
    h = math.sin(p(b[0] - a[0]) / 2) ** 2 + math.cos(p(a[0])) * math.cos(p(b[0])) * math.sin(p(b[1] - a[1]) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def get(url, data=None):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": "ski-map-tool"})
    for n in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:
            print("  trying again:", e)
            time.sleep(8 * (n + 1))
    raise SystemExit("gave up on " + url[:60])


mountains = json.loads(FILE.read_text(encoding="utf-8"))
everyone = json.loads((ROOT / "data" / "all_us_mountains.json").read_text(encoding="utf-8"))
todo = [m for m in mountains if "--all" in sys.argv or "summit" not in m]
if todo:
    boxes = "".join(f'way["aerialway"]["aerialway"!~"zip_line|goods|pylon|station"](around:{KM * 1000},{m["lat"]},{m["lon"]});' for m in todo)
    lifts = get("https://overpass-api.de/api/interpreter", urllib.parse.urlencode({"data": f"[out:json][timeout:50];({boxes});out geom;"}).encode())["elements"]
    point = lambda g: (round(g["lat"], 5), round(g["lon"], 5))
    lines = {(point(w["geometry"][0]), point(w["geometry"][-1])) for w in lifts}
    ends = sorted({p for line in lines for p in line})
    feet = {}
    for i in range(0, len(ends), 90):
        part = ends[i:i + 90]
        r = get("https://api.open-meteo.com/v1/elevation?latitude=" + ",".join(str(p[0]) for p in part) + "&longitude=" + ",".join(str(p[1]) for p in part))
        feet |= {p: e * 3.28084 for p, e in zip(part, r["elevation"])}
    for m in todo:
        here = (m["lat"], m["lon"])
        # Aspen's four mountains are close together, so a lift belongs to
        # whichever ski area is nearest to the lift's middle. Using each end by
        # itself gave the bottom of Highlands to Buttermilk.
        rivals = [(o["lat"], o["lon"]) for o in everyone if o["name"] != m["name"] and km(here, (o["lat"], o["lon"])) < 15]
        middle = lambda line: ((line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2)
        mine = sorted({p for line in lines for p in line if km(middle(line), here) <= KM and all(km(middle(line), here) <= km(middle(line), o) for o in rivals)})
        if len(mine) < 2:
            print(m["name"], "| no lifts found, its page will show the area without labels")
            continue
        for key in ("village", "summit"):
            best = min(mine, key=lambda p: abs(feet[p] - m[key + "_ft"]))
            m[key] = list(best)
        print(f'{m["name"]:16} lifts ends {len(mine):3} | village {feet[tuple(m["village"])]:.0f} vs {m["village_ft"]} | summit {feet[tuple(m["summit"])]:.0f} vs {m["summit_ft"]} | {km(m["village"], m["summit"]):.1f} km apart')
    FILE.write_text("[\n" + ",\n".join("  " + json.dumps(m, ensure_ascii=False) for m in mountains) + "\n]\n", encoding="utf-8", newline="\n")
