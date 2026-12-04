---
title: JobScout
emoji: 🎯
colorFrom: indigo
colorTo: blue
sdk: docker
app_port: 7860
---

# JobScout — Preference-Aware Semantic Job Matcher & AI Screening Agent

JobScout is a lean, single-service full-stack AI web application built with **FastAPI**, **React (Vite + Tailwind v4)**, and the official **`google-genai`** Python SDK. It performs two-stage semantic job matching with strict, auditable dealbreaker filtering and multi-turn preference refinement—without external vector databases or orchestration framework bloat.

## Architecture Overview

1. **Startup Indexing & Disk Cache (`matcher.py`)**:
   - Loads 30 realistic tech job postings from `data/jobs.json`.
   - Embeds each job's combined profile (`title`, `company_stage`, `location`, `compensation`, `tech_stack`, `description`) using **`gemini-embedding-001`** (`task_type="RETRIEVAL_DOCUMENT"`), L2-normalizes the embedding matrix, and caches it to `data/job_embeddings.npy`.
2. **Stage 1 — Semantic Retrieval**:
   - Combines the candidate's resume text and preferences/dealbreakers, embeds the query with **`gemini-embedding-001`** (`task_type="RETRIEVAL_QUERY"`), and retrieves the Top 6 candidates via NumPy cosine similarity (dot product over normalized vectors).
3. **Stage 2 — Agentic Re-Ranking & Dealbreaker Enforcement**:
   - Sends the resume, stated preferences, and Top 6 candidates to **`gemini-3.5-flash-lite`** with structured JSON output (`response_schema=MatchResponse` via Pydantic).
   - Extracts explicit preferences and hard dealbreakers, drops any job violating a dealbreaker (`filtered_out_count`), and ranks up to 3 remaining matches with calibrated `fit_score`, resume-cited `match_reasons`, `skill_gaps`, and a tailored `interview_question`.
4. **Single-Service Origin (`main.py` & `frontend/`)**:
   - In local dev, Vite proxies `/api/*` requests to `http://localhost:7860`.
   - In production, FastAPI serves the compiled React bundle from `frontend/dist` on port `7860` (or `$PORT`), eliminating CORS issues.

## Project Structure

```text
jobscout/
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── main.jsx
│       ├── index.css
│       └── App.jsx
├── data/
│   ├── jobs.json
│   └── eval_cases.json
├── matcher.py
├── main.py
├── eval.py
├── Dockerfile
├── requirements.txt
└── README.md
```

## Local Setup

### Prerequisites
- Python 3.11+
- Node.js 20+
- A Gemini API key (`GEMINI_API_KEY`)

### 1. Backend Setup

```bash
cd jobscout
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS/Linux: source .venv/bin/activate

pip install -r requirements.txt
export GEMINI_API_KEY="your-gemini-api-key"   # PowerShell: $env:GEMINI_API_KEY="your-gemini-api-key"
uvicorn main:app --host 0.0.0.0 --port 7860 --reload
```

### 2. Frontend Setup (Dev Mode)

In a second terminal:

```bash
cd jobscout/frontend
npm install
npm run dev
```

Open the Vite dev URL (typically `http://localhost:5173`). All `/api/*` calls are proxied to `http://localhost:7860`.

### Single-Service Production Mode (Local)

```bash
cd jobscout/frontend
npm install && npm run build
cd ..
uvicorn main:app --host 0.0.0.0 --port 7860
```

Then open `http://localhost:7860`.

## Docker Instructions

Build and run the multi-stage container:

```bash
cd jobscout
docker build -t jobscout .
docker run -p 7860:7860 -e GEMINI_API_KEY="your-gemini-api-key" jobscout
```

Visit `http://localhost:7860` (or check `http://localhost:7860/api/health`). You can also override the listening port via `-e PORT=8080 -p 8080:8080`.

## Evaluation Metrics (`eval.py`)

`eval.py` runs `SemanticJobMatcher` across all 10 golden test cases in `data/eval_cases.json` and reports:

- **Recall@3**: Percentage of cases where at least one `expected_job_id` appears in the Top 3 returned matches.
- **Dealbreaker Violation Rate**: Percentage of returned matches that appear in `forbidden_job_ids` (**target: `0.0%`**).
- **Average End-to-End Latency**: Mean runtime in seconds per `match()` execution (Stage 1 embedding retrieval + Stage 2 Gemini structured re-ranking).

Run the benchmark locally:

```bash
cd jobscout
python eval.py
```
