"""Composite twin state: component scores, five physiological nodes, readiness and biomarkers.

Pure functions only. Callers supply z-scores (resting HR, HRV) and ACWR from the
anomaly / training engines; missing baselines use z = 0.
"""
from __future__ import annotations

from typing import Any, Mapping

STATUS_OPTIMAL = "optimal"
STATUS_CAUTION = "caution"
STATUS_OVERLOAD = "overload"

STATUS_LABELS = {
    STATUS_OPTIMAL: "Optimal",
    STATUS_CAUTION: "Caution",
    STATUS_OVERLOAD: "Overload",
}

NODE_KEYS = ["cns", "cardiovascular", "respiratory", "metabolic", "musculoskeletal"]

NODE_LABELS = {
    "cns": "Brain & CNS",
    "cardiovascular": "Heart & Autonomic",
    "respiratory": "Respiratory",
    "metabolic": "Core & Metabolic",
    "musculoskeletal": "Musculoskeletal",
}

NODE_WEIGHTS = {
    "cns": 1.2,
    "metabolic": 0.8,
    "cardiovascular": 0.6,
    "musculoskeletal": 0.6,
    "respiratory": 0.4,
}

LAYER_DEFS = [
    {"key": "cardiovascular", "label": "Cardiovascular", "node": "cardiovascular"},
    {"key": "cns", "label": "CNS / Cognitive", "node": "cns"},
    {"key": "metabolic", "label": "Metabolic", "node": "metabolic"},
    {"key": "musculoskeletal", "label": "Musculoskeletal", "node": "musculoskeletal"},
    {"key": "circadian", "label": "Circadian / Sleep", "node": "cns"},
]

BIOMARKER_DEFS = [
    {"key": "resting_hr", "label": "Resting HR", "unit": "bpm", "precision": 0, "higher_is_better": False, "node": "cardiovascular"},
    {"key": "hrv", "label": "HRV (rMSSD)", "unit": "ms", "precision": 1, "higher_is_better": True, "node": "cardiovascular"},
    {"key": "sleep_efficiency", "label": "Sleep Efficiency", "unit": "%", "precision": 1, "higher_is_better": True, "node": "cns"},
    {"key": "energy_balance", "label": "Energy Balance", "unit": "kcal", "precision": 0, "higher_is_better": False, "node": "metabolic"},
    {"key": "acwr", "label": "Training Load Ratio", "unit": "", "precision": 2, "higher_is_better": False, "node": "musculoskeletal"},
    {"key": "cognitive_load", "label": "Cognitive Load Index", "unit": "/100", "precision": 0, "higher_is_better": False, "node": "cns"},
]


def clip(value: float, low: float = 0.0, high: float = 100.0) -> float:
    return max(low, min(high, value))


def status_from_score(score: float) -> str:
    if score >= 75.0:
        return STATUS_OPTIMAL
    if score >= 55.0:
        return STATUS_CAUTION
    return STATUS_OVERLOAD


def status_label(status: str) -> str:
    return STATUS_LABELS[status]


def sleep_score(sleep_hours: float, efficiency_pct: float) -> float:
    return 0.55 * 100.0 * clip(sleep_hours / 8.0, 0.0, 1.0) + 0.45 * 100.0 * clip((efficiency_pct - 60.0) / 35.0, 0.0, 1.0)


def autonomic_score(z_rhr: float, z_hrv: float) -> float:
    hrv_component = clip(50.0 + 16.0 * z_hrv)
    rhr_component = clip(50.0 - 16.0 * z_rhr)
    return (hrv_component + rhr_component) / 2.0


def load_score(acwr: float) -> float:
    if 0.8 <= acwr <= 1.3:
        return 100.0
    if acwr < 0.8:
        return clip(100.0 - (0.8 - acwr) / 0.8 * 70.0)
    return clip(100.0 - (acwr - 1.3) / 0.3 * 60.0)


