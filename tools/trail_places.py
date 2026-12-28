"""Names on the trail maps: villages, lodges, bowls and peaks, and the ski area's edge.

    python tools/trail_places.py      run after tools/trails.py

Adds "places" and "edge" to each file in data/trails/. Nothing is placed by eye:
- a village sits at the bottom of the lift people start from (BASES)
- a lodge or peak sits where OpenStreetMap has it
- a bowl sits in the middle of its own runs. Which runs belong to it comes from the
  resort's list, saved by the Ski Run Scraper project
"""
import json, math, re, sys, urllib.parse, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from trails import OUT, OUTLINES, ROOT, inside, simpler, slug
from status import FEED_FILE, get

# Village name: the lift at its foot, spelled as OpenStreetMap spells it.
BASES = {
    "Copper Mountain": {"East Village": "Super Bee", "Center Village": "American Eagle", "West Village": "Kokomo Express"},
    "Steamboat": {"Steamboat Square": "Steamboat Gondola", "Greenhorn Ranch": "Greenhorn Ranch Express"},
    "Winter Park": {"Winter Park Village": "The Gondola", "Mary Jane": "Super Gauge Express"},
    "Aspen Mountain": {"Aspen": "Silver Queen"},
    "Aspen Highlands": {"Highlands Village": "Exhibition"},
    "Buttermilk": {"Main Buttermilk": "Summit Express", "Tiehack": "Tiehack Express", "West Buttermilk": "West Buttermilk Express"},
    "Snowmass": {"Base Village": "Elk Camp Gondola", "Two Creeks": "Two Creeks"},
    "Beaver Creek": {"Beaver Creek Village": "Centennial Express Lift", "Bachelor Gulch": "Bachelor Gulch Express Lift", "Arrowhead": "Arrow Bahn Express Lift", "Beaver Creek Landing": "Lower Beaver Creek Mountain Express Lift"},
    "Breckenridge": {"Peak 7 Base": "Independence SuperChair", "Peak 8 Base": "Colorado SuperChair", "Peak 9 Base": "QuickSilver SuperChair", "Breckenridge": "BreckConnect Gondola"},
    "Crested Butte": {"Base Area": "Red Lady Express Lift"},
    "Echo Mountain": {"Base Area": "Hot Laps Special Triple Chair"},
    "Granby Ranch": {"Base Area": "Quick Draw Express"},
    "Keystone": {"River Run Village": "River Run Gondola", "Mountain House": "Peru Express"},
    "Loveland": {"Loveland Basin": "Chet's Dream"},
    "Powderhorn": {"Base Area": "Flat Top Flyer"},
    "Purgatory": {"Purgatory Village": "Purgatory Village Express #1"},
    "Sunlight Mountain": {"Base Area": "Primo"},
    "Telluride": {"Mountain Village": "Village Express", "Telluride": "Oak Street Lift"},
    "Vail": {"Vail Village": "Gondola One", "Lionshead": "Eagle Bahn Gondola", "Golden Peak": "Riva Bahn Express Lift", "Cascade Village": "Cascade Village Lift"},
    "Wolf Creek": {"Base Area": "Treasure Stoke Chairlift"},
}
# Buildings skiers steer by, as OpenStreetMap spells them: what we call it, if shorter.
# A list, because a town like Breckenridge has hundreds of restaurants on the map.
LODGES = {
    "Arapahoe Basin": {"Arapahoe Basin Base Lodge": "*Base Lodge", "Black Mountain Lodge": "", "Steilhang Hut": "", "il Rifugio": "Il Rifugio"},
    "Copper Mountain": {"Aerie": "Aerie", "Koko's Hut": "", "Flyer's": ""},
    "Eldora": {"Indian Peaks Lodge": "*Indian Peaks Lodge", "Timbers Lodge & Tap house": "*Timbers Lodge", "Lookout Grill": ""},
    "Steamboat": {"Thunderhead Lodge": "", "Four Points Lodge": "", "Rendezvous Saddle Lodge": "Rendezvous Lodge"},
    "Winter Park": {"Lunch Rock": "", "Snoasis": ""},
    "Aspen Mountain": {"Bonnie's": "", "The Sundeck": "Sundeck"},
    "Aspen Highlands": {"Cloud Nine Alpine Bistro": "Cloud Nine", "Merry-Go-Round": ""},
    "Snowmass": {"High Alpine": "", "Sam's": "", "Elk camp": "Elk Camp"},
    "Beaver Creek": {"Allie's Cabin": "", "Beano's Cabin": "", "Spruce Saddle Lodge": "", "Talon’s Restaurant": "Talons"},
    "Breckenridge": {"Vista House": "", "TenMile Station": "", "The Overlook": "", "Horizon Hut": "", "Pioneer Crossing": ""},
    "Crested Butte": {"Paradise Warming Hut": "", "Uley's": "Uley's Cabin", "Umbrella Bar": ""},
    "Keystone": {"Summit House": ""},
    "Loveland": {"Ginny Lee Cabin": "", "E-Tow Cabin": "", "Ptarmigan Roost": ""},
    "Monarch Mountain": {"Monarch Lodge": "*Monarch Lodge"},
    "Ski Cooper": {"Ski Cooper Lodge": "*Ski Cooper Lodge"},
    "Vail": {"Mid-Vail": "", "Eagle’s Nest": "Eagle's Nest", "Two Elk Lodge": ""},
}
# Headings in a resort's run list that are not a place anyone would look for.
NOT_PLACES = re.compile(r"summer|uphill|parks?\b|pipes|activities|service|food|side\b|learning|snowshoe|skiways|cross country|all terrain|^steamboat|^(east|west|center|main|front|mid|lower|upper)\b|gate|lift$|^t-bar|express|landing|lower$|upper$|elkhorn|silver queen|hero|ruthie|f\.i\.s|bergman$|vail village|lionshead|golden peak|mid-vail|bachelor|arrowhead|tiehack|molly|^resort", re.I)

