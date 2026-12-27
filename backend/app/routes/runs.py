"""Create, read, stop and delete runs."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query, Request, Response
from fastapi.responses import PlainTextResponse

from theball.output.report import to_markdown

from ..jobs import QueueFull
from ..schemas import RunCreate, RunDetail, RunSummary

router = APIRouter(prefix="/api/runs", tags=["runs"])


def _get(request: Request, run_id: str) -> dict:
    run = request.app.state.storage.get_run(run_id)
    if run is None:
        raise HTTPException(404, "Run not found")
    return run


def _report(request: Request, run_id: str) -> dict:
    report = _get(request, run_id)["report"]
    if report is None:
        raise HTTPException(409, "This run has no report (it is not finished)")
    return report


@router.post("", status_code=202, response_model=RunDetail)
def create_run(body: RunCreate, request: Request):
    try:
        run_id = request.app.state.jobs.submit(body)
    except QueueFull:
        raise HTTPException(429, "Too many runs are waiting. Try again later.") from None
    return _get(request, run_id)


@router.get("", response_model=list[RunSummary])
def list_runs(
    request: Request, limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)
):
    return request.app.state.storage.list_runs(limit, offset)


@router.get("/{run_id}", response_model=RunDetail)
def get_run(run_id: str, request: Request):
    return _get(request, run_id)


@router.get("/{run_id}/report.md", response_class=PlainTextResponse)
def get_report(run_id: str, request: Request):
    return PlainTextResponse(to_markdown(_report(request, run_id)), media_type="text/markdown")


@router.get("/{run_id}/best.cpp", response_class=PlainTextResponse)
def get_best_code(run_id: str, request: Request):
    return PlainTextResponse(
        _report(request, run_id)["best_code"],
        headers={"Content-Disposition": 'attachment; filename="best.cpp"'},
    )


@router.post("/{run_id}/cancel", status_code=202)
def cancel_run(run_id: str, request: Request):
    _get(request, run_id)
    if not request.app.state.jobs.cancel(run_id):
        raise HTTPException(409, "This run is already over")
    return {"status": "cancelling"}


@router.delete("/{run_id}", status_code=204)
def delete_run(run_id: str, request: Request):
    if _get(request, run_id)["status"] in ("queued", "running"):
        raise HTTPException(409, "Cancel the run before deleting it")
    request.app.state.storage.delete_run(run_id)
    return Response(status_code=204)
