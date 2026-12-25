"""Baseline-drift anomaly detection: 14-day rolling z-scores with full provenance."""
from __future__ import annotations

import math
from datetime import date as date_cls, timedelta
from typing import Any, Mapping, Sequence

WINDOW_DAYS = 14
MIN_SAMPLES = 5
CAUTION_Z = 1.5
OVERLOAD_Z = 2.2
STD_EPSILON = 1e-6

SEVERITY_LABELS = {"optimal": "Within Baseline", "caution": "Caution", "overload": "Overload"}

METRICS: list[dict[str, str]] = [
    {"metric": "resting_hr_bpm", "label": "Resting HR", "unit": "bpm", "section": "biometrics", "precision": "0"},
    {"metric": "hrv_rmssd_ms", "label": "HRV (rMSSD)", "unit": "ms", "section": "biometrics", "precision": "1"},
    {"metric": "duration_hours", "label": "Sleep Duration", "unit": "h", "section": "sleep", "precision": "1"},
]


def extract_metric(day: Mapping[str, Any], metric_def: Mapping[str, str]) -> float:
    return float(day[metric_def["section"]][metric_def["metric"]])


def severity_from_z(z_score: float) -> str:
    magnitude = abs(z_score)
    if magnitude >= OVERLOAD_Z:
        return "overload"
    if magnitude >= CAUTION_Z:
        return "caution"
    return "optimal"


def _window_indices(dates: Sequence[str], index: int, window_days: int = WINDOW_DAYS) -> list[int]:
    """Indices of records whose date falls in the `window_days` calendar days before dates[index]."""
    current = date_cls.fromisoformat(dates[index])
    start = current - timedelta(days=window_days)
    end = current - timedelta(days=1)
    result: list[int] = []
    for i in range(index):
        d = date_cls.fromisoformat(dates[i])
        if start <= d <= end:
            result.append(i)
    return result


def baseline_stats(values: Sequence[float], index: int, dates: Sequence[str] | None = None) -> dict[str, Any] | None:
    """Mean / population std over the prior window (never including `index`). None if < MIN_SAMPLES."""
    if dates is not None:
        idx_list = _window_indices(dates, index)
    else:
        idx_list = list(range(max(0, index - WINDOW_DAYS), index))
    window_values = [float(values[i]) for i in idx_list]
    if len(window_values) < MIN_SAMPLES:
        return None
    mean = sum(window_values) / len(window_values)
    variance = sum((v - mean) ** 2 for v in window_values) / len(window_values)
    std = math.sqrt(variance)
    if dates is not None:
        current = date_cls.fromisoformat(dates[index])
        window_start = (current - timedelta(days=WINDOW_DAYS)).isoformat()
        window_end = (current - timedelta(days=1)).isoformat()
    else:
        window_start = dates[idx_list[0]] if dates else ""
        window_end = dates[idx_list[-1]] if dates else ""
    return {
        "mean": mean,
        "std": std,
        "sample_count": len(window_values),
        "window_start": window_start,
        "window_end": window_end,
    }


def zscore(value: float, mean: float, std: float) -> float:
    return (value - mean) / max(std, STD_EPSILON)


def _fmt(value: float, precision: int) -> str:
    return f"{value:.{precision}f}"


_REASONING = {
    ("resting_hr_bpm", "above"): (
        "An elevated resting heart rate relative to your own baseline usually reflects incomplete autonomic "
        "recovery: accumulated training fatigue, dehydration, heat, alcohol or an oncoming illness all shift "
        "sympathetic tone upward.",
        "Prioritise an easy day, rehydrate, and repeat a resting measurement tomorrow morning.",
    ),
    ("resting_hr_bpm", "below"): (
        "A resting heart rate well below baseline can reflect strong parasympathetic tone after rest, but an "
        "unusually low reading alongside fatigue or poor sleep is worth watching.",
        "Confirm with a morning repeat measurement and check how you feel before hard training.",
    ),
    ("hrv_rmssd_ms", "below"): (
        "HRV below baseline signals reduced vagal (parasympathetic) tone. It typically follows poor or short "
        "sleep, late caffeine or alcohol, heavy training load and illness onset.",
        "Protect tonight's sleep, avoid a second hard session, and keep intensity conversational.",
    ),
    ("hrv_rmssd_ms", "above"): (
        "HRV above baseline suggests strong parasympathetic recovery and good readiness for load.",
        "A good day to place a quality session if resting HR and sleep agree.",
    ),
    ("duration_hours", "below"): (
        "Sleep below your recent baseline accumulates homeostatic sleep debt (Process S), raising daytime "
        "sleep pressure and blunting next-day HRV, alertness and glucose handling.",
        "Bring bedtime forward and consider a 20–30 minute early-afternoon nap; cap caffeine early.",
    ),
    ("duration_hours", "above"): (
        "Sleep well above baseline can be healthy compensation for debt, but a sudden jump may also accompany "
        "illness or recovery from a heavy block.",
        "Check energy, resting HR and HRV before adding training load.",
    ),
}

_FORMULA = "z = (value − μ) / σ, where μ and σ are the 14-day baseline mean and population std (ddof = 0)."

CORRELATE_MIN_R = 0.3


