"""Deterministic copilot: intent routing over twin tools, with an optional LLM phrasing hook."""
from __future__ import annotations

import json
import re
import urllib.request
from typing import Any, Callable, Mapping

DATE_RE = re.compile(r"\b(\d{4}-\d{2}-\d{2})\b")

SUGGESTIONS = [
    "What if I sleep 6 hours instead of 8?",
    "Show my anomalies for today",
    "How is my training load trending?",
    "What would 400 mg of late caffeine do to my sleep?",
]

WHAT_IF_TRIGGERS = ("what if", "what-if", "what would happen", "simulate", "scenario", "how would")
ANOMALY_WORDS = ("anomal", "out of baseline", "out of range", "baseline drift", "z-score", "z score", "flag", "unusual", "warning")
TRAINING_WORDS = ("training", "acwr", "ctl", "atl", "fitness", "fatigue", "load", "overtraining", "workout trend")
STATE_WORDS = ("readiness", "state", "how am i", "how do i look", "overview", "summary", "status", "today")
BIOMARKER_WORDS = ("hrv", "resting heart", "resting hr", "heart rate", "spo2", "oxygen", "respiratory", "biomarker")
SLEEP_PARAM_RE = re.compile(r"(?:sleep|slept)(?:\D{0,24}?)(\d{1,2}(?:\.\d+)?)\s*(?:h\b|hours?|hrs?)", re.IGNORECASE)
CAFFEINE_RE = re.compile(r"(\d{2,4})\s*mg", re.IGNORECASE)
MINUTES_RE = re.compile(r"(\d{1,3})\s*(?:min|minutes|mins)\b", re.IGNORECASE)
RPE_RE = re.compile(r"rpe\s*(?:of\s*)?(\d{1,2}(?:\.\d+)?)", re.IGNORECASE)
KCAL_RE = re.compile(r"([+-]?\d{2,5})\s*(?:kcal|calories|cals)\b", re.IGNORECASE)
STRESS_RE = re.compile(r"stress(?:\s*(?:level)?\s*(?:of|at)?)?\s*(\d{1,2})\s*(?:/|out of\s*10)?", re.IGNORECASE)
CAFFEINE_TIME_RE = re.compile(r"caffeine[^.?!]*?\bat\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?", re.IGNORECASE)
WORKOUT_WORD = re.compile(r"workout|training|session|exercise|run|ride|lift", re.IGNORECASE)


def _sleep_hours(text: str) -> float | None:
    match = SLEEP_PARAM_RE.search(text)
    if not match:
        return None
    value = float(match.group(1))
    return value if 0 <= value <= 14 else None


def extract_what_if_params(message: str) -> dict[str, Any]:
    params: dict[str, Any] = {}
    hours = _sleep_hours(message)
    if hours is not None:
        params["sleep_hours"] = hours
    caffeine = CAFFEINE_RE.search(message)
    if caffeine:
        mg = float(caffeine.group(1))
        if 0 <= mg <= 1000:
            params["caffeine_mg"] = mg
    minutes = MINUTES_RE.search(message)
    if minutes and WORKOUT_WORD.search(message):
        value = int(minutes.group(1))
        if 0 <= value <= 300:
            params["workout_minutes"] = value
    rpe = RPE_RE.search(message)
    if rpe:
        value = float(rpe.group(1))
        if 1 <= value <= 10:
            params["workout_intensity"] = value
    kcal = KCAL_RE.search(message)
    if kcal:
        value = float(kcal.group(1))
        if -2000 <= value <= 2000:
            params["caloric_delta_kcal"] = value
    stress = STRESS_RE.search(message)
    if stress:
        value = int(stress.group(1))
        if 1 <= value <= 10:
            params["work_stress_load"] = value
    caffeine_time = CAFFEINE_TIME_RE.search(message)
    if caffeine_time and "caffeine_mg" in params:
        hour = int(caffeine_time.group(1)) % 24
        minute = int(caffeine_time.group(2) or 0)
        suffix = (caffeine_time.group(3) or "").lower()
        if suffix in {"am", "pm"}:
            hour = hour % 12 + (12 if suffix == "pm" else 0)
        params["caffeine_time_hour"] = round(hour + minute / 60.0, 2)
    if "late" in message and "caffeine_time_hour" not in params and "caffeine_mg" in params:
        params["caffeine_time_hour"] = 21.0
    return params


