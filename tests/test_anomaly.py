from __future__ import annotations

from datetime import date, timedelta

import pytest

from backend.engines import anomaly
from tests.conftest import make_record


def _days(count: int = 20, end: date = date(2026, 12, 21)):
    return [make_record((end - timedelta(days=count - 1 - i)).isoformat()) for i in range(count)]


def test_zscore_exact_arithmetic():
    assert anomaly.zscore(10.0, 5.0, 2.0) == pytest.approx(2.5)
    assert anomaly.zscore(3.0, 5.0, 2.0) == pytest.approx(-1.0)
    assert anomaly.zscore(9.0, 5.0, 0.0) == pytest.approx(4.0 / anomaly.STD_EPSILON)
    assert anomaly.zscore(5.0, 5.0, 0.0) == 0.0


def test_baseline_excludes_evaluated_day_and_uses_fourteen_day_window():
    days = _days(20)
    values = [50.0 + i for i in range(20)]
    dates = [day["date"] for day in days]
    values[-1] = 999.0  # today's spike must not contaminate its own baseline
    stats = anomaly.baseline_stats(values, 19, dates)
    assert stats is not None
    window = values[5:19]  # 14 calendar days strictly before 2026-12-21
    assert stats["sample_count"] == 14
    assert stats["mean"] == pytest.approx(sum(window) / 14)
    assert stats["std"] == pytest.approx((sum((v - stats["mean"]) ** 2 for v in window) / 14) ** 0.5)
    assert stats["window_start"] == "2026-12-07"
    assert stats["window_end"] == "2026-12-20"


def test_minimum_sample_rule():
    days = _days(5)
    values = [50.0, 51.0, 52.0, 53.0, 99.0]
    dates = [day["date"] for day in days]
    assert anomaly.baseline_stats(values, 4, dates) is None  # only 4 prior days
    days6 = _days(6)
    assert anomaly.baseline_stats(values + [54.0], 5, [day["date"] for day in days6]) is not None
    assert anomaly.baseline_stats(values, 2) is None


def test_threshold_boundaries():
    assert anomaly.severity_from_z(1.49) == "optimal"
    assert anomaly.severity_from_z(-1.49) == "optimal"
    assert anomaly.severity_from_z(1.5) == "caution"
    assert anomaly.severity_from_z(-1.5) == "caution"
    assert anomaly.severity_from_z(2.19) == "caution"
    assert anomaly.severity_from_z(2.2) == "overload"
    assert anomaly.severity_from_z(-2.2) == "overload"


def test_detect_for_day_provenance_and_stable_baseline():
    days = _days(20)
    for i, day in enumerate(days[:-1]):
        day["biometrics"]["resting_hr_bpm"] = 53 if i % 2 else 55
        day["biometrics"]["hrv_rmssd_ms"] = 65.0 if i % 2 else 67.0
        day["sleep"]["duration_hours"] = 7.5 if i % 2 else 7.7
    days[-1]["biometrics"]["resting_hr_bpm"] = 64
    days[-1]["biometrics"]["hrv_rmssd_ms"] = 48.0
    days[-1]["sleep"]["duration_hours"] = 5.5
    result = anomaly.detect_for_day(days, len(days) - 1)
    assert result["date"] == "2026-12-21"
    assert len(result["checked"]) == 3
    flagged = {alert["metric"]: alert for alert in result["alerts"]}
    assert set(flagged) == {"resting_hr_bpm", "hrv_rmssd_ms", "duration_hours"}
    for alert in result["alerts"]:
        for key in (
            "id",
            "metric",
            "label",
            "date",
            "value",
            "baseline_mean",
            "baseline_std",
            "z_score",
            "direction",
            "severity",
            "severity_label",
            "window_days",
            "sample_count",
            "window_start",
            "window_end",
            "thresholds",
            "formula",
            "calculation",
            "explanation",
            "reasoning",
            "recommended_action",
        ):
            assert key in alert
        assert alert["window_days"] == 14
        assert alert["sample_count"] == 14
        assert alert["formula"] == (
            "z = (value − μ) / σ, where μ and σ are the 14-day baseline mean and population std (ddof = 0)."
        )
        assert alert["calculation"].startswith("z = (") and " = " in alert["calculation"]
    assert flagged["resting_hr_bpm"]["direction"] == "above"
    assert flagged["hrv_rmssd_ms"]["direction"] == "below"
    assert flagged["duration_hours"]["direction"] == "below"
    assert flagged["resting_hr_bpm"]["severity"] == "overload"
    # Sorted by |z| descending
    abs_z = [alert["abs_z"] for alert in result["alerts"]]
    assert abs_z == sorted(abs_z, reverse=True)
    assert result["summary"].startswith("3 baseline-drift alerts")


def test_detect_for_day_no_alerts_on_flat_baseline():
    days = _days(15)
    result = anomaly.detect_for_day(days, len(days) - 1)
    assert result["alerts"] == []
    assert all(not item["flagged"] for item in result["checked"])
    assert result["summary"].startswith("All monitored biomarkers")
