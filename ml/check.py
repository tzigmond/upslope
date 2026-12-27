"""Step D, part 3: a closer look at the chosen recipe, still without 2025-26.

    python ml/check.py

Scores the 11 never-seen stations, then asks where the model helps, where it
hurts, and what it leans on. Nothing here is used to go back and change the recipe.
"""
import json, os
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "8")      # quiets a harmless warning on Windows
import numpy as np, pandas as pd
from config import ROOT, TRAIN_SEASONS
from train import D1, RECIPES, compare, fit_guess, gain, load

# Tied with the same recipe without fall and spring data. This one was a hair
# better going forward in time, and it has seen more kinds of days.
CHOSEN = "trees + terrain, fall and spring"
show = lambda g: f"plain {g['raw']:.2f}  model {g['error']:.2f}  better by {g['better_by']:.2f} ({g['low']:+.2f} to {g['high']:+.2f})"

if __name__ == "__main__":
    p, recipe, out = load(), RECIPES[CHOSEN], {"recipe": CHOSEN}
    seen, unseen = p[~p["unseen"]], p[p["unseen"] & p["scored"]]
    guess = pd.Series(np.nan, p.index)
    print("THE 11 NEVER-SEEN STATIONS, each winter predicted from the other one")
    for season in TRAIN_SEASONS:
        s = unseen[unseen["season"] == season]
        guess[s.index] = fit_guess(recipe, seen[seen["season"] != season], s)
        out[season] = gain(p, guess[s.index]); print(" ", season, show(out[season]))
    for name in ["straight line + terrain, fall and spring", "trees"]:      # for comparison only
        g = pd.concat([pd.Series(fit_guess(RECIPES[name], seen[seen["season"] != x], unseen[unseen["season"] == x]), unseen.index[unseen["season"] == x]) for x in TRAIN_SEASONS])
        print("  both, with", name, show(gain(p, g)))

    # Every scored hour, always as a new place: never-seen stations from above,
    # seen ones with their own neighborhood left out.
    _, new = compare(seen, recipe)
    guess = guess.fillna(new.reindex(guess.index))
    q = p[guess.notna()].copy(); q["raw"], q["fixed"] = q["miss"], q["miss"] - guess[q.index]
    a = lambda x: pd.Series({"hours": len(x), "plain": x["raw"].abs().mean(), "model": x["fixed"].abs().mean(), "plain_lean": x["raw"].mean(), "model_lean": x["fixed"].mean()})
    print("\nALL 40 AS NEW PLACES. 'lean' above 0 means it was really warmer than predicted.")
    cold = pd.cut(q[D1], [-60, 0, 10, 20, 30, 40, 90], labels=["below 0", "0-10", "10-20", "20-30", "30-40", "above 40"])
    for title, by in [("season", q["season"]), ("forecast temperature", cold), ("hour", q["hour"]), ("month", q["month"])]:
        print("\nby", title); print(q.groupby(by, observed=True)[["raw", "fixed"]].apply(a).round(2).to_string())
    st = q.groupby("name")[["raw", "fixed"]].apply(a); st["better"] = st["plain"] - st["model"]
    print("\nstations made worse:", int((st["better"] < 0).sum()), "of", len(st)); print(st.sort_values("better").iloc[[0, 1, 2, 3, -3, -2, -1]].round(2).to_string())
    days = q.groupby("day")[["raw", "fixed"]].apply(lambda x: x["raw"].abs().mean() - x["fixed"].abs().mean())
    print(f"\ndays the model helped: {(days > 0).mean():.0%} of {len(days)}")
    print("off by more than 5 F: plain {:.1%}, model {:.1%}; more than 10 F: plain {:.1%}, model {:.1%}".format(*[(q[c].abs() > n).mean() for n in (5, 10) for c in ("raw", "fixed")]))

    # What it leans on: shuffle one group of inputs and see how much worse it gets.
    make, cols, _ = recipe
    s = seen[(seen["season"] == "2024-25") & seen["scored"]]; m = make().fit(seen.loc[seen["season"] == "2023-24", cols], seen.loc[seen["season"] == "2023-24", "miss"])
    base, rng, lean = (s["miss"] - m.predict(s[cols])).abs().mean(), np.random.default_rng(0), {}
    for name, group in {"time of day and year": [c for c in cols if c[:4] in ("hour", "year")], "height and terrain": ["feet"] + cols[cols.index("feet") + 1:], "temperature": [D1, "dew_point_2m_previous_day1", "changed"],
                        "wind": [c for c in cols if c.startswith("wind")], "clouds, sun, humidity, snow": [c for c in cols if c.split("_")[0] in ("cloud", "shortwave", "relative", "precipitation", "clear")], "pressure": ["surface_pressure_previous_day1"]}.items():
        x = s[cols].copy(); x[group] = x[group].to_numpy()[rng.permutation(len(x))]; lean[name] = (s["miss"] - m.predict(x)).abs().mean() - base
    print("\nhow much worse without it, F:", {k: round(float(v), 2) for k, v in sorted(lean.items(), key=lambda t: -t[1])})
    (ROOT / "check_report.json").write_text(json.dumps(out, indent=1, default=float) + "\n", encoding="utf-8")
