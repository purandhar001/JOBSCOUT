import io
import os
import time
import traceback
from collections import defaultdict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from pypdf import PdfReader

from matcher import MatchResponse, SemanticJobMatcher

matcher: Optional[SemanticJobMatcher] = None
MAX_PDF_BYTES = 2 * 1024 * 1024
RATE_LIMIT_MAX_REQUESTS = 10
RATE_LIMIT_WINDOW_SECONDS = 60
_rate_limit_requests: defaultdict[str, list[float]] = defaultdict(list)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    global matcher
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError(
            "GEMINI_API_KEY environment variable is required to start JobScout."
        )
    matcher = SemanticJobMatcher(api_key=api_key)
    yield
    matcher = None


app = FastAPI(title="JobScout API", lifespan=lifespan)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception):
    traceback.print_exc()
    return JSONResponse(status_code=500, content={"detail": str(exc)})


class MatchAPIResponse(MatchResponse):
    extracted_resume_text: str


class RefineRequest(BaseModel):
    resume_text: str
    previous_preferences: str = ""
    new_instruction: str


class RefineAPIResponse(MatchResponse):
    updated_preferences: str


def _get_matcher() -> SemanticJobMatcher:
    if matcher is None:
        raise HTTPException(status_code=503, detail="JobScout matcher is not initialized.")
    return matcher


def _enforce_rate_limit(request: Request) -> None:
    forwarded_for = request.headers.get("x-forwarded-for", "")
    client_ip = (
        forwarded_for.split(",")[0].strip()
        if forwarded_for
        else (request.client.host if request.client else "unknown")
    )
    now = time.monotonic()
    cutoff = now - RATE_LIMIT_WINDOW_SECONDS
    recent = [ts for ts in _rate_limit_requests[client_ip] if ts > cutoff]
    if len(recent) >= RATE_LIMIT_MAX_REQUESTS:
        _rate_limit_requests[client_ip] = recent
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded. Please wait a minute and try again.",
        )
    recent.append(now)
    _rate_limit_requests[client_ip] = recent


def _extract_pdf_text(file_bytes: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(file_bytes))
        pages_text = [page.extract_text() or "" for page in reader.pages]
        return "\n".join(pages_text).strip()
    except Exception as exc:
        raise HTTPException(
            status_code=400, detail=f"Failed to parse uploaded PDF file: {exc}"
        ) from exc


@app.get("/api/health")
async def health_check():
    active_matcher = _get_matcher()
    return {
        "status": "ok",
        "app": "JobScout",
        "indexed_jobs": len(active_matcher.jobs),
    }


@app.post("/api/match", response_model=MatchAPIResponse)
async def match_jobs(
    request: Request,
    resume_file: Optional[UploadFile] = File(None),
    resume_text: Optional[str] = Form(""),
    preferences: Optional[str] = Form(""),
):
    try:
        _enforce_rate_limit(request)
        active_matcher = _get_matcher()

        extracted_resume_text = (resume_text or "").strip()
        if resume_file is not None and resume_file.filename:
            raw_bytes = await resume_file.read(MAX_PDF_BYTES + 1)
            if len(raw_bytes) > MAX_PDF_BYTES:
                raise HTTPException(
                    status_code=413, detail="PDF file too large (max 2 MB)"
                )
            if not raw_bytes:
                raise HTTPException(status_code=400, detail="Uploaded resume PDF is empty.")
            pdf_text = _extract_pdf_text(raw_bytes)
            if not pdf_text:
                raise HTTPException(
                    status_code=400,
                    detail="Could not extract readable text from the uploaded PDF. Try pasting your resume text instead.",
                )
            extracted_resume_text = pdf_text

        if not extracted_resume_text:
            raise HTTPException(
                status_code=400,
                detail="Please upload a resume PDF or enter your resume text.",
            )

        result = await run_in_threadpool(
            active_matcher.match, extracted_resume_text, preferences or ""
        )
        return MatchAPIResponse(
            **result.model_dump(), extracted_resume_text=extracted_resume_text
        )
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/refine", response_model=RefineAPIResponse)
async def refine_matches(request: Request, payload: RefineRequest):
    try:
        _enforce_rate_limit(request)
        active_matcher = _get_matcher()

        resume_text = payload.resume_text.strip()
        new_instruction = payload.new_instruction.strip()
        previous_preferences = payload.previous_preferences.strip()

        if not resume_text:
            raise HTTPException(
                status_code=400,
                detail="Resume text is required before refining matches.",
            )
        if not new_instruction:
            raise HTTPException(
                status_code=400,
                detail="Please enter a refinement instruction.",
            )

        if previous_preferences:
            updated_preferences = (
                f"{previous_preferences}\n"
                f"Follow-up refinement (prioritize and override conflicting constraints): {new_instruction}"
            )
        else:
            updated_preferences = new_instruction

        result = await run_in_threadpool(
            active_matcher.match, resume_text, updated_preferences
        )
        return RefineAPIResponse(
            **result.model_dump(), updated_preferences=updated_preferences
        )
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


frontend_dist = Path(__file__).resolve().parent / "frontend" / "dist"
if frontend_dist.exists():
    app.mount(
        "/",
        StaticFiles(directory=str(frontend_dist), html=True),
        name="static",
    )


if __name__ == "__main__":
    port = int(os.getenv("PORT", "7860"))
    uvicorn.run("main:app", host="0.0.0.0", port=port)
