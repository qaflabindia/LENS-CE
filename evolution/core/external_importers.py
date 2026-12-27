"""Import session data from LENS PostgreSQL into golden eval datasets.

LENS replaces the flat-file session sources in hermes (Claude Code history.jsonl,
Copilot events.jsonl) with a structured PostgreSQL source: AgentSession + AgentTurn.
The filtering, relevance scoring, and dataset assembly are identical to hermes.

Usage as standalone CLI:
    python -m evolution.core.external_importers \\
        --skill doer --dry-run

    python -m evolution.core.external_importers \\
        --skill doer --model anthropic/claude-haiku-4-5-20251001

Usage from evolve_skill.py:
    python -m evolution.skills.evolve_skill --skill doer --eval-source sessiondb
"""

import json
import re
import random
from pathlib import Path
from typing import Optional

import click
import dspy
from rich.console import Console
from rich.progress import Progress

from evolution.core.dataset_builder import EvalExample, EvalDataset
from evolution.core.config import EvolutionConfig

console = Console()

# ── Secret Detection ──────────────────────────────────────────────────────────
# Patterns that indicate secrets — NEVER include these in datasets.
SECRET_PATTERNS = re.compile(
    r'('
    r'sk-ant-api\S+'             # Anthropic API keys
    r'|sk-or-v1-\S+'            # OpenRouter API keys
    r'|sk-\S{20,}'              # Generic OpenAI-style keys (20+ chars after sk-)
    r'|ghp_\S+'                 # GitHub personal access tokens
    r'|ghu_\S+'                 # GitHub user tokens
    r'|xoxb-\S+'                # Slack bot tokens
    r'|xapp-\S+'                # Slack app tokens
    r'|ntn_\S+'                 # Notion integration tokens
    r'|AKIA[0-9A-Z]{16}'        # AWS access key IDs
    r'|Bearer\s+\S{20,}'        # Bearer auth headers (20+ char tokens)
    r'|-----BEGIN\s+(RSA\s+)?PRIVATE\sKEY-----'   # PEM private keys
    r'|ANTHROPIC_API_KEY'        # Known env var names
    r'|OPENAI_API_KEY'
    r'|OPENROUTER_API_KEY'
    r'|SLACK_BOT_TOKEN'
    r'|GITHUB_TOKEN'
    r'|AWS_SECRET_ACCESS_KEY'
    r'|DATABASE_URL'
    r'|\bpassword\s*[=:]\s*\S+'  # password assignments
    r'|\bsecret\s*[=:]\s*\S+'   # secret assignments
    r'|\btoken\s*[=:]\s*\S{10,}'  # token assignments with 10+ char values
    r')',
    re.IGNORECASE,
)

VALID_DIFFICULTIES = {"easy", "medium", "hard"}
MIN_DATASET_SIZE = 3


def _contains_secret(text: str) -> bool:
    """Check if text contains potential API keys or tokens."""
    return bool(SECRET_PATTERNS.search(text))


def _validate_eval_example(
    task_input: str,
    expected_behavior: str,
    difficulty: str,
    category: str,
) -> Optional[dict]:
    """Validate and normalize fields before creating an EvalExample.

    Returns dict of validated fields, or None if the example should be skipped.
    """
    if not task_input or not task_input.strip():
        return None
    if not expected_behavior or not expected_behavior.strip():
        return None

    difficulty = difficulty.strip().lower() if difficulty else "medium"
    if difficulty not in VALID_DIFFICULTIES:
        difficulty = "medium"

    category = category.strip() if category else "general"
    if not category:
        category = "general"

    task_input = task_input[:2000]

    return {
        "task_input": task_input,
        "expected_behavior": expected_behavior.strip(),
        "difficulty": difficulty,
        "category": category,
    }


