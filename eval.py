import json
import os
import sys
import time
from pathlib import Path

from matcher import SemanticJobMatcher


def run_evaluation() -> int:
    if not os.getenv("GEMINI_API_KEY"):
        print(
            "Error: GEMINI_API_KEY environment variable is required to run eval.py.",
            file=sys.stderr,
        )
        return 1

    base_dir = Path(__file__).resolve().parent
    eval_path = base_dir / "data" / "eval_cases.json"
    with eval_path.open("r", encoding="utf-8") as f:
        cases = json.load(f)

    print("Initializing SemanticJobMatcher (loading/caching job embeddings)...")
    matcher = SemanticJobMatcher()
    print(f"Indexed {len(matcher.jobs)} jobs. Running {len(cases)} golden eval cases...\n")

    recall_hits = 0
    total_returned = 0
    total_violations = 0
    latencies: list[float] = []

    header = f"{'Case':<9} | {'Top-3 Returned IDs':<26} | {'Recall@3':<8} | {'Violations':<10} | {'Latency':<8}"
    print(header)
    print("-" * len(header))

    for case in cases:
        case_id = case["case_id"]
        expected = set(case["expected_job_ids"])
        forbidden = set(case["forbidden_job_ids"])

        start = time.perf_counter()
        result = matcher.match(case["resume_text"], case["preferences"])
        elapsed = time.perf_counter() - start
        latencies.append(elapsed)

        returned_ids = [m.job_id for m in result.matches[:3]]
        hit = any(jid in expected for jid in returned_ids)
        if hit:
            recall_hits += 1

        violations = [jid for jid in returned_ids if jid in forbidden]
        total_returned += len(returned_ids)
        total_violations += len(violations)

        returned_str = ", ".join(returned_ids) if returned_ids else "(none)"
        hit_str = "PASS" if hit else "MISS"
        viol_str = f"{len(violations)}" if not violations else f"{len(violations)} ({','.join(violations)})"

        print(
            f"{case_id:<9} | {returned_str:<26} | {hit_str:<8} | {viol_str:<10} | {elapsed:>6.2f}s"
        )

    recall_at_3 = (recall_hits / len(cases)) * 100.0 if cases else 0.0
    violation_rate = (total_violations / total_returned) * 100.0 if total_returned else 0.0
    avg_latency = sum(latencies) / len(latencies) if latencies else 0.0

    print("\n=== JobScout Evaluation Summary ===")
    print(f"Total Cases               : {len(cases)}")
    print(f"Recall@3                  : {recall_at_3:.1f}% ({recall_hits}/{len(cases)})")
    print(f"Dealbreaker Violation Rate: {violation_rate:.1f}% ({total_violations}/{total_returned} returned matches)")
    print(f"Average End-to-End Latency: {avg_latency:.2f}s")

    return 0


if __name__ == "__main__":
    raise SystemExit(run_evaluation())
