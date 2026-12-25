"""Circadian engine: Borbely two-process sleep regulation + caffeine pharmacokinetics.

Process S (homeostatic sleep pressure) rises toward S_U while awake and decays
toward S_L during sleep. Process C is a two-harmonic 24 h rhythm whose local
minimum sits at 14:30 (post-lunch dip) and whose global peak sits at 18:30.
"""
from __future__ import annotations

import math

S_UPPER = 1.0
S_LOWER = 0.15
TAU_RISE_H = 18.2
TAU_DECAY_BASE_H = 4.5
REFERENCE_EFFICIENCY_PCT = 85.0
MIN_SLEEP_EFFICIENCY_PCT = 60.0

CIRCADIAN_DIP_HOUR = 14.5
CIRCADIAN_PEAK_HOUR = 18.5
CIRCADIAN_SECOND_HARMONIC = 0.5
CIRCADIAN_SECOND_PHASE_HOUR = 8.5
CIRCADIAN_PEAK_RAW = 0.75
CIRCADIAN_MIN_RAW = -1.5
CIRCADIAN_NORM_DIVISOR = 1.5

CAFFEINE_HALF_LIFE_H = 5.0
CAFFEINE_MASK_POINTS_AT_200MG = 18.0
CAFFEINE_SLEEP_WINDOW_H = 6.0
CAFFEINE_SLEEP_PENALTY_PP_PER_MG = 0.08
CAFFEINE_SLEEP_PENALTY_MAX_PP = 25.0
SLEEP_ONSET_DELAY_MIN_PER_MG = 0.12
SLEEP_ONSET_DELAY_MAX_MIN = 60.0
MIN_EFFECTIVE_EFFICIENCY_PCT = 30.0

W_CIRCADIAN = 0.62
W_HOMEOSTATIC = 0.38

SUBSTEP_H = 0.05


