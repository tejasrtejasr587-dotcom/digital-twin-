"""What-if scenario orchestrator: run baseline and simulated day through the same engines."""
from __future__ import annotations

import copy
from typing import Any, Mapping, Sequence

from . import anomaly, circadian, metabolic, training, twin_state

RPE_MET_INTERCEPT = 2.0
RPE_MET_SLOPE = 0.9
DEFAULT_HORIZON_HOURS = 48
FORECAST_ALERTNESS_COUPLING = 0.15

PRESETS: list[dict[str, Any]] = [
    {
        "id": "balanced_recovery",
        "name": "Balanced Recovery",
        "description": "Full sleep, an easy aerobic session, maintenance intake and early caffeine.",
        "params": {
            "sleep_hours": 8.0,
            "sleep_onset_shift_hours": -0.5,
            "workout_minutes": 40,
            "workout_met": 4.5,
            "caloric_delta_kcal": 0,
            "caffeine_mg": 100,
            "caffeine_time_hour": 9.0,
            "mental_stress_delta": -1.0,
            "horizon_hours": 48,
        },
    },
    {
        "id": "all_nighter_crunch",
        "name": "All-Nighter Crunch",
        "description": "Three hours of sleep, late caffeine and high stress after a crunch night.",
        "params": {
            "sleep_hours": 3.0,
            "sleep_onset_shift_hours": 0.5,
            "workout_minutes": 0,
            "workout_met": 2.0,
            "caloric_delta_kcal": 150,
            "caffeine_mg": 400,
            "caffeine_time_hour": 21.0,
            "mental_stress_delta": 4.0,
            "horizon_hours": 48,
        },
    },
    {
        "id": "high_intensity_race_prep",
        "name": "High-Intensity Race Prep",
        "description": "Long sleep, an early hard interval session and fuelled recovery.",
        "params": {
            "sleep_hours": 8.5,
            "sleep_onset_shift_hours": -1.0,
            "workout_minutes": 90,
            "workout_met": 10.0,
            "caloric_delta_kcal": 300,
            "caffeine_mg": 200,
            "caffeine_time_hour": 9.0,
            "mental_stress_delta": 0.0,
            "horizon_hours": 48,
        },
    },
    {
        "id": "late_caffeine_deficit",
        "name": "Late Caffeine + Deficit",
        "description": "Late-afternoon caffeine on a short night with a steep caloric deficit.",
        "params": {
            "sleep_hours": 6.5,
            "sleep_onset_shift_hours": 0.75,
            "workout_minutes": 75,
            "workout_met": 8.0,
            "caloric_delta_kcal": -600,
            "caffeine_mg": 300,
            "caffeine_time_hour": 19.0,
            "mental_stress_delta": 1.0,
            "horizon_hours": 48,
        },
    },
]

PRESET_BY_ID = {preset["id"]: preset for preset in PRESETS}