def _is_relevant_to_skill(text: str, skill_name: str, skill_text: str) -> bool:
    """Quick heuristic — check if a message might be relevant to a skill.

    Uses keyword overlap between the message and skill description/name.
    This is a cheap pre-filter before the LLM does proper relevance scoring.
    Returns True if the message shares enough vocabulary with the skill.
    """
    text_lower = text.lower()
    skill_lower = skill_name.lower().replace("-", " ").replace("_", " ")

    if skill_lower in text_lower:
        return True

    for word in skill_lower.split():
        if len(word) > 3 and word in text_lower:
            return True

    skill_keywords = set()
    for word in skill_text[:500].lower().split():
        word = re.sub(r'[^a-z]', '', word)
        if len(word) > 4:
            skill_keywords.add(word)

    message_words = set(re.sub(r'[^a-z\s]', '', text_lower).split())
    overlap = message_words & skill_keywords
    return len(overlap) >= 2


def _parse_scoring_json(text: str) -> Optional[dict]:
    """Extract a JSON object from LLM scoring output.

    Strategy:
      1. Try direct json.loads (clean output)
      2. Fall back to brace-counting extraction (text-wrapped or fenced JSON)
    """
    if not text:
        return None

    try:
        result = json.loads(text)
        if isinstance(result, dict):
            return result
    except json.JSONDecodeError:
        pass

    start = text.find('{')
    if start == -1:
        return None

    depth = 0
    in_string = False
    escape_next = False
    for i in range(start, len(text)):
        ch = text[i]
        if escape_next:
            escape_next = False
            continue
        if ch == '\\' and in_string:
            escape_next = True
            continue
        if ch == '"':
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == '{':
            depth += 1
        elif ch == '}':
            depth -= 1
            if depth == 0:
                try:
                    return json.loads(text[start:i + 1])
                except json.JSONDecodeError:
                    return None
    return None


# ── LENS Session Importer ─────────────────────────────────────────────────────


class LensSessionImporter:
    """Import completed AgentSession + AgentTurn pairs from LENS PostgreSQL.

    Equivalent to hermes's HermesSessionImporter but reads from PostgreSQL
    instead of ~/.hermes/sessions/*.json flat files.
    """

    def __init__(self, database_url: str):
        self._db_url = database_url

    def extract_messages(
        self,
        skill_name: str,
        limit: int = 500,
    ) -> list[dict]:
        """Read task+assistant turn pairs from completed LENS agent sessions.

        Returns:
            List of dicts with keys: source, task_input, assistant_response,
            session_key, agent_role.
        """
        import psycopg2
        import psycopg2.extras

        from evolution.db.session_miner import _role_from_skill_name
        role = _role_from_skill_name(skill_name)

        conn = psycopg2.connect(self._db_url)
        try:
            with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                role_clause = 'AND s."agentRole" = %s' if role else ""
                params: list = ["COMPLETED"]
                if role:
                    params.append(role)
                params.append(limit)

                cur.execute(f"""
                    SELECT
                        s."sessionKey",
                        s."agentRole",
                        t.title        AS task_title,
                        t.description  AS task_description
                    FROM agent_sessions s
                    LEFT JOIN tasks t ON t.id = s."taskId"
                    WHERE s.status = %s
                    {role_clause}
                    ORDER BY s."startedAt" DESC
                    LIMIT %s
                """, params)
                session_rows = cur.fetchall()

                if not session_rows:
                    return []

                session_keys = [r["sessionKey"] for r in session_rows]
                cur.execute("""
                    SELECT "sessionKey", "turnIndex", "assistantText"
                    FROM agent_turns
                    WHERE "sessionKey" = ANY(%s)
                      AND "assistantText" IS NOT NULL
                      AND LENGTH("assistantText") > 50
                    ORDER BY "sessionKey", "turnIndex"
                """, (session_keys,))
                turn_rows = cur.fetchall()
        finally:
            conn.close()

        # Index first assistant turn per session
        first_turn: dict[str, str] = {}
        for t in turn_rows:
            key = t["sessionKey"]
            if key not in first_turn:
                first_turn[key] = t["assistantText"]

        messages = []
        for r in session_rows:
            key = r["sessionKey"]
            task_input = _build_task_input_str(r.get("task_title"), r.get("task_description"))
            assistant_response = first_turn.get(key, "")

            if not task_input or not assistant_response:
                continue
            if _contains_secret(task_input) or _contains_secret(assistant_response):
                continue

            messages.append({
                "source": "lens-session",
                "task_input": task_input,
                "assistant_response": assistant_response,
                "session_key": key,
                "agent_role": r["agentRole"],
            })

        return messages


