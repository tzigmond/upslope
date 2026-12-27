"""A check before shipping: does the correction hold up in real valley towns?

    python ml/villages.py

Every station we learned from sits on a mountainside. Ski villages sit on valley
floors, so airports in ski country are a closer match. The model here is the tested
recipe trained on the two earlier winters only, scored on winter 2025-26, at
airports it has never seen. Nothing here changes the recipe. It only decides where
the correction may be shown.
"""
import io, json, os, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
os.environ.setdefault("LOKY_MAX_CPU_COUNT", "8")
import numpy as np, pandas as pd
from check import CHOSEN
from clean import add_local_time
from config import INPUTS, RAW, ROOT
from download import METEO, get
from terrain import TERRAIN, describe
from train import D1, RECIPES, load

# Code, name, latitude, longitude, feet, kind of spot. Locations are from the Iowa
# Environmental Mesonet, which also keeps the readings.
AIRPORTS = [("ASE", "Aspen", 39.2232, -106.8689, 7815, "valley"), ("SBS", "Steamboat Springs", 40.5162, -106.8663, 6877, "valley"),
            ("GNB", "Granby, near Winter Park", 40.0904, -105.9113, 8208, "valley"), ("LXV", "Leadville, near Copper", 39.2281, -106.3161, 9928, "valley"),
            ("20V", "Kremmling", 40.0537, -106.3690, 7411, "valley"), ("GUC", "Gunnison", 38.5339, -106.9330, 7674, "valley"),
            ("33V", "Walden", 40.7503, -106.2715, 8150, "valley"), ("AEJ", "Buena Vista", 38.8142, -106.1207, 7946, "valley"),
            ("CCU", "Ridge above Copper", 39.4750, -106.1530, 12073, "ridge"), ("0CO", "Berthoud Pass", 39.7939, -105.7639, 12441, "ridge"),
            ("MYP", "Monarch Pass", 38.4840, -106.3168, 12031, "ridge"), ("CPW", "Wolf Creek Pass", 37.4500, -106.8000, 11759, "ridge"),
            ("5SM", "Sunlight", 39.4260, -107.3790, 10604, "ridge"), ("C07", "Walton Peak, near Steamboat", 40.3544, -106.6992, 10534, "ridge")]


def readings():
    """All the airports in one polite request, because the archive limits how often we may ask."""
    path = RAW / "airports" / "readings.csv"
    if not path.exists():
        path.parent.mkdir(exist_ok=True)
        q = [("station", a[0]) for a in AIRPORTS] + list({"data": "tmpf", "year1": 2025, "month1": 11, "day1": 1, "year2": 2026, "month2": 5, "day2": 1, "tz": "Etc/UTC", "format": "onlycomma", "missing": "empty"}.items())
        with urllib.request.urlopen("https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?" + urllib.parse.urlencode(q), timeout=100) as r:
            path.write_bytes(r.read())
    return pd.read_csv(path, dtype={"station": str}, low_memory=False)


def one(a):
    code, name, lat, lon, feet, kind = a
    path = RAW / "airports" / (code + ".pkl")
    if path.exists():
        return pd.read_pickle(path)
    m = READ[READ["station"] == code].copy()
    if m.empty:
        print("no readings from", name); return None
    # Readings come at odd minutes. Use the one closest to each hour, within 15 minutes.
    m["valid"] = pd.to_datetime(m["valid"]) - pd.Timedelta(hours=8)
    m = m.dropna(subset=["tmpf"]); m["date"] = m["valid"].dt.round("h"); m["off"] = (m["valid"] - m["date"]).abs()
    m = m[(m["off"] <= pd.Timedelta(minutes=15)) & m["tmpf"].between(-60, 95)].sort_values("off").drop_duplicates("date")
    d = get(METEO + urllib.parse.urlencode({"latitude": lat, "longitude": lon, "elevation": round(feet / 3.28084), "hourly": ",".join([v + "_previous_day1" for v in INPUTS] + ["temperature_2m_previous_day2"]),
                                            "start_date": "2025-11-01", "end_date": "2026-04-30", "temperature_unit": "fahrenheit", "wind_speed_unit": "mph", "precipitation_unit": "inch", "timezone": "Etc/GMT+8"}))
    p = pd.DataFrame(d["hourly"]); p["date"] = pd.to_datetime(p["time"])
    p = p.merge(m[["date", "tmpf"]], on="date").assign(name=name, kind=kind, feet=feet, **{k: v for k, v in describe(lat, lon).items() if k in TERRAIN})
    p.to_pickle(path); return p


if __name__ == "__main__":
    READ = readings()
    with ThreadPoolExecutor(3) as pool:
        p = pd.concat([x for x in pool.map(one, AIRPORTS) if x is not None], ignore_index=True)
    p = add_local_time(p); p = p[p["ski"]].copy()
    for name, x, size in [("hour", p["hour"], 24), ("year", p["day_of_year"], 365.25)]:
        p[name + "_sin"], p[name + "_cos"] = np.sin(2 * np.pi * x / size), np.cos(2 * np.pi * x / size)
    p["changed"] = p[D1] - p["temperature_2m_previous_day2"]
    p["clear_calm"] = (1 - p["cloud_cover_previous_day1"] / 100) * np.exp(-p["wind_speed_10m_previous_day1"] / 5)
    learn = load(); make, cols, _ = RECIPES[CHOSEN]
    p = p.dropna(subset=cols)
    p["add"] = make().fit(learn[cols], learn["miss"]).predict(p[cols])
    p["plain"] = p["tmpf"] - p[D1]; p["ours"] = p["plain"] - p["add"]
    a = lambda x: pd.Series({"hours": len(x), "plain": x["plain"].abs().mean(), "ours": x["ours"].abs().mean(), "plain_lean": x["plain"].mean(), "ours_lean": x["ours"].mean(), "avg_change": x["add"].mean()})
    c = ["plain", "ours", "add"]
    print(p.groupby(["kind", "name"])[c].apply(a).round(2).to_string()); print(p.groupby("kind")[c].apply(a).round(2).to_string())
    print(p.groupby(["kind", "hour"])[c].apply(a).round(2).to_string())
    q = p[(p["kind"] == "valley") & (p["add"] < -6)]; print("\nvalley hours where the model cools by more than 6 F"); print(a(q).round(2).to_string())
    out = {}
    for k, g in p.groupby("kind"):
        d = pd.DataFrame({"g": g["plain"].abs() - g["ours"].abs(), "n": 1}).groupby(g["day"]).sum().to_numpy(float)
        s = d[np.random.default_rng(0).integers(0, len(d), (1000, len(d)))].sum(axis=1); lo, hi = np.percentile(s[:, 0] / s[:, 1], [2.5, 97.5])
        out[k] = a(g).round(2).to_dict() | {"places": g["name"].nunique(), "low": round(lo, 2), "high": round(hi, 2), "off_by_80pct": round(float(g["ours"].abs().quantile(.8)), 1), "plain_off_by_80pct": round(float(g["plain"].abs().quantile(.8)), 1)}
    print(json.dumps(out, indent=1)); (ROOT / "villages_report.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
