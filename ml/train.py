"""Step D: which model best predicts tomorrow's miss?

    python ml/train.py

The model predicts the MISS (measured minus forecast), and the site would add it
to the forecast. Only the two training winters are read here.

Two questions, scored separately:
  same places   other winter, stations the model learned from
  new places    other winter AND stations it never saw. This is the real question,
                because no ski village or summit on the site has a station.

All choices are made on the 29 "seen" stations. The 11 never-seen ones are scored
once at the bottom, after the choice is made.
"""
import json, warnings
import numpy as np, pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from baseline import DAYS_AHEAD
from config import INPUTS, RAW, ROOT, TRAIN_SEASONS
from terrain import TERRAIN

warnings.filterwarnings("ignore")
D1 = "temperature_2m_previous_day1"
WEATHER = [f"{v}_previous_day1" for v in INPUTS]
CLOCK = ["hour_sin", "hour_cos", "year_sin", "year_cos"]
# How much the forecast moved since the day before. Both runs are known ahead of
# time, so this is fair, and a jumpy forecast is a less certain one.
EXTRA = ["changed", "clear_calm"]
BASIC = WEATHER + CLOCK + EXTRA + ["feet"]


def load(seasons=TRAIN_SEASONS):
    p = pd.read_pickle(RAW / "pairs.pkl")
    p = p[p["season"].isin(seasons) & p["hour"].between(8, 16)]
    p = p.dropna(subset=[f"temperature_2m_previous_day{n}" for n in DAYS_AHEAD])
    split = json.loads((ROOT / "split.json").read_text())
    p = p[p["station"].isin(split["download_first"])].copy()
    p["unseen"] = p["station"].isin(split["unseen_stations"])
    p["group"] = p["station"].map(split["group"])
    # Hours and days go around in a circle: December 31 is next to January 1.
    for name, x, size in [("hour", p["hour"], 24), ("year", p["day_of_year"], 365.25)]:
        p[name + "_sin"], p[name + "_cos"] = np.sin(2 * np.pi * x / size), np.cos(2 * np.pi * x / size)
    p["changed"] = p[D1] - p["temperature_2m_previous_day2"]
    # Clear and calm is when cold air pools, so a straight-line model gets told directly.
    p["clear_calm"] = (1 - p["cloud_cover_previous_day1"] / 100) * np.exp(-p["wind_speed_10m_previous_day1"] / 5)
    t = pd.read_csv(ROOT / "terrain.csv", dtype={"station": str}).set_index("station")[TERRAIN]
    p = p.join(t, on="station")
    p["scored"] = p["ski"] & p["full_day"]                # exactly the hours the baseline used
    return p.reset_index(drop=True)


def trees(loss="absolute_error", leaves=15, rounds=250, least=300):
    # Small trees and large leaves: 29 stations under the same storms repeat each
    # other, so a big tree would memorize them instead of learning a rule.
    return HistGradientBoostingRegressor(loss=loss, max_leaf_nodes=leaves, max_iter=rounds, learning_rate=.05,
                                         min_samples_leaf=least, l2_regularization=10, max_features=.5, random_state=0)


line = lambda: make_pipeline(StandardScaler(), Ridge(alpha=100))
#        name                                    model   features            also learn from fall and spring?
RECIPES = {
    "straight line":                            (line, BASIC, False),
    "straight line + terrain":                  (line, BASIC + TERRAIN, False),
    "trees":                                    (trees, BASIC, False),
    "trees + terrain":                          (trees, BASIC + TERRAIN, False),
    "trees + terrain, squared loss":            (lambda: trees("squared_error"), BASIC + TERRAIN, False),
    "smaller trees + terrain":                  (lambda: trees(leaves=6, rounds=150), BASIC + TERRAIN, False),
    "straight line + terrain, fall and spring": (line, BASIC + TERRAIN, True),
    "trees + terrain, fall and spring":         (trees, BASIC + TERRAIN, True),
}


def fit_guess(recipe, learn, score):
    make, cols, wide = recipe
    if not wide:
        learn = learn[learn["scored"]]
    return make().fit(learn[cols], learn["miss"]).predict(score[cols])


def compare(p, recipe, folds=3):
    """Guesses for the seen stations: once as known places, once as new ones."""
    same, new = pd.Series(np.nan, p.index), pd.Series(np.nan, p.index)
    groups = sorted(p["group"].unique())
    for season in TRAIN_SEASONS:
        learn, score = p[p["season"] != season], p[(p["season"] == season) & p["scored"]]
        same[score.index] = fit_guess(recipe, learn, score)
        # Whole neighborhoods are left out together, so no next-door station gives the answer away.
        for k in range(folds):
            out = groups[k::folds]
            s = score[score["group"].isin(out)]
            new[s.index] = fit_guess(recipe, learn[~learn["group"].isin(out)], s)
    return same, new


def gain(p, guess, rounds=1000):
    """Average error, and how much better than the plain forecast, with a 95% range.
    Whole days are redrawn together, because stations share the same storms."""
    q = p.loc[guess.dropna().index]
    raw, fixed = q["miss"].abs(), (q["miss"] - guess.dropna()).abs()
    d = pd.DataFrame({"g": raw - fixed, "n": 1}).groupby(q["day"]).sum().to_numpy(float)
    s = d[np.random.default_rng(0).integers(0, len(d), (rounds, len(d)))].sum(axis=1)
    lo, hi = np.percentile(s[:, 0] / s[:, 1], [2.5, 97.5])
    return {"raw": raw.mean(), "error": fixed.mean(), "better_by": (raw - fixed).mean(), "low": lo, "high": hi}


if __name__ == "__main__":
    p, rows = load(), []
    seen = p[~p["unseen"]]
    print(f"{seen['station'].nunique()} seen stations, {p.loc[p['unseen'], 'station'].nunique()} never-seen, {p['scored'].sum():,} scored hours, {(~p['scored']).sum():,} extra fall, spring and part-day hours")
    kept = {}
    for name, recipe in RECIPES.items():
        kept[name] = compare(seen, recipe)
        for where, g in zip(["same places", "new places"], kept[name]):
            for season in TRAIN_SEASONS:
                rows.append({"recipe": name, "where": where, "season": season} | gain(seen, g[seen["season"] == season]))
        r = pd.DataFrame(rows).query("recipe == @name")
        print(name.ljust(42), " ".join(f"{x.where[:4]} {x.season}: {x.error:.2f} ({x.better_by:+.2f}, {x.low:+.2f} to {x.high:+.2f})" for x in r.itertuples()), flush=True)
    (ROOT / "train_report.json").write_text(json.dumps([{k: round(float(v), 3) if isinstance(v, float) else v for k, v in r.items()} for r in rows], indent=1) + "\n", encoding="utf-8")