def stress_score(stress_1_10: float) -> float:
    return clip(100.0 - (stress_1_10 - 1.0) * 8.0)


def respiratory_score(spo2_pct: float, respiratory_rate_rpm: float) -> float:
    oxygen = 0.65 * 100.0 * clip((spo2_pct - 92.0) / 6.0, 0.0, 1.0)
    deviation = max(0.0, abs(respiratory_rate_rpm - 14.0) - 2.0)
    rate = 0.35 * clip(100.0 - 20.0 * deviation)
    return oxygen + rate


def energy_balance_score(balance_kcal: float) -> float:
    return clip(100.0 - max(0.0, abs(balance_kcal) - 250.0) / 10.0)


def hydration_score(hydration_l: float) -> float:
    return 100.0 * clip((hydration_l - 1.5) / 1.5, 0.0, 1.0)


def cognitive_load_index(stress_1_10: float, screen_time_hours: float, sleep_hours: float) -> float:
    return 100.0 * (
        0.45 * (stress_1_10 - 1.0) / 9.0
        + 0.30 * clip(screen_time_hours / 10.0, 0.0, 1.0)
        + 0.25 * clip((8.0 - sleep_hours) / 8.0, 0.0, 1.0)
    )


def cognitive_load_status(cli: float) -> str:
    if cli <= 40.0:
        return STATUS_OPTIMAL
    if cli <= 65.0:
        return STATUS_CAUTION
    return STATUS_OVERLOAD


def compute_components(
    day: Mapping[str, Any],
    *,
    balance_kcal: float,
    z_rhr: float,
    z_hrv: float,
    acwr: float,
) -> dict[str, float]:
    """All component and node scores for one day (0-100, unrounded)."""
    sleep_h = float(day["sleep"]["duration_hours"])
    eff = float(day["sleep"]["efficiency_pct"])
    sleep = sleep_score(sleep_h, eff)
    autonomic = autonomic_score(z_rhr, z_hrv)
    load = load_score(acwr)
    stress = stress_score(float(day["cognitive"]["self_reported_stress_1_10"]))
    respiratory = respiratory_score(float(day["biometrics"]["spo2_pct"]), float(day["biometrics"]["respiratory_rate_rpm"]))
    energy = energy_balance_score(balance_kcal)
    hydration = hydration_score(float(day["nutrition"]["hydration_l"]))
    cli = cognitive_load_index(
        float(day["cognitive"]["self_reported_stress_1_10"]),
        float(day["cognitive"]["screen_time_hours"]),
        sleep_h,
    )

    cns = 0.40 * sleep + 0.30 * stress + 0.30 * autonomic
    cardiovascular = 0.65 * autonomic + 0.35 * load
    metabolic = 0.50 * energy + 0.25 * hydration + 0.25 * load
    musculoskeletal = 0.50 * load + 0.30 * sleep + 0.20 * autonomic
    readiness = (
        0.20 * cns
        + 0.20 * cardiovascular
        + 0.10 * respiratory
        + 0.15 * metabolic
        + 0.15 * musculoskeletal
        + 0.20 * sleep
    )
    return {
        "sleep": sleep,
        "autonomic": autonomic,
        "load": load,
        "stress": stress,
        "respiratory": respiratory,
        "energy_balance": energy,
        "hydration": hydration,
        "cognitive_load": cli,
        "cns": cns,
        "cardiovascular": cardiovascular,
        "metabolic": metabolic,
        "musculoskeletal": musculoskeletal,
        "readiness": readiness,
    }


