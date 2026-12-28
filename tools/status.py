"""Lifts, runs and reported snow, from the resorts' own reports.

    python tools/status.py        run twice a day by .github/workflows/update.yml

A mountain joins by having a "feed" in mountains.json, so adding one needs no code.
There are two kinds:
- "dor": Copper's own feed, which its website points programs to.
- "scraper": the file published by the Ski Run Scraper project (MIT license, credited on
  the site). We read that one public file and never visit those resorts ourselves. If the
  project stops, or a resort objects, delete the feed and the map still works.

Nothing is guessed. A lift or run is open only if the resort says "open". When a
feed fails, the last good answer is kept with its own time, and the site shows how
old it is, then stops showing it.
"""
import datetime as dt, json, os, re, urllib.request
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).parent.parent
OUT = ROOT / "live" / "status.json"
now = dt.datetime.now(dt.timezone.utc)
stamp = lambda t: t.isoformat(timespec="minutes").replace("+00:00", "Z")


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "ski-conditions/1.0 (free, non-commercial; two visits a day)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8")


PROJECT = "https://raw.githubusercontent.com/jacobschulman/ski-run-scraper/main/data/"
FEED_FILE = PROJECT + "latest.json"
_file = {}


def hours(text):
    """"9:00 AM", "09:00", "9A" and "3:30P" all become "9am" or "3:30pm"."""
    m = re.fullmatch(r"\s*(\d{1,2})(?::(\d\d))?\s*([AaPp])?\.?[Mm]?\.?\s*", text or "")
    if not m:
        return ""
    h, half = int(m[1]), (m[3] or ("p" if int(m[1]) >= 12 else "a")).lower()
    return f"{h % 12 or 12}{':' + m[2] if m[2] and m[2] != '00' else ''}{half}m"


def span(start, end):
    a, b = hours(start), hours(end)
    return f"{a} to {b}" if a and b else ""


# Each resort has its own words, and a feed can correct one with its own "words" (A-Basin
# calls a single black "Expert" and a double "Very Difficult": 89 of 91 runs on the map agree). These are the four levels the site draws. Words not here,
# such as "Unknown" and "Snowshoe", are not downhill runs, so they are left out.
LEVEL_WORDS = {
    "Green": "easiest", "Easy": "easiest", "easiest": "easiest", "advanced_novice": "easiest",
    "Blue": "more_difficult", "Intermediate": "more_difficult", "Advanced Intermediate": "more_difficult", "advanced_intermediate": "more_difficult",
    "Black": "most_difficult", "Advanced": "most_difficult", "Very Difficult": "most_difficult",
    "DoubleBlack": "extreme", "Double Black": "extreme", "Expert": "extreme", "Extreme": "extreme", "extreme": "extreme",
    "TerrainPark": "park", "Terrain Park": "park",
}


