"""Lifts, runs and reported snow, straight from resorts that allow it.

    python tools/status.py        run every half hour by .github/workflows/update.yml

A mountain joins by having a "feed" in mountains.json, so adding one needs no code.
Before adding a feed, read that resort's terms and robots.txt. Right now only Copper
qualifies; PLAN.md lists why the others do not.

Nothing is guessed. A lift or run is open only if the resort says "open". When a
feed fails, the last good answer is kept with its own time, and the site shows how
old it is, then stops showing it.
"""
import datetime as dt, json, os, re, urllib.request
from pathlib import Path

ROOT = Path(__file__).parent.parent
OUT = ROOT / "live" / "status.json"
now = dt.datetime.now(dt.timezone.utc)
stamp = lambda t: t.isoformat(timespec="minutes").replace("+00:00", "Z")


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "ski-conditions/1.0 (free, non-commercial; one visit every 30 minutes)"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8")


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
           "lift_list": [[x["name"], x["type"], x["status"], x.get("hours") or ""] for x in lifts],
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


KINDS = {"dor": dor}

if __name__ == "__main__":
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {"mountains": {}}
    new = {"mountains": {}}
    for m in json.loads((ROOT / "mountains.json").read_text(encoding="utf-8")):
        if not (feed := m.get("feed")):
            continue
        key = f"{m['name']}|{m['state']}"
        try:
            new["mountains"][key] = {"source": feed["source"], "checked": stamp(now), **KINDS[feed["kind"]](feed)}
            print(key, new["mountains"][key]["lifts"], new["mountains"][key]["runs"], new["mountains"][key].get("snow"))
        except Exception as e:                           # one broken feed must not stop the rest
            print("::warning::", key, "failed:", e)
            if key in old["mountains"]:
                new["mountains"][key] = old["mountains"][key]
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(new, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8")

    # The model needs heavier tools, so it only runs when its last answer is getting old.
    c = ROOT / "live" / "correction.json"
    made = dt.datetime.fromisoformat(json.loads(c.read_text())["made"]) if c.exists() else None
    due = made is None or now - made > dt.timedelta(hours=2, minutes=40)
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write(f"model={'yes' if due else 'no'}\n")
