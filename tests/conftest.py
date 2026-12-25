from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from backend.main import create_app  # noqa: E402

FIXED_TODAY = date(2026, 12, 21)


def make_record(date_str: str, **overrides):
    record = {
        "date": date_str,
        "biometrics": {"resting_hr_bpm": 54, "hrv_rmssd_ms": 64.0, "spo2_pct": 97.5, "respiratory_rate_rpm": 14.0},
        "sleep": {"duration_hours": 7.6, "efficiency_pct": 88.0, "bedtime_hour": 23.0},
        "activity": {"steps": 8200, "workout_minutes": 45, "workout_met": 7.0, "training_load_au": 315.0},
        "nutrition": {
            "calories_in": 2450.0,
            "protein_g": 120.0,
            "hydration_l": 2.6,
            "caffeine_mg": 180.0,
            "last_caffeine_hour": 10.0,
        },
        "cognitive": {"deep_work_hours": 3.5, "screen_time_hours": 5.0, "self_reported_stress_1_10": 4},
    }
    for section, values in overrides.items():
        if isinstance(values, dict) and section in record and isinstance(record[section], dict):
            record[section].update(values)
        else:
            record[section] = values
    return record


@pytest.fixture()
def seeded_app(tmp_path):
    return create_app(tmp_path / "seeded.db", today=FIXED_TODAY)


@pytest.fixture()
def client(seeded_app):
    with TestClient(seeded_app) as test_client:
        yield test_client


@pytest.fixture()
def empty_client(tmp_path):
    app = create_app(tmp_path / "empty.db", seed_on_start=False)
    with TestClient(app) as test_client:
        yield test_client
