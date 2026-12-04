import json
import os
from pathlib import Path
from typing import Any

import numpy as np
from google import genai
from google.genai import types
from pydantic import BaseModel, Field


class JobMatchResult(BaseModel):
    job_id: str
    title: str
    company: str
    location: str
    compensation: str
    fit_score: int = Field(ge=0, le=100)
    violates_dealbreaker: bool
    match_reasons: list[str]
    skill_gaps: list[str]
    interview_question: str


class MatchResponse(BaseModel):
    extracted_preferences: list[str]
    extracted_dealbreakers: list[str]
    filtered_out_count: int
    matches: list[JobMatchResult]


class SemanticJobMatcher:
    """Two-stage semantic job matcher using Gemini embeddings and structured reasoning."""

    EMBEDDING_MODEL = "gemini-embedding-001"
    REASONING_MODEL = "gemini-3.5-flash-lite"

    def __init__(
        self,
        api_key: str | None = None,
        jobs_path: str | Path | None = None,
        embeddings_path: str | Path | None = None,
    ) -> None:
        resolved_key = api_key or os.getenv("GEMINI_API_KEY")
        if not resolved_key:
            raise ValueError(
                "GEMINI_API_KEY is missing. Set it in your environment before initializing SemanticJobMatcher."
            )

        base_dir = Path(__file__).resolve().parent
        self.jobs_path = Path(jobs_path) if jobs_path else base_dir / "data" / "jobs.json"
        self.embeddings_path = (
            Path(embeddings_path)
            if embeddings_path
            else base_dir / "data" / "job_embeddings.npy"
        )

        self.client = genai.Client(api_key=resolved_key)
        self.jobs: list[dict[str, Any]] = self._load_jobs()
        self.job_embeddings: np.ndarray = self._load_or_build_embeddings()

    def _load_jobs(self) -> list[dict[str, Any]]:
        if not self.jobs_path.exists():
            raise FileNotFoundError(f"Jobs catalog not found at {self.jobs_path}")
        with self.jobs_path.open("r", encoding="utf-8") as f:
            jobs = json.load(f)
        if not isinstance(jobs, list) or not jobs:
            raise ValueError(f"Jobs catalog at {self.jobs_path} must be a non-empty JSON list.")
        return jobs

    @staticmethod
    def _format_job_text(job: dict[str, Any]) -> str:
        tech_stack = ", ".join(job.get("tech_stack", []))
        return (
            f"Title: {job.get('title', '')}\n"
            f"Company: {job.get('company', '')} ({job.get('company_stage', '')})\n"
            f"Location: {job.get('location', '')}\n"
            f"Compensation: {job.get('compensation', '')}\n"
            f"Tech Stack: {tech_stack}\n"
            f"Description: {job.get('description', '')}"
        )

    @staticmethod
    def _l2_normalize_matrix(matrix: np.ndarray) -> np.ndarray:
        norms = np.linalg.norm(matrix, axis=1, keepdims=True)
        return matrix / np.maximum(norms, 1e-12)

    @staticmethod
    def _l2_normalize_vector(vector: np.ndarray) -> np.ndarray:
        norm = float(np.linalg.norm(vector))
        return vector / max(norm, 1e-12)

    def _load_or_build_embeddings(self) -> np.ndarray:
        if self.embeddings_path.exists():
            try:
                cached = np.load(self.embeddings_path)
                if cached.ndim == 2 and cached.shape[0] == len(self.jobs):
                    return self._l2_normalize_matrix(cached.astype(np.float32))
            except OSError:
                pass

        vectors: list[list[float]] = []
        batch_size = 10
        job_texts = [self._format_job_text(job) for job in self.jobs]

        for start in range(0, len(job_texts), batch_size):
            batch = job_texts[start : start + batch_size]
            response = self.client.models.embed_content(
                model=self.EMBEDDING_MODEL,
                contents=batch,
                config=types.EmbedContentConfig(task_type="RETRIEVAL_DOCUMENT"),
            )
            for emb in response.embeddings:
                vectors.append(list(emb.values))

        matrix = self._l2_normalize_matrix(np.array(vectors, dtype=np.float32))
        try:
            self.embeddings_path.parent.mkdir(parents=True, exist_ok=True)
            np.save(self.embeddings_path, matrix)
        except OSError as exc:
            print(
                f"Warning: Could not write embeddings cache to {self.embeddings_path} ({exc}); continuing in memory."
            )
        return matrix

    def retrieve_candidates(
        self, resume_text: str, preferences_text: str, top_k: int = 6
    ) -> list[dict[str, Any]]:
        """Stage 1: Embed candidate profile + preferences and retrieve Top-K jobs via cosine similarity."""
        combined_parts = []
        if resume_text.strip():
            combined_parts.append(f"Candidate Resume:\n{resume_text.strip()}")
        if preferences_text.strip():
            combined_parts.append(f"Preferences & Dealbreakers:\n{preferences_text.strip()}")
        query_text = "\n\n".join(combined_parts) or "Software Engineer"

        response = self.client.models.embed_content(
            model=self.EMBEDDING_MODEL,
            contents=query_text,
            config=types.EmbedContentConfig(task_type="RETRIEVAL_QUERY"),
        )
        if not getattr(response, "embeddings", None):
            raise RuntimeError("Gemini embedding API returned no embeddings for the query.")

        query_vec = self._l2_normalize_vector(
            np.array(response.embeddings[0].values, dtype=np.float32)
        )
        if query_vec.shape[0] != self.job_embeddings.shape[1]:
            if self.embeddings_path.exists():
                try:
                    self.embeddings_path.unlink()
                except OSError:
                    pass
            self.job_embeddings = self._load_or_build_embeddings()

        similarities = self.job_embeddings @ query_vec
        k = min(top_k, len(self.jobs))
        top_indices = np.argsort(similarities)[::-1][:k]

        candidates: list[dict[str, Any]] = []
        for idx in top_indices:
            job_copy = dict(self.jobs[int(idx)])
            job_copy["similarity_score"] = round(float(similarities[int(idx)]), 4)
            candidates.append(job_copy)
        return candidates

    def evaluate_matches(
        self,
        resume_text: str,
        preferences_text: str,
        candidates: list[dict[str, Any]],
    ) -> MatchResponse:
        """Stage 2: Agentic re-ranking, preference extraction, and strict dealbreaker filtering."""
        prompt = f"""You are JobScout, a strict, evidence-driven technical career screening agent.

Analyze the candidate's resume, their stated preferences and dealbreakers, and the Stage-1 shortlisted job postings below.

CANDIDATE RESUME:
{resume_text.strip()}

CANDIDATE PREFERENCES & DEALBREAKERS:
{preferences_text.strip() if preferences_text.strip() else "None explicitly specified."}

STAGE-1 SHORTLISTED JOBS (6 candidates):
{json.dumps(candidates, indent=2, ensure_ascii=False)}

INSTRUCTIONS:
1. Extract clear, concise items for `extracted_preferences` (what the candidate wants: role focus, tech stack, company stage, ownership, location preferences) and `extracted_dealbreakers` (hard exclusions or mandatory constraints such as "No unpaid roles", "No consulting", "Remote or Gurugram only", "Exclude Bengaluru", "Python/FastAPI only", etc.). If a follow-up refinement overrides an earlier constraint, treat the newer refinement as authoritative.
2. Strictly screen EVERY shortlisted job against ALL `extracted_dealbreakers`. Look closely at `location`, `compensation`, `company_stage`, `title`, `tech_stack`, and `description`:
   - If a candidate forbids unpaid roles ("no unpaid"), exclude any job with "Unpaid" compensation.
   - If a candidate forbids consulting ("no consulting"), exclude any "Enterprise Consulting" or consulting role.
   - If a candidate specifies allowed locations (e.g., "Remote or Gurugram") or excludes a city (e.g., "Exclude Bengaluru"), exclude any job whose `location` does not satisfy that rule.
   - If a candidate specifies "startups only" or "AI/ML only" or "Backend only", exclude jobs that clearly contradict that hard constraint.
3. OMIT any job that violates a dealbreaker from `matches` completely (`violates_dealbreaker=True` jobs must NEVER appear in `matches`). Set `filtered_out_count` to the exact number of shortlisted jobs dropped due to dealbreaker violations.
4. From the remaining dealbreaker-safe jobs, return the Top 3 best matches (or fewer if fewer than 3 survive filtering), ranked from highest to lowest `fit_score` (0-100).
5. For each returned match:
   - Copy `job_id`, `title`, `company`, `location`, and `compensation` verbatim from the shortlisted job.
   - Set `violates_dealbreaker` to `false`.
   - Give an honest, calibrated `fit_score` (0-100) reflecting skill/experience overlap and preference fit.
   - Provide 2-3 concrete `match_reasons` citing specific projects, skills, or experience from the candidate's resume.
   - Provide 1-2 honest `skill_gaps` comparing resume skills against the job's `tech_stack` and `description`.
   - Write 1 tailored `interview_question` probing the intersection of the candidate's background and this specific role.
"""

        response = self.client.models.generate_content(
            model=self.REASONING_MODEL,
            contents=prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
                response_schema=MatchResponse,
                temperature=0.1,
            ),
        )

        parsed_obj = getattr(response, "parsed", None)
        if isinstance(parsed_obj, MatchResponse):
            parsed = parsed_obj
        elif isinstance(parsed_obj, dict):
            parsed = MatchResponse.model_validate(parsed_obj)
        else:
            raw_text = (getattr(response, "text", None) or "").strip()
            if not raw_text:
                finish_reason = None
                if getattr(response, "candidates", None):
                    finish_reason = getattr(response.candidates[0], "finish_reason", None)
                raise RuntimeError(
                    f"Gemini returned an empty response (finish_reason={finish_reason})."
                )
            if raw_text.startswith("```"):
                lines = raw_text.splitlines()
                if lines and lines[0].startswith("```"):
                    lines = lines[1:]
                if lines and lines[-1].strip() == "```":
                    lines = lines[:-1]
                raw_text = "\n".join(lines).strip()
            parsed = MatchResponse.model_validate_json(raw_text)

        safe_matches = [m for m in parsed.matches if not m.violates_dealbreaker]
        extra_dropped = len(parsed.matches) - len(safe_matches)
        safe_matches.sort(key=lambda m: m.fit_score, reverse=True)

        return MatchResponse(
            extracted_preferences=parsed.extracted_preferences,
            extracted_dealbreakers=parsed.extracted_dealbreakers,
            filtered_out_count=max(0, parsed.filtered_out_count + extra_dropped),
            matches=safe_matches[:3],
        )

    def match(self, resume_text: str, preferences_text: str = "") -> MatchResponse:
        """Execute full two-stage retrieval and dealbreaker-safe re-ranking."""
        candidates = self.retrieve_candidates(resume_text, preferences_text, top_k=6)
        return self.evaluate_matches(resume_text, preferences_text, candidates)
