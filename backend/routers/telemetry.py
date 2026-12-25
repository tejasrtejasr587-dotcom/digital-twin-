"""Telemetry CRUD and import endpoints."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Body, HTTPException, Query, Request, Response, status
from pydantic import ValidationError

from ..schemas import DayRecord, DayRecordResponse

router = APIRouter(tags=["telemetry"])


def _service(request: Request):
    return request.app.state.service


def _serialize(record: dict[str, Any]) -> dict[str, Any]:
    return DayRecordResponse.model_validate(record).model_dump()


@router.get("/telemetry/history", response_model=list[DayRecordResponse])
def telemetry_history(
    request: Request,
    days: int | None = Query(default=None, ge=1, le=365),
    start: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    end: str | None = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
) -> list[dict[str, Any]]:
    records = _service(request).repo.list_days(start=start, end=end)
    if days is not None:
        records = records[-days:]
    return [_serialize(record) for record in records]


@router.get("/telemetry/export")
def telemetry_export(request: Request) -> dict[str, Any]:
    payload = _service(request).repo.export_all()
    payload["records"] = [DayRecordResponse.model_validate(record).model_dump() for record in payload["records"]]
    return payload


@router.post("/telemetry/log", response_model=DayRecordResponse)
def telemetry_log(request: Request, response: Response, payload: DayRecord) -> dict[str, Any]:
    return telemetry_upsert(request, response, payload)


@router.get("/telemetry/{date}", response_model=DayRecordResponse)
def telemetry_day(request: Request, date: str) -> dict[str, Any]:
    record = _service(request).repo.get_day(date)
    if record is None:
        raise HTTPException(status_code=404, detail=f"No telemetry record for {date}.")
    return _serialize(record)


@router.post("/telemetry", response_model=DayRecordResponse)
def telemetry_upsert(request: Request, response: Response, payload: DayRecord) -> dict[str, Any]:
    service = _service(request)
    record = payload.model_dump()
    created = service.repo.upsert_day(record, source="manual")
    response.status_code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
    return _serialize(service.repo.get_day(record["date"]))


def _validate_records(raw_records: list[Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    valid: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    for index, item in enumerate(raw_records):
        try:
            model = DayRecord.model_validate(item)
        except ValidationError as exc:
            errors.append(
                {
                    "index": index,
                    "date": item.get("date") if isinstance(item, dict) else None,
                    "errors": [
                        {"loc": ".".join(str(part) for part in err["loc"]), "msg": err["msg"], "type": err["type"]}
                        for err in exc.errors()
                    ],
                }
            )
        else:
            valid.append(model.model_dump())
    return valid, errors


@router.post("/telemetry/import")
def telemetry_import(request: Request, body: Any = Body(...)) -> dict[str, Any]:
    raw_records = body.get("records") if isinstance(body, dict) else body
    if not isinstance(raw_records, list):
        raise HTTPException(status_code=422, detail="Body must be a JSON array of DayRecords or {records: [...]}.")
    valid, errors = _validate_records(raw_records)
    if errors:
        raise HTTPException(
            status_code=422,
            detail={"message": f"{len(errors)} invalid record(s); nothing was imported.", "errors": errors},
        )
    service = _service(request)
    dates = service.repo.import_days(valid, source="import")
    return {"imported": len(dates), "dates": dates}
