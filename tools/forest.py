"""Snow and trees for the trail maps, one small picture per mountain.

    pip install rasterio numpy pillow     only needed on the computer that makes these
    python tools/forest.py [slug ...]     only missing ones, or the ones named

The European Space Agency worked out from satellites what covers every 10 meters of the
world. We keep only "tree or not", because ski runs are the gaps between the trees. The
picture is laid over the 3D ground, and fades out past the ski area so it melts into the
dark map around it. Saves data/forest/<mountain>.webp and its corners in data/forest/index.json.
"""
import json, math, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).parent))
from trails import ROOT, slug

OUT = ROOT / "data" / "forest"
SOURCE = "/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N{}W{:03}_Map.tif"
SNOW, TREES, TREE = (240, 238, 252), (112, 143, 160), 10
METERS = 6          # one dot in the picture
FADE = 450          # how far past the last run the picture fades, in meters


def make(m):
    t = json.loads((ROOT / "data" / "trails" / (slug(m) + ".json")).read_text(encoding="utf-8"))
    lines = [line for _, line in t["lifts"]] + [r[2] for r in t["runs"]]
    pts = [p for line in lines + t.get("edge", []) for p in line]
    across = 111320 * math.cos(math.radians(m["lat"]))
    px, py = FADE * 2.2 / across, FADE * 2.2 / 110570
    west, east, south, north = min(p[0] for p in pts) - px, max(p[0] for p in pts) + px, min(p[1] for p in pts) - py, max(p[1] for p in pts) + py
    size = round((east - west) * across / METERS), round((north - south) * 110570 / METERS)
    trees = Image.new("L", size)
    # The source comes in squares 3 degrees wide, and a mountain can sit on a seam.
    for lat in range(math.floor(south / 3) * 3, math.floor(north / 3) * 3 + 1, 3):
        for lon in range(math.floor(west / 3) * 3, math.floor(east / 3) * 3 + 1, 3):
            w, e, s, n = max(west, lon), min(east, lon + 3), max(south, lat), min(north, lat + 3)
            with rasterio.open(SOURCE.format(lat, -lon)) as f:
                a = (f.read(1, window=from_bounds(w, s, e, n, f.transform)) == TREE).astype("uint8") * 255
            x = lambda v: round((v - west) / (east - west) * size[0])
            y = lambda v: round((north - v) / (north - south) * size[1])
            trees.paste(Image.fromarray(a).resize((x(e) - x(w), y(s) - y(n)), Image.BICUBIC), (x(w), y(n)))
    # Blur, then sharpen the edge again: square dots become smooth shapes.
    soft = np.asarray(trees.filter(ImageFilter.GaussianBlur(1.8)), float) / 255
    soft = np.clip((soft - .5) * 3 + .5, 0, 1)[..., None]
    color = np.array(SNOW) * (1 - soft) + np.array(TREES) * soft
    # Solid over the ski area, then a slow fade.
    at = lambda p: ((p[0] - west) / (east - west) * size[0], (north - p[1]) / (north - south) * size[1])
    area = Image.new("L", size)
    d = ImageDraw.Draw(area)
    for ring in t.get("edge", []):
        d.polygon([at(p) for p in ring], fill=255)
    for line in lines:
        d.line([at(p) for p in line], fill=255, width=round(FADE * 1.6 / METERS))
    show = np.asarray(area.filter(ImageFilter.GaussianBlur(FADE / METERS / 1.7)), float) / 255
    show = np.clip(show * 1.7, 0, 1)
    # Nothing may show at the picture's own edge, or it would end in a straight line.
    gx, gy = np.meshgrid(np.arange(size[0]), np.arange(size[1]))
    show = show * np.clip(np.minimum(np.minimum(gx, size[0] - 1 - gx), np.minimum(gy, size[1] - 1 - gy)) / 40, 0, 1)
    file = OUT / (slug(m) + ".webp")
    Image.fromarray(np.dstack([color, show * 255]).astype("uint8"), "RGBA").save(file, quality=60, alpha_quality=90, method=6)
    print(f"{m['name']:18} {size[0]}x{size[1]} {file.stat().st_size / 1000:.0f} KB", flush=True)
    return slug(m), [round(v, 5) for v in (west, south, east, north)]


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    index = OUT / "index.json"
    corners = json.loads(index.read_text()) if index.exists() else {}
    named = set(sys.argv[1:])
    todo = [m for m in json.loads((ROOT / "mountains.json").read_text(encoding="utf-8")) if (slug(m) in named if named else slug(m) not in corners)]
    with ThreadPoolExecutor(4) as pool:
        corners.update(pool.map(make, todo))
    index.write_text(json.dumps(dict(sorted(corners.items())), separators=(",", ":")) + "\n")
