#!/usr/bin/env python3
"""
LENS Environment Planner — DSPy reasoning module.

Called by the environment_setup capability (plan action) as a subprocess.
Returns JSON: { commands, reasoning, verification_command }.

GEPA optimization: when LENS_GEPA_PATH/environment-planner/optimized.json exists,
the compiled weights are loaded and the program runs optimized prompts.
Otherwise runs the base DSPy ChainOfThought (zero-shot).

Usage:
  python planner.py \
    --task "process CSV and plot charts" \
    --packages "pandas, matplotlib" \
    --env-state "$(pip freeze)" \
    --errors ""
"""

import sys
import json
import argparse
import os

try:
    import dspy
except ImportError:
    # Graceful fallback if dspy is not in the venv — emit a minimal plan.
    # This path should never be hit in production (dspy-ai is in the seed venv).
    print(json.dumps({
        "commands": ["echo '[planner] dspy not available — install dspy-ai'"],
        "reasoning": "dspy-ai is not installed. Run pip install dspy-ai in the seed venv.",
        "verification_command": "python3 -c \"import dspy; print('dspy ok')\"",
    }))
    sys.exit(0)


# ── DSPy Signature ────────────────────────────────────────────────────────────

class EnvironmentPlanSignature(dspy.Signature):
    """
    Analyze a software task's requirements and produce the exact shell commands
    needed to set up the environment from its current state.

    Rules for commands:
    - Each command must be a complete, standalone shell string (no shell variables
      that reference previous commands, no continuation lines).
    - Prefer the tenant venv Python at /app/shared/{orgId}/.venv/bin/python for
      pip operations; fall back to /opt/lens-python/bin/pip for system-wide installs.
    - Use apt-get for system packages (git, curl, build-essential, etc.).
    - Use npm for Node.js packages.
    - Do NOT include packages already present in current_env_state.
    - Do NOT include rm -rf, dd, mkfs, or any destructive command.
    - If the environment already satisfies all requirements, return an empty
      commands list and say so in reasoning.
    """

    task_description: str = dspy.InputField(
        desc="What the agent is trying to accomplish — the task goal and what code it will run."
    )
    required_packages: str = dspy.InputField(
        desc="Python imports, npm requires, or system tools the task explicitly needs. "
             "Inferred from code inspection or prior import errors."
    )
    current_env_state: str = dspy.InputField(
        desc="Current environment snapshot: pip freeze output, npm global list, and apt packages. "
             "Skip installing anything already listed here."
    )
    previous_errors: str = dspy.InputField(
        desc="Any prior installation failures or import errors. "
             "Use these to inform what must change. Empty string if first attempt."
    )

    commands: list[str] = dspy.OutputField(
        desc="Ordered list of shell commands to run, each a complete executable string. "
             "Empty list if the environment is already sufficient."
    )
    reasoning: str = dspy.OutputField(
        desc="Brief explanation: what is missing, why each command is needed, "
             "and what package manager was chosen for each."
    )
    verification_command: str = dspy.OutputField(
        desc="A single shell command that exits 0 if the setup succeeded. "
             "Typically: python3 -c 'import pkg1, pkg2' or node -e 'require(\"pkg\")'. "
             "Must be self-contained — no shell variables."
    )


# ── DSPy Module ───────────────────────────────────────────────────────────────

class EnvironmentPlanner(dspy.Module):
    def __init__(self):
        self.plan = dspy.ChainOfThought(EnvironmentPlanSignature)

    def forward(self, task_description, required_packages, current_env_state, previous_errors=""):
        return self.plan(
            task_description=task_description,
            required_packages=required_packages,
            current_env_state=current_env_state,
            previous_errors=previous_errors,
        )


# ── LLM configuration ─────────────────────────────────────────────────────────

def configure_lm(model: str) -> None:
    """
    Configure DSPy with the best available LLM.
    Uses ANTHROPIC_API_KEY or OPENAI_API_KEY from the environment.
    model arg is the full DSPy model string, e.g. "anthropic/claude-haiku-4-5-20251001".
    """
    api_key = os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("OPENAI_API_KEY", "")
    lm = dspy.LM(model, api_key=api_key or None)
    dspy.configure(lm=lm)


# ── Entry point ───────────────────────────────────────────────────────────────

def main():
    parser = argparse.ArgumentParser(description="LENS Environment Planner (DSPy)")
    parser.add_argument("--task",           required=True,  help="Task goal description")
    parser.add_argument("--packages",       default="",     help="Required package imports or names")
    parser.add_argument("--env-state",      default="",     help="Current environment snapshot (pip freeze etc.)")
    parser.add_argument("--errors",         default="",     help="Prior install/import errors")
    parser.add_argument("--model",          default="anthropic/claude-haiku-4-5-20251001",
                        help="DSPy LM string (default: claude-haiku-4-5)")
    parser.add_argument("--optimized-path", default=None,
                        help="Path to GEPA-compiled weights JSON (optional)")
    args = parser.parse_args()

    configure_lm(args.model)

    planner = EnvironmentPlanner()

    # Load GEPA-optimized weights if they exist.
    # When GEPA has run enough training examples, it writes optimized.json here.
    # Until then the planner runs zero-shot (base ChainOfThought).
    if args.optimized_path and os.path.isfile(args.optimized_path):
        try:
            planner.load(args.optimized_path)
        except Exception as e:
            # Log to stderr so the capability surfaces it, then continue zero-shot.
            print(f"[planner] Could not load optimized weights: {e}", file=sys.stderr)

    result = planner(
        task_description=args.task,
        required_packages=args.packages,
        current_env_state=args.env_state,
        previous_errors=args.errors,
    )

    # Normalise commands: DSPy may return a Python list or a JSON string.
    commands = result.commands
    if isinstance(commands, str):
        try:
            commands = json.loads(commands)
        except json.JSONDecodeError:
            # If it's a newline-separated string, split it.
            commands = [c.strip() for c in commands.splitlines() if c.strip()]

    print(json.dumps({
        "commands": commands,
        "reasoning": result.reasoning,
        "verification_command": result.verification_command,
    }))


if __name__ == "__main__":
    main()
