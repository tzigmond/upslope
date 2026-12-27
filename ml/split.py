"""Choose the never-seen stations, and which stations to download first.

    python ml/split.py

Whole groups of neighbors are held out together. If only single stations were
held out, the one next door would share the same weather and give the answer away.
The choice uses only the map and a fixed seed, and was made before any scoring.
"""
import json
import numpy as np, pandas as pd
from sklearn.cluster import KMeans
from config import RAW, ROOT, TRAIN_SEASONS

GROUPS, HOLD_OUT, SEED = 12, 3, 0
NEAR, UNSEEN, SPREAD = 18, 11, 11          # 40 stations to start with


def miles(a, b, c, d):
    a, b, c, d = map(np.radians, (a, b, c, d))
    h = np.sin((c - a) / 2) ** 2 + np.cos(a) * np.cos(c) * np.sin((d - b) / 2) ** 2
    return 7917.5 * np.arcsin(np.sqrt(h))


def spread_out(pool, have, n):
    """Keep adding whichever station is farthest from all the ones chosen so far."""
    chosen = []
    for _ in range(min(n, len(pool))):
        rest = pool[~pool["station"].isin(chosen)]
        ref = pd.concat([have, pool[pool["station"].isin(chosen)]])
        if len(ref):
            far = [miles(r.lat, r.lon, ref["lat"].to_numpy(), ref["lon"].to_numpy()).min() for r in rest.itertuples()]
            chosen.append(rest.iloc[int(np.argmax(far))]["station"])
        else:
            chosen.append(rest.iloc[0]["station"])
    return chosen


def main():
    st = pd.read_csv(RAW / "stations.csv")
    st["station"] = st["id"].str.split(":").str[0]
    hours = [sum(pd.read_csv(RAW / "measured" / s / f"{i}.csv.gz")["value"].notna().sum() for s in TRAIN_SEASONS) for i in st["station"]]
    st = st[np.array(hours) >= 2000].reset_index(drop=True)

    # A degree of longitude is shorter than one of latitude this far north.
    xy = np.c_[st["lat"], st["lon"] * np.cos(np.radians(39))]
    st["group"] = KMeans(GROUPS, n_init=20, random_state=SEED).fit_predict(xy)
    held = sorted(int(g) for g in np.random.default_rng(SEED).choice(GROUPS, HOLD_OUT, replace=False))
    st["unseen"] = st["group"].isin(held)

    mts = json.loads((ROOT.parent / "mountains.json").read_text(encoding="utf-8"))
    st["to_mountain"] = np.min([miles(m["lat"], m["lon"], st["lat"].to_numpy(), st["lon"].to_numpy()) for m in mts], axis=0)
    # Near the 9 mountains: the closest two to each, then the next closest overall.
    near = []
    for m in mts:
        near += st.assign(d=miles(m["lat"], m["lon"], st["lat"], st["lon"])).nsmallest(2, "d")["station"].tolist()
    near = list(dict.fromkeys(near))
    near += [s for s in st.sort_values("to_mountain")["station"] if s not in near][:NEAR - len(near)]
    pick = lambda ids: st[st["station"].isin(ids)]
    short = max(0, UNSEEN - int(pick(near)["unseen"].sum()))     # some near ones may be held out already
    first = near + spread_out(st[st["unseen"] & ~st["station"].isin(near)], pick(near), short)
    n = NEAR + UNSEEN + SPREAD - len(first)
    first += spread_out(st[~st["unseen"] & ~st["station"].isin(first)], pick(first), n)

    out = {"held_out_groups": held, "group": dict(zip(st["station"], st["group"].astype(int).tolist())),
           "unseen_stations": sorted(st.loc[st["unseen"], "station"]), "download_first": first}
    (ROOT / "split.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    st["first"] = st["station"].isin(first)
    print(st.groupby(["unseen", "group"]).agg(stations=("name", "size"), first=("first", "sum"), feet=("feet", "median"), names=("name", lambda x: ", ".join(x[:4]))).to_string())
    print(len(first), "first;", int(pick(first)["unseen"].sum()), "of them never-seen;", int(st["unseen"].sum()), "never-seen in all")


if __name__ == "__main__":
    main()
