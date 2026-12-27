"""Settings shared by every step, so the season dates are written down once."""
from pathlib import Path

ROOT = Path(__file__).parent
RAW = ROOT / "raw"

# Each block is downloaded and stored separately. "test" is the 2025-26 season.
# Nothing in training or tuning may read it. Nothing here touches 2026-27, which
# is saved for the live test once the model is locked.
# July and August are skipped: they are nothing like ski season, and the free
# weather service has a daily limit worth spending elsewhere.
SEASONS = {
    "2023-24": ("2024-01-15", "2024-06-30"),   # the archive starts about here
    "2024-25": ("2024-09-01", "2025-06-30"),
    "test": ("2025-11-01", "2026-04-30"),
}
TRAIN_SEASONS = ["2023-24", "2024-25"]

# Everything the model may use, as forecast ONE DAY EARLIER. The matching names
# without "_previous_day1" hold the latest forecast, which knows too much.
INPUTS = ["temperature_2m", "wind_speed_10m", "wind_gusts_10m", "cloud_cover",
          "relative_humidity_2m", "dew_point_2m", "precipitation",
          "shortwave_radiation", "surface_pressure"]
FORECAST_VARS = [f"{v}_previous_day1" for v in INPUTS] + \
                [f"temperature_2m_previous_day{n}" for n in range(2, 8)]
