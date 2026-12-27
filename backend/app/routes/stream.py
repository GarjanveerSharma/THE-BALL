"""Live updates for the browser through Server-Sent Events (SSE)."""

from __future__ import annotations

import asyncio
import time

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from theball.events import TERMINAL

router = APIRouter(prefix="/api/runs", tags=["stream"])
POLL_S = 0.25
HEARTBEAT_S = 15


@router.get("/{run_id}/events")
async def stream_events(run_id: str, request: Request, after: int = Query(0, ge=0)):
    """Sends old events first, then new ones. Browsers reconnect by themselves
    and send Last-Event-ID, so nothing is lost or repeated."""
    storage = request.app.state.storage
    if await asyncio.to_thread(storage.get_status, run_id) is None:
        raise HTTPException(404, "Run not found")
    last_id = request.headers.get("last-event-id", "")
    start = int(last_id) if last_id.isdecimal() else after

    async def events():
        seq = start
        last_sent = time.monotonic()
        while not request.app.state.stopping and not await request.is_disconnected():
            # Status is read BEFORE the events, so the final event cannot be missed.
            status = await asyncio.to_thread(storage.get_status, run_id)
            rows = await asyncio.to_thread(storage.events_after, run_id, seq)
            for row in rows:
                seq = row["seq"]
                last_sent = time.monotonic()
                yield f"id: {seq}\nevent: {row['type']}\ndata: {row['data']}\n\n"
                if row["type"] in TERMINAL:
                    return
            if not rows:
                if status is None or status in TERMINAL:
                    return
                if time.monotonic() - last_sent > HEARTBEAT_S:
                    last_sent = time.monotonic()
                    yield ": still here\n\n"
                await asyncio.sleep(POLL_S)

    headers = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    return StreamingResponse(events(), media_type="text/event-stream", headers=headers)
