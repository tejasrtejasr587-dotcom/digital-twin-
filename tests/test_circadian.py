from __future__ import annotations

import pytest

from backend.engines import circadian


def test_process_c_shape():
    raw = circadian.process_c_raw
    # Local minimum at 14:30, local maximum at 18:30
    assert raw(14.5) < raw(14.0) and raw(14.5) < raw(15.0)
    assert raw(18.5) > raw(18.0) and raw(18.5) > raw(19.0)
    hourly = [raw(hour / 2.0) for hour in range(48)]
    assert min(hourly) == pytest.approx(raw(2.5), abs=1e-9)
    assert min(hourly) == pytest.approx(-1.5, abs=1e-9)
    assert max(hourly) == pytest.approx(raw(18.5), abs=1e-9)
    # Normalised Process C stays in [-1, 0.5]
    for hour in range(24):
        assert -1.0 - 1e-9 <= circadian.process_c(hour) <= 0.5 + 1e-9


def test_process_s_rises_awake_and_decays_asleep():
    s = 0.3
    assert circadian.advance_process_s(s, 4.0, asleep=False) > s
    assert circadian.advance_process_s(s, 4.0, asleep=True) < s
    assert circadian.advance_process_s(s, 0.0, asleep=False) == s
    for _ in range(200):
        s = circadian.advance_process_s(s, 1.0, asleep=False)
    assert circadian.S_LOWER <= s <= circadian.S_UPPER + 1e-9


def test_higher_efficiency_clears_pressure_faster():
    start = 0.9
    fast = circadian.advance_process_s(start, 4.0, asleep=True, efficiency_pct=95.0)
    slow = circadian.advance_process_s(start, 4.0, asleep=True, efficiency_pct=70.0)
    assert fast < slow


def test_caffeine_half_life_is_five_hours():
    assert circadian.caffeine_remaining(200, 0) == pytest.approx(200.0)
    assert circadian.caffeine_remaining(200, 5) == pytest.approx(100.0)
    assert circadian.caffeine_remaining(200, 10) == pytest.approx(50.0)
    assert circadian.caffeine_remaining(200, -1) == 0.0
    assert circadian.caffeine_remaining(0, 2) == 0.0


def test_sleep_penalty_is_gated_at_six_hours():
    just_outside = circadian.caffeine_at_bedtime(200, 17.0, 23.0)
    assert just_outside["within_window"] is False
    assert just_outside["penalty_pp"] == 0.0
    just_inside = circadian.caffeine_at_bedtime(200, 17.5, 23.0)
    assert just_inside["within_window"] is True
    assert just_inside["penalty_pp"] == pytest.approx(0.08 * 200 * 2 ** (-5.5 / 5.0), abs=0.01)
    zero_dose = circadian.caffeine_at_bedtime(0, 22.0, 23.0)
    assert zero_dose["within_window"] is False and zero_dose["penalty_pp"] == 0.0
    assert circadian.effective_sleep_efficiency(90.0, 0, 0, 23.0) == 90.0
    assert circadian.effective_sleep_efficiency(90.0, 300, 21.0, 23.0) < 90.0


def test_alertness_bounds_and_monotonic_sleep():
    curve = circadian.simulate_alertness_curve(
        sleep_hours=8.0,
        sleep_efficiency_pct=90.0,
        bedtime_hour=23.0,
        caffeine_mg=0.0,
        caffeine_time_hour=0.0,
        wake_hour=7.0,
        horizon_hours=48,
    )
    assert len(curve) == 49
    for point in curve:
        assert 0.0 <= point["alertness"] <= 100.0
        assert circadian.S_LOWER - 1e-6 <= point["process_s"] <= circadian.S_UPPER + 1e-6
    runs: list[list[float]] = []
    current: list[float] = []
    for point in curve:
        if point["asleep"]:
            current.append(point["process_s"])
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    assert len(runs) == 2 and all(len(run) >= 8 for run in runs)
    for run in runs:
        assert all(later < earlier for earlier, later in zip(run, run[1:]))


def test_caffeine_masks_afternoon_sleepiness():
    kwargs = dict(sleep_hours=7.0, sleep_efficiency_pct=88.0, bedtime_hour=23.0, wake_hour=7.0, horizon_hours=30)
    no_caffeine = circadian.simulate_alertness_curve(caffeine_mg=0.0, caffeine_time_hour=0.0, **kwargs)
    afternoon_caffeine = circadian.simulate_alertness_curve(caffeine_mg=200.0, caffeine_time_hour=11.5, **kwargs)
    # 11.5 h after 07:00 wake = 18:30 local: later afternoon (offset 8..11)
    later = [
        (base["alertness"], caff["alertness"])
        for base, caff in zip(no_caffeine, afternoon_caffeine)
        if 8 <= base["hour_offset"] <= 11
    ]
    assert later and all(caff > base for base, caff in later)
    summary = circadian.alertness_summary(afternoon_caffeine)
    assert set(summary) == {"mean", "peak", "trough", "peak_hour_offset"}
    assert summary["trough"] <= summary["mean"] <= summary["peak"]