def build_state(
    day: Mapping[str, Any],
    *,
    balance_kcal: float,
    z_rhr: float,
    z_hrv: float,
    acwr: float,
) -> dict[str, Any]:
    """Nodes, layers, readiness and raw component scores for one day."""
    c = compute_components(day, balance_kcal=balance_kcal, z_rhr=z_rhr, z_hrv=z_hrv, acwr=acwr)
    sleep_h = float(day["sleep"]["duration_hours"])
    eff = float(day["sleep"]["efficiency_pct"])
    stress = float(day["cognitive"]["self_reported_stress_1_10"])
    spo2 = float(day["biometrics"]["spo2_pct"])
    rr = float(day["biometrics"]["respiratory_rate_rpm"])
    hydration = float(day["nutrition"]["hydration_l"])
    load_au = float(day["activity"]["training_load_au"])
    hrv = float(day["biometrics"]["hrv_rmssd_ms"])

    node_scores = {key: float(c[key]) for key in NODE_KEYS}
    node_details = {
        "cns": {
            "primary_metric": f"Sleep {sleep_h:.1f} h · Stress {stress:.0f}/10",
            "explanation": (
                f"Sleep {sleep_h:.1f} h at {eff:.0f}% efficiency (score {c['sleep']:.0f}), stress {stress:.0f}/10 "
                f"(score {c['stress']:.0f}) and autonomic tone (score {c['autonomic']:.0f}) combine to {c['cns']:.0f}."
            ),
        },
        "cardiovascular": {
            "primary_metric": f"HRV {hrv:.0f} ms · ACWR {acwr:.2f}",
            "explanation": (
                f"Autonomic score {c['autonomic']:.0f} from HRV z {z_hrv:+.2f} and resting-HR z {z_rhr:+.2f}, "
                f"with ACWR {acwr:.2f} (load score {c['load']:.0f}), gives {c['cardiovascular']:.0f}."
            ),
        },
        "respiratory": {
            "primary_metric": f"SpO₂ {spo2:.1f}% · {rr:.1f}/min",
            "explanation": (
                f"Blood oxygen {spo2:.1f}% and respiratory rate {rr:.1f} breaths/min give a respiratory score of "
                f"{c['respiratory']:.0f}."
            ),
        },
        "metabolic": {
            "primary_metric": f"Balance {balance_kcal:+.0f} kcal",
            "explanation": (
                f"Energy balance {balance_kcal:+.0f} kcal (score {c['energy_balance']:.0f}), hydration {hydration:.1f} L "
                f"(score {c['hydration']:.0f}) and load score {c['load']:.0f} give {c['metabolic']:.0f}."
            ),
        },
        "musculoskeletal": {
            "primary_metric": f"Load {load_au:.0f} AU · ACWR {acwr:.2f}",
            "explanation": (
                f"Load score {c['load']:.0f} at ACWR {acwr:.2f}, sleep score {c['sleep']:.0f} and autonomic score "
                f"{c['autonomic']:.0f} give {c['musculoskeletal']:.0f}."
            ),
        },
    }
    nodes: dict[str, dict[str, Any]] = {}
    for key in NODE_KEYS:
        score = node_scores[key]
        status = status_from_score(score)
        nodes[key] = {
            "key": key,
            "label": NODE_LABELS[key],
            "status": status,
            "score": round(score, 1),
            "primary_metric": node_details[key]["primary_metric"],
            "explanation": node_details[key]["explanation"],
        }

    readiness_score = round(float(c["readiness"]), 1)
    readiness_status = status_from_score(readiness_score)

    layers: dict[str, dict[str, Any]] = {}
    for layer in LAYER_DEFS:
        if layer["key"] == "circadian":
            score = round(float(c["sleep"]), 1)
            status = status_from_score(score)
        else:
            node = nodes[layer["node"]]
            score = node["score"]
            status = node["status"]
        layers[layer["key"]] = {
            "key": layer["key"],
            "label": layer["label"],
            "status": status,
            "score": score,
            "node": layer["node"],
        }

    return {
        "readiness": {
            "score": readiness_score,
            "status": readiness_status,
            "label": status_label(readiness_status),
        },
        "nodes": nodes,
        "layers": layers,
        "components": {k: round(float(v), 2) for k, v in c.items()},
        "cognitive_load_status": cognitive_load_status(float(c["cognitive_load"])),
    }