plain = lambda s: re.sub(r"s$", "", re.sub(r"[^a-z0-9]", "", re.sub(r"\((u|m|l)\)|\b(upper|middle|lower)\b", "", s.lower().replace("’", "'"))))
spot = lambda x: (x.get("lon") or x["center"]["lon"], x.get("lat") or x["center"]["lat"])


def ask(mountains):
    parts = ""
    for m in mountains:
        a = f"(around:6000,{m['lat']},{m['lon']})"
        parts += f'node["natural"="peak"]["name"]{a};nwr["building"]["name"]{a};nwr["amenity"="restaurant"]["name"]{a};'
    edges = "".join(f'way["landuse"="winter_sports"](around:6000,{m["lat"]},{m["lon"]});' for m in mountains)
    body = urllib.parse.urlencode({"data": f"[out:json][timeout:120];({parts});out center tags;({edges});out geom;"}).encode()
    req = urllib.request.Request("https://overpass-api.de/api/interpreter", body, {"User-Agent": "ski-map-tool"})
    with urllib.request.urlopen(req, timeout=150) as r:
        return json.load(r)["elements"]


def middle(name_list, runs):
    """The middle of a bowl's runs. The median, so one badly matched run can't drag it away."""
    want = {plain(n) for n in name_list} - {""}
    pts = sorted(r[2][len(r[2]) // 2] for r in runs if plain(r[0]) in want)
    if len({plain(r[0]) for r in runs} & want) < 3:
        return None
    mid = lambda a: sorted(a)[len(a) // 2]
    return mid([p[0] for p in pts]), mid([p[1] for p in pts])


if __name__ == "__main__":
    mountains = json.loads((ROOT / "mountains.json").read_text(encoding="utf-8"))
    found, feed = ask(mountains), json.loads(get(FEED_FILE))
    for m in mountains:
        path = OUT / (slug(m) + ".json")
        t = json.loads(path.read_text(encoding="utf-8"))
        lifts, places = {name: line for name, line in t["lifts"]}, []
        pts = [p for _, line in t["lifts"] for p in line] + [p for r in t["runs"] for p in r[2]]
        west, east, south, north = min(p[0] for p in pts), max(p[0] for p in pts), min(p[1] for p in pts), max(p[1] for p in pts)
        near = [x for x in found if "geometry" not in x and west - .004 < spot(x)[0] < east + .004 and south - .004 < spot(x)[1] < north + .004]
        add = lambda kind, name, p: places.append([kind, name, round(p[0], 5), round(p[1], 5)])
        for name, lift in BASES.get(m["name"], {}).items():
            add("base", name, lifts[lift][0])        # OpenStreetMap draws a lift from the bottom up
        for name, ours in LODGES.get(m["name"], {}).items():
            at = [x for x in near if x["tags"].get("name") == name]
            if not at:
                print("  not found:", m["name"], name)
                continue
            base = ours.startswith("*")
            add("base" if base else "lodge", ours.lstrip("*") or name, spot(at[0]))
        areas = {}
        for g in (feed.get(m.get("feed", {}).get("key") or m["name"].split()[0].lower(), {}).get("data", {}).get("GroomingAreas") or []):
            if not NOT_PLACES.search(g["Name"]) and (p := middle([r["Name"] for r in g["Trails"]], t["runs"])):
                areas[g["Name"].strip()] = p
        for name, p in areas.items():
            add("area", name, p)
        for x in near:
            name = x["tags"]["name"]
            # Breckenridge's Peak 8 and Vail's Lionshead are already there as something else.
            if x["tags"].get("natural") == "peak" and not any(plain(name) in plain(p[1]) or p[0] != "base" and plain(p[1]) in plain(name) for p in places):
                add("area" if "Bowl" in name else "peak", name, spot(x))
                # Its height in feet, if OpenStreetMap has it. It is written there in meters.
                if places[-1][0] == "peak" and re.fullmatch(r"\d{4}(\.\d+)?", x["tags"].get("ele", "")):
                    places[-1].append(round(float(x["tags"]["ele"]) * 3.28084))
        rings = [[(round(g["lon"], 5), round(g["lat"], 5)) for g in x["geometry"]] for x in found if "geometry" in x and x["tags"].get("name") == OUTLINES.get(m["name"], m["name"])]
        rings = rings or [r for x in found if "geometry" in x and inside((m["lon"], m["lat"]), r := [(round(g["lon"], 5), round(g["lat"], 5)) for g in x["geometry"]])]
        t["places"], t["edge"] = places, [simpler(r[:len(r) // 2 + 1], 8)[:-1] + simpler(r[len(r) // 2:], 8) for r in rings]
        path.write_text(json.dumps(t, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
        print(f"{m['name']}: edge {len(t['edge'])};", "; ".join(f"{k}:{n}" for k, n, *_ in places))