def route_intent(message: str) -> tuple[str, dict[str, Any]]:
    text = " " + message.lower().strip() + " "
    date_match = DATE_RE.search(message)
    date_arg = {"date": date_match.group(1)} if date_match else {}

    if any(trigger in text for trigger in WHAT_IF_TRIGGERS):
        return "run_what_if", extract_what_if_params(message)
    if any(word in text for word in ANOMALY_WORDS):
        return "list_anomalies", dict(date_arg)
    if any(word in text for word in TRAINING_WORDS):
        return "get_training_load", {}
    if any(word in text for word in BIOMARKER_WORDS):
        return "get_biomarkers", dict(date_arg)
    if date_match:
        return "get_telemetry_day", dict(date_arg)
    return "get_twin_state", dict(date_arg)


def _fmt_state(payload: Mapping[str, Any]) -> str:
    readiness = payload["readiness"]
    nodes = payload["nodes"]
    weakest = min(nodes.values(), key=lambda node: float(node["score"]))
    anomalies = payload.get("anomalies") or []
    parts = [
        f"Readiness is {readiness['score']:.0f}/100 ({readiness['label']}).",
        f"Weakest system: {weakest['label']} at {weakest['score']:.0f} — {weakest['explanation']}",
    ]
    if anomalies:
        top = anomalies[0]
        parts.append(
            f"Top anomaly: {top['label']} {top['direction']} baseline (z = {top['z_score']:+.2f}, {top['severity_label']})."
        )
    else:
        parts.append("No baseline-drift anomalies are flagged today.")
    return " ".join(parts)


def _fmt_biomarkers(payload: Mapping[str, Any]) -> str:
    items = payload.get("biomarkers") or {}
    if not items:
        return "No biomarker data is available yet."
    fragments = []
    for bio in items.values():
        delta = bio.get("delta_vs_14d")
        delta_text = f" ({delta:+.1f} vs 14-day baseline)" if delta is not None else ""
        fragments.append(f"{bio['label']} {bio['value']:.{bio['precision']}f}{bio['unit'] and ' ' + bio['unit']}{delta_text}")
    return "Today: " + "; ".join(fragments) + "."


def _fmt_anomalies(payload: Mapping[str, Any]) -> str:
    alerts = payload.get("alerts") or []
    if not alerts:
        return f"{payload.get('summary', 'No anomalies detected.')}"
    lines = [payload.get("summary", f"{len(alerts)} anomalies.")]
    for alert in alerts[:3]:
        lines.append(
            f"• {alert['label']} {alert['direction']} baseline: {alert['calculation']} — {alert['recommended_action']}"
        )
    return "\n".join(lines)


def _fmt_training(payload: Mapping[str, Any]) -> str:
    latest = payload.get("latest") or {}
    if not latest:
        return "No training data is available yet."
    return (
        f"CTL (fitness) {latest['ctl']:.0f} AU, ATL (fatigue) {latest['atl']:.0f} AU, "
        f"ACWR {latest['acwr']:.2f} → {latest['status']} zone."
    )


