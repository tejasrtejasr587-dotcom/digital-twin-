"""Twin state, timeline, insights and what-if simulation endpoints."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request

from ..engines import whatif
from ..schemas import WhatIfRequest
from ..services import NotFoundError

router = APIRouter(tags=["twin"])


def _service(request: Request):
    return request.app.state.service


@router.get("/twin/state")
def twin_state(request: Request, date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")) -> dict[str, Any]:
    try:
        return _service(request).twin_state(date)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/twin/timeline")
def twin_timeline(request: Request) -> dict[str, Any]:
    try:
        return _service(request).timeline()
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/insights/anomalies")
def insights_anomalies(request: Request, date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")) -> dict[str, Any]:
    try:
        return _service(request).anomalies(date)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/anomalies")
def anomalies(request: Request, date: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")) -> dict[str, Any]:
    return insights_anomalies(request, date)


@router.get("/simulate/presets")
def simulate_presets() -> dict[str, Any]:
    return {"presets": whatif.PRESETS}


@router.post("/simulate/what-if")
def simulate_what_if(request: Request, payload: WhatIfRequest) -> dict[str, Any]:
    params = payload.params.model_dump(exclude_none=True)
    try:
        return _service(request).what_if(payload.date, params)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


def _contract_simulation(result: dict[str, Any]) -> dict[str, Any]:
    """Project the full what-if result onto the public /simulate contract."""
    base, sim, deltas = result["baseline"], result["simulated"], result["deltas"]
    summary = {
        "base_date": result["date"],
        "baseline_readiness": base["readiness"]["score"],
        "simulated_readiness": sim["readiness"]["score"],
        "readiness_delta": deltas["readiness"]["score"],
        "baseline_status": base["readiness"]["status"],
        "simulated_status": sim["readiness"]["status"],
        "projected_acwr": sim["acwr"],
        "acwr_delta": deltas["acwr"],
        "recovery_delay_hours": sim["recovery_delay_hours"],
        "recovery_delay_delta": deltas["recovery_delay_hours"],
        "sleep_efficiency_penalty_pct": round(base["sleep_efficiency_pct"] - sim["sleep_efficiency_pct"], 2),
        "sleep_efficiency_delta_pct": deltas["sleep_efficiency_pct"],
        "energy_balance_delta_kcal": deltas["energy_balance_kcal"],
        "alertness_mean_delta": deltas["alertness"]["mean"],
        "alertness_peak_delta": deltas["alertness"]["peak"],
        "alertness_trough_delta": deltas["alertness"]["trough"],
    }
    node_impacts = [
        {
            "node": key,
            "baseline_score": base["nodes"][key]["score"],
            "simulated_score": sim["nodes"][key]["score"],
            "delta": round(sim["nodes"][key]["score"] - base["nodes"][key]["score"], 1),
            "baseline_status": base["nodes"][key]["status"],
            "simulated_status": sim["nodes"][key]["status"],
        }
        for key in sim["nodes"]
        if key in base["nodes"]
    ]
    hourly_forecast = [
        {
            "hour_offset": point["hour_offset"],
            "clock_hour": point.get("clock_hour"),
            "label": point.get("label"),
            "baseline_alertness": point.get("baseline_alertness"),
            "simulated_alertness": point.get("simulated_alertness"),
            "delta_alertness": round(
                float(point.get("simulated_alertness") or 0.0) - float(point.get("baseline_alertness") or 0.0), 2
            ),
        }
        for point in result["series"]
        if 1 <= float(point["hour_offset"]) <= 48
    ]
    payload = dict(result)
    payload.update({"summary": summary, "node_impacts": node_impacts, "hourly_forecast": hourly_forecast})
    return payload


@router.post("/simulate")
def simulate(request: Request, payload: WhatIfRequest) -> dict[str, Any]:
    service = _service(request)
    params = payload.params.model_dump(exclude_none=True)
    params["horizon_hours"] = 48
    try:
        result = service.what_if(payload.date, params)
    except NotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    contract = _contract_simulation(result)
    try:
        service.repo.save_simulation(contract["date"], contract["params"], contract["summary"])
    except Exception:
        # Simulation history is an audit trail; a logging failure must not break the simulation.
        pass
    return contract
