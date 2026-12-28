"""Days 2 to 6: does a correction help there too? One day at a time.

    python ml/ahead.py compare     training winters only: pick one recipe for all five days
    python ml/ahead.py test        winter 2025-26, each day opened once

Decided before any result:
  inputs    only what was forecast N days earlier, never anything newer
  recipes   two: version 1's, and version 2's (each winter's average removed)
  choice    the one with the lower error at new places, averaged over days and both
            training winters. The same recipe is then used for every day
  passes if the whole 95% range of the gain at the 11 never-seen stations is above zero,
            against the normal forecast made the same number of days ahead

Day 7 is left out because the site shows today and the 6 days after it. That was decided
before any result was seen.

A day that does not pass keeps the normal forecast. Nothing here goes on the site by itself.
"""
import json, os, sys
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "4")
import numpy as np, pandas as pd
from check import CHOSEN
from config import INPUTS, RAW, ROOT, SEASONS, TRAIN_SEASONS
from train import D1, RECIPES, gain, load, trees

COLS = RECIPES[CHOSEN][1]
DAYS = range(2, 7)
NAMES = {"v1": "version 1's recipe", "v2": "each winter's average removed"}


def swap(p, n, seasons):
    """The same table as for tomorrow, but every forecast is replaced by the one made n
    days earlier. The columns keep their names, so the same recipe can use them."""
    parts = [pd.read_csv(f, parse_dates=["time"]).assign(station=f.name.split(".")[0])
             for s in seasons for f in sorted((RAW / "ahead" / f"day{n}" / s).glob("*.csv.gz"))]
    w = pd.concat(parts, ignore_index=True).rename(columns={"time": "date"})
    old = [f"{v}_previous_day1" for v in INPUTS if v != "temperature_2m"]
    q = p.drop(columns=old).merge(w.rename(columns={f"{v}_previous_day{n}": f"{v}_previous_day1" for v in INPUTS}), on=["station", "date"], how="inner")
    q[D1] = p.set_index(["station", "date"])[f"temperature_2m_previous_day{n}"].reindex(pd.MultiIndex.from_frame(q[["station", "date"]])).to_numpy()
    q["miss"] = q["value"] - q[D1]
    # How much the forecast moved since the day before.
    q["changed"] = q[D1] - q[f"temperature_2m_previous_day{n + 1}"]
    q["clear_calm"] = (1 - q["cloud_cover_previous_day1"] / 100) * np.exp(-q["wind_speed_10m_previous_day1"] / 5)
    return q.dropna(subset=COLS + ["miss"]).reset_index(drop=True)


def fit(learn, score, recipe):
    y = learn["miss"]
    if recipe == "v2":
        y = y - learn["season"].map(learn[learn["scored"]].groupby("season")["miss"].mean())
    return pd.Series(trees().fit(learn[COLS], y).predict(score[COLS]), score.index)


def compare():
    p, rows = load(TRAIN_SEASONS), []
    p = p[~p["unseen"]]
    for n in DAYS:
        q = swap(p, n, TRAIN_SEASONS)
        groups = sorted(q["group"].unique())
        for season in TRAIN_SEASONS:
            s = q[(q["season"] == season) & q["scored"]]
            for r in NAMES:
                # New places: whole neighborhoods are left out, and the other winter is used.
                g = pd.concat([fit(q[(q["season"] != season) & ~q["group"].isin(groups[k::3])], s[s["group"].isin(groups[k::3])], r) for k in range(3)])
                rows.append({"day": n, "season": season, "recipe": r} | gain(q, g) | {"lean": (s["miss"] - g).mean()})
        print("day", n, " | ".join(f"{x['season']} {x['recipe']}: {x['raw']:.2f} -> {x['error']:.2f} ({x['better_by']:+.2f}, {x['low']:+.2f} to {x['high']:+.2f})" for x in rows[-4:]), flush=True)
    d = pd.DataFrame(rows).groupby("recipe")["error"].mean()
    print("\naverage error:", d.round(3).to_dict(), "-> chosen:", NAMES[d.idxmin()])
    (ROOT / "ahead_report.json").write_text(json.dumps({"chosen": d.idxmin(), "rows": [{k: round(float(v), 3) if isinstance(v, float) else v for k, v in r.items()} for r in rows]}, indent=1) + "\n", encoding="utf-8")


def test():
    path = ROOT / "ahead_test.json"
    if path.exists():
        sys.exit("Already used. See ml/ahead_test.json.")
    recipe = json.loads((ROOT / "ahead_report.json").read_text())["chosen"]
    p, out = load(list(SEASONS)), {"recipe": NAMES[recipe], "days": {}}
    # Refuse while any file is missing, so nobody peeks at half a test.
    missing = [n for n in DAYS for s in SEASONS if len(list((RAW / "ahead" / f"day{n}" / s).glob("*.csv.gz"))) < 40]
    assert not missing, f"files are missing for days {sorted(set(missing))}"
    for n in DAYS:
        q = swap(p, n, SEASONS)
        learn, score = q[(q["season"] != "test") & ~q["unseen"]], q[(q["season"] == "test") & q["scored"]]
        g = fit(learn, score, recipe)
        new, old = score.index[score["unseen"]], score.index[~score["unseen"]]
        r = {"never-seen": gain(q, g[new]) | {"lean": (q["miss"] - g)[new].mean(), "plain_lean": q.loc[new, "miss"].mean()}, "seen": gain(q, g[old])}
        r["passes"] = bool(r["never-seen"]["low"] > 0)
        out["days"][n] = r
    path.write_text(json.dumps(out, indent=1, default=float) + "\n", encoding="utf-8")
    for n, r in out["days"].items():
        a, b = r["never-seen"], r["seen"]
        print(f"day {n}  never-seen {a['raw']:.2f} -> {a['error']:.2f} ({a['better_by']:+.2f}, {a['low']:+.2f} to {a['high']:+.2f}), lean {a['plain_lean']:+.2f} -> {a['lean']:+.2f} | seen {b['raw']:.2f} -> {b['error']:.2f} | {'PASSES' if r['passes'] else 'does not pass'}")


if __name__ == "__main__":
    {"compare": compare, "test": test}[sys.argv[1]]()