def _fmt_day(payload: Mapping[str, Any]) -> str:
    if payload is None:
        return "No telemetry record exists for that date. Log one in the Data Vault first."
    return (
        f"{payload['date']}: sleep {payload['sleep']['duration_hours']:.1f} h at "
        f"{payload['sleep']['efficiency_pct']:.0f}% efficiency, HRV {payload['biometrics']['hrv_rmssd_ms']:.0f} ms, "
        f"resting HR {payload['biometrics']['resting_hr_bpm']} bpm, {payload['activity']['steps']:,} steps, "
        f"{payload['activity']['training_load_au']:.0f} AU training load, {payload['nutrition']['calories_in']:.0f} kcal in."
    )


def _fmt_what_if(payload: Mapping[str, Any]) -> str:
    delta = payload["deltas"]
    readiness_delta = delta["readiness"]["score"]
    energy = delta["energy_balance_kcal"]
    penalty = delta["caffeine_sleep_penalty_pp"]
    fragments = [
        f"Readiness {readiness_delta:+.1f} points ({payload['baseline']['readiness']['score']:.0f} → "
        f"{payload['simulated']['readiness']['score']:.0f}).",
        f"Energy balance {energy:+.0f} kcal/day.",
    ]
    if abs(penalty) >= 0.5:
        fragments.append(f"Sleep efficiency {penalty:+.1f} pp from caffeine timing.")
    if abs(delta["acwr"]) >= 0.01:
        fragments.append(f"ACWR {delta['acwr']:+.2f} ({payload['simulated']['acwr']:.2f}).")
    alertness = delta["alertness"]
    fragments.append(f"48 h mean alertness {alertness['mean']:+.1f} points.")
    return "Simulated scenario on " + payload["date"] + ": " + " ".join(fragments)


Formatters: dict[str, Callable[[Mapping[str, Any]], str]] = {
    "get_twin_state": _fmt_state,
    "get_biomarkers": _fmt_biomarkers,
    "list_anomalies": _fmt_anomalies,
    "get_training_load": _fmt_training,
    "get_telemetry_day": _fmt_day,
    "run_what_if": _fmt_what_if,
}


def plan(message: str, provider: Mapping[str, Callable[[], Any]]) -> dict[str, Any]:
    """Route the message to one tool, execute it via `provider` and build the deterministic reply."""
    tool, arguments = route_intent(message)
    runner = provider[tool]
    if tool == "run_what_if":
        payload = runner(arguments)
        arguments = dict(arguments) or {"preset": "current values"}
    elif tool in {"get_twin_state", "get_biomarkers", "list_anomalies"}:
        payload = runner(arguments.get("date"))
    elif tool == "get_telemetry_day":
        payload = runner(arguments.get("date"))
    else:
        payload = runner()
    summary = Formatters[tool](payload)
    return {
        "reply": summary,
        "intent": tool,
        "payload": payload,
        "tool_calls": [{"tool": tool, "arguments": arguments, "summary": summary}],
        "suggestions": SUGGESTIONS,
    }


