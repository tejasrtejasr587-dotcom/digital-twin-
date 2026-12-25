"""Metabolic engine: Mifflin-St Jeor BMR, activity burn, TDEE and adaptive energy balance.

All inputs are plain DayRecord-shaped dicts (see backend/schemas.py) plus a profile dict.
"""
from __future__ import annotations

import math
from typing import Any, Mapping, Sequence

SEX_BMR_OFFSETS = {"male": 5.0, "female": -161.0, "other": -78.0}
WALK_KCAL_PER_STEP_PER_KG = 0.0005
THERMIC_EFFECT_RATE = 0.10
ADAPTIVE_TDEE_HALF_LIFE_DAYS = 7.0
ROLLING_WINDOW_DAYS = 7


def _round(value: float, digits: int = 1) -> float:
    return float(round(value, digits))


def bmr_mifflin_st_jeor(sex: str, age_years: float, height_cm: float, weight_kg: float) -> float:
    """Mifflin-St Jeor resting energy expenditure (kcal/day)."""
    if sex not in SEX_BMR_OFFSETS:
        raise ValueError(f"unsupported sex: {sex!r}")
    return 10.0 * weight_kg + 6.25 * height_cm - 5.0 * age_years + SEX_BMR_OFFSETS[sex]


def net_activity_burn(met: float, weight_kg: float, duration_min: float) -> float:
    """Net exercise energy expenditure: (MET - 1) * kg * hours (clamped >= 0)."""
    if duration_min <= 0 or met <= 1.0:
        return 0.0
    return (met - 1.0) * weight_kg * (duration_min / 60.0)


def walk_burn(steps: float, weight_kg: float) -> float:
    """Walking NEAT: ~0.04 kcal/step at 80 kg, scaled linearly with body mass."""
    return max(0.0, steps) * WALK_KCAL_PER_STEP_PER_KG * weight_kg


def estimate_tdee(bmr: float, steps: float, workout_minutes: float, workout_met: float, weight_kg: float) -> float:
    """BMR + walking NEAT + net exercise + 10% thermic effect."""
    neat = walk_burn(steps, weight_kg)
    eat = net_activity_burn(workout_met, weight_kg, workout_minutes)
    subtotal = bmr + neat + eat
    tef = THERMIC_EFFECT_RATE * subtotal
    return subtotal + tef


def energy_balance(calories_in: float, tdee: float) -> float:
    return calories_in - tdee


def daily_energy_breakdown(day: Mapping[str, Any], profile: Mapping[str, Any]) -> dict[str, float]:
    bmr = bmr_mifflin_st_jeor(profile["sex"], profile["age_years"], profile["height_cm"], profile["weight_kg"])
    steps = day["activity"]["steps"]
    minutes = day["activity"]["workout_minutes"]
    met = day["activity"]["workout_met"]
    weight = profile["weight_kg"]
    neat = walk_burn(steps, weight)
    eat = net_activity_burn(met, weight, minutes)
    subtotal = bmr + neat + eat
    tef = THERMIC_EFFECT_RATE * subtotal
    tdee = subtotal + tef
    calories_in = day["nutrition"]["calories_in"]
    return {
        "bmr_kcal": _round(bmr),
        "neat_kcal": _round(neat),
        "eat_kcal": _round(eat),
        "tef_kcal": _round(tef),
        "tdee_kcal": _round(tdee),
        "calories_in_kcal": _round(calories_in),
        "balance_kcal": _round(energy_balance(calories_in, tdee)),
    }


def adaptive_tdee(tdee_series: Sequence[float], half_life_days: float = ADAPTIVE_TDEE_HALF_LIFE_DAYS) -> float:
    """Exponentially weighted moving average of daily TDEE estimates."""
    if not tdee_series:
        raise ValueError("tdee_series must not be empty")
    alpha = 1.0 - math.pow(2.0, -1.0 / half_life_days)
    estimate = float(tdee_series[0])
    for value in tdee_series[1:]:
        estimate += alpha * (float(value) - estimate)
    return estimate


def rolling_balance_series(
    days: Sequence[Mapping[str, Any]],
    profile: Mapping[str, Any],
    window: int = ROLLING_WINDOW_DAYS,
) -> list[dict[str, float | str]]:
    """Per-day TDEE, energy balance, trailing 7-day balance trend and adaptive TDEE."""
    breakdowns = [daily_energy_breakdown(day, profile) for day in days]
    tdee_values = [b["tdee_kcal"] for b in breakdowns]
    results: list[dict[str, float | str]] = []
    running_tdee: list[float] = []
    for index, (day, breakdown) in enumerate(zip(days, breakdowns)):
        running_tdee.append(breakdown["tdee_kcal"])
        start = max(0, index - window + 1)
        balances = [breakdowns[i]["balance_kcal"] for i in range(start, index + 1)]
        rolling_mean = sum(balances) / len(balances)
        results.append(
            {
                "date": day["date"],
                "tdee_kcal": breakdown["tdee_kcal"],
                "calories_in_kcal": breakdown["calories_in_kcal"],
                "balance_kcal": breakdown["balance_kcal"],
                "rolling_7d_balance_kcal": _round(rolling_mean),
                "cumulative_balance_7d_kcal": _round(sum(balances)),
                "adaptive_tdee_kcal": _round(adaptive_tdee(running_tdee)),
            }
        )
    return results
