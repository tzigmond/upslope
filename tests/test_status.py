"""Tests for reading lifts and runs. A mistake here could send someone to a closed lift."""
import datetime as dt, sys, unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "tools"))
import status                                                                # noqa: E402

NOW = dt.datetime(2027, 1, 15, 14, 7, tzinfo=dt.timezone.utc)                # 7:07am in Colorado


def report(lifts, seen="2027-01-15T06:55:00.1234567-07:00"):
    runs = [{"Name": "Riva Ridge", "Difficulty": "Black", "IsOpen": True, "IsGroomed": True},
            {"Name": "Riva Ridge", "Difficulty": "Black", "IsOpen": True, "IsGroomed": True},
            {"Name": "Prima", "Difficulty": "Expert", "IsOpen": None},
            {"Name": "Bwana Park", "Difficulty": "TerrainPark", "IsOpen": True},
            {"Name": "Gate 1", "Difficulty": "Unknown", "IsOpen": True}]
    return {"vail": {"date": "2027-01-15", "data": {"sourceLastUpdated": seen, "Lifts": lifts, "GroomingAreas": [{"Name": "Front", "Trails": runs}]}}}


class Scraper(unittest.TestCase):
    def read(self, file, now=NOW, **feed):
        with mock.patch.object(status, "_file", {"all": file}), mock.patch.object(status, "now", now):
            return status.scraper({"key": "vail", **feed})

    def test_counts_and_words(self):
        got = self.read(report([{"Name": "One", "Status": "Scheduled", "OpenTime": "08:30", "CloseTime": "15:30"}, {"Name": "Two", "Status": "Closed"}]))
        self.assertEqual(got["lifts"], {"open": 1, "total": 2})
        self.assertEqual(got["lift_list"][0][2:], ["scheduled", "8:30am to 3:30pm"])
        self.assertEqual(got["runs"], {"open": 1, "total": 2})               # no repeats, parks or gates
        self.assertEqual([r[2] for r in got["run_list"]], ["open", "closed", "open"])   # only a clear yes is open

    def test_old_news_is_refused(self):
        with self.assertRaises(ValueError):
            self.read(report([{"Name": "One", "Status": "Open"}], "2027-01-13T06:55:00-07:00"))
        with self.assertRaises(ValueError):
            self.read(report([{"Name": "One", "Status": "Open"}], None))

    def test_a_lift_that_has_not_started_is_not_called_closed(self):
        lifts = [{"Name": "Gondola", "Status": "Open"}, {"Name": "Plunge", "Status": "Closed"}]
        early = self.read(report([dict(x) for x in lifts]))
        self.assertIsNone(early["lifts"])
        self.assertEqual(early["lift_list"][1][2], "resting")
        noon = self.read(report([dict(x) for x in lifts]), NOW + dt.timedelta(hours=5))
        self.assertEqual(noon["lifts"], {"open": 1, "total": 2})

    def test_a_resort_can_use_words_its_own_way(self):
        got = self.read(report([{"Name": "One", "Status": "Open"}]), words={"Expert": "most_difficult"})
        self.assertEqual(got["run_list"][1][1], "most_difficult")

    def test_hours(self):
        self.assertEqual([status.span("9A", "3:30P"), status.span("9:00 AM", "4:00 PM"), status.span("08:30", "12:00"), status.span("", "4P")],
                         ["9am to 3:30pm", "9am to 4pm", "8:30am to 12pm", ""])


if __name__ == "__main__":
    unittest.main()
