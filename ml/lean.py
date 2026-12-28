"""Why does the model run warm? Looking only at winters before 2025-26.

    python ml/lean.py

"Lean" is measured minus predicted, on average. Below 0 means the prediction was too
warm, which is the unsafe direction. Each winter is predicted by a model that learned
from the other one, at stations it did not learn from.

This is a study, not a new model. The locked model stays as it is. If one of these ideas
is used, it becomes version 2 and is judged on new data only, because 2025-26 is spent.
"""
import json, os
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "4")
import numpy as np, pandas as pd
from check import CHOSEN
from config import ROOT, TRAIN_SEASONS
from train import CLOCK, D1, RECIPES, gain, load, trees

_, COLS, _ = RECIPES[CHOSEN]
NO_DATE = [c for c in COLS if c not in ("year_sin", "year_cos")]


def guesses(p, cols=COLS, make=trees, level=False, folds=3):
    """Out-of-winter, out-of-neighborhood guesses for every row of the seen stations.
    level=True removes each winter's own average miss before learning, so the model
    learns WHEN the forecast misses, not how warm or cold one winter's forecasts ran."""
    out, groups = pd.Series(np.nan, p.index), sorted(p["group"].unique())
    for season in TRAIN_SEASONS:
        learn, rest = p[p["season"] != season], p[p["season"] == season]
        for k in range(folds):
            away = groups[k::folds]
            a, b = learn[~learn["group"].isin(away)], rest[rest["group"].isin(away)]
            y = a["miss"] - a.loc[a["scored"], "miss"].mean() if level else a["miss"]
            out[b.index] = make().fit(a[cols], y).predict(b[cols])
    return out


def recent(p, guess, days=30, wait=2, least=10):
    """How far off the guesses have been lately, across the whole state, using only days
    that would already be measured: from `wait` + 1 days ago back. No station's own
    readings are used for itself, because its neighborhood is left out."""
    left = (p["miss"] - guess).where(p["scored"])
    out = pd.Series(0.0, p.index)
    for group in p["group"].unique():
        others = left[p["group"] != group].groupby(p["day"]).mean()
        others.index = pd.to_datetime(others.index)
        s = others.asfreq("D").rolling(days, min_periods=least).mean().shift(wait + 1)
        mine = p["group"] == group
        out[mine] = pd.to_datetime(p.loc[mine, "day"]).map(s).fillna(0)
    return out


def tell(p, name, guess, rows):
    s = p["scored"]
    for season in TRAIN_SEASONS:
        q = s & (p["season"] == season)
        g = gain(p, guess[q])
        rows.append({"idea": name, "season": season, "lean": (p["miss"] - guess)[q].mean(), "plain": g["raw"], "error": g["error"], "better_by": g["better_by"], "low": g["low"], "high": g["high"]})
    print(name.ljust(38), " | ".join(f"{r['season']} lean {r['lean']:+.2f}, error {r['error']:.2f} (gain {r['better_by']:+.2f}, {r['low']:+.2f} to {r['high']:+.2f})" for r in rows[-2:]), flush=True)


if __name__ == "__main__":
    p = load(TRAIN_SEASONS)
    assert set(p["season"]) == set(TRAIN_SEASONS), "only winters before 2025-26 may be read here"
    seen, rows = p[~p["unseen"]].copy(), []
    s = seen[seen["scored"]]
    print("Lean of the PLAIN forecast by month (measured minus forecast):")
    print(s.pivot_table(index="month", columns="season", values="miss").reindex([11, 12, 1, 2, 3, 4]).round(2).to_string(), "\n")

    # Decided before looking at any result: the current recipe, and four ideas.
    now = guesses(seen)
    tell(seen, "as it is", now, rows)
    tell(seen, "1. no time of year", guesses(seen, NO_DATE), rows)
    tell(seen, "2. learn the average, not the middle", guesses(seen, make=lambda: trees("squared_error")), rows)
    flat = guesses(seen, level=True)
    tell(seen, "3. each winter's average removed", flat, rows)
    tell(seen, "4. as it is + last 30 days", now + recent(seen, now), rows)
    tell(seen, "3 and 4 together", flat + recent(seen, flat), rows)

    q = seen.assign(left=seen["miss"] - now)[seen["scored"]]
    print("\nLean of the model as it is, by month:")
    print(q.pivot_table(index="month", columns="season", values="left").reindex([11, 12, 1, 2, 3, 4]).round(2).to_string())
    (ROOT / "lean_report.json").write_text(json.dumps([{k: round(float(v), 3) if isinstance(v, float) else v for k, v in r.items()} for r in rows], indent=1) + "\n", encoding="utf-8")