def scraper(feed):
    """One mountain out of the Ski Run Scraper project's file. The file is fetched once."""
    if "all" not in _file:
        _file["all"] = json.loads(get(FEED_FILE))
    got = _file["all"][feed["key"]]
    d = got["data"]
    # Some mountains in the file stopped months ago. Old news must never look like today's.
    seen = d.get("sourceLastUpdated") or d.get("scrapedAt")
    if not seen:
        raise ValueError(f"no time on the report, last dated {got['date']}")
    seen = dt.datetime.fromisoformat(seen)
    if now - seen > dt.timedelta(hours=20):
        raise ValueError(f"the report is old: {seen}")
    today = now.astimezone(ZoneInfo("America/Denver")).strftime("%A")

    def open_hours(x):
        h = x.get("Hours")
        if isinstance(h, dict):
            h = h.get(today) or {}
            return span(h.get("Open"), h.get("Close"))
        return span(x.get("OpenTime"), x.get("CloseTime"))

    lifts = [[x["Name"].strip(), x.get("LiftType") or x.get("Type") or "", x["Status"].lower(), open_hours(x)] for x in d["Lifts"]]
    runs, names = [], set()
    for x in (r for g in d["GroomingAreas"] for r in g["Trails"]):
        level, name = {**LEVEL_WORDS, **feed.get("words", {})}.get(x.get("Difficulty")), x["Name"].strip()
        if not level or re.search(r"\buphill\b", name, re.I) or name in names:
            continue
        names.add(name)         # a run listed under two areas is still one run
        runs.append([name, level, "open" if x["IsOpen"] is True else "closed", "groomed" if x.get("IsGroomed") is True else ""])
    if not lifts or not runs:
        raise ValueError("the report is empty")
    # Most resorts say which lifts will run. A few, such as Telluride, only say what is turning
    # this minute, so before 9 and after 3:30 "closed" may just mean "not started yet".
    clock = now.astimezone(ZoneInfo("America/Denver")).strftime("%H:%M")
    asleep = not any(x[2] == "scheduled" or x[3] for x in lifts) and not "09:15" <= clock <= "15:30"
    if asleep:
        for x in lifts:
            x[2] = "resting" if x[2] != "open" else "open"
    # In the evening a resort says "scheduled" for lifts that will run next.
    count = lambda a, words: {"open": sum(x[2] in words for x in a), "total": len(a)}
    return {"lifts": None if asleep else count(lifts, ("open", "scheduled")), "runs": count([r for r in runs if r[1] != "park"], ("open",)),
            "checked": stamp(min(seen, now)), "lift_list": lifts, "run_list": runs}


DENVER = ZoneInfo("America/Denver")


def snow_day(d):
    """The Colorado moment a snow report is from, and its last 24 and 48 hours."""
    seen, fell = d.get("sourceLastUpdated"), d["snowfall"]
    h24, h48 = fell["24hour_inches"], fell["48hour_inches"]
    if not seen or h24 is None or h48 is None or not 0 <= h24 <= h48:
        raise ValueError("the snow report is incomplete")
    return dt.datetime.fromisoformat(seen).astimezone(DENVER), float(h24), float(h48)


def scraper_snow(feed):
    """The resort's own snow numbers, from the same project. We rank by 3 days, but resorts
    report 2, so the third is what the resort itself reported for that day. The project keeps
    every day's report. Checked against Copper, which does report 3 days: both said 2 inches."""
    if "snow" not in _file:
        _file["snow"] = json.loads(get(PROJECT + "latest-snow.json"))
    d = _file["snow"][feed["key"]]["data"]
    file = lambda day: (x := json.loads(get(f"{PROJECT}{feed['key']}/snow/{day}.json"))).get("data", x)
    if d["snowfall"]["24hour_inches"] is None:      # Aspen's is blank from midnight until the morning report
        d = file(now.astimezone(DENVER).date() - dt.timedelta(days=1))
    seen, h24, h48 = snow_day(d)
    if now - seen > dt.timedelta(hours=36):
        raise ValueError(f"the snow report is old: {seen}")

    def saved(day):
        then, *fell = snow_day(file(day))
        if then.date() != day:
            raise ValueError(f"the report saved for {day} is from {then}")
        return then, *fell

    days_ago = lambda n: seen.date() - dt.timedelta(days=n)
    then, *fell = saved(days_ago(1))
    # Telluride and Aspen give the time the page was read, not the time it was written. So before
    # the morning report comes out, yesterday's numbers carry today's date. Call them yesterday's.
    if fell == [h24, h48] and abs(h24 + fell[0] - h48) > 1:
        seen = then
        then, *fell = saved(days_ago(1))
    before = [fell[0], saved(days_ago(2))[1]]
    # Two days must equal today plus yesterday. If not, a report got stuck or was changed, and
    # we don't know which number to believe. An inch either way is only rounding.
    if abs(h24 + before[0] - h48) > 1:
        raise ValueError(f"the days don't add up: {h24} + {before[0]} is not {h48}")
    return {"h24": h24, "h48": h48, "h72": h48 + before[1], "depth": d["baseDepth"].get("inches"),
            "published": seen.strftime("%Y-%m-%d %H:%M"), "via": "Ski Run Scraper"}