def _clip(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def process_c_raw(clock_hour: float) -> float:
    """Unnormalised circadian drive. Local min 14:30 (0.5), max 18:30 (0.75), min 02:30 (-1.5)."""
    h = clock_hour % 24.0
    fundamental = math.cos(2.0 * math.pi * (h - CIRCADIAN_DIP_HOUR) / 24.0)
    harmonic = CIRCADIAN_SECOND_HARMONIC * math.cos(2.0 * math.pi * (h - CIRCADIAN_SECOND_PHASE_HOUR) / 12.0)
    return fundamental + harmonic


def process_c(clock_hour: float) -> float:
    """Normalised Process C in [-1, 0.5] (raw / 1.5)."""
    return process_c_raw(clock_hour) / CIRCADIAN_NORM_DIVISOR


def process_c_drive(clock_hour: float) -> float:
    """Circadian alertness drive C01 = (C_norm + 1) / 2, in [0, 0.75]."""
    return (process_c(clock_hour) + 1.0) / 2.0


def sleep_pressure_decay_tau(efficiency_pct: float) -> float:
    """Time constant (h) for overnight Process S decay; better efficiency clears pressure faster."""
    eff = _clip(efficiency_pct, MIN_SLEEP_EFFICIENCY_PCT, 100.0)
    return TAU_DECAY_BASE_H * REFERENCE_EFFICIENCY_PCT / eff


def advance_process_s(s: float, hours: float, asleep: bool, efficiency_pct: float = REFERENCE_EFFICIENCY_PCT) -> float:
    """Advance homeostatic pressure by `hours` either awake or asleep."""
    if hours <= 0:
        return s
    if asleep:
        tau = sleep_pressure_decay_tau(efficiency_pct)
        return S_LOWER + (s - S_LOWER) * math.exp(-hours / tau)
    return S_UPPER - (S_UPPER - s) * math.exp(-hours / TAU_RISE_H)


def normalize_process_s(s: float) -> float:
    return _clip((s - S_LOWER) / (S_UPPER - S_LOWER), 0.0, 1.0)


def caffeine_remaining(caffeine_mg: float, hours_since_dose: float) -> float:
    """First-order elimination with t_1/2 = 5.0 h. Zero before ingestion."""
    if caffeine_mg <= 0 or hours_since_dose < 0:
        return 0.0
    return caffeine_mg * math.pow(2.0, -hours_since_dose / CAFFEINE_HALF_LIFE_H)


def caffeine_at_bedtime(caffeine_mg: float, caffeine_time_hour: float, bedtime_hour: float) -> dict[str, float | bool]:
    """Sleep-onset penalty when caffeine is consumed within 6 h of bedtime."""
    hours_before_bed = (bedtime_hour - caffeine_time_hour) % 24.0
    within_window = bool(caffeine_mg > 0 and hours_before_bed < CAFFEINE_SLEEP_WINDOW_H)
    residual = caffeine_remaining(caffeine_mg, hours_before_bed) if within_window else 0.0
    penalty_pp = min(CAFFEINE_SLEEP_PENALTY_MAX_PP, CAFFEINE_SLEEP_PENALTY_PP_PER_MG * residual) if within_window else 0.0
    onset_delay_min = min(SLEEP_ONSET_DELAY_MAX_MIN, SLEEP_ONSET_DELAY_MIN_PER_MG * residual) if within_window else 0.0
    return {
        "hours_before_bed": round(hours_before_bed, 2),
        "within_window": within_window,
        "residual_mg": round(residual, 2),
        "penalty_pp": round(penalty_pp, 2),
        "onset_delay_min": round(onset_delay_min, 1),
    }


def effective_sleep_efficiency(efficiency_pct: float, caffeine_mg: float, caffeine_time_hour: float, bedtime_hour: float) -> float:
    penalty = caffeine_at_bedtime(caffeine_mg, caffeine_time_hour, bedtime_hour)["penalty_pp"]
    return _clip(efficiency_pct - float(penalty), MIN_EFFECTIVE_EFFICIENCY_PCT, 100.0)


def _clock(clock_hour: float) -> float:
    return round(clock_hour % 24.0, 4)


def _bedtime_offset_from_wake(bedtime_hour: float, wake_hour: float) -> float:
    offset = (bedtime_hour - wake_hour) % 24.0
    if offset <= 0:
        offset += 24.0
    return offset


def _caffeine_offset_from_wake(caffeine_time_hour: float, wake_hour: float) -> float:
    """Hours from wake to caffeine dose; afternoon/evening doses are positive, early-morning doses before wake are negative."""
    offset = caffeine_time_hour - wake_hour
    if offset > 12.0:
        offset -= 24.0
    return offset


def simulate_alertness_curve(
    *,
    sleep_hours: float,
    sleep_efficiency_pct: float,
    bedtime_hour: float,
    caffeine_mg: float,
    caffeine_time_hour: float,
    wake_hour: float = 7.0,
    horizon_hours: int = 48,
    step_hours: float = 1.0,
) -> list[dict[str, float | bool]]:
    """Hourly Process S / Process C / caffeine / alertness curve starting at wake on day 0."""
    eff_eff = effective_sleep_efficiency(sleep_efficiency_pct, caffeine_mg, caffeine_time_hour, bedtime_hour)
    bedtime_rel = _bedtime_offset_from_wake(bedtime_hour, wake_hour)
    duration = _clip(sleep_hours, 0.0, min(16.0, 24.0))
    dose_rel = _caffeine_offset_from_wake(caffeine_time_hour, wake_hour)

    def is_asleep(t: float) -> bool:
        if duration <= 0:
            return False
        phase = (t - bedtime_rel) % 24.0
        # phase == 0 is the first instant of sleep; handle the far edge by strict <. A phase just
        # below 24 means "almost bedtime" and must stay awake.
        return 0.0 <= phase < duration or (phase > 24.0 - 1e-9 and duration >= 24.0)

    # Warm-up to the fixed point of the wake -> sleep -> wake cycle.
    s_wake = 0.3
    for _ in range(12):
        s = s_wake
        cursor = 0.0
        for _ in range(2000):
            if cursor >= 24.0 - 1e-9:
                break
            nxt = min(24.0, cursor + SUBSTEP_H)
            mid = (cursor + nxt) / 2.0
            s = advance_process_s(s, nxt - cursor, is_asleep(mid), eff_eff)
            cursor = nxt
        s_wake = s

    points: list[dict[str, float | bool]] = []
    total_steps = int(round(horizon_hours / step_hours))
    s = s_wake
    t = 0.0
    for index in range(total_steps + 1):
        target_t = index * step_hours
        while t < target_t - 1e-9:
            nxt = min(target_t, t + SUBSTEP_H)
            mid = (t + nxt) / 2.0
            s = advance_process_s(s, nxt - t, is_asleep(mid), eff_eff)
            t = nxt
        clock = _clock(wake_hour + target_t)
        elapsed_since_dose = target_t - dose_rel
        remaining = caffeine_remaining(caffeine_mg, elapsed_since_dose)
        c_drive = process_c_drive(clock)
        s_norm = normalize_process_s(s)
        base_alert = 100.0 * (W_CIRCADIAN * c_drive + W_HOMEOSTATIC * (1.0 - s_norm))
        mask = CAFFEINE_MASK_POINTS_AT_200MG * (caffeine_mg / 200.0) * math.pow(2.0, -elapsed_since_dose / CAFFEINE_HALF_LIFE_H) if (caffeine_mg > 0 and elapsed_since_dose >= 0) else 0.0
        alertness = _clip(base_alert + mask, 0.0, 100.0)
        points.append(
            {
                "hour_offset": round(target_t, 2),
                "clock_hour": clock,
                "asleep": bool(is_asleep(target_t)),
                "process_s": round(s, 4),
                "process_c": round(process_c(clock), 4),
                "process_c_drive": round(c_drive, 4),
                "caffeine_mg_remaining": round(remaining, 2),
                "alertness": round(alertness, 1),
            }
        )
    return points


def alertness_summary(curve: list[dict[str, float | bool]]) -> dict[str, float]:
    values = [float(point["alertness"]) for point in curve]
    if not values:
        return {"mean": 0.0, "peak": 0.0, "trough": 0.0, "peak_hour_offset": 0.0}
    peak_value = max(values)
    peak_index = values.index(peak_value)
    return {
        "mean": round(sum(values) / len(values), 1),
        "peak": round(peak_value, 1),
        "trough": round(min(values), 1),
        "peak_hour_offset": float(curve[peak_index]["hour_offset"]),
    }
