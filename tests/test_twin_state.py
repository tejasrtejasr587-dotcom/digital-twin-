from __future__ import annotations

import pytest

from backend.engines import twin_state
from tests.conftest import make_record

PROFILE = {"name": "Alex", "sex": "male", "age_years": 32, "height_cm": 178.0, "weight_kg": 76.0, "wake_hour": 6.5}


def _state(**overrides):
    day = make_record("2026-12-21", **overrides)
    return twin_state.build_state(day, balance_kcal=-50.0, z_rhr=0.0, z_hrv=0.0, acwr=1.0)


def test_component_math():
    assert twin_state.sleep_score(8.0, 95.0) == pytest.approx(100.0)
    assert twin_state.sleep_score(4.0, 60.0) == pytest.approx(27.5)
    assert twin_state.sleep_score(10.0, 99.0) == pytest.approx(100.0)
    assert twin_state.autonomic_score(0.0, 0.0) == pytest.approx(50.0)
    assert twin_state.autonomic_score(1.0, -1.0) == pytest.approx(50.0 - 16.0)
    assert twin_state.load_score(1.0) == 100.0
    assert twin_state.load_score(0.8) == 100.0
    assert twin_state.load_score(1.3) == 100.0
    assert twin_state.load_score(0.4) == pytest.approx(65.0)
    assert twin_state.load_score(1.6) == pytest.approx(40.0)
    assert twin_state.stress_score(1.0) == 100.0
    assert twin_state.stress_score(10.0) == pytest.approx(28.0)
    assert twin_state.energy_balance_score(250.0) == 100.0
    assert twin_state.energy_balance_score(1250.0) == 0.0
    assert twin_state.respiratory_score(96.0, 14.0) == pytest.approx(0.65 * 100.0 * (4.0 / 6.0) + 35.0)
    assert twin_state.hydration_score(1.5) == 0.0
    assert twin_state.hydration_score(3.0) == 100.0
    cli = twin_state.cognitive_load_index(9.0, 9.0, 6.0)
    assert 0.0 <= cli <= 100.0
    assert twin_state.cognitive_load_status(40.0) == "optimal"
    assert twin_state.cognitive_load_status(40.1) == "caution"
    assert twin_state.cognitive_load_status(65.0) == "caution"
    assert twin_state.cognitive_load_status(65.1) == "overload"


def test_status_thresholds():
    assert twin_state.status_from_score(75.0) == "optimal"
    assert twin_state.status_from_score(74.99) == "caution"
    assert twin_state.status_from_score(55.0) == "caution"
    assert twin_state.status_from_score(54.99) == "overload"
    assert twin_state.status_label("optimal") == "Optimal"
    assert twin_state.status_label("caution") == "Caution"
    assert twin_state.status_label("overload") == "Overload"


def test_node_composition_and_readiness_bounds():
    state = _state()
    c = state["components"]
    assert state["nodes"]["cns"]["score"] == pytest.approx(round(0.40 * c["sleep"] + 0.30 * c["stress"] + 0.30 * c["autonomic"], 1))
    assert state["nodes"]["cardiovascular"]["score"] == pytest.approx(round(0.65 * c["autonomic"] + 0.35 * c["load"], 1))
    assert state["nodes"]["respiratory"]["score"] == pytest.approx(round(c["respiratory"], 1))
    assert state["nodes"]["metabolic"]["score"] == pytest.approx(round(0.50 * c["energy_balance"] + 0.25 * c["hydration"] + 0.25 * c["load"], 1))
    assert state["nodes"]["musculoskeletal"]["score"] == pytest.approx(round(0.50 * c["load"] + 0.30 * c["sleep"] + 0.20 * c["autonomic"], 1))
    expected_readiness = (
        0.20 * c["cns"]
        + 0.20 * c["cardiovascular"]
        + 0.10 * c["respiratory"]
        + 0.15 * c["metabolic"]
        + 0.15 * c["musculoskeletal"]
        + 0.20 * c["sleep"]
    )
    assert state["readiness"]["score"] == pytest.approx(round(expected_readiness, 1))
    assert 0.0 <= state["readiness"]["score"] <= 100.0
    assert set(state["nodes"]) == set(twin_state.NODE_KEYS)
    for node in state["nodes"].values():
        assert 0.0 <= node["score"] <= 100.0
        assert node["status"] == twin_state.status_from_score(node["score"])
        assert node["label"] and node["primary_metric"] and node["explanation"]
    assert state["layers"]["circadian"]["score"] == pytest.approx(round(c["sleep"], 1))
    assert state["layers"]["cns"]["node"] == "cns"


def test_bad_inputs_push_scores_down():
    good = _state()
    bad = _state(
        biometrics={"resting_hr_bpm": 70, "hrv_rmssd_ms": 35.0, "spo2_pct": 93.0, "respiratory_rate_rpm": 19.0},
        sleep={"duration_hours": 4.5, "efficiency_pct": 68.0, "bedtime_hour": 25.0},
        nutrition={"hydration_l": 1.4, "calories_in": 3900.0},
        cognitive={"self_reported_stress_1_10": 9, "screen_time_hours": 10.0, "deep_work_hours": 1.0},
    )
    assert bad["readiness"]["score"] < good["readiness"]["score"]
    for key in twin_state.NODE_KEYS:
        assert 0.0 <= bad["nodes"][key]["score"] <= 100.0
