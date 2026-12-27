"""Configuration and LENS repo discovery."""

import os
from pathlib import Path
from dataclasses import dataclass, field
from typing import Optional


@dataclass
class EvolutionConfig:
    """Configuration for a self-evolution optimization run."""

    # LENS skills directory (server/src/skills/)
    lens_skills_path: Path = field(default_factory=lambda: get_lens_skills_path())

    # Optimization parameters
    iterations: int = 10
    population_size: int = 5

    # LLM configuration — default to Anthropic models
    optimizer_model: str = "anthropic/claude-sonnet-4-6"
    eval_model: str = "anthropic/claude-haiku-4-5-20251001"
    judge_model: str = "anthropic/claude-sonnet-4-6"

    # Constraints
    max_skill_size: int = 100_000   # chars — matches SkillService.MAX_SKILL_SIZE
    max_tool_desc_size: int = 500
    max_param_desc_size: int = 200
    max_prompt_growth: float = 0.20  # 20% max growth over baseline

    # Eval dataset
    eval_dataset_size: int = 20
    train_ratio: float = 0.50
    val_ratio: float = 0.25
    holdout_ratio: float = 0.25

    # Benchmark gating
    run_pytest: bool = True

    # Output
    output_dir: Path = field(default_factory=lambda: Path("./evolution/output"))
    create_pr: bool = True

    # PostgreSQL connection (for sessiondb mining)
    database_url: Optional[str] = field(
        default_factory=lambda: os.getenv("DATABASE_URL")
    )


def get_lens_skills_path() -> Path:
    """Discover the LENS skills directory.

    Priority:
    1. LENS_SKILLS_PATH env var (absolute path to server/src/skills)
    2. LENS_REPO env var + server/src/skills
    3. ../../server/src/skills relative to this file (standard repo layout)
    4. ./server/src/skills relative to cwd
    """
    env_path = os.getenv("LENS_SKILLS_PATH")
    if env_path:
        p = Path(env_path).expanduser()
        if p.exists():
            return p

    repo_env = os.getenv("LENS_REPO")
    if repo_env:
        p = Path(repo_env).expanduser() / "server" / "src" / "skills"
        if p.exists():
            return p

    # evolution/ lives at repo root, skills at server/src/skills/
    repo_root = Path(__file__).parent.parent.parent
    candidate = repo_root / "server" / "src" / "skills"
    if candidate.exists():
        return candidate

    cwd_candidate = Path.cwd() / "server" / "src" / "skills"
    if cwd_candidate.exists():
        return cwd_candidate

    raise FileNotFoundError(
        "Cannot find LENS skills directory. Set LENS_SKILLS_PATH or LENS_REPO env var, "
        "or run from the LENS repo root."
    )


def get_lens_repo_path() -> Path:
    """Return the LENS repo root."""
    return Path(__file__).parent.parent.parent
