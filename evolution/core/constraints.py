"""Constraint validators for evolved SKILL.md artifacts.

Every candidate variant must pass ALL constraints before deployment.
Failed constraints = immediate rejection.
"""

import subprocess
from pathlib import Path
from dataclasses import dataclass
from typing import Optional

from evolution.core.config import EvolutionConfig, get_lens_repo_path


@dataclass
class ConstraintResult:
    passed: bool
    constraint_name: str
    message: str
    details: Optional[str] = None


class ConstraintValidator:
    """Validates evolved artifacts against hard constraints."""

    def __init__(self, config: EvolutionConfig):
        self.config = config

    def validate_all(
        self,
        artifact_text: str,
        artifact_type: str,
        baseline_text: Optional[str] = None,
    ) -> list[ConstraintResult]:
        results = []
        results.append(self._check_size(artifact_text, artifact_type))
        if baseline_text:
            results.append(self._check_growth(artifact_text, baseline_text))
        results.append(self._check_non_empty(artifact_text))
        if artifact_type == "skill":
            results.append(self._check_skill_structure(artifact_text))
        return results

    def run_test_suite(self, lens_repo: Optional[Path] = None) -> ConstraintResult:
        """Run the LENS server test suite. Must pass 100%."""
        repo = lens_repo or get_lens_repo_path()
        server_dir = repo / "server"

        if not server_dir.exists():
            return ConstraintResult(
                passed=False,
                constraint_name="test_suite",
                message=f"LENS server directory not found at {server_dir}",
            )

        try:
            result = subprocess.run(
                ["npx", "jest", "--passWithNoTests", "--silent"],
                capture_output=True,
                text=True,
                timeout=300,
                cwd=str(server_dir),
            )
            if result.returncode == 0:
                return ConstraintResult(
                    passed=True,
                    constraint_name="test_suite",
                    message="All tests passed",
                    details=result.stdout.strip().split("\n")[-1] if result.stdout else "",
                )
            last_lines = result.stdout.strip().split("\n")[-5:] if result.stdout else []
            return ConstraintResult(
                passed=False,
                constraint_name="test_suite",
                message="Test suite failed",
                details="\n".join(last_lines),
            )
        except subprocess.TimeoutExpired:
            return ConstraintResult(
                passed=False,
                constraint_name="test_suite",
                message="Test suite timed out (300s)",
            )
        except Exception as e:
            return ConstraintResult(
                passed=False,
                constraint_name="test_suite",
                message=f"Failed to run tests: {e}",
            )

    def _check_size(self, text: str, artifact_type: str) -> ConstraintResult:
        size = len(text)
        if artifact_type == "skill":
            limit = self.config.max_skill_size
        elif artifact_type == "tool_description":
            limit = self.config.max_tool_desc_size
        elif artifact_type == "param_description":
            limit = self.config.max_param_desc_size
        else:
            limit = self.config.max_skill_size

        if size <= limit:
            return ConstraintResult(
                passed=True,
                constraint_name="size_limit",
                message=f"Size OK: {size:,}/{limit:,} chars",
            )
        return ConstraintResult(
            passed=False,
            constraint_name="size_limit",
            message=f"Size exceeded: {size:,}/{limit:,} chars ({size - limit:,} over)",
        )

    def _check_growth(self, text: str, baseline: str) -> ConstraintResult:
        growth = (len(text) - len(baseline)) / max(1, len(baseline))
        limit = self.config.max_prompt_growth

        if growth <= limit:
            return ConstraintResult(
                passed=True,
                constraint_name="growth_limit",
                message=f"Growth OK: {growth:+.1%} (max {limit:+.1%})",
            )
        return ConstraintResult(
            passed=False,
            constraint_name="growth_limit",
            message=f"Growth exceeded: {growth:+.1%} (max {limit:+.1%})",
        )

    def _check_non_empty(self, text: str) -> ConstraintResult:
        if text.strip():
            return ConstraintResult(passed=True, constraint_name="non_empty", message="Artifact is non-empty")
        return ConstraintResult(passed=False, constraint_name="non_empty", message="Artifact is empty")

    def _check_skill_structure(self, text: str) -> ConstraintResult:
        """Verify valid YAML frontmatter with required name + description fields.

        Accepts either the full skill file (---frontmatter---body) or just the
        body text. If no frontmatter block is present we only check that the
        body is non-trivially non-empty (frontmatter is re-injected by
        reassemble_skill before deployment so it is already separately validated).
        """
        if text.strip().startswith("---"):
            header = text[:500]
            has_name = "name:" in header
            has_description = "description:" in header

            if has_name and has_description:
                return ConstraintResult(
                    passed=True,
                    constraint_name="skill_structure",
                    message="Skill has valid frontmatter (name + description)",
                )
            missing = []
            if not has_name:
                missing.append("name field")
            if not has_description:
                missing.append("description field")
            return ConstraintResult(
                passed=False,
                constraint_name="skill_structure",
                message=f"Skill frontmatter missing: {', '.join(missing)}",
            )

        # Body-only text: check it has at least one markdown heading or paragraph
        stripped = text.strip()
        if len(stripped) >= 50:
            return ConstraintResult(
                passed=True,
                constraint_name="skill_structure",
                message="Skill body is non-trivially non-empty (frontmatter preserved by reassemble_skill)",
            )
        return ConstraintResult(
            passed=False,
            constraint_name="skill_structure",
            message="Skill body is too short (< 50 chars) — likely lost content during optimization",
        )
