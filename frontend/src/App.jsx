import { useRef, useState } from 'react'
import {
  AlertCircle,
  Briefcase,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  FileText,
  Filter,
  IndianRupee,
  Loader2,
  MapPin,
  MessageSquareCode,
  Send,
  ShieldAlert,
  Sparkles,
  Upload,
  X,
} from 'lucide-react'

const SAMPLE_RESUME = `Aarav Mehta
AI Systems & Full-Stack Python Engineer | 3.5 Years Experience

Summary:
Applied AI engineer experienced in building production LLM agents, semantic retrieval pipelines, and lean FastAPI + React web applications. Focused on measurable evaluation accuracy, structured JSON outputs, and low-latency API design.

Experience:
- Senior AI Engineer, SignalCraft (2023–Present): Built multi-step customer support triage agents using Python, FastAPI, Google Gemini API, and Pydantic structured outputs. Implemented embedding-based semantic search with NumPy and PostgreSQL, reducing ticket resolution time by 42%.
- Software Engineer, FinStack Labs (2021–2023): Developed RESTful microservices in Python/FastAPI, async Celery workers, and React + Tailwind dashboards containerized with Docker.

Skills:
Python, FastAPI, Gemini API, Pydantic, Semantic Search, Embeddings, NumPy, PostgreSQL, Docker, React, Tailwind CSS, pytest`

const PRESET_CHIPS = [
  'Remote or Gurugram AI startup, no unpaid, no consulting',
  'Backend Python/FastAPI roles, high ownership',
  'ML research & RAG pipelines only',
]

