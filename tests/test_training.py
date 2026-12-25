from __future__ import annotations

import math

import pytest

from backend.engines import training
from tests.conftest import make_record


def test_ewma_step_response():
    alpha = 1.0 - math.exp(-1.0 / 7.0)
    assert training.ewma_step(0.0, 100.0, 7.0) == pytest.approx(100.0 * alpha)
    assert training.ewma_step(50.0, 50.0, 42.0) == 50.0
    value = 0.0
    for _ in range(7):
        value = training.ewma_step(value, 100.0, 7.0)
    assert value == pytest.approx(100.0 * (1.0 - math.exp(-1.0)), abs=1e-9)


def test_constant_load_gives_acwr_one():
    loads = [(f"2026-12-{day:02d}", 300.0) for day in range(1, 20)]
    series = training.training_load_series(loads)
    assert series[-1]["ctl"] == pytest.approx(300.0)
    assert series[-1]["atl"] == pytest.approx(300.0)
    assert series[-1]["acwr"] == 1.0
    assert series[-1]["status"] == "optimal"


def test_acwr_zone_boundaries():
    assert training.classify_acwr(0.8) == "optimal"
    assert training.classify_acwr(1.3) == "optimal"
    assert training.classify_acwr(0.79) == "caution"
    assert training.classify_acwr(1.31) == "caution"
    assert training.classify_acwr(0.5) == "caution"
    assert training.classify_acwr(0.49) == "overload"
    assert training.classify_acwr(1.5) == "caution"
    assert training.classify_acwr(1.51) == "overload"


def test_replace_day_load_changes_acwr():
    loads = [(f"2026-12-{day:02d}", 300.0) for day in range(1, 15)]
    series = training.training_load_series(loads)
    assert training.replace_day_load(series, len(series) - 1, 300.0)["acwr"] == pytest.approx(1.0)
    replaced = training.replace_day_load(series, len(series) - 1, 1500.0)
    alpha_ctl = 1.0 - math.exp(-1.0 / training.CTL_TAU_DAYS)
    alpha_atl = 1.0 - math.exp(-1.0 / training.ATL_TAU_DAYS)
    ctl = 300.0 + (1500.0 - 300.0) * alpha_ctl
    atl = 300.0 + (1500.0 - 300.0) * alpha_atl
    assert replaced["ctl"] == pytest.approx(ctl, abs=0.01)
    assert replaced["atl"] == pytest.approx(atl, abs=0.01)
    assert replaced["acwr"] == pytest.approx(atl / ctl, abs=0.002)
    assert replaced["acwr"] > 1.3


def test_series_from_days_matches_manual():
    days = [make_record("2026-12-20"), make_record("2026-12-21", activity={"training_load_au": 600.0})]
    series = training.series_from_days(days)
    assert [row["load"] for row in series] == [315.0, 600.0]
    assert series[-1]["atl"] > series[-1]["ctl"]
    assert training.training_load_series([]) == []


def test_recovery_delay_requires_strain_and_coincident_sleep_or_energy_gap():
    # Safe ACWR, load below 1.5x CTL: no acute strain, so no delay even with severe sleep debt.
    assert training.recovery_delay_hours(acwr=1.1, sleep_hours=3.0, energy_balance_kcal=-800.0, load_au=300.0, ctl=300.0) == 0.0
    # High strain alone, with full sleep and an energy surplus: no delay.
    assert training.recovery_delay_hours(acwr=1.8, sleep_hours=8.5, energy_balance_kcal=300.0, load_au=900.0, ctl=300.0) == 0.0
    # High strain plus sleep debt grows with the debt.
    light = training.recovery_delay_hours(acwr=1.8, sleep_hours=6.0, energy_balance_kcal=0.0, load_au=900.0, ctl=300.0)
    heavy = training.recovery_delay_hours(acwr=1.8, sleep_hours=4.0, energy_balance_kcal=0.0, load_au=900.0, ctl=300.0)
    assert 0.0 < light < heavy
    # High strain plus a caloric deficit grows with the deficit.
    small = training.recovery_delay_hours(acwr=1.8, sleep_hours=8.0, energy_balance_kcal=-500.0, load_au=900.0, ctl=300.0)
    large = training.recovery_delay_hours(acwr=1.8, sleep_hours=8.0, energy_balance_kcal=-900.0, load_au=900.0, ctl=300.0)
    assert 0.0 < small < large
    # A single session above 1.5x CTL counts as strain even when ACWR is still in the safe zone.
    assert training.recovery_delay_hours(acwr=1.1, sleep_hours=5.0, energy_balance_kcal=0.0, load_au=900.0, ctl=300.0) > 0.0


def test_recovery_delay_is_bounded_and_never_nan():
    for acwr in (0.0, 1.0, 1.8, 3.0, 50.0):
        for sleep in (0.0, 4.0, 12.0):
            for balance in (-5000.0, 0.0, 5000.0):
                delay = training.recovery_delay_hours(acwr=acwr, sleep_hours=sleep, energy_balance_kcal=balance, load_au=5000.0, ctl=100.0)
                assert math.isfinite(delay)
                assert 0.0 <= delay <= training.RECOVERY_DELAY_MAX_HOURS
