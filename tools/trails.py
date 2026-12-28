"""Lifts and runs for the 3D trail maps, from OpenStreetMap.

    python tools/trails.py            only mountains that have no file yet
    python tools/trails.py --all      fetch them all again

Saves data/trails/<mountain>.json, small enough to load only when a page needs it.
This is where things ARE, never whether they are open: status comes from the resort.

OpenStreetMap draws an outline around each ski area. A run belongs to the mountain
whose outline holds its middle point, which keeps Aspen's four mountains apart and
leaves out Loveland's runs beside Arapahoe Basin.
"""
import json, math, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).parent.parent
OUT = ROOT / "data" / "trails"
# Different names for the same place: ours, then OpenStreetMap's.
OUTLINES = {"Winter Park": "Winter Park Resort", "Steamboat": "Steamboat Ski Resort", "Snowmass": "Aspen Snowmass", "Loveland": "Loveland Basin", "Sugarbush": "Sugarbush Resort"}
LEVELS = {"novice": 0, "easy": 0, "intermediate": 1, "advanced": 2, "expert": 3, "extreme": 3}
EVERYONE = json.loads((ROOT / "data" / "all_us_mountains.json").read_text(encoding="utf-8"))
NOT_LIFTS = {"station", "pylon", "goods", "zip_line", "abandoned", "disused", "construction", "proposed"}


def slug(m):
    """The same rule as slugOf in pages/text.js."""
    return re.sub(r"[^a-z0-9]+", "-", f"{m['name']} {m['state']}".lower()).strip("-")


def ask(mountains):
    near = lambda m: f"(around:6000,{m['lat']},{m['lon']})"
    parts = "".join(f'way["aerialway"]{near(m)};way["piste:type"="downhill"]{near(m)};way["landuse"="winter_sports"]{near(m)};' for m in mountains)
    body = urllib.parse.urlencode({"data": f"[out:json][timeout:50];({parts});out geom;"}).encode()
    req = urllib.request.Request("https://overpass-api.de/api/interpreter", body, {"User-Agent": "ski-map-tool"})
    for n in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)["elements"]
        except Exception as e:
            print("  trying again:", e)
            time.sleep(8 * (n + 1))
    raise SystemExit("OpenStreetMap did not answer. Try again later.")


def inside(p, ring):
    """Is the point inside the outline? Count how many edges a line to the east crosses."""
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def simpler(line, meters=4):
    """Drop points that a straight line would pass within a few meters of anyway."""
    if len(line) < 3:
        return line
    k = math.cos(math.radians(line[0][1])) * 111320
    xy = [(x * k, y * 110570) for x, y in line]
    (ax, ay), (bx, by) = xy[0], xy[-1]
    size = math.hypot(bx - ax, by - ay)
    off = [abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / size if size else math.hypot(x - ax, y - ay) for x, y in xy]
    far = max(range(len(off)), key=off.__getitem__)
    if off[far] <= meters:
        return [line[0], line[-1]]
    return simpler(line[:far + 1], meters)[:-1] + simpler(line[far:], meters)


def pick(m, ways):
    """One mountain's lifts and runs."""
    points = lambda w: [(round(g["lon"], 5), round(g["lat"], 5)) for g in w["geometry"]]
    name = OUTLINES.get(m["name"], m["name"])
    rings = [points(w) for w in ways if w["tags"].get("landuse") == "winter_sports" and w["tags"].get("name") == name]
    if not rings:
        # Other names for the same place: take the outline our own point sits in.
        rings = [points(w) for w in ways if w["tags"].get("landuse") == "winter_sports" and inside((m["lon"], m["lat"]), points(w))]
    # Some ski areas have no outline. Then a run goes to the nearest ski area, within 3 miles.
    k = math.cos(math.radians(m["lat"]))
    km = lambda p, o: math.hypot((p[0] - o["lon"]) * k, p[1] - o["lat"]) * 111
    rivals = [o for o in EVERYONE if o["name"] != m["name"] and km((m["lon"], m["lat"]), o) < 15]
    nearest = lambda p: km(p, m) < 5 and all(km(p, m) <= km(p, o) for o in rivals)
    ours = (lambda p: any(inside(p, r) for r in rings)) if rings else nearest
    lifts, runs = [], []
    for w in ways:
        t, line = w["tags"], points(w)
        area = line[0] == line[-1]
        # The middle of a line is a point on it. The middle of a patch is its average.
        middle = [sum(c) / len(line) for c in zip(*line)] if area else line[len(line) // 2]
        if not ours(middle):
            continue
        if t.get("aerialway") and t["aerialway"] not in NOT_LIFTS and not area:
            lifts.append([t.get("name", ""), simpler(line)])
        elif t.get("piste:type") == "downhill" and t.get("piste:abandoned") != "yes":
            runs.append([t.get("name") or t.get("piste:name", ""), LEVELS.get(t.get("piste:difficulty")), simpler(line), *([1] if area else [])])
    return {"lifts": sorted(lifts), "runs": sorted(runs, key=lambda r: (r[0], r[2]))}


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    todo = [m for m in json.loads((ROOT / "mountains.json").read_text(encoding="utf-8")) if "--all" in sys.argv or not (OUT / (slug(m) + ".json")).exists()]
    if todo:
        missed = []
        for i, m in enumerate(todo):
            if i % 10 == 0:             # ten at a time, so no single question is too big
                ways = ask(todo[i:i + 10])
            got = pick(m, ways)
            if not got or not got["runs"]:
                missed.append(m["name"])
                continue
            path = OUT / (slug(m) + ".json")
            path.write_text(json.dumps(got, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
            print(f"{m['name']:16} {len(got['lifts']):3} lifts, {len(got['runs']):3} runs, {sum(not r[0] for r in got['runs']):2} without a name, {path.stat().st_size / 1000:.0f} KB")
        if missed:
            print("No outline or no runs on OpenStreetMap for:", ", ".join(missed), "\nIf the outline has another name, add it to OUTLINES.")