export default function App() {
  const [inputMode, setInputMode] = useState('paste')
  const [resumeFile, setResumeFile] = useState(null)
  const [resumeText, setResumeText] = useState('')
  const [preferences, setPreferences] = useState(PRESET_CHIPS[0])
  const [isDragging, setIsDragging] = useState(false)

  const [activeResumeText, setActiveResumeText] = useState('')
  const [activePreferences, setActivePreferences] = useState('')
  const [refineInput, setRefineInput] = useState('')

  const [results, setResults] = useState(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isRefining, setIsRefining] = useState(false)
  const [error, setError] = useState('')
  const [openQuestions, setOpenQuestions] = useState({})

  const fileInputRef = useRef(null)

  const handleLoadSample = () => {
    setInputMode('paste')
    setResumeFile(null)
    setResumeText(SAMPLE_RESUME)
    setError('')
  }

  const handleFileSelect = (file) => {
    if (!file) return
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setError('Please upload a PDF file (.pdf).')
      return
    }
    setResumeFile(file)
    setInputMode('pdf')
    setError('')
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleFileSelect(file)
  }

  const parseApiResponse = async (res, fallbackMessage) => {
    const rawText = await res.text()
    let data = null

    if (rawText) {
      try {
        data = JSON.parse(rawText)
      } catch {
        data = null
      }
    }

    if (!res.ok) {
      const detail =
        (data && typeof data === 'object' && (data.detail || data.message)) ||
        rawText.trim() ||
        `${fallbackMessage} (HTTP ${res.status})`
      throw new Error(detail)
    }

    if (data === null) {
      throw new Error('Server returned an unexpected non-JSON response.')
    }

    return data
  }

  const handleScoutMatches = async (e) => {
    e.preventDefault()
    setError('')

    if (inputMode === 'pdf' && !resumeFile) {
      setError('Please select a PDF resume or switch to Paste Text.')
      return
    }
    if (inputMode === 'paste' && !resumeText.trim()) {
      setError('Please paste your resume text or click "Load Sample AI Resume".')
      return
    }

    setIsLoading(true)
    try {
      const formData = new FormData()
      if (inputMode === 'pdf' && resumeFile) {
        formData.append('resume_file', resumeFile)
      } else {
        formData.append('resume_text', resumeText)
      }
      formData.append('preferences', preferences)

      const res = await fetch('/api/match', {
        method: 'POST',
        body: formData,
      })

      const data = await parseApiResponse(
        res,
        'Failed to match jobs. Please check your input.'
      )

      setResults(data)
      setActiveResumeText(data.extracted_resume_text || resumeText)
      setActivePreferences(preferences)
      setOpenQuestions({})
    } catch (err) {
      setError(err.message || 'An unexpected error occurred while scouting matches.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleRefine = async (e) => {
    e.preventDefault()
    if (!refineInput.trim() || !activeResumeText) return

    setError('')
    setIsRefining(true)
    try {
      const res = await fetch('/api/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resume_text: activeResumeText,
          previous_preferences: activePreferences,
          new_instruction: refineInput.trim(),
        }),
      })

      const data = await parseApiResponse(res, 'Failed to refine search.')

      setResults(data)
      setActivePreferences(data.updated_preferences)
      setRefineInput('')
      setOpenQuestions({})
    } catch (err) {
      setError(err.message || 'Could not refine matches.')
    } finally {
      setIsRefining(false)
    }
  }

  const toggleQuestion = (jobId) => {
    setOpenQuestions((prev) => ({ ...prev, [jobId]: !prev[jobId] }))
  }

  const getScoreBadgeClasses = (score) => {
    if (score >= 80) {
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 ring-1 ring-emerald-600/10'
    }
    if (score >= 60) {
      return 'bg-blue-50 text-blue-700 border-blue-200 ring-1 ring-blue-600/10'
    }
    return 'bg-amber-50 text-amber-700 border-amber-200 ring-1 ring-amber-600/10'
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur sticky top-0 z-20">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Compass className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900">JobScout</h1>
              <p className="text-xs sm:text-sm text-slate-500">
                Preference-aware semantic job matching &amp; dealbreaker-safe AI screening
              </p>
            </div>
          </div>
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
            <Sparkles className="h-3.5 w-3.5" />
            Gemini Embeddings + 3.5 Flash-Lite
          </span>
        </div>
      </header>

      {/* Main Two-Column Layout */}
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        {error && (
          <div className="mb-6 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 shadow-xs">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError('')}
              className="rounded p-0.5 text-red-500 hover:bg-red-100 hover:text-red-700"
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Left Column: Inputs */}
          <section className="lg:col-span-5">
            <form
              onSubmit={handleScoutMatches}
              className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-6"
            >
              {/* Resume Mode Header + 1-Click Sample */}
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-slate-800">
                    Candidate Resume
                  </label>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 transition hover:bg-indigo-100 cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Load Sample AI Resume
                  </button>
                </div>

                {/* Toggle Switch */}
                <div className="mb-3 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setInputMode('pdf')}
                    className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 transition cursor-pointer ${
                      inputMode === 'pdf'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Upload PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('paste')}
                    className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 transition cursor-pointer ${
                      inputMode === 'paste'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Paste Text
                  </button>
                </div>

                {inputMode === 'pdf' ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault()
                      setIsDragging(true)
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
                      isDragging
                        ? 'border-indigo-500 bg-indigo-50/60'
                        : 'border-slate-300 bg-slate-50/70 hover:border-indigo-400 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={(e) => handleFileSelect(e.target.files?.[0])}
                    />
                    <div className="mb-2 rounded-full bg-white p-2.5 shadow-xs border border-slate-200">
                      <Upload className="h-5 w-5 text-indigo-600" />
                    </div>
                    {resumeFile ? (
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-slate-800">{resumeFile.name}</p>
                        <p className="text-xs text-slate-500">
                          {(resumeFile.size / 1024).toFixed(1)} KB — Click to replace
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <p className="text-sm font-medium text-slate-700">
                          Drop your PDF resume here, or click to browse
                        </p>
                        <p className="text-xs text-slate-400">
                          Parsed server-side via pypdf
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <textarea
                    rows={8}
                    value={resumeText}
                    onChange={(e) => setResumeText(e.target.value)}
                    placeholder="Paste your resume, projects, and technical experience here..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                )}
              </div>

              {/* Preferences & Dealbreakers */}
              <div>
                <label
                  htmlFor="preferences-input"
                  className="mb-2 block text-sm font-semibold text-slate-800"
                >
                  What I Want &amp; Dealbreakers
                </label>
                <textarea
                  id="preferences-input"
                  rows={3}
                  value={preferences}
                  onChange={(e) => setPreferences(e.target.value)}
                  placeholder="Describe ideal role, location, stage, and strict dealbreakers (e.g., no unpaid, no consulting)..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />

                {/* Clickable Preset Chips */}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {PRESET_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setPreferences(chip)}
                      className={`rounded-full border px-2.5 py-1 text-xs transition cursor-pointer text-left ${
                        preferences === chip
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-700 font-medium'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isLoading || isRefining}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Scouting &amp; Screening Matches...
                  </>
                ) : (
                  <>
                    <Compass className="h-4 w-4" />
                    Scout Semantic Matches
                  </>
                )}
              </button>
            </form>
          </section>

          {/* Right Column: Results & Memory */}
          <section className="lg:col-span-7 space-y-5">
            {!results && !isLoading && (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-16 text-center">
                <div className="mb-3 rounded-2xl bg-indigo-50 p-3.5 text-indigo-600">
                  <Briefcase className="h-7 w-7" />
                </div>
                <h2 className="text-base font-semibold text-slate-800">
                  Ready to Scout Your Best-Fit Roles
                </h2>
                <p className="mt-1.5 max-w-md text-sm text-slate-500">
                  Upload a PDF resume or load the sample AI resume, set your preferences and hard
                  dealbreakers, and JobScout will retrieve, filter, and rank your Top 3 matches.
                </p>
              </div>
            )}

            {isLoading && (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs">
                <Loader2 className="mb-3 h-8 w-8 animate-spin text-indigo-600" />
                <p className="text-sm font-medium text-slate-800">
                  Running 2-stage semantic retrieval &amp; dealbreaker screening...
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Embedding profile with gemini-embedding-001 &amp; auditing with gemini-3.5-flash-lite
                </p>
              </div>
            )}

            {results && !isLoading && (
              <>
                {/* Extracted Memory Bar */}
                <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                      <Filter className="h-4 w-4 text-indigo-600" />
                      Extracted Screening Memory
                    </h2>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                      <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                      {results.filtered_out_count}{' '}
                      {results.filtered_out_count === 1 ? 'job' : 'jobs'} filtered out
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {results.extracted_preferences?.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-xs font-medium text-slate-500">
                          Preferences:
                        </span>
                        {results.extracted_preferences.map((pref, idx) => (
                          <span
                            key={`pref-${idx}`}
                            className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700"
                          >
                            {pref}
                          </span>
                        ))}
                      </div>
                    )}

                    {results.extracted_dealbreakers?.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-xs font-medium text-slate-500">
                          Dealbreakers:
                        </span>
                        {results.extracted_dealbreakers.map((db, idx) => (
                          <span
                            key={`db-${idx}`}
                            className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700"
                          >
                            {db}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Follow-Up Refinement Bar */}
                <form
                  onSubmit={handleRefine}
                  className="flex flex-col sm:flex-row gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs"
                >
                  <input
                    type="text"
                    value={refineInput}
                    onChange={(e) => setRefineInput(e.target.value)}
                    placeholder="Refine search: e.g., 'Exclude Bangalore and prioritize startups'"
                    className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                  <button
                    type="submit"
                    disabled={isRefining || !refineInput.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                  >
                    {isRefining ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Refining...
                      </>
                    ) : (
                      <>
                        <Send className="h-3.5 w-3.5" />
                        Refine
                      </>
                    )}
                  </button>
                </form>

                {/* Ranked Match Cards */}
                {results.matches?.length === 0 ? (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-center text-sm text-amber-900">
                    All Stage-1 semantic candidates were excluded by your strict dealbreakers. Try
                    relaxing a constraint in the refinement bar above.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {results.matches.map((job, idx) => {
                      const isQuestionOpen = !!openQuestions[job.job_id]
                      return (
                        <article
                          key={job.job_id}
                          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs transition hover:border-slate-300"
                        >
                          {/* Top Row: Rank, Title & Fit Score */}
                          <div className="flex flex-wrap items-start justify-between gap-4">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="inline-flex h-5 items-center rounded bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">
                                  #{idx + 1} · {job.job_id}
                                </span>
                                <h3 className="text-lg font-bold text-slate-900">{job.title}</h3>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600">
                                <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                                  <Building2 className="h-3.5 w-3.5 text-slate-400" />
                                  {job.company}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                                  {job.location}
                                </span>
                                <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                                  <IndianRupee className="h-3.5 w-3.5 text-slate-400" />
                                  {job.compensation}
                                </span>
                              </div>
                            </div>

                            <div
                              className={`shrink-0 rounded-xl border px-3 py-1.5 text-center ${getScoreBadgeClasses(
                                job.fit_score
                              )}`}
                            >
                              <div className="text-lg font-bold leading-none">
                                {job.fit_score}%
                              </div>
                              <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wide">
                                Fit Score
                              </div>
                            </div>
                          </div>

                          {/* Why This Fits */}
                          {job.match_reasons?.length > 0 && (
                            <div className="mt-4">
                              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                                Why This Fits
                              </h4>
                              <ul className="space-y-1.5">
                                {job.match_reasons.map((reason, rIdx) => (
                                  <li
                                    key={rIdx}
                                    className="flex items-start gap-2 text-sm text-slate-700"
                                  >
                                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                                    <span>{reason}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {/* Skill Gaps */}
                          {job.skill_gaps?.length > 0 && (
                            <div className="mt-4">
                              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-amber-700">
                                Skill Gaps
                              </h4>
                              <div className="flex flex-wrap gap-1.5">
                                {job.skill_gaps.map((gap, gIdx) => (
                                  <span
                                    key={gIdx}
                                    className="inline-flex items-center rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800"
                                  >
                                    {gap}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Collapsible Screening Question */}
                          {job.interview_question && (
                            <div className="mt-4 border-t border-slate-100 pt-3">
                              <button
                                type="button"
                                onClick={() => toggleQuestion(job.job_id)}
                                className="flex w-full items-center justify-between text-left text-xs font-semibold text-indigo-700 hover:text-indigo-800 cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <MessageSquareCode className="h-4 w-4" />
                                  Sample Screening Question
                                </span>
                                {isQuestionOpen ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </button>
                              {isQuestionOpen && (
                                <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-sm text-slate-700">
                                  {job.interview_question}
                                </div>
                              )}
                            </div>
                          )}
                        </article>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  )
}
