"""Step C, part 2: how good is the plain forecast, and does subtracting its
average miss help? This is the bar the model has to clear.

    python ml/baseline.py

Only the two training seasons are read. The 2025-26 test stays closed until E.
Each season is scored with averages learned from the OTHER one, because an
average learned from the same days it is scored on would look better than it is.
"""
import json
import numpy as np, pandas as pd
from config import RAW, ROOT, TRAIN_SEASONS

DAYS_AHEAD = range(1, 8)


def load():
    p = pd.read_pickle(RAW / "pairs.pkl")
    p = p[p["season"].isin(TRAIN_SEASONS) & p["ski"] & p["full_day"]].copy()
    # Every day ahead is scored on the same hours, so they can be compared.
    p = p.dropna(subset=[f"temperature_2m_previous_day{n}" for n in DAYS_AHEAD])
    split = json.loads((ROOT / "split.json").read_text())
    p["unseen"] = p["station"].isin(split["unseen_stations"])
    return p


def give_or_take(err, day, rounds=500, seed=0):
    """95% range for the average error. Whole days are redrawn together, because
    100 stations under one storm are closer to one lesson than to 100."""
    d = err.groupby(day).agg(["sum", "size"]).to_numpy(float)
    pick = np.random.default_rng(seed).integers(0, len(d), (rounds, len(d)))
    s = d[pick].sum(axis=1)
    return [round(float(x), 2) for x in np.percentile(s[:, 0] / s[:, 1], [2.5, 97.5])]


def main():
    p, rows = load(), []
    for n in DAYS_AHEAD:
        miss = p["value"] - p[f"temperature_2m_previous_day{n}"]
        for season in TRAIN_SEASONS:
            here = p["season"] == season
            learn = ~here & ~p["unseen"]            # other season, seen stations only
            by_hour = miss[learn].groupby(p.loc[learn, "hour"]).mean()
            guess = {"raw forecast": 0.0, "minus average miss": miss[learn].mean(),
                     "minus average miss by hour": p.loc[here, "hour"].map(by_hour)}
            for who, mask in [("seen", ~p["unseen"][here]), ("unseen", p["unseen"][here])]:
                for name, g in guess.items():
                    left = (miss[here] - g)[mask]
                    rows.append({"days_ahead": n, "season": season, "stations": who, "method": name,
                                 "avg_error_F": round(left.abs().mean(), 3), "avg_miss_F": round(left.mean(), 3),
                                 "range_95": give_or_take(left.abs(), p.loc[left.index, "day"]), "hours": int(len(left))})
    r = pd.DataFrame(rows)
    (ROOT / "baseline.json").write_text(json.dumps(rows, indent=1) + "\n", encoding="utf-8")
    pd.set_option("display.width", 200)
    print(r.pivot_table(index=["stations", "season", "days_ahead"], columns="method", values="avg_error_F", sort=False).round(2).to_string())
    print(r[(r.days_ahead == 1)].drop(columns="hours").to_string(index=False))


if __name__ == "__main__":
    main()