def _pearson(xs: Sequence[float], ys: Sequence[float]) -> float | None:
    n = len(xs)
    if n < 3:
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    syy = sum((y - my) ** 2 for y in ys)
    if sxx <= STD_EPSILON or syy <= STD_EPSILON:
        return None
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    return sxy / math.sqrt(sxx * syy)


def _correlates(
    days: Sequence[Mapping[str, Any]], index: int, metric_def: Mapping[str, str], dates: Sequence[str]
) -> list[dict[str, Any]]:
    """Other monitored metrics whose 14-day window co-varies with this one (|Pearson r| >= 0.3)."""
    idx_list = _window_indices(dates, index)
    target = [extract_metric(days[i], metric_def) for i in idx_list]
    factors: list[dict[str, Any]] = []
    for other in METRICS:
        if other["metric"] == metric_def["metric"]:
            continue
        series = [extract_metric(days[i], other) for i in idx_list]
        r = _pearson(target, series)
        if r is not None and abs(r) >= CORRELATE_MIN_R:
            factors.append(
                {
                    "metric": other["metric"],
                    "label": other["label"],
                    "r": round(r, 2),
                    "relationship": "positive" if r > 0 else "inverse",
                }
            )
    factors.sort(key=lambda factor: (-abs(float(factor["r"])), str(factor["metric"])))
    return factors


def detect_for_day(days: Sequence[Mapping[str, Any]], index: int) -> dict[str, Any]:
    """Evaluate all three metrics for days[index]; returns alerts, checked summaries and a text summary."""
    dates = [str(day["date"]) for day in days]
    current_date = dates[index]
    alerts: list[dict[str, Any]] = []
    checked: list[dict[str, Any]] = []
    for metric_def in METRICS:
        metric = metric_def["metric"]
        label = metric_def["label"]
        unit = metric_def["unit"]
        precision = int(metric_def["precision"])
        values = [extract_metric(day, metric_def) for day in days]
        value = values[index]
        stats = baseline_stats(values, index, dates)
        if stats is None:
            checked.append(
                {
                    "metric": metric,
                    "label": label,
                    "unit": unit,
                    "value": round(value, precision),
                    "baseline_mean": None,
                    "baseline_std": None,
                    "z_score": None,
                    "flagged": False,
                    "severity": "optimal",
                    "note": f"Needs at least {MIN_SAMPLES} prior days in the 14-day window to form a baseline.",
                }
            )
            continue
        mean = float(stats["mean"])
        std = float(stats["std"])
        z = zscore(value, mean, std)
        severity = severity_from_z(z)
        direction = "above" if z >= 0 else "below"
        flagged = severity != "optimal"
        checked.append(
            {
                "metric": metric,
                "label": label,
                "unit": unit,
                "value": round(value, precision),
                "baseline_mean": round(mean, 2),
                "baseline_std": round(std, 3),
                "z_score": round(z, 2),
                "flagged": flagged,
                "severity": severity,
            }
        )
        if not flagged:
            continue
        reasoning, action = _REASONING[(metric, direction)]
        difference = value - mean
        rel_word = "above" if direction == "above" else "below"
        explanation = (
            f"{label} is {_fmt(abs(difference), precision)} {unit + ' ' if unit not in {'', '/100'} else ''}"
            f"{rel_word} your 14-day baseline ({_fmt(mean, precision)} {unit}); "
            f"z = {z:+.2f}, which crosses the {SEVERITY_LABELS[severity].lower()} threshold "
            f"({'≥' if severity == 'overload' else '≥'} {OVERLOAD_Z if severity == 'overload' else CAUTION_Z})."
        ).replace("  ", " ")
        alerts.append(
            {
                "id": f"{metric}@{current_date}",
                "metric": metric,
                "label": label,
                "unit": unit,
                "date": current_date,
                "value": round(value, precision),
                "current_value": round(value, precision),
                "baseline_mean": round(mean, 2),
                "baseline_std": round(std, 3),
                "z_score": round(z, 2),
                "abs_z": round(abs(z), 2),
                "direction": direction,
                "severity": severity,
                "severity_label": SEVERITY_LABELS[severity],
                "window_days": WINDOW_DAYS,
                "sample_count": int(stats["sample_count"]),
                "window_start": stats["window_start"],
                "window_end": stats["window_end"],
                "thresholds": {"caution": CAUTION_Z, "overload": OVERLOAD_Z},
                "formula": _FORMULA,
                "formula_str": _FORMULA,
                "calculation": f"z = ({_fmt(value, precision)} − {mean:.2f}) / {std:.3f} = {z:+.2f}",
                "correlates": _correlates(days, index, metric_def, dates),
                "explanation": explanation,
                "reasoning": reasoning,
                "recommended_action": action,
            }
        )
    alerts.sort(key=lambda a: (-float(a["abs_z"]), str(a["metric"])))
    if alerts:
        names = ", ".join(f"{a['label']} ({a['z_score']:+.2f}σ)" for a in alerts)
        summary = f"{len(alerts)} baseline-drift alert{'s' if len(alerts) != 1 else ''}: {names}."
    else:
        summary = "All monitored biomarkers are within their 14-day steady-state band."
    return {"date": current_date, "alerts": alerts, "checked": checked, "summary": summary}
