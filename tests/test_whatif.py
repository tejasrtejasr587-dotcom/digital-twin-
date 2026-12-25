from __future__ import annotations

from datetime import date

import pytest

from backend.engines import training, whatif
from backend.seed import DEFAULT_PROFILE, generate_days

TODAY = date(2026, 12, 21)
DAYS = generate_days(today=TODAY)
PROFILE = dict(DEFAULT_PROFILE)


def test_no_params_is_a_fixed_point():
    result = whatif.run_what_if(DAYS, PROFILE, {})
    deltas = result["deltas"]
    for key, value in deltas.items():
        if isinstance(value, (int, float)):
            assert value == 0.0, key
    assert deltas["readiness"]["score"] == 0.0
    for node in deltas["nodes"].values():
        assert node["score"] == 0.0
    for value in deltas["alertness"].values():
        assert value == 0.0
    assert result["baseline"]["training_load_au"] == pytest.approx(result["simulated"]["training_load_au"])
    assert result["date"] == TODAY.isoformat()


def test_late_caffeine_reduces_efficiency_and_sleep_score():
    baseline = whatif.run_what_if(DAYS, PROFILE, {})
    late = whatif.run_what_if(DAYS, PROFILE, {"caffeine_mg": 400, "caffeine_time_hour": 21.0})
    early = whatif.run_what_if(DAYS, PROFILE, {"caffeine_mg": 400, "caffeine_time_hour": 8.0})
    assert late["simulated"]["caffeine_sleep_penalty_pp"] > 0.0
    assert late["simulated"]["caffeine_at_bedtime_mg"] > 0.0
    assert early["simulated"]["caffeine_sleep_penalty_pp"] == 0.0
    assert late["simulated"]["sleep_efficiency_pct"] < early["simulated"]["sleep_efficiency_pct"]
    assert late["simulated"]["nodes"]["cns"]["score"] <= early["simulated"]["nodes"]["cns"]["score"]
    assert late["deltas"]["readiness"]["score"] <= 0.0
    assert late["simulated"]["sleep_efficiency_pct"] == pytest.approx(
        late["simulated"]["raw_sleep_efficiency_pct"] - late["simulated"]["caffeine_sleep_penalty_pp"], abs=0.05
    )
    assert baseline["simulated"]["sleep_efficiency_pct"] == pytest.approx(
        baseline["simulated"]["raw_sleep_efficiency_pct"] - baseline["simulated"]["caffeine_sleep_penalty_pp"], abs=0.05
    )


def test_acwr_delta_matches_training_engine():
    series = training.series_from_days(DAYS)
    params = {"workout_minutes": 120, "workout_intensity": 9.0}
    sim_met = 2.0 + 0.9 * 9.0
    sim_load = round(120 * sim_met, 1)
    expected = training.replace_day_load(series, len(series) - 1, sim_load)
    result = whatif.run_what_if(DAYS, PROFILE, params)
    assert result["simulated"]["training_load_au"] == pytest.approx(sim_load)
    assert result["simulated"]["acwr"] == pytest.approx(expected["acwr"], abs=0.002)
    assert result["simulated"]["ctl"] == pytest.approx(expected["ctl"], abs=0.02)
    assert result["simulated"]["atl"] == pytest.approx(expected["atl"], abs=0.02)
    # deltas are rounded to 2 decimals, so the rounding half-ULP is 0.005
    assert result["deltas"]["acwr"] == pytest.approx(result["simulated"]["acwr"] - result["baseline"]["acwr"], abs=0.005)


def test_presets_resolve_and_change_state():
    resolved_ids = set()
    for preset in whatif.PRESETS:
        result = whatif.run_what_if(DAYS, PROFILE, preset["params"])
        resolved_ids.add(preset["id"])
        assert set(result["params"]) >= set(preset["params"])
        assert result["params"]["sleep_hours"] == preset["params"]["sleep_hours"]
        assert len(result["series"]) == preset["params"]["horizon_hours"] + 1
        assert 0.0 <= result["simulated"]["readiness"]["score"] <= 100.0
        if preset["id"] != "current":
            assert any(abs(v) > 1e-6 for v in result["deltas"]["alertness"].values())
    assert resolved_ids == {
        "balanced_recovery",
        "all_nighter_crunch",
        "high_intensity_race_prep",
        "late_caffeine_deficit",
    }
    assert whatif.PRESET_BY_ID["all_nighter_crunch"]["params"]["caffeine_time_hour"] == 21.0


