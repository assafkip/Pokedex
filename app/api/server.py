"""FastAPI application factory.

The recognizer is expensive to build (it loads indexes and models), so it is
constructed once during the app's lifespan and stashed on ``app.state`` for every
request to share. Tests inject a ready-made recognizer to skip that cost.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response

from app.api.app_routes import router as app_router
from app.api.routes import router
from app.api.static import SPAStaticFiles
from app.collection.store import UserStore, user_db_path
from app.core import config
from app.pricing.service import PricingService
from app.pricing.tcgdex_provider import TCGdexAggregateProvider
from app.recognize.factory import build_recognizer
from app.recognize.pipeline import Recognizer
from app.reference.tcgdex import TCGdexClient

logger = logging.getLogger(__name__)

_API_VERSION = "2.0.1"


def create_app(
    recognizer: Recognizer | None = None,
    user_store: UserStore | None = None,
    pricing: PricingService | None = None,
) -> FastAPI:
    """Create the FastAPI application.

    Args:
        recognizer: A pre-built recognizer to serve (used in tests). When
            omitted, one is built from configured reference data on startup.
        user_store: A pre-built user data store (tests); defaults to
            ``user.db`` under the data directory.
        pricing: A pre-built pricing service (tests); defaults to one backed by
            the TCGdex aggregate provider.

    Returns:
        The configured application.
    """

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.recognizer = recognizer or build_recognizer()
        # Recognition is CPU-bound: past a small cap, extra concurrency only
        # inflates every request's latency, so the cap sheds load instead.
        store = user_store or UserStore(user_db_path(config.data_dir()))
        app.state.user_store = store
        if pricing is not None:
            app.state.pricing = pricing
        else:
            client = TCGdexClient(config.tcgdex_base_url(), config.card_language())
            app.state.pricing = PricingService(store, TCGdexAggregateProvider(client.get_card))
        app.state.identify_semaphore = asyncio.Semaphore(config.identify_max_concurrency())
        logger.info("recognizer loaded into app state")
        yield

    app = FastAPI(title="pokeum card recognizer", version=_API_VERSION, lifespan=lifespan)
    # Open CORS: the service is a local, account-less recognizer, and the
    # frontend may be served from another origin (dev server, tunnel). Nothing
    # here is credentialed, so a wildcard is safe.
    origins = config.cors_origins()
    if origins:
        app.add_middleware(
            CORSMiddleware, allow_origins=origins, allow_methods=["*"], allow_headers=["*"]
        )
    token = config.api_token()

    @app.middleware("http")
    async def require_token(request: Request, call_next: Any) -> Response:
        """Reject API calls without the shared token, when one is configured."""
        path = request.url.path
        open_path = not path.startswith("/api/") or path == "/api/health"
        if token and not open_path and request.method != "OPTIONS":
            supplied = request.headers.get("x-api-token") or request.query_params.get("token")
            if supplied != token:
                return JSONResponse({"detail": "missing or wrong API token"}, status_code=401)
        response: Response = await call_next(request)
        return response

    app.include_router(router, prefix="/api")
    app.include_router(app_router, prefix="/api")

    # Single-origin serving: the built frontend at the root makes the deployed
    # service one hostname for both app and API — no cross-origin setup, and
    # the client's default "/api" base works unchanged. Absent dist dir (pure
    # API deployments, dev machines without a build) simply skips the mount.
    dist = config.frontend_dist_dir()
    if dist and Path(dist).is_dir():
        app.mount("/", SPAStaticFiles(directory=dist, html=True), name="spa")
        logger.info("serving frontend from %s", dist)
    return app