def supporting_metrics(tool: str, payload: Any) -> list[dict[str, Any]]:
    """Grounded metric cards for a copilot answer, extracted from the tool payload."""
    metrics: list[dict[str, Any]] = []
    if not isinstance(payload, Mapping):
        return metrics
    if tool == "run_what_if":
        base, sim, deltas = payload["baseline"], payload["simulated"], payload["deltas"]
        return [
            {"key": "readiness", "label": "Readiness", "baseline": base["readiness"]["score"], "simulated": sim["readiness"]["score"], "delta": deltas["readiness"]["score"]},
            {"key": "acwr", "label": "Projected ACWR", "baseline": base["acwr"], "simulated": sim["acwr"], "delta": deltas["acwr"]},
            {"key": "recovery_delay_hours", "label": "Recovery delay (h)", "baseline": base["recovery_delay_hours"], "simulated": sim["recovery_delay_hours"], "delta": deltas["recovery_delay_hours"]},
            {"key": "sleep_efficiency_pct", "label": "Sleep efficiency (%)", "baseline": base["sleep_efficiency_pct"], "simulated": sim["sleep_efficiency_pct"], "delta": deltas["sleep_efficiency_pct"]},
        ]
    if tool == "get_twin_state":
        readiness = payload.get("readiness") or {}
        metrics.append({"key": "readiness", "label": "Readiness", "value": readiness.get("score"), "status": readiness.get("status")})
        for key, biomarker in (payload.get("biomarkers") or {}).items():
            if isinstance(biomarker, Mapping) and "value" in biomarker:
                metrics.append({"key": key, "label": biomarker.get("label", key), "value": biomarker.get("value"), "unit": biomarker.get("unit"), "status": biomarker.get("status")})
        return metrics
    if tool == "get_biomarkers":
        for key, biomarker in (payload.get("biomarkers") or {}).items():
            if isinstance(biomarker, Mapping) and "value" in biomarker:
                metrics.append({"key": key, "label": biomarker.get("label", key), "value": biomarker.get("value"), "unit": biomarker.get("unit"), "status": biomarker.get("status")})
        return metrics
    if tool == "list_anomalies":
        for alert in payload.get("alerts") or []:
            metrics.append({
                "key": alert.get("metric"),
                "label": alert.get("label"),
                "value": alert.get("value"),
                "unit": alert.get("unit"),
                "z_score": alert.get("z_score"),
                "status": alert.get("severity_label") or alert.get("severity"),
            })
        return metrics
    if tool == "get_training_load":
        latest = payload.get("latest") or {}
        for key, label in (("ctl", "CTL (fitness)"), ("atl", "ATL (fatigue)"), ("acwr", "ACWR"), ("status", "Zone")):
            if key in latest:
                metrics.append({"key": key, "label": label, "value": latest[key]})
        return metrics
    for key, value in payload.items():
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            metrics.append({"key": key, "label": key.replace("_", " "), "value": value})
    return metrics[:8]


def simulation_preview(tool: str, payload: Any) -> dict[str, Any] | None:
    """Compact baseline-vs-simulated summary when the copilot ran a what-if scenario."""
    if tool != "run_what_if" or not isinstance(payload, Mapping):
        return None
    base, sim, deltas = payload["baseline"], payload["simulated"], payload["deltas"]
    return {
        "date": payload["date"],
        "params": payload["params"],
        "baseline_readiness": base["readiness"]["score"],
        "simulated_readiness": sim["readiness"]["score"],
        "readiness_delta": deltas["readiness"]["score"],
        "projected_acwr": sim["acwr"],
        "acwr_delta": deltas["acwr"],
        "recovery_delay_hours": sim["recovery_delay_hours"],
        "sleep_efficiency_penalty_pct": round(base["sleep_efficiency_pct"] - sim["sleep_efficiency_pct"], 2),
        "node_impacts": {
            key: round(sim["nodes"][key]["score"] - base["nodes"][key]["score"], 1)
            for key in sim["nodes"]
            if key in base.get("nodes", {})
        },
    }


def rephrase_with_llm(
    reply: str,
    message: str,
    *,
    api_key: str,
    base_url: str,
    model: str,
    timeout_s: float = 8.0,
) -> str | None:
    """Optionally rephrase the deterministic reply through an OpenAI-compatible endpoint.

    Returns None on any failure so the caller can fall back to the deterministic reply.
    """
    url = base_url.rstrip("/") + "/chat/completions"
    body = json.dumps(
        {
            "model": model,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "You are AURA Twin's copilot. Rewrite the given analysis in one or two warm, "
                        "clinical sentences. Keep every number, direction and recommendation exactly as given. "
                        "Never invent new facts."
                    ),
                },
                {"role": "user", "content": message},
                {"role": "assistant", "content": reply},
            ],
            "temperature": 0.3,
            "max_tokens": 220,
        }
    ).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout_s) as response:
            payload = json.loads(response.read().decode("utf-8"))
        text = payload["choices"][0]["message"]["content"]
        return str(text).strip() or None
    except Exception:
        return None