def _build_task_input_str(title: Optional[str], description: Optional[str]) -> str:
    parts = []
    if title:
        parts.append(f"Task: {title}")
    if description:
        parts.append(f"Description: {description[:300]}")
    return "\n".join(parts)


# ── Relevance Filtering ───────────────────────────────────────────────────────


class RelevanceFilter:
    """Use LLM-as-judge to determine which messages are relevant to a skill.

    Two-stage pipeline:
      1. Cheap heuristic pre-filter (_is_relevant_to_skill)
      2. LLM scoring for final relevance + eval metadata generation
    """

    class ScoreRelevance(dspy.Signature):
        """Score whether a task message is relevant to a specific agent skill.

        Return a JSON object with:
        - relevant: boolean (true if the message relates to what this skill does)
        - expected_behavior: string (if relevant, what should a good response do?)
        - difficulty: string (easy, medium, or hard)
        - category: string (what aspect of the skill this tests)
        """
        skill_name: str = dspy.InputField(desc="Name of the skill")
        skill_description: str = dspy.InputField(desc="First 800 chars of the skill file")
        user_message: str = dspy.InputField(desc="The task message to evaluate")
        assistant_response: str = dspy.InputField(desc="The assistant's actual response (may be empty)")
        scoring: str = dspy.OutputField(
            desc="JSON object with: relevant, expected_behavior, difficulty, category"
        )

    def __init__(self, model: str):
        self.scorer = dspy.ChainOfThought(self.ScoreRelevance)
        self.model = model

    def filter_and_score(
        self,
        messages: list[dict],
        skill_name: str,
        skill_text: str,
        max_examples: int = 50,
    ) -> list[EvalExample]:
        """Filter messages by relevance and generate eval examples."""
        skill_desc = skill_text[:800]

        messages = [m for m in messages if m.get("task_input") and m.get("source")]

        # Stage 1: cheap heuristic pre-filter
        candidates = [
            m for m in messages
            if _is_relevant_to_skill(m["task_input"], skill_name, skill_text)
        ]

        if len(candidates) < max_examples:
            candidate_ids = {id(m) for m in candidates}
            remaining = [m for m in messages if id(m) not in candidate_ids]
            random.shuffle(remaining)
            candidates.extend(remaining[:max_examples * 2])

        candidates = candidates[:max_examples * 3]
        console.print(f"  Pre-filtered to {len(candidates)} candidates (from {len(messages)} total)")

        # Stage 2: LLM relevance scoring
        examples = []
        errors = 0
        lm = dspy.LM(self.model)

        with Progress() as progress:
            task = progress.add_task("Scoring relevance...", total=len(candidates))

            for msg in candidates:
                try:
                    with dspy.context(lm=lm):
                        result = self.scorer(
                            skill_name=skill_name,
                            skill_description=skill_desc,
                            user_message=msg["task_input"][:1000],
                            assistant_response=msg.get("assistant_response", "")[:1000],
                        )

                    scoring = _parse_scoring_json(result.scoring)
                    if scoring is None:
                        errors += 1
                        progress.update(task, advance=1)
                        continue

                    if scoring.get("relevant", False):
                        validated = _validate_eval_example(
                            task_input=msg["task_input"],
                            expected_behavior=scoring.get("expected_behavior", ""),
                            difficulty=scoring.get("difficulty", "medium"),
                            category=scoring.get("category", "general"),
                        )
                        if validated:
                            examples.append(EvalExample(source=msg["source"], **validated))

                except Exception:
                    errors += 1

                progress.update(task, advance=1)

                if len(examples) >= max_examples:
                    break

        if errors > 0:
            console.print(
                f"  [yellow]LLM scoring: {errors}/{len(candidates)} failed "
                f"({errors / max(1, len(candidates)) * 100:.0f}% error rate)[/yellow]"
            )

        return examples


# ── Orchestration ─────────────────────────────────────────────────────────────


