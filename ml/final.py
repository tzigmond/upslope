"""Step 4, part 1: train the final model once, then lock it.

    python ml/final.py

The recipe passed its one-time test, so the version we ship learns from everything
through 2025-26, at all 40 stations. Nothing from winter 2026-27 is read here, and
once model.joblib exists this script refuses to replace it. ml/live.py checks the
file's fingerprint before every use, so the live score always belongs to this model.
"""
import datetime, hashlib, json, os, sys
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "8")
import joblib, pandas as pd, sklearn
from check import CHOSEN
from config import ROOT, SEASONS
from train import RECIPES, fit_guess, load

if __name__ == "__main__":
    path = ROOT / "model.joblib"
    if path.exists():
        sys.exit("The model is locked. See ml/model_lock.json.")
    p = load(list(SEASONS))
    make, cols, _ = RECIPES[CHOSEN]

    # "Give or take" for each day: 4 out of 5 real misses were smaller than this.
    # Tomorrow uses the model as it was tested, at places it had never seen. Later
    # days have no proven correction, so they use the plain forecast's own misses.
    test = p[(p["season"] == "test") & p["scored"]]
    new = test[test["unseen"]]
    left = new["miss"] - fit_guess(RECIPES[CHOSEN], p[(p["season"] != "test") & ~p["unseen"]], new)
    give = {"1": left.abs().quantile(.8)} | {str(n): (test["value"] - test[f"temperature_2m_previous_day{n}"]).abs().quantile(.8) for n in range(2, 8)}

    joblib.dump(make().fit(p[cols], p["miss"]), path, compress=3)
    lock = {"locked": datetime.date.today().isoformat(), "recipe": CHOSEN, "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "sklearn": sklearn.__version__, "learned_from": [p["day"].min(), p["day"].max()], "stations": int(p["station"].nunique()), "hours": len(p),
            "inputs": cols, "give_or_take_f": {k: round(float(v), 1) for k, v in give.items()}}
    (ROOT / "model_lock.json").write_text(json.dumps(lock, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(lock, indent=1), path.stat().st_size)
