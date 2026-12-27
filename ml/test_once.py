"""Step E: the real test. Winter 2025-26, looked at once.

    python ml/clean.py --with-test
    python ml/test_once.py

Everything was decided before this file was run:
  recipe    the one named CHOSEN in check.py, unchanged
  learns    both training winters, at the 29 seen stations only
  scored    8am to 4pm, November to April, tomorrow's forecast
  ships if  the whole 95% range of the gain is above zero at the 11 never-seen
            stations, because no village or summit on the site has a station

The result is saved, and the script refuses to run twice. Changing the model after
seeing this score, then scoring it again, would turn the test into more training.
One honest caveat: January to March 2026 at 5 stations was used early on to get the
rough 2.6 F baseline, so this winter is not perfectly untouched.
"""
import json, os, sys
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "8")
import pandas as pd
from check import CHOSEN, show
from config import ROOT, SEASONS
from train import D1, RECIPES, fit_guess, gain, load

if __name__ == "__main__":
    path = ROOT / "test_result.json"
    if path.exists():
        sys.exit("The test was already used. See ml/test_result.json.")
    p = load(list(SEASONS))
    learn, score = p[(p["season"] != "test") & ~p["unseen"]], p[(p["season"] == "test") & p["scored"]]
    assert learn["station"].nunique() == 29 and score["station"].nunique() >= 38, "stations are missing"
    guess = pd.Series(fit_guess(RECIPES[CHOSEN], learn, score), score.index)
    new, old = score[score["unseen"]], score[~score["unseen"]]
    out = {"recipe": CHOSEN, "first_day": score["day"].min(), "last_day": score["day"].max(), "days": int(score["day"].nunique()),
           "never-seen stations": gain(p, guess[new.index]) | {"stations": int(new["station"].nunique())},
           "seen stations": gain(p, guess[old.index]) | {"stations": int(old["station"].nunique())}}
    out["ships"] = bool(out["never-seen stations"]["low"] > 0)
    path.write_text(json.dumps(out, indent=1, default=float) + "\n", encoding="utf-8")
    print(out["first_day"], "to", out["last_day"], out["days"], "days")
    for k in ("never-seen stations", "seen stations"):
        print(k.ljust(20), show(out[k]))
    print("SHIPS" if out["ships"] else "DOES NOT SHIP")

    # Where it helps and hurts. For understanding only, never for changing the recipe.
    q = score.assign(plain=score["miss"], model=score["miss"] - guess)
    a = lambda x: pd.Series({"plain": x["plain"].abs().mean(), "model": x["model"].abs().mean(), "plain_lean": x["plain"].mean(), "model_lean": x["model"].mean(), "hours": len(x)})
    n = q[q["unseen"]]
    print("\nnever-seen stations. 'lean' below 0 means the prediction was too warm")
    print(n.groupby("month")[["plain", "model"]].apply(a).round(2).to_string())
    print(n.groupby("name")[["plain", "model"]].apply(a).round(2).to_string())
    print("\nforecast below 10 F, all stations"); print(a(q[q[D1] < 10]).round(2).to_string())
    st = q.groupby("name")[["plain", "model"]].apply(a); print("\nstations made worse:", int((st["model"] > st["plain"]).sum()), "of", len(st))
    print("off by more than 5 F: plain {:.1%}, model {:.1%}".format((q["plain"].abs() > 5).mean(), (q["model"].abs() > 5).mean()))
