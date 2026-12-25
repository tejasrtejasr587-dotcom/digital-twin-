from __future__ import annotations

from datetime import date, timedelta

import pytest

from backend.config import get_settings
from backend.db import init_db
from backend.engines import anomaly
from backend.repository import Repository
from backend.schemas import DayRecord
from backend.seed import DEFAULT_SEED, DAY_COUNT, generate_days, seed_database

TODAY = date(2026, 12, 21)
DAYS = generate_days(today=TODAY)


def _pearson(xs, ys):
    n = len(xs)
    mx, my = sum(xs) / n, sum(ys) / n
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    vx = sum((x - mx) ** 2 for x in xs) ** 0.5
    vy = sum((y - my) ** 2 for y in ys) ** 0.5
    return cov / (vx * vy)


def test_deterministic():
    assert generate_days(today=TODAY) == DAYS
    assert generate_days(seed=DEFAULT_SEED, today=TODAY) == DAYS
    assert generate_days(seed=DEFAULT_SEED + 1, today=TODAY) != DAYS


def test_thirty_consecutive_days_ending_today():
    assert len(DAYS) == DAY_COUNT == 30
    assert DAYS[-1]["date"] == TODAY.isoformat()
    assert DAYS[0]["date"] == (TODAY - timedelta(days=29)).isoformat()
    for earlier, later in zip(DAYS, DAYS[1:]):
        assert (date.fromisoformat(later["date"]) - date.fromisoformat(earlier["date"])).days == 1


def test_all_records_pass_schema():
    for record in DAYS:
        model = DayRecord.model_validate(record)
        assert model.activity.training_load_au is not None


def test_physiological_correlations():
    steady = DAYS[:-3]
    # Prior-day training load correlates positively with next-day resting HR and negatively with HRV
    prior_loads = [day["activity"]["training_load_au"] for day in steady[:-1]]
    next_rhr = [day["biometrics"]["resting_hr_bpm"] for day in steady[1:]]
    next_hrv = [day["biometrics"]["hrv_rmssd_ms"] for day in steady[1:]]
    assert _pearson(prior_loads, next_rhr) > 0.2
    assert _pearson(prior_loads, next_hrv) < -0.2
    # Same-night stress correlates negatively with HRV; late caffeine lowers sleep efficiency
    stress = [day["cognitive"]["self_reported_stress_1_10"] for day in steady]
    hrv = [day["biometrics"]["hrv_rmssd_ms"] for day in steady]
    assert _pearson(stress, hrv) < -0.2
    late = [day["sleep"]["efficiency_pct"] for day in steady if day["nutrition"]["last_caffeine_hour"] >= 18.0]
    early = [day["sleep"]["efficiency_pct"] for day in steady if day["nutrition"]["last_caffeine_hour"] < 18.0]
    assert late and early and sum(late) / len(late) < sum(early) / len(early) - 2.0


def test_strain_drift_produces_today_anomaly():
    last_three = DAYS[-3:]
    prior_rhr = sum(day["biometrics"]["resting_hr_bpm"] for day in DAYS[:-3]) / 28.0
    prior_hrv = sum(day["biometrics"]["hrv_rmssd_ms"] for day in DAYS[:-3]) / 28.0
    assert last_three[-1]["biometrics"]["resting_hr_bpm"] > prior_rhr + 6
    assert last_three[-1]["biometrics"]["hrv_rmssd_ms"] < prior_hrv - 10
    result = anomaly.detect_for_day(DAYS, len(DAYS) - 1)
    metrics = {alert["metric"]: alert for alert in result["alerts"]}
    assert "resting_hr_bpm" in metrics and metrics["resting_hr_bpm"]["direction"] == "above"
    assert "hrv_rmssd_ms" in metrics and metrics["hrv_rmssd_ms"]["direction"] == "below"
    assert any(alert["severity"] == "overload" for alert in result["alerts"])


def test_seed_database_is_idempotent(tmp_path):
    settings = get_settings(tmp_path / "seed.db")
    init_db(settings.db_path)
    repo = Repository(settings.db_path)
    assert seed_database(repo, today=TODAY) == DAY_COUNT
    assert repo.count_days() == DAY_COUNT
    assert seed_database(repo, today=TODAY) == 0
    assert repo.count_days() == DAY_COUNT
    latest = repo.get_day(TODAY.isoformat())
    assert latest is not None
    assert latest["date"] == TODAY.isoformat()
    # profile saved once
    profile = repo.get_profile()
    assert profile is not None and profile["name"] == "Alex Morgan"
