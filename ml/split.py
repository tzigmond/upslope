"""Step C, part 1: choose which stations the model will never see.

    python ml/split.py

Whole groups of neighbors are held out together. If only single stations were
held out, the one next door would share the same weather and give the answer away.
The choice uses only the map and a fixed seed, and was made before any scoring.
"""
import json
import numpy as np, pandas as pd
from sklearn.cluster import KMeans
from config import RAW, ROOT

GROUPS, HOLD_OUT, SEED = 12, 3, 0


def main():
    p = pd.read_pickle(RAW / "pairs.pkl")
    st = p.drop_duplicates("station")[["station", "name", "lat", "lon", "feet"]].reset_index(drop=True)
    # A degree of longitude is shorter than one of latitude this far north.
    xy = np.c_[st["lat"], st["lon"] * np.cos(np.radians(39))]
    st["group"] = KMeans(GROUPS, n_init=20, random_state=SEED).fit_predict(xy)
    held = sorted(int(g) for g in np.random.default_rng(SEED).choice(GROUPS, HOLD_OUT, replace=False))
    st["unseen"] = st["group"].isin(held)
    out = {"held_out_groups": held, "group": dict(zip(st["station"], st["group"].astype(int).tolist())),
           "unseen_stations": sorted(st.loc[st["unseen"], "station"])}
    (ROOT / "split.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(st.groupby(["group", "unseen"]).agg(stations=("name", "size"), feet=("feet", "median"), names=("name", lambda x: ", ".join(x[:5]))).to_string())


if __name__ == "__main__":
    main()
