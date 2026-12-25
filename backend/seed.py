"""Deterministic 30-day telemetry seed with realistic physiological correlations.

The final three days carry a deliberate accumulated-strain drift (rising resting HR,
suppressed HRV, shortening sleep) so baseline-drift anomaly detection has something
real to surface on Today.
"""
from __future__ import annotations

import random
from datetime import date as date_cls, timedelta
from typing import Any

from .repository import Repository

DEFAULT_SEED = 20261220
DAY_COUNT = 30
STRAIN_DAYS = 3

DEFAULT_PROFILE = {
    "name": "Alex Morgan",
    "sex": "male",
    "age_years": 32,
    "height_cm": 178.0,
    "weight_kg": 76.0,
    "wake_hour": 6.5,
}


def _clip(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def generate_days(seed: int = DEFAULT_SEED, today: date_cls | None = None) -> list[dict[str, Any]]:
    today = today or date_cls.today()
    rng = random.Random(seed)
    records: list[dict[str, Any]] = []

    prev_load = 320.0
    for index in range(DAY_COUNT):
        day_offset = index - (DAY_COUNT - 1)  # -29 … 0
        date = (today + timedelta(days=day_offset)).isoformat()
        strain = index >= DAY_COUNT - STRAIN_DAYS

        late_caffeine = rng.random() < (0.75 if strain else 0.16)
        if late_caffeine:
            caffeine_mg = 280.0 + rng.random() * 90.0
            last_caffeine_hour = _clip(rng.uniform(18.5, 21.0), 0.0, 24.0)
        else:
            caffeine_mg = 130.0 + rng.random() * 180.0
            last_caffeine_hour = _clip(rng.uniform(8.0, 15.5), 0.0, 24.0)
        caffeine_mg = round(caffeine_mg, 0)

        workout_day = index % 2 == 0 or strain
        if workout_day:
            if strain:
                workout_minutes = int(_clip(rng.uniform(60, 90), 0, 600))
                workout_met = round(_clip(rng.uniform(7.0, 8.6), 0, 20), 1)
            else:
                workout_minutes = int(_clip(rng.uniform(30, 60), 0, 600))
                workout_met = round(_clip(rng.uniform(5.0, 8.0), 0, 20), 1)
        else:
            workout_minutes = 0
            workout_met = 0.0
        load = round(workout_minutes * workout_met, 1)

        stress = 8 if strain else int(_clip(3 + (1 if rng.random() < 0.35 else 0) + (rng.random() < 0.2), 1, 8))

        sleep_hours = 7.4 + rng.gauss(0.0, 0.45)
        sleep_hours -= 0.45 if late_caffeine else 0.0
        sleep_hours -= min(0.6, 0.001 * prev_load)
        if strain:
            sleep_hours = 5.7 + (index - (DAY_COUNT - STRAIN_DAYS)) * 0.35 + rng.gauss(0.0, 0.1)
        sleep_hours = round(_clip(sleep_hours, 5.5, 9.5), 2)

        efficiency = 88.0 + (sleep_hours - 7.4) * 5.0
        efficiency -= 4.0 if late_caffeine else 0.0
        efficiency -= 1.8 * max(0, stress - 4)
        efficiency -= min(3.0, 0.004 * prev_load)
        efficiency += rng.gauss(0.0, 1.4)
        efficiency = round(_clip(efficiency, 68.0, 97.0), 1)

        bedtime = 22.9 + rng.gauss(0.0, 0.45) + (0.35 if late_caffeine else 0.0)
        bedtime = round(_clip(bedtime, 21.5, 25.5), 2)

        resting_hr = 51.5 + 0.004 * prev_load + 0.9 * (stress - 4) + (2.5 if sleep_hours < 6.5 else 0.0) + rng.gauss(0.0, 1.1)
        if strain:
            resting_hr += 6.0 + (index - (DAY_COUNT - STRAIN_DAYS)) * 1.6
        resting_hr = int(round(_clip(resting_hr, 46.0, 72.0), 0))

        hrv = 68.0 - 0.010 * prev_load - 2.2 * (stress - 4) - (4.0 if late_caffeine else 0.0) - (4.0 if sleep_hours < 6.5 else 0.0)
        hrv += rng.gauss(0.0, 2.4)
        if strain:
            hrv -= 13.0 + (index - (DAY_COUNT - STRAIN_DAYS)) * 2.2
        hrv = round(_clip(hrv, 38.0, 95.0), 1)

        spo2 = round(_clip(97.6 + rng.gauss(0.0, 0.7) - (0.7 if strain else 0.0), 95.5, 99.5), 1)
        respiratory_rate = round(_clip(13.5 + 0.18 * (stress - 4) + rng.gauss(0.0, 0.6), 12.0, 17.0), 1)

        steps = int(_clip(rng.uniform(6200, 10800) - (900 if strain else 0.0), 2500, 22000))
        deep_work = round(_clip(rng.uniform(2.0, 5.5) + (1.2 if strain else 0.0), 0.0, 12.0), 1)
        screen_time = round(_clip(rng.uniform(3.5, 7.5) + (1.5 if strain else 0.0), 0.0, 14.0), 1)

        calories_in = round(_clip(2450 + 0.35 * load - 120 * (stress - 4) + rng.gauss(0.0, 130), 1800, 3400), 1)
        protein_g = round(_clip(105 + rng.uniform(-18, 32) + (18 if strain else 0.0), 60, 220), 1)
        hydration = round(_clip(2.4 + 0.0006 * load + rng.gauss(0.0, 0.3) - (0.35 if strain else 0.0), 1.2, 4.2), 2)

        records.append(
            {
                "date": date,
                "biometrics": {
                    "resting_hr_bpm": resting_hr,
                    "hrv_rmssd_ms": hrv,
                    "spo2_pct": spo2,
                    "respiratory_rate_rpm": respiratory_rate,
                },
                "sleep": {
                    "duration_hours": sleep_hours,
                    "efficiency_pct": efficiency,
                    "bedtime_hour": bedtime,
                },
                "activity": {
                    "steps": steps,
                    "workout_minutes": workout_minutes,
                    "workout_met": workout_met,
                    "training_load_au": load,
                },
                "nutrition": {
                    "calories_in": calories_in,
                    "protein_g": protein_g,
                    "hydration_l": hydration,
                    "caffeine_mg": caffeine_mg,
                    "last_caffeine_hour": round(last_caffeine_hour, 1),
                },
                "cognitive": {
                    "deep_work_hours": deep_work,
                    "screen_time_hours": screen_time,
                    "self_reported_stress_1_10": stress,
                },
            }
        )
        prev_load = load
    return records


def seed_database(repo: Repository, seed: int = DEFAULT_SEED, today: date_cls | None = None) -> int:
    """Populate profile + 30 telemetry days when the database is empty. Returns rows inserted."""
    if repo.get_profile() is None:
        repo.save_profile(dict(DEFAULT_PROFILE))
    if repo.count_days() > 0:
        return 0
    records = generate_days(seed=seed, today=today)
    repo.import_days(records, source="seed")
    return len(records)
