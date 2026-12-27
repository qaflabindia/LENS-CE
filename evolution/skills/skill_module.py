"""Wraps a SKILL.md file as a DSPy module for optimization.

A skill file becomes a parameterized DSPy module where the skill body text
is the optimizable parameter. GEPA mutates the text and evaluates the results.
"""

from pathlib import Path
from typing import Optional

import dspy


def load_skill(skill_path: Path) -> dict:
    """Load a SKILL.md file and parse frontmatter + body.

    Returns:
        {
            "path": Path,
            "raw": str,
            "frontmatter": str (YAML between --- markers),
            "body": str (markdown after frontmatter),
            "name": str,
            "description": str,
        }
    """
    raw = skill_path.read_text()

    frontmatter = ""
    body = raw
    if raw.strip().startswith("---"):
        parts = raw.split("---", 2)
        if len(parts) >= 3:
            frontmatter = parts[1].strip()
            body = parts[2].strip()

    name = ""
    description = ""
    for line in frontmatter.split("\n"):
        stripped = line.strip()
        if stripped.startswith("name:"):
            name = stripped.split(":", 1)[1].strip().strip("'\"")
        elif stripped.startswith("description:"):
            description = stripped.split(":", 1)[1].strip().strip("'\"")

    return {
        "path": skill_path,
        "raw": raw,
        "frontmatter": frontmatter,
        "body": body,
        "name": name,
        "description": description,
    }


def find_skill(skill_name: str, skills_path: Path) -> Optional[Path]:
    """Find a skill by name in the LENS skills directory.

    Search order:
    1. skills/<skill_name>/SKILL.md  (identity skills: doer, receiver, reviewer)
    2. skills/agent-skills/<org>/<skill_name>/SKILL.md  (agent-created skills)
    3. Fuzzy: any SKILL.md whose frontmatter has name: <skill_name>
    """
    # Identity skill (direct child)
    direct = skills_path / skill_name / "SKILL.md"
    if direct.exists():
        return direct

    # Agent-created skill (nested under agent-skills/<org>/)
    for skill_md in (skills_path / "agent-skills").rglob("SKILL.md") if (skills_path / "agent-skills").exists() else []:
        if skill_md.parent.name == skill_name:
            return skill_md

    # Fuzzy: match name field in frontmatter
    for skill_md in skills_path.rglob("SKILL.md"):
        if ".archive" in skill_md.parts:
            continue
        try:
            header = skill_md.read_text()[:500]
            if f"name: {skill_name}" in header or f'name: "{skill_name}"' in header:
                return skill_md
        except Exception:
            continue

    return None


class SkillModule(dspy.Module):
    """DSPy module wrapping a skill body for GEPA optimization.

    The skill body (markdown text after frontmatter) is the optimizable parameter.
    On each forward pass:
    1. Uses skill body as instructions
    2. Processes the task input
    3. Returns the agent's response
    """

    class TaskWithSkill(dspy.Signature):
        """Complete a task following the provided skill instructions.

        You are an AI agent following specific skill instructions to complete a task.
        Read the skill instructions carefully and follow the procedure described.
        """
        skill_instructions: str = dspy.InputField(desc="The skill instructions to follow")
        task_input: str = dspy.InputField(desc="The task to complete")
        output: str = dspy.OutputField(desc="Your response following the skill instructions")

    def __init__(self, skill_text: str):
        super().__init__()
        self.skill_text = skill_text
        self.predictor = dspy.ChainOfThought(self.TaskWithSkill)

    def forward(self, task_input: str) -> dspy.Prediction:
        result = self.predictor(
            skill_instructions=self.skill_text,
            task_input=task_input,
        )
        return dspy.Prediction(output=result.output)


def reassemble_skill(frontmatter: str, evolved_body: str) -> str:
    """Reassemble a skill file from original frontmatter and evolved body.

    Frontmatter is preserved verbatim — only the body changes.
    """
    return f"---\n{frontmatter}\n---\n\n{evolved_body}\n"
