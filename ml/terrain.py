"""Step D, part 1: describe the ground around each station, from height data only.

    python ml/terrain.py

Cold air is heavy. On clear, calm nights it drains downhill and pools in valleys,
while ridges stay milder and windier. A weather model sees the land as squares
several miles wide, so it misses this. These numbers tell our model what kind of
spot it is looking at, and they can be worked out for ANY place, including a ski
village with no station. That is why they are allowed and a station's name is not.
"""
import io, json, math, urllib.request
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
import numpy as np, pandas as pd
from PIL import Image
from config import RAW, ROOT

TILES = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"     # the same heights the 3D map uses
Z, SIZE = 11, 512                                          # about 30 m per pixel in Colorado
TERRAIN = ["above_500m", "above_2km", "above_10km", "over_valley_2km", "below_ridge_2km", "slope", "faces_south", "faces_east"]


@lru_cache(maxsize=None)
def tile(x, y):
    req = urllib.request.Request(TILES.format(z=Z, x=x, y=y), headers={"User-Agent": "terrain-script/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        a = np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB"), float)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768     # colors back to meters


def around(lat, lon, km=10):
    """Heights in a square around a point, and how many meters one pixel covers."""
    n = 2 ** Z * SIZE
    px = (lon + 180) / 360 * n
    py = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    m = 40075016.7 * math.cos(math.radians(lat)) / n
    r = int(km * 1000 / m) + 2
    x0, y0 = int(px) - r, int(py) - r
    rows = [np.hstack([tile(tx, ty) for tx in range(x0 // SIZE, (x0 + 2 * r) // SIZE + 1)])
            for ty in range(y0 // SIZE, (y0 + 2 * r) // SIZE + 1)]
    ox, oy = x0 - x0 // SIZE * SIZE, y0 - y0 // SIZE * SIZE
    return np.vstack(rows)[oy:oy + 2 * r + 1, ox:ox + 2 * r + 1], m


def describe(lat, lon):
    h, m = around(lat, lon)
    c = h.shape[0] // 2
    yy, xx = np.indices(h.shape) - c
    far = np.hypot(yy, xx) * m
    here = h[far < 60].mean()                               # a small average, so one odd pixel cannot decide
    near = h[c - 3:c + 4, c - 3:c + 4]                      # about 200 m across
    down_s, down_e = -np.gradient(near, m)[0].mean(), -np.gradient(near, m)[1].mean()
    steep = math.hypot(down_s, down_e)
    two = h[far < 2000]
    return {"ground_m": here,
            "above_500m": here - h[far < 500].mean(),       # positive on a bump, negative in a dip
            "above_2km": here - two.mean(),
            "above_10km": here - h[far < 10000].mean(),     # roughly the size of a weather model's squares
            "over_valley_2km": here - np.percentile(two, 5),
            "below_ridge_2km": np.percentile(two, 95) - here,
            "slope": math.degrees(math.atan(steep)),
            # Sun matters: 1 is a steep slope facing that way, -1 the opposite.
            "faces_south": math.sin(math.atan(steep)) * (down_s / steep if steep else 0),
            "faces_east": math.sin(math.atan(steep)) * (down_e / steep if steep else 0)}


if __name__ == "__main__":
    st = pd.read_csv(RAW / "stations.csv")
    st["station"] = st["id"].str.split(":").str[0]
    st = st[st["station"].isin(json.loads((ROOT / "split.json").read_text())["download_first"])]
    with ThreadPoolExecutor(4) as pool:
        d = pd.DataFrame(pool.map(lambda r: describe(r.lat, r.lon), st.itertuples()), index=st["station"])
    d["off_ft"] = d["ground_m"] * 3.28084 - st.set_index("station")["feet"]
    d.round(3).to_csv(ROOT / "terrain.csv")
    print(d.assign(name=st.set_index("station")["name"]).round(1).to_string())
