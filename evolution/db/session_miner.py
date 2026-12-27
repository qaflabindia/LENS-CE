"""Mine real usage patterns from LENS PostgreSQL AgentSession + AgentTurn tables.

Replaces the SQLite SessionDB importer used by hermes-agent-self-evolution.
Produces EvalExample objects for dataset_builder.EvalDataset.
"""

import json
from dataclasses import dataclass
from typing import Optional

import dspy

from evolution.core.config import EvolutionConfig
from evolution.core.dataset_builder import EvalDataset, EvalExample
from evolution.core.external_importers import _contains_secret


@dataclass
class MinedSession:
    """A single agent session extracted from the database."""
    session_key: str
    agent_role: str           # RECEIVER | DOER | REVIEWER
    task_id: str
    task_title: Optional[str]
    task_description: Optional[str]
    status: str               # COMPLETED | FAILED | etc.
    turns: list[dict]         # raw AgentTurn rows (assistantText, toolCalls, toolResults)
    summary: Optional[dict]   # AgentSession.summary JSON blob


class SessionMiner:
    """Mines AgentSession + AgentTurn rows from PostgreSQL for a target skill/role."""

    def __init__(self, config: EvolutionConfig):
        self.config = config
        if not config.database_url:
            raise ValueError(
                "DATABASE_URL is not set. Provide it via env var or EvolutionConfig.database_url."
            )
        self._db_url = config.database_url

    def mine(
        self,
        skill_name: str,
        agent_role: Optional[str] = None,
        limit: int = 200,
        status_filter: str = "COMPLETED",
    ) -> list[MinedSession]:
        """Fetch completed sessions for a given role/skill from PostgreSQL.

        Args:
            skill_name:   Skill name as defined in SKILL.md frontmatter (e.g. "doer").
                          Used to filter by agentRole when the skill is an identity skill.
            agent_role:   Explicit role filter (RECEIVER/DOER/REVIEWER). Inferred from
                          skill_name for identity skills when not provided.
            limit:        Max sessions to return (most recent first).
            status_filter: Session status to filter on. Default "COMPLETED".
        """
        import psycopg2
        import psycopg2.extras

        role = agent_role or _role_from_skill_name(skill_name)

        conn = psycopg2.connect(self._db_url)
        try:
            with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
                # Fetch sessions
                role_clause = "AND s.\"agentRole\" = %s" if role else ""
                params: list = [status_filter]
                if role:
                    params.append(role)
                params.append(limit)

                cur.execute(f"""
                    SELECT
                        s."sessionKey",
                        s."agentRole",
                        s."taskId",
                        s.status,
                        s.summary,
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

                # Fetch turns for each session in one query
                session_keys = [r["sessionKey"] for r in session_rows]
                cur.execute("""
                    SELECT
                        "sessionKey",
                        "turnIndex",
                        "assistantText",
                        "toolCalls",
                        "toolResults"
                    FROM agent_turns
                    WHERE "sessionKey" = ANY(%s)
                    ORDER BY "sessionKey", "turnIndex"
                """, (session_keys,))
                turn_rows = cur.fetchall()

        finally:
            conn.close()

        # Group turns by session key
        turns_by_key: dict[str, list[dict]] = {}
        for t in turn_rows:
            key = t["sessionKey"]
            turns_by_key.setdefault(key, []).append(dict(t))

        return [
            MinedSession(
                session_key=r["sessionKey"],
                agent_role=r["agentRole"],
                task_id=r["taskId"],
                task_title=r.get("task_title"),
                task_description=r.get("task_description"),
                status=r["status"],
                turns=turns_by_key.get(r["sessionKey"], []),
                summary=r.get("summary"),
            )
            for r in session_rows
        ]

    def build_dataset(
        self,
        sessions: list[MinedSession],
        skill_text: str,
        eval_model: Optional[str] = None,
    ) -> EvalDataset:
        """Convert mined sessions into an EvalDataset.

        For each session that has meaningful turns, use an LLM judge to
        derive an expected_behavior rubric based on what the agent actually did.
        """
        model = eval_model or self.config.eval_model

        class DeriveRubric(dspy.Signature):
            """Derive an expected_behavior rubric from an actual agent session.

            Given a task, the skill instructions the agent was following, and
            the agent's actual response turns, write a concise rubric (3-5 bullet
            points) describing what a GOOD execution of this task should look like.
            Focus on observable outcomes and correct procedure, not exact wording.
            """
            task_title: str = dspy.InputField(desc="Title of the task")
            task_description: str = dspy.InputField(desc="Description of the task")
            skill_text: str = dspy.InputField(desc="The SKILL.md instructions the agent follows")
            session_turns: str = dspy.InputField(desc="JSON-encoded assistant turns from the session")
            expected_behavior: str = dspy.OutputField(
                desc="Concise rubric (3-5 bullets) describing what a good response looks like"
            )

        lm = dspy.LM(model)
        deriver = dspy.ChainOfThought(DeriveRubric)

        examples: list[EvalExample] = []

        for session in sessions:
            if not session.turns:
                continue

            task_input = _build_task_input(session)
            if not task_input:
                continue

            # Serialize representative turns (first 3 assistant turns)
            assistant_turns = [
                {"turn": t["turnIndex"], "text": (t.get("assistantText") or "")[:400]}
                for t in session.turns
                if t.get("assistantText")
            ][:3]

            if not assistant_turns:
                continue

            try:
                with dspy.context(lm=lm):
                    result = deriver(
                        task_title=session.task_title or session.task_id,
                        task_description=session.task_description or "",
                        skill_text=skill_text[:3000],  # trim to avoid token overflow
                        session_turns=json.dumps(assistant_turns),
                    )
                expected_behavior = str(result.expected_behavior)
            except Exception:
                # Fall back to a generic rubric from the summary if available
                summary_text = _extract_summary_text(session.summary)
                if summary_text:
                    expected_behavior = f"Agent should complete the task successfully. Reference outcome: {summary_text[:300]}"
                else:
                    continue

            examples.append(EvalExample(
                task_input=task_input,
                expected_behavior=expected_behavior,
                difficulty=_estimate_difficulty(session),
                category=session.agent_role.lower(),
                source="sessiondb",
            ))

        import random
        random.shuffle(examples)
        n = len(examples)
        n_train = max(1, int(n * self.config.train_ratio))
        n_val = max(1, int(n * self.config.val_ratio))

        return EvalDataset(
            train=examples[:n_train],
            val=examples[n_train:n_train + n_val],
            holdout=examples[n_train + n_val:],
        )


# ── Helpers ───────────────────────────────────────────────────────────────────

_IDENTITY_SKILL_ROLES = {
    "doer": "DOER",
    "receiver": "RECEIVER",
    "reviewer": "REVIEWER",
}


def _role_from_skill_name(skill_name: str) -> Optional[str]:
    return _IDENTITY_SKILL_ROLES.get(skill_name.lower())


def _build_task_input(session: MinedSession) -> str:
    parts = []
    if session.task_title:
        parts.append(f"Task: {session.task_title}")
    if session.task_description:
        parts.append(f"Description: {session.task_description[:300]}")
    return "\n".join(parts)


def _extract_summary_text(summary: Optional[dict]) -> str:
    if not summary:
        return ""
    if isinstance(summary, dict):
        return summary.get("text", "") or summary.get("summary", "") or str(summary)[:200]
    return str(summary)[:200]


def _estimate_difficulty(session: MinedSession) -> str:
    """Estimate difficulty from turn count — more turns → harder task."""
    n_turns = len(session.turns)
    if n_turns <= 2:
        return "easy"
    if n_turns <= 6:
        return "medium"
    return "hard"
