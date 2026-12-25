"""Training load engine: Banister CTL/ATL exponentially weighted moving averages and ACWR zones."""
from __future__ import annotations

import math
from typing import Sequence

CTL_TAU_DAYS = 42.0
ATL_TAU_DAYS = 7.0
ACWR_FLOOR = 1.0
ACWR_LOW_CAUTION = 0.5
ACWR_OPTIMAL_LOW = 0.8
ACWR_OPTIMAL_HIGH = 1.3
ACWR_HIGH_CAUTION = 1.5

SLEEP_DEBT_TARGET_HOURS = 7.0
SLEEP_DEBT_MAX_HOURS = 4.0
ENERGY_DEFICIT_FLOOR_KCAL = 300.0
ENERGY_DEFICIT_MAX_KCAL = 1000.0
RECOVERY_DELAY_MAX_HOURS = 36.0

ZONE_LABELS = {
    "optimal": "Optimal zone (0.8–1.3)",
    "caution": "Caution zone",
    "overload": "Overload zone",
}


def ewma_step(previous: float, value: float, tau_days: float) -> float:
    alpha = 1.0 - math.exp(-1.0 / tau_days)
    return previous + (value - previous) * alpha


def classify_acwr(acwr: float) -> str:
    if ACWR_OPTIMAL_LOW <= acwr <= ACWR_OPTIMAL_HIGH:
        return "optimal"
    if ACWR_LOW_CAUTION <= acwr < ACWR_OPTIMAL_LOW or ACWR_OPTIMAL_HIGH < acwr <= ACWR_HIGH_CAUTION:
        return "caution"
    return "overload"


def training_load_series(loads: Sequence[tuple[str, float]]) -> list[dict[str, float | str]]:
    """EWMA fitness (CTL, 42 d) and fatigue (ATL, 7 d) for a chronological list of (date, load)."""
    if not loads:
        return []
    first_load = float(loads[0][1])
    ctl = first_load
    atl = first_load
    results: list[dict[str, float | str]] = []
    for index, (date, load_value) in enumerate(loads):
        load = float(load_value)
        if index > 0:
            ctl = ewma_step(ctl, load, CTL_TAU_DAYS)
            atl = ewma_step(atl, load, ATL_TAU_DAYS)
        acwr = atl / max(ctl, ACWR_FLOOR)
        results.append(
            {
                "date": date,
                "load": round(load, 2),
                "ctl": round(ctl, 2),
                "atl": round(atl, 2),
                "acwr": round(acwr, 3),
                "status": classify_acwr(acwr),
            }
        )
    return results


def series_from_days(days: Sequence[dict]) -> list[dict[str, float | str]]:
    loads = [(day["date"], float(day["activity"]["training_load_au"])) for day in days]
    return training_load_series(loads)


def replace_day_load(series: Sequence[dict], index: int, new_load: float) -> dict[str, float | str]:
    """Re-run the EWMA with the load at `index` replaced by `new_load`; returns the row for `index`."""
    loads = [(str(row["date"]), float(row["load"])) for row in series]
    loads[index] = (loads[index][0], float(new_load))
    recomputed = training_load_series(loads)
    row = recomputed[index]
    return {"ctl": float(row["ctl"]), "atl": float(row["atl"]), "acwr": float(row["acwr"]), "status": str(row["status"])}


def recovery_delay_hours(
    acwr: float,
    sleep_hours: float,
    energy_balance_kcal: float,
    load_au: float | None = None,
    ctl: float | None = None,
) -> float:
    """Extra hours to return to baseline readiness when acute strain coincides with sleep debt or an energy deficit.

    strain        = max(acwr_strain, session_strain)
      acwr_strain    = clamp((acwr - 1.3) / 0.5, 0, 1.0)          (zero inside the safe ACWR zone)
      session_strain = clamp(load_au / max(ctl, 15) - 1.5, 0, 1)  (a day's load above 1.5x chronic fitness)
    sleep_debt_h  = clamp(7.0 - sleep_hours, 0, 4.0)
    deficit_kcal  = clamp(-energy_balance_kcal, 0, 1000) only when the balance is below -300 kcal
    delay         = strain * (3.0 * sleep_debt_h + deficit_kcal / 250.0), capped at 36 h.
    Returns 0.0 when there is no acute strain or neither sleep debt nor a caloric deficit is present.
    """
    acwr_strain = min(max(0.0, (float(acwr) - ACWR_OPTIMAL_HIGH) / 0.5), 1.0)
    session_strain = 0.0
    if load_au is not None and ctl is not None:
        session_strain = min(max(0.0, float(load_au) / max(float(ctl), 15.0) - 1.5), 1.0)
    strain = max(acwr_strain, session_strain)
    sleep_debt = min(max(0.0, SLEEP_DEBT_TARGET_HOURS - float(sleep_hours)), SLEEP_DEBT_MAX_HOURS)
    balance = float(energy_balance_kcal)
    raw_deficit = max(0.0, -balance) if balance < -ENERGY_DEFICIT_FLOOR_KCAL else 0.0
    deficit = min(raw_deficit, ENERGY_DEFICIT_MAX_KCAL)
    coincident = 3.0 * sleep_debt + deficit / 250.0
    if strain <= 0.0 or coincident <= 0.0:
        return 0.0
    return round(min(strain * coincident, RECOVERY_DELAY_MAX_HOURS), 1)