def dor(feed):
    """The report format Copper's own website reads."""
    d = json.loads(get(feed["url"] + "lift-trail-report"))
    lifts = [x for x in d["lift"] if x["season"] != "summer"]
    # Downhill runs only. Bike, hiking, uphill and cross country trails, terrain parks,
    # and anything the resort leaves out of its own report are not counted.
    runs = [x for x in d["trail"] if x["season"] != "summer" and x["type"] == "alpine_trail" and x["include"]]
    if not lifts or not runs:
        raise ValueError("the report is empty")
    count = lambda a: {"open": sum(x["status"] == "open" for x in a), "total": len(a)}
    changed = max(x["updated"] for x in lifts + runs)
    out = {"lifts": count(lifts), "runs": count(runs), "changed": stamp(dt.datetime.fromtimestamp(changed, dt.timezone.utc)),
           "lift_list": [[x["name"], x["type"], x["status"], span(*(x.get("hours") or "").split("-")) if (x.get("hours") or "").count("-") == 1 else ""] for x in lifts],
           "run_list": [[x["name"], x["difficulty"], x["status"], x["groom_status"]] for x in d["trail"] if x["season"] != "summer" and x["type"] in ("alpine_trail", "terrain_park_trail")]}
    # The snow report is a page of text. Copper's website points programs to it.
    text = get(feed["url"] + "agent-friendly/snow-reports")
    num = lambda label: float(m.group(1)) if (m := re.search(re.escape(label) + r":\s*([\d.]+)", text)) else None
    when = re.search(r"Published Date:\s*(\d{4}-\d\d-\d\d \d\d:\d\d)", text)
    snow = {"h24": num("24 Hour Total"), "h48": num("48 Hour Total"), "h72": num("72 Hour Total"), "depth": num("Base Depth"), "published": when and when.group(1)}
    # Totals must grow with time. If they do not, the report is broken, so leave it out.
    if when and None not in snow.values() and snow["h24"] <= snow["h48"] <= snow["h72"]:
        out["snow"] = snow
    return out


KINDS = {"dor": dor, "scraper": scraper}


def add_snow(m, key, new, old):
    """Snow has its own place in the file, because some resorts share it but not their lifts."""
    feed, got = m["feed"], new["mountains"].get(key, {}).pop("snow", None)
    try:
        if feed["kind"] == "scraper":
            got = scraper_snow(feed)
    except Exception as e:
        print("::warning::", key, "snow failed:", e)
    if got:
        new["snow"][key] = {"source": m["name"], **got}
        print(key, "snow", got)
    elif key in old.get("snow", {}):
        new["snow"][key] = old["snow"][key]     # it carries its own time, and the site drops it after 36 hours

if __name__ == "__main__":
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {"mountains": {}}
    new = {"mountains": {}, "snow": {}}
    for m in json.loads((ROOT / "mountains.json").read_text(encoding="utf-8")):
        if not (feed := m.get("feed")):
            continue
        key = f"{m['name']}|{m['state']}"
        try:
            new["mountains"][key] = {"source": feed["source"], "checked": stamp(now), **KINDS[feed["kind"]](feed)}
            print(key, new["mountains"][key]["lifts"], new["mountains"][key]["runs"])
        except Exception as e:                           # one broken feed must not stop the rest
            print("::warning::", key, "failed:", e)
            if key in old["mountains"]:
                new["mountains"][key] = old["mountains"][key]
        add_snow(m, key, new, old)
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(new, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")

    # The model needs heavier tools, so it only runs when its last answer is getting old.
    c = ROOT / "live" / "correction.json"
    made = dt.datetime.fromisoformat(json.loads(c.read_text())["made"]) if c.exists() else None
    due = made is None or now - made > dt.timedelta(hours=2, minutes=40)
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"model={'yes' if due else 'no'}\n")
