from __future__ import annotations

import pytest

from backend.engines import metabolic
from tests.conftest import make_record

PROFILE = {"name": "Alex", "sex": "male", "age_years": 32, "height_cm": 178.0, "weight_kg": 76.0, "wake_hour": 6.5}


def test_mifflin_values_per_sex():
    # 10*76 + 6.25*178 - 5*32 = 1632.5 before the sex offset
    assert metabolic.bmr_mifflin_st_jeor("male", 32, 178, 76) == pytest.approx(1717.5)
    assert metabolic.bmr_mifflin_st_jeor("female", 32, 178, 76) == pytest.approx(1551.5)
    assert metabolic.bmr_mifflin_st_jeor("other", 32, 178, 76) == pytest.approx(1634.5)
    with pytest.raises(ValueError):
        metabolic.bmr_mifflin_st_jeor("unknown", 32, 178, 76)


def test_net_activity_burn():
    assert metabolic.net_activity_burn(8.0, 76, 45) == pytest.approx(7.0 * 76 * 0.75)
    assert metabolic.net_activity_burn(1.0, 76, 45) == 0.0
    assert metabolic.net_activity_burn(8.0, 76, 0) == 0.0


def test_walking_neat():
    assert metabolic.walk_burn(10000, 76) == pytest.approx(380.0)
    assert metabolic.walk_burn(-50, 76) == 0.0


def test_tdee_arithmetic_with_tef():
    bmr = 1717.5
    expected = (bmr + 380.0 + 399.0) * 1.10
    assert metabolic.estimate_tdee(bmr, 10000, 45, 8.0, 76) == pytest.approx(expected)


def test_energy_balance_sign():
    assert metabolic.energy_balance(2500, 2300) == pytest.approx(200.0)
    assert metabolic.energy_balance(1800, 2300) == pytest.approx(-500.0)


def test_daily_energy_breakdown_totals():
    day = make_record("2026-12-21")
    breakdown = metabolic.daily_energy_breakdown(day, PROFILE)
    subtotal = breakdown["bmr_kcal"] + breakdown["neat_kcal"] + breakdown["eat_kcal"]
    assert breakdown["tef_kcal"] == pytest.approx(0.10 * subtotal, abs=0.2)
    assert breakdown["tdee_kcal"] == pytest.approx(subtotal * 1.10, abs=0.2)
    assert breakdown["balance_kcal"] == pytest.approx(breakdown["calories_in_kcal"] - breakdown["tdee_kcal"], abs=0.2)


def test_adaptive_tdee_ewma_convergence():
    assert metabolic.adaptive_tdee([2400, 2400, 2400]) == pytest.approx(2400.0)
    # half-life of 7 days: after 7 updates at 3000, half the gap to 2000 remains
    assert metabolic.adaptive_tdee([2000.0] + [3000.0] * 7, half_life_days=7.0) == pytest.approx(2500.0, abs=1e-6)
    with pytest.raises(ValueError):
        metabolic.adaptive_tdee([])


def test_rolling_balance_series():
    days = [make_record(f"2026-12-{day:02d}") for day in range(15, 22)]
    rows = metabolic.rolling_balance_series(days, PROFILE, window=7)
    assert len(rows) == 7
    assert rows[-1]["rolling_7d_balance_kcal"] == pytest.approx(
        sum(row["balance_kcal"] for row in rows) / 7.0, abs=0.2
    )
    assert rows[0]["adaptive_tdee_kcal"] == pytest.approx(rows[0]["tdee_kcal"], abs=0.2)
