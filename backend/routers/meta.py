"""Health, profile and export endpoints."""
from __future__ import annotations

from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request

from ..config import APP_VERSION
from ..schemas import DayRecordResponse, ProfileResponse, ProfileUpdate

router = APIRouter(tags=["meta"])


@router.get("/health")
def health(request: Request) -> dict[str, Any]:
    service = request.app.state.service
    db_ok = service.repo.ping()
    record_count = service.repo.count_days() if db_ok else 0
    return {
        "status": "ok" if db_ok else "degraded",
        "db_ok": db_ok,
        "record_count": record_count,
        "version": APP_VERSION,
        "records": record_count,
        "database": str(Path(service.repo.db_path)),
        "today": service.repo.latest_date() if db_ok else None,
    }


@router.get("/profile", response_model=ProfileResponse)
def get_profile(request: Request) -> dict[str, Any]:
    return request.app.state.service._profile()


@router.put("/profile", response_model=ProfileResponse)
def put_profile(request: Request, payload: ProfileUpdate) -> dict[str, Any]:
    service = request.app.state.service
    current = service._profile()
    merged = dict(current)
    merged.update(payload.model_dump(exclude_none=True))
    return service.repo.save_profile(merged)


@router.get("/export")
def export_all(request: Request) -> dict[str, Any]:
    payload = request.app.state.service.repo.export_all()
    payload["records"] = [DayRecordResponse.model_validate(record).model_dump() for record in payload["records"]]
    return payload
