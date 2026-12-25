from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import ai_studio, analyze, audio, convert, download, settings as settings_routes, subtitles, thumbnail, trim
from app.config import settings
from app.services.download_manager import download_manager


async def _cleanup_loop() -> None:
    while True:
        await asyncio.sleep(120)
        download_manager.cleanup_expired()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    task = asyncio.create_task(_cleanup_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="All-in-One Social Media Video Downloader & Trimmer API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

app.include_router(analyze.router, prefix="/api")
app.include_router(download.router, prefix="/api")
app.include_router(trim.router, prefix="/api")
app.include_router(audio.router, prefix="/api")
app.include_router(subtitles.router, prefix="/api")
app.include_router(thumbnail.router, prefix="/api")
app.include_router(convert.router, prefix="/api")
app.include_router(settings_routes.router, prefix="/api")
app.include_router(ai_studio.router, prefix="/api")


@app.get("/api/health")
async def health_check() -> dict:
    return {"status": "ok", "app": settings.APP_NAME}

