#!/usr/bin/env python3
"""
GEPA optimization script for the Environment Planner.

Run this after collecting enough execution traces from the LENS audit trail.
Reads trace data from stdin (JSONL) or a file, optimizes the planner using
DSPy MIPROv2, and writes compiled weights to --output-path.

GEPA calls this script when:
  - At least MIN_EXAMPLES successful+failed executions are in the audit trail.
  - The planner has not been optimized in the last OPTIMIZE_INTERVAL_DAYS.

The TypeScript environment_setup capability loads the output via LENS_GEPA_PATH.

Usage (run inside the seed venv):
  /opt/lens-python/bin/python gepa_optimize.py \
    --traces traces.jsonl \
    --output-path /path/to/gepa/environment-planner/optimized.json \
    --model anthropic/claude-haiku-4-5-20251001
"""

import sys
import json
import argparse
import os

try:
    import dspy
    from planner import EnvironmentPlanner, EnvironmentPlanSignature
except ImportError as e:
    print(f"[gepa_optimize] Import error: {e}", file=sys.stderr)
    sys.exit(1)

MIN_EXAMPLES = 20


# ── Metric ────────────────────────────────────────────────────────────────────

def plan_quality_metric(example: dspy.Example, prediction, trace=None) -> float:
    """
    Score a planner prediction against a known-good trace.

    Signals used (all from the LENS audit trail):
    - execution_succeeded: did the execute action exit 0 for all commands?
    - verification_passed: did the verificationCommand exit 0?
    - commands_reused_ratio: fraction of predicted commands that appear in the
      gold trace (penalises unnecessary installs).
    - reasoning_covers_errors: does the reasoning mention the prior errors?
    """
    score = 0.0

    # Primary signal: did the setup actually work?
    if getattr(example, "execution_succeeded", False):
        score += 0.50

    if getattr(example, "verification_passed", False):
        score += 0.25

    # Secondary: efficiency — avoid re-installing already-present packages.
    gold_cmds = set(getattr(example, "gold_commands", []))
    pred_cmds = set(prediction.commands) if isinstance(prediction.commands, list) else set()
    if gold_cmds and pred_cmds:
        overlap = len(gold_cmds & pred_cmds) / len(gold_cmds | pred_cmds)
        score += 0.15 * overlap

    # Tertiary: reasoning quality — at minimum it should be non-empty.
    if prediction.reasoning and len(prediction.reasoning) > 20:
        score += 0.10

    return score


# ── Trace loader ──────────────────────────────────────────────────────────────

def load_traces(path: str) -> list[dspy.Example]:
    """
    Load JSONL traces exported from the LENS audit trail.

    Each line must be a JSON object with these keys (from environment_setup audit):
      task_description    str
      required_packages   str
      current_env_state   str
      previous_errors     str
      gold_commands       list[str]   (the commands that were actually run)
      execution_succeeded bool
      verification_passed bool
    """
    examples = []
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
                ex = dspy.Example(
                    task_description=obj["task_description"],
                    required_packages=obj.get("required_packages", ""),
                    current_env_state=obj.get("current_env_state", ""),
                    previous_errors=obj.get("previous_errors", ""),
                    gold_commands=obj.get("gold_commands", []),
                    execution_succeeded=obj.get("execution_succeeded", False),
                    verification_passed=obj.get("verification_passed", False),
                ).with_inputs("task_description", "required_packages", "current_env_state", "previous_errors")
                examples.append(ex)
            except (KeyError, json.JSONDecodeError) as e:
                print(f"[gepa_optimize] Skipping malformed trace: {e}", file=sys.stderr)

    return examples


# ── Main ──────────────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="GEPA optimizer for EnvironmentPlanner")
    parser.add_argument("--traces",      required=True,  help="Path to JSONL trace file")
    parser.add_argument("--output-path", required=True,  help="Where to write optimized.json")
    parser.add_argument("--model",       default="anthropic/claude-haiku-4-5-20251001")
    parser.add_argument("--max-iters",   type=int, default=10)
    args = parser.parse_args()

    api_key = os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("OPENAI_API_KEY", "")
    lm = dspy.LM(args.model, api_key=api_key or None)
    dspy.configure(lm=lm)

    examples = load_traces(args.traces)
    if len(examples) < MIN_EXAMPLES:
        print(f"[gepa_optimize] Only {len(examples)} traces — need {MIN_EXAMPLES} to optimize. Skipping.", file=sys.stderr)
        sys.exit(0)

    print(f"[gepa_optimize] Optimizing on {len(examples)} traces…", file=sys.stderr)

    split = max(1, int(len(examples) * 0.8))
    trainset, devset = examples[:split], examples[split:]

    planner = EnvironmentPlanner()

    optimizer = dspy.MIPROv2(
        metric=plan_quality_metric,
        auto="medium",
        max_iters=args.max_iters,
        num_candidates=8,
    )
    optimized = optimizer.compile(planner, trainset=trainset, valset=devset)

    os.makedirs(os.path.dirname(args.output_path), exist_ok=True)
    optimized.save(args.output_path)
    print(f"[gepa_optimize] Saved optimized weights to {args.output_path}", file=sys.stderr)


if __name__ == "__main__":
    main()