def test_deltas_equal_simulated_minus_baseline():
    result = whatif.run_what_if(DAYS, PROFILE, whatif.PRESET_BY_ID["high_intensity_race_prep"]["params"])
    base, sim, deltas = result["baseline"], result["simulated"], result["deltas"]
    for key in (
        "sleep_hours",
        "sleep_efficiency_pct",
        "bedtime_hour",
        "caffeine_mg",
        "caffeine_time_hour",
        "workout_intensity",
        "workout_minutes",
        "workout_met",
        "training_load_au",
        "caloric_delta_kcal",
        "calories_in",
        "work_stress_load",
        "caffeine_at_bedtime_mg",
        "caffeine_sleep_penalty_pp",
        "tdee_kcal",
        "energy_balance_kcal",
        "ctl",
        "atl",
        "acwr",
    ):
        assert deltas[key] == pytest.approx(sim[key] - base[key], abs=0.02), key
    assert deltas["readiness"]["score"] == pytest.approx(sim["readiness"]["score"] - base["readiness"]["score"], abs=0.11)
    for key in ("mean", "peak", "trough", "peak_hour_offset"):
        assert deltas["alertness"][key] == pytest.approx(sim["alertness"][key] - base["alertness"][key], abs=0.11)
    for key in sim["nodes"]:
        assert deltas["nodes"][key]["score"] == pytest.approx(sim["nodes"][key]["score"] - base["nodes"][key]["score"], abs=0.11)


def test_longer_sleep_and_caloric_surplus_move_expected_biomarkers():
    result = whatif.run_what_if(DAYS, PROFILE, {"sleep_hours": 9.0, "caloric_delta_kcal": 500})
    assert result["simulated"]["calories_in"] == pytest.approx(result["baseline"]["calories_in"] + 500.0)
    assert result["deltas"]["energy_balance_kcal"] == pytest.approx(500.0, abs=0.2)
    # Today's baseline sleep is short; 9 h lifts the sleep component and CNS node.
    assert result["simulated"]["nodes"]["cns"]["score"] > result["baseline"]["nodes"]["cns"]["score"]
    assert len(result["series"]) == 49
    assert result["series"][0]["hour_offset"] == 0.0
    assert result["series"][-1]["hour_offset"] == 48.0


def test_met_and_mental_stress_delta_params_are_resolved():
    base = whatif.run_what_if(DAYS, PROFILE, {"horizon_hours": 48})
    result = whatif.run_what_if(
        DAYS, PROFILE, {"workout_met": 9.0, "workout_minutes": 60, "mental_stress_delta": 3, "horizon_hours": 48}
    )
    assert result["params"]["workout_met"] == pytest.approx(9.0)
    assert result["params"]["mental_stress_delta"] == pytest.approx(3.0)
    # 60 min at 9 MET is 540 AU of training load.
    assert result["simulated"]["training_load_au"] == pytest.approx(540.0, abs=0.1)
    assert result["simulated"]["workout_met"] == pytest.approx(9.0)
    assert result["simulated"]["work_stress_load"] == min(10, base["baseline"]["work_stress_load"] + 3)
    # MET drives intensity without the legacy RPE parameter.
    assert result["simulated"]["workout_met"] > base["baseline"]["workout_met"]


def test_recovery_delay_is_part_of_sides_and_deltas():
    for preset in whatif.PRESETS:
        result = whatif.run_what_if(DAYS, PROFILE, preset["params"])
        base_delay = result["baseline"]["recovery_delay_hours"]
        sim_delay = result["simulated"]["recovery_delay_hours"]
        assert 0.0 <= base_delay <= training.RECOVERY_DELAY_MAX_HOURS
        assert 0.0 <= sim_delay <= training.RECOVERY_DELAY_MAX_HOURS
        assert result["deltas"]["recovery_delay_hours"] == pytest.approx(sim_delay - base_delay, abs=0.05)
    race = whatif.run_what_if(DAYS, PROFILE, whatif.PRESET_BY_ID["high_intensity_race_prep"]["params"])
    assert race["simulated"]["recovery_delay_hours"] > race["baseline"]["recovery_delay_hours"]