def build_dataset_from_external(
    skill_name: str,
    skill_text: str,
    output_path: Path,
    model: str,
    database_url: str,
    max_examples: int = 50,
) -> EvalDataset:
    """Mine LENS PostgreSQL sessions, filter for relevance, save dataset.

    Called by evolve_skill.py when --eval-source sessiondb is used.
    """
    console.print(f"\n[bold]Importing from LENS AgentSession (PostgreSQL)...[/bold]")

    importer = LensSessionImporter(database_url=database_url)
    messages = importer.extract_messages(skill_name=skill_name, limit=500)
    console.print(f"  Found {len(messages)} completed sessions")

    if not messages:
        console.print("[red]No messages found. Is DATABASE_URL set and are there COMPLETED sessions?[/red]")
        return EvalDataset()

    console.print(f"\n[bold]Filtering for relevance to skill: {skill_name}[/bold]")
    relevance_filter = RelevanceFilter(model=model)
    examples = relevance_filter.filter_and_score(
        messages, skill_name, skill_text, max_examples=max_examples,
    )

    console.print(f"\n[bold green]Found {len(examples)} relevant examples[/bold green]")

    if not examples:
        console.print("[yellow]No relevant examples. Try --eval-source synthetic.[/yellow]")
        return EvalDataset()

    if len(examples) < MIN_DATASET_SIZE:
        console.print(
            f"[yellow]⚠ Only {len(examples)} examples found "
            f"(minimum {MIN_DATASET_SIZE} recommended)[/yellow]"
        )

    random.shuffle(examples)
    n = len(examples)
    n_train = max(1, int(n * 0.5))
    n_val = max(1, int(n * 0.25))

    dataset = EvalDataset(
        train=examples[:n_train],
        val=examples[n_train:n_train + n_val],
        holdout=examples[n_train + n_val:],
    )

    dataset.save(output_path)
    console.print(f"\n[bold]Saved to {output_path}/[/bold]")
    console.print(f"  train: {len(dataset.train)}  val: {len(dataset.val)}  holdout: {len(dataset.holdout)}")

    source_counts: dict[str, int] = {}
    for ex in examples:
        source_counts[ex.source] = source_counts.get(ex.source, 0) + 1
    for src, count in sorted(source_counts.items()):
        console.print(f"  {src}: {count}")

    return dataset


# ── CLI ───────────────────────────────────────────────────────────────────────


@click.command()
@click.option("--skill", required=True, help="Skill name to generate eval data for")
@click.option("--output", type=click.Path(), default=None,
              help="Output directory (default: evolution/datasets/skills/<skill>/)")
@click.option("--model", default="anthropic/claude-haiku-4-5-20251001", show_default=True,
              help="LiteLLM model string for relevance scoring")
@click.option("--max-examples", default=50, show_default=True, help="Max eval examples to generate")
@click.option("--dry-run", is_flag=True, help="Show session counts without LLM scoring")
def main(skill, output, model, max_examples, dry_run):
    """Import LENS PostgreSQL session data into golden eval datasets."""
    import os
    database_url = os.getenv("DATABASE_URL")
    if not database_url:
        console.print("[red]DATABASE_URL environment variable is required.[/red]")
        raise SystemExit(1)

    console.print(f"\n[bold cyan]LENS Session Importer[/bold cyan] — skill: [bold]{skill}[/bold]\n")

    if dry_run:
        importer = LensSessionImporter(database_url=database_url)
        msgs = importer.extract_messages(skill_name=skill, limit=500)
        console.print(f"  lens-session: {len(msgs)} messages")
        console.print("\n[bold green]DRY RUN — no LLM calls made.[/bold green]")
        return

    from evolution.core.config import get_lens_skills_path
    from evolution.skills.skill_module import find_skill, load_skill

    skills_path = get_lens_skills_path()
    skill_path = find_skill(skill, skills_path)
    if not skill_path:
        console.print(f"[red]Skill '{skill}' not found in {skills_path}[/red]")
        raise SystemExit(1)

    skill_data = load_skill(skill_path)
    console.print(f"  Loaded skill: {skill_data['name']} ({len(skill_data['raw']):,} chars)")

    out_path = Path(output) if output else Path("evolution/datasets/skills") / skill

    build_dataset_from_external(
        skill_name=skill,
        skill_text=skill_data["raw"],
        output_path=out_path,
        model=model,
        database_url=database_url,
        max_examples=max_examples,
    )


if __name__ == "__main__":
    main()