def _clip(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def met_from_rpe(rpe: float) -> float:
    return RPE_MET_INTERCEPT + RPE_MET_SLOPE * rpe


def rpe_from_met(met: float) -> float:
    return _clip((met - RPE_MET_INTERCEPT) / RPE_MET_SLOPE, 1.0, 10.0)


def normalize_bedtime(hour: float) -> float:
    """Map a clock hour into the [18, 30) bedtime convention (hours past midnight as 24+)."""
    h = hour % 24.0
    if h < 18.0:
        h += 24.0
    return round(h, 2)


def _clock_label(clock_hour: float) -> str:
    h = clock_hour % 24.0
    hours = int(h)
    minutes = int(round((h - hours) * 60.0))
    if minutes == 60:
        hours = (hours + 1) % 24
        minutes = 0
    return f"{hours:02d}:{minutes:02d}"


def _side_from_state(
    *,
    sleep_hours: float,
    raw_efficiency_pct: float,
    bedtime_hour: float,
    caffeine_mg: float,
    caffeine_time_hour: float,
    workout_intensity: float,
    workout_minutes: int,
    workout_met: float,
    training_load_au: float,
    caloric_delta_kcal: float,
    calories_in: float,
    work_stress_load: int,
) -> dict[str, Any]:
    penalty = circadian.caffeine_at_bedtime(caffeine_mg, caffeine_time_hour, bedtime_hour)
    effective_eff = circadian.effective_sleep_efficiency(raw_efficiency_pct, caffeine_mg, caffeine_time_hour, bedtime_hour)
    return {
        "sleep_hours": round(float(sleep_hours), 2),
        "sleep_efficiency_pct": round(float(effective_eff), 2),
        "raw_sleep_efficiency_pct": round(float(raw_efficiency_pct), 2),
        "bedtime_hour": round(float(bedtime_hour), 2),
        "caffeine_mg": round(float(caffeine_mg), 1),
        "caffeine_time_hour": round(float(caffeine_time_hour), 2),
        "workout_intensity": round(float(workout_intensity), 2),
        "workout_minutes": int(workout_minutes),
        "workout_met": round(float(workout_met), 2),
        "training_load_au": round(float(training_load_au), 1),
        "caloric_delta_kcal": round(float(caloric_delta_kcal), 1),
        "calories_in": round(float(calories_in), 1),
        "work_stress_load": int(work_stress_load),
        "caffeine_at_bedtime_mg": float(penalty["residual_mg"]),
        "caffeine_sleep_penalty_pp": float(penalty["penalty_pp"]),
        "caffeine_onset_delay_min": float(penalty["onset_delay_min"]),
        "caffeine_within_sleep_window": bool(penalty["within_window"]),
    }


def _autonomic_zs(days: Sequence[Mapping[str, Any]], index: int) -> tuple[float, float]:
    dates = [str(day["date"]) for day in days]
    rhr_values = [float(day["biometrics"]["resting_hr_bpm"]) for day in days]
    hrv_values = [float(day["biometrics"]["hrv_rmssd_ms"]) for day in days]
    rhr_stats = anomaly.baseline_stats(rhr_values, index, dates)
    hrv_stats = anomaly.baseline_stats(hrv_values, index, dates)
    z_rhr = anomaly.zscore(rhr_values[index], rhr_stats["mean"], rhr_stats["std"]) if rhr_stats else 0.0
    z_hrv = anomaly.zscore(hrv_values[index], hrv_stats["mean"], hrv_stats["std"]) if hrv_stats else 0.0
    return float(z_rhr), float(z_hrv)


def _apply_overrides(
    day: Mapping[str, Any],
    *,
    sleep_hours: float,
    effective_efficiency_pct: float,
    bedtime_hour: float,
    caffeine_mg: float,
    caffeine_time_hour: float,
    workout_minutes: int,
    workout_met: float,
    training_load_au: float,
    calories_in: float,
    work_stress_load: int,
) -> dict[str, Any]:
    synthetic = copy.deepcopy(dict(day))
    synthetic["sleep"]["duration_hours"] = round(float(sleep_hours), 2)
    synthetic["sleep"]["efficiency_pct"] = round(float(effective_efficiency_pct), 2)
    synthetic["sleep"]["bedtime_hour"] = round(float(bedtime_hour), 2)
    synthetic["nutrition"]["caffeine_mg"] = round(float(caffeine_mg), 1)
    synthetic["nutrition"]["last_caffeine_hour"] = round(float(caffeine_time_hour), 2)
    synthetic["nutrition"]["calories_in"] = round(float(calories_in), 1)
    synthetic["activity"]["workout_minutes"] = int(workout_minutes)
    synthetic["activity"]["workout_met"] = round(float(workout_met), 2)
    synthetic["activity"]["training_load_au"] = round(float(training_load_au), 1)
    synthetic["cognitive"]["self_reported_stress_1_10"] = int(work_stress_load)
    return synthetic


def _evaluate_side(
    *,
    state: dict[str, Any],
    synthetic_day: Mapping[str, Any],
    profile: Mapping[str, Any],
    acwr: float,
    ctl: float,
    atl: float,
    z_rhr: float,
    z_hrv: float,
    horizon_hours: int,
) -> dict[str, Any]:
    weight = float(profile["weight_kg"])
    bmr = metabolic.bmr_mifflin_st_jeor(profile["sex"], profile["age_years"], profile["height_cm"], weight)
    tdee = metabolic.estimate_tdee(
        bmr,
        float(synthetic_day["activity"]["steps"]),
        float(synthetic_day["activity"]["workout_minutes"]),
        float(synthetic_day["activity"]["workout_met"]),
        weight,
    )
    balance = metabolic.energy_balance(float(synthetic_day["nutrition"]["calories_in"]), tdee)
    twin = twin_state.build_state(synthetic_day, balance_kcal=balance, z_rhr=z_rhr, z_hrv=z_hrv, acwr=acwr)
    curve = circadian.simulate_alertness_curve(
        sleep_hours=float(state["sleep_hours"]),
        sleep_efficiency_pct=float(state["raw_sleep_efficiency_pct"]),
        bedtime_hour=float(state["bedtime_hour"]),
        caffeine_mg=float(state["caffeine_mg"]),
        caffeine_time_hour=float(state["caffeine_time_hour"]),
        wake_hour=float(profile["wake_hour"]),
        horizon_hours=horizon_hours,
    )
    side = dict(state)
    side.update(
        {
            "tdee_kcal": round(tdee, 1),
            "energy_balance_kcal": round(balance, 1),
            "ctl": round(ctl, 2),
            "atl": round(atl, 2),
            "acwr": round(acwr, 3),
            "readiness": twin["readiness"],
            "nodes": twin["nodes"],
            "layers": twin["layers"],
            "cognitive_load_index": twin["components"]["cognitive_load"],
            "cognitive_load_status": twin["cognitive_load_status"],
            "recovery_delay_hours": training.recovery_delay_hours(
                acwr=acwr,
                sleep_hours=float(state["sleep_hours"]),
                energy_balance_kcal=balance,
                load_au=float(synthetic_day["activity"]["training_load_au"]),
                ctl=float(ctl),
            ),
            "alertness": circadian.alertness_summary(curve),
        }
    )
    return {"side": side, "curve": curve, "components": twin["components"]}


def _deltas(baseline: Mapping[str, Any], simulated: Mapping[str, Any]) -> dict[str, Any]:
    scalar_keys = [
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
        "cognitive_load_index",
        "recovery_delay_hours",
    ]
    out: dict[str, Any] = {
        key: round(float(simulated[key]) - float(baseline[key]), 2) for key in scalar_keys
    }
    out["readiness"] = {"score": round(simulated["readiness"]["score"] - baseline["readiness"]["score"], 1)}
    out["alertness"] = {
        key: round(float(simulated["alertness"][key]) - float(baseline["alertness"][key]), 1)
        for key in ("mean", "peak", "trough", "peak_hour_offset")
    }
    out["nodes"] = {
        key: {"score": round(simulated["nodes"][key]["score"] - baseline["nodes"][key]["score"], 1)}
        for key in twin_state.NODE_KEYS
    }
    return out


def run_what_if(
    days: Sequence[Mapping[str, Any]],
    profile: Mapping[str, Any],
    params: Mapping[str, Any],
) -> dict[str, Any]:
    """Simulate a scenario on the last day in `days` (chronological, ending on the base day)."""
    if not days:
        raise ValueError("at least one telemetry day is required")
    base_index = len(days) - 1
    day = days[base_index]
    horizon_hours = int(params.get("horizon_hours") or DEFAULT_HORIZON_HOURS)

    raw_eff = float(day["sleep"]["efficiency_pct"])
    base_sleep_hours = float(day["sleep"]["duration_hours"])
    base_bedtime = float(day["sleep"]["bedtime_hour"])
    base_caffeine_mg = float(day["nutrition"]["caffeine_mg"])
    base_caffeine_time = float(day["nutrition"]["last_caffeine_hour"])
    base_minutes = int(day["activity"]["workout_minutes"])
    base_met = float(day["activity"]["workout_met"])
    base_load = float(day["activity"]["training_load_au"])
    base_calories = float(day["nutrition"]["calories_in"])
    base_stress = int(day["cognitive"]["self_reported_stress_1_10"])
    base_rpe = rpe_from_met(base_met)

    # ---- resolve simulated parameters -----------------------------------
    sim_sleep_hours = float(params["sleep_hours"]) if params.get("sleep_hours") is not None else base_sleep_hours
    shift = params.get("sleep_onset_shift_hours")
    shift_value = float(shift) if shift is not None else 0.0
    sim_bedtime = normalize_bedtime(base_bedtime + shift_value) if shift is not None else base_bedtime

    met_given = params.get("workout_met") is not None
    rpe_given = params.get("workout_intensity") is not None
    minutes_given = params.get("workout_minutes") is not None
    if met_given:
        sim_met = float(params["workout_met"])
        sim_rpe = rpe_from_met(sim_met)
    elif rpe_given:
        sim_rpe = float(params["workout_intensity"])
        sim_met = met_from_rpe(sim_rpe)
    else:
        sim_rpe = base_rpe
        sim_met = base_met
    sim_minutes = int(params["workout_minutes"]) if minutes_given else base_minutes
    intensity_given = met_given or rpe_given
    sim_load = round(sim_minutes * sim_met, 1) if (intensity_given or minutes_given) else base_load

    caloric_delta = float(params["caloric_delta_kcal"]) if params.get("caloric_delta_kcal") is not None else 0.0
    sim_calories = base_calories + caloric_delta

    sim_caffeine_mg = float(params["caffeine_mg"]) if params.get("caffeine_mg") is not None else base_caffeine_mg
    sim_caffeine_time = float(params["caffeine_time_hour"]) if params.get("caffeine_time_hour") is not None else base_caffeine_time
    if sim_caffeine_mg <= 0:
        sim_caffeine_time = 0.0

    stress_delta = float(params["mental_stress_delta"]) if params.get("mental_stress_delta") is not None else 0.0
    if params.get("mental_stress_delta") is not None:
        sim_stress = int(round(min(10.0, max(1.0, base_stress + stress_delta))))
    elif params.get("work_stress_load") is not None:
        sim_stress = int(params["work_stress_load"])
    else:
        sim_stress = base_stress

    resolved = {
        "sleep_hours": round(sim_sleep_hours, 2),
        "sleep_onset_shift_hours": round(shift_value, 2),
        "workout_intensity": round(sim_rpe, 2),
        "workout_met": round(sim_met, 2),
        "workout_minutes": sim_minutes,
        "mental_stress_delta": round(stress_delta, 2),
        "caloric_delta_kcal": round(caloric_delta, 1),
        "caffeine_mg": round(sim_caffeine_mg, 1),
        "caffeine_time_hour": round(sim_caffeine_time, 2),
        "work_stress_load": sim_stress,
        "horizon_hours": horizon_hours,
    }

    # ---- shared context ---------------------------------------------------
    series = training.series_from_days([dict(d) for d in days])
    base_row = series[-1]
    base_acwr = float(base_row["acwr"])
    base_ctl = float(base_row["ctl"])
    base_atl = float(base_row["atl"])
    sim_row = training.replace_day_load(series, base_index, sim_load)
    sim_acwr = float(sim_row["acwr"])
    sim_ctl = float(sim_row["ctl"])
    sim_atl = float(sim_row["atl"])
    z_rhr, z_hrv = _autonomic_zs(days, base_index)

    # ---- baseline side ----------------------------------------------------
    base_state = _side_from_state(
        sleep_hours=base_sleep_hours,
        raw_efficiency_pct=raw_eff,
        bedtime_hour=base_bedtime,
        caffeine_mg=base_caffeine_mg,
        caffeine_time_hour=base_caffeine_time if base_caffeine_mg > 0 else 0.0,
        workout_intensity=base_rpe,
        workout_minutes=base_minutes,
        workout_met=base_met,
        training_load_au=base_load,
        caloric_delta_kcal=0.0,
        calories_in=base_calories,
        work_stress_load=base_stress,
    )
    base_synthetic = _apply_overrides(
        day,
        sleep_hours=base_state["sleep_hours"],
        effective_efficiency_pct=base_state["sleep_efficiency_pct"],
        bedtime_hour=base_state["bedtime_hour"],
        caffeine_mg=base_state["caffeine_mg"],
        caffeine_time_hour=base_state["caffeine_time_hour"],
        workout_minutes=base_state["workout_minutes"],
        workout_met=base_state["workout_met"],
        training_load_au=base_state["training_load_au"],
        calories_in=base_state["calories_in"],
        work_stress_load=base_state["work_stress_load"],
    )
    baseline_eval = _evaluate_side(
        state=base_state,
        synthetic_day=base_synthetic,
        profile=profile,
        acwr=base_acwr,
        ctl=base_ctl,
        atl=base_atl,
        z_rhr=z_rhr,
        z_hrv=z_hrv,
        horizon_hours=horizon_hours,
    )

    # ---- simulated side ---------------------------------------------------
    sim_state = _side_from_state(
        sleep_hours=sim_sleep_hours,
        raw_efficiency_pct=raw_eff,
        bedtime_hour=sim_bedtime,
        caffeine_mg=sim_caffeine_mg,
        caffeine_time_hour=sim_caffeine_time,
        workout_intensity=sim_rpe,
        workout_minutes=sim_minutes,
        workout_met=sim_met,
        training_load_au=sim_load,
        caloric_delta_kcal=caloric_delta,
        calories_in=sim_calories,
        work_stress_load=sim_stress,
    )
    sim_synthetic = _apply_overrides(
        day,
        sleep_hours=sim_state["sleep_hours"],
        effective_efficiency_pct=sim_state["sleep_efficiency_pct"],
        bedtime_hour=sim_state["bedtime_hour"],
        caffeine_mg=sim_state["caffeine_mg"],
        caffeine_time_hour=sim_state["caffeine_time_hour"],
        workout_minutes=sim_state["workout_minutes"],
        workout_met=sim_state["workout_met"],
        training_load_au=sim_state["training_load_au"],
        calories_in=sim_state["calories_in"],
        work_stress_load=sim_state["work_stress_load"],
    )
    simulated_eval = _evaluate_side(
        state=sim_state,
        synthetic_day=sim_synthetic,
        profile=profile,
        acwr=sim_acwr,
        ctl=sim_ctl,
        atl=sim_atl,
        z_rhr=z_rhr,
        z_hrv=z_hrv,
        horizon_hours=horizon_hours,
    )

    baseline_side = baseline_eval["side"]
    simulated_side = simulated_eval["side"]

    series_rows: list[dict[str, Any]] = []
    for base_point, sim_point in zip(baseline_eval["curve"], simulated_eval["curve"]):
        hour_offset = float(base_point["hour_offset"])
        clock_hour = float(base_point["clock_hour"])
        series_rows.append(
            {
                "hour_offset": hour_offset,
                "clock_hour": clock_hour,
                "label": _clock_label(clock_hour),
                "asleep": bool(base_point["asleep"]) and bool(sim_point["asleep"]),
                "baseline_asleep": bool(base_point["asleep"]),
                "simulated_asleep": bool(sim_point["asleep"]),
                "baseline_alertness": float(base_point["alertness"]),
                "simulated_alertness": float(sim_point["alertness"]),
                "baseline_process_s": float(base_point["process_s"]),
                "simulated_process_s": float(sim_point["process_s"]),
                "baseline_process_c": float(base_point["process_c"]),
                "simulated_process_c": float(sim_point["process_c"]),
                "baseline_caffeine_mg": float(base_point["caffeine_mg_remaining"]),
                "simulated_caffeine_mg": float(sim_point["caffeine_mg_remaining"]),
            }
        )

    return {
        "date": str(day["date"]),
        "params": resolved,
        "baseline": baseline_side,
        "simulated": simulated_side,
        "deltas": _deltas(baseline_side, simulated_side),
        "series": series_rows,
    }
