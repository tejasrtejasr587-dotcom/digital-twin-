"""Copilot chat and history endpoints."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request

from ..schemas import CopilotChatRequest
from ..services import NotFoundError

router = APIRouter(tags=["copilot"])


@router.post("/copilot/query")
def copilot_query(request: Request, payload: CopilotChatRequest) -> dict[str, Any]:
    service = request.app.state.service
    try:
        result = service.chat(payload.message)
    except NotFoundError as exc:
        from fastapi import HTTPException

        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {
        "answer": result["reply"],
        "intent": result["intent"],
        "supporting_metrics": result["supporting_metrics"],
        "simulation_preview": result["simulation_preview"],
        "reply": result["reply"],
        "tool_calls": result["tool_calls"],
        "suggestions": result["suggestions"],
    }


@router.post("/copilot/chat")
def copilot_chat(request: Request, payload: CopilotChatRequest) -> dict[str, Any]:
    service = request.app.state.service
    try:
        result = service.chat(payload.message)
    except NotFoundError as exc:
        # Still answer deterministically even when there is no telemetry yet.
        from fastapi import HTTPException

        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"reply": result["reply"], "tool_calls": result["tool_calls"], "suggestions": result["suggestions"]}


@router.get("/copilot/history")
def copilot_history(request: Request) -> dict[str, Any]:
    return {"messages": request.app.state.service.repo.list_copilot_messages()}


@router.delete("/copilot/history")
def copilot_history_clear(request: Request) -> dict[str, Any]:
    request.app.state.service.repo.clear_copilot_messages()
    return {"cleared": True}
