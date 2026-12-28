"""Tests for reading lifts and runs. A mistake here could send someone to a closed lift."""
import datetime as dt, json, sys, unittest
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


class Snow(unittest.TestCase):
    """The ranking counts new snow the most, so a wrong number here picks the wrong mountain."""

    def read(self, today, before, depth=40, now=NOW):
        def day(date, fell):
            return {"sourceLastUpdated": f"{date}T12:36:00.000Z", "snowfall": {"24hour_inches": fell[0], "48hour_inches": fell[1]}, "baseDepth": {"inches": depth}}
        saved = {date: json.dumps({"data": day(when or date, fell)}) for date, when, fell in before}
        with mock.patch.object(status, "_file", {"snow": {"vail": {"data": day("2027-01-15", today)}}}), mock.patch.object(status, "now", now), \
                mock.patch.object(status, "get", lambda url: saved[url.split("/")[-1][:-5]]):
            return status.scraper_snow({"key": "vail"})

    def test_three_days_come_from_three_reports(self):
        got = self.read((2, 5), [("2027-01-14", None, (3, 7)), ("2027-01-13", None, (4, 4))])
        self.assertEqual([got["h24"], got["h48"], got["h72"], got["depth"], got["published"]], [2, 5, 9, 40, "2027-01-15 05:36"])

    def test_yesterdays_report_read_after_midnight_keeps_its_own_day(self):
        got = self.read((0, 2), [("2027-01-14", None, (0, 2)), ("2027-01-13", None, (2, 2)), ("2027-01-12", None, (1, 4))])
        self.assertEqual([got["h72"], got["published"]], [3, "2027-01-14 05:36"])

    def test_a_blank_report_falls_back_to_yesterdays(self):
        got = self.read((None, None), [("2027-01-14", None, (0, 2)), ("2027-01-13", None, (2, 2)), ("2027-01-12", None, (1, 4))])
        self.assertEqual([got["h72"], got["published"]], [3, "2027-01-14 05:36"])

    def test_a_doubtful_report_is_refused(self):
        good = [("2027-01-14", None, (3, 7)), ("2027-01-13", None, (4, 4))]
        for today, before, now in [
            ((6, 6), [("2027-01-14", None, (6, 6)), ("2027-01-13", None, (6, 6)), ("2027-01-12", None, (0, 0))], NOW),   # stuck: the same storm, counted twice
            ((2, 5), [good[0], ("2027-01-13", "2027-01-12", (4, 4))], NOW),  # an older report saved under this day
            ((None, 5), good[1:], NOW),
            ((2, 5), good[:1], NOW),                                         # a missing day
            ((2, 5), good, NOW + dt.timedelta(hours=40)),
        ]:
            with self.assertRaises((ValueError, KeyError)):
                self.read(today, before, now=now)


if __name__ == "__main__":
    unittest.main()
