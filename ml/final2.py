"""Version 2: the same trees, without last winter's average baked in. Trained once.

    python ml/final2.py

Why: see ml/lean.py and LEARN.md, entry 12. Each winter's average miss is removed before
learning, and the live score adds back the average miss of the last 30 days instead.

The recipe was chosen on the two winters before 2025-26 only. Like version 1, the final
version then learns from everything through 2025-26, and nothing from 2026-27.

It is NOT shown to visitors. It is scored beside version 1 (ml/live.py), on days neither
has seen. Version 1's file is not touched.
"""
import datetime, hashlib, json, os, sys
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "4")
import joblib, sklearn
from check import CHOSEN
from config import ROOT, SEASONS
from train import RECIPES, load, trees

if __name__ == "__main__":
    path = ROOT / "model2.joblib"
    if path.exists():
        sys.exit("Version 2 is locked too. See ml/model2_lock.json.")
    p, cols = load(list(SEASONS)), RECIPES[CHOSEN][1]
    usual = p[p["scored"]].groupby("season")["miss"].mean()
    joblib.dump(trees().fit(p[cols], p["miss"] - p["season"].map(usual)), path, compress=3)
    lock = {"locked": datetime.date.today().isoformat(), "recipe": CHOSEN + ", each winter's average removed, plus the last 30 days' average miss",
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(), "sklearn": sklearn.__version__,
            "learned_from": [p["day"].min(), p["day"].max()], "stations": int(p["station"].nunique()), "hours": len(p), "inputs": cols}
    (ROOT / "model2_lock.json").write_text(json.dumps(lock, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(lock)[:300], path.stat().st_size)
