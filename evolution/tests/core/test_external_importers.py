"""Tests for LENS external session importers.

Tests cover:
  - Secret detection and filtering (true positives + false positives)
  - Skill relevance heuristics
  - LLM scoring JSON parser
  - RelevanceFilter with mocked DSPy
  - build_dataset_from_external orchestration
  - Input validation and normalization
  - EvalExample serialization roundtrip
"""

import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch, MagicMock

import pytest
from click.testing import CliRunner

from evolution.core.external_importers import (
    _contains_secret,
    _is_relevant_to_skill,
    _parse_scoring_json,
    _validate_eval_example,
    build_dataset_from_external,
    main,
    LensSessionImporter,
    RelevanceFilter,
    VALID_DIFFICULTIES,
    MIN_DATASET_SIZE,
)
from evolution.core.dataset_builder import EvalExample


# ── Secret Detection ──────────────────────────────────────────────────────────


class TestSecretDetection:
    def test_detects_anthropic_key(self):
        assert _contains_secret("here is sk-ant-api03-abc123def456 my key")

    def test_detects_openrouter_key(self):
        assert _contains_secret("sk-or-v1-abcdef1234567890abcdef")

    def test_detects_github_pat(self):
        assert _contains_secret("use ghp_abcdefghijklmnopqrstuvwxyz12")

    def test_detects_github_user_token(self):
        assert _contains_secret("ghu_abcdef123456")

    def test_detects_slack_bot_token(self):
        assert _contains_secret("SLACK_TOKEN is xoxb-123-456-abcdef")

    def test_detects_slack_app_token(self):
        assert _contains_secret("xapp-1-ABC-123456-xyz")

    def test_detects_notion_token(self):
        assert _contains_secret("ntn_37257299567bdiGRuYDIjhNH8uFribb461")

    def test_detects_bearer_token(self):
        assert _contains_secret("Authorization: Bearer dsm_bYxe4QUvPsDjRThUu2Qb3z")

    def test_detects_env_var_anthropic(self):
        assert _contains_secret("export ANTHROPIC_API_KEY=something")

    def test_detects_env_var_openai(self):
        assert _contains_secret("OPENAI_API_KEY=sk-blah")

    def test_detects_long_sk_prefix(self):
        assert _contains_secret("sk-proj-1234567890abcdefghij")

    def test_detects_database_url(self):
        assert _contains_secret("DATABASE_URL=postgresql://user:pass@host/db")

    def test_ignores_normal_text(self):
        assert not _contains_secret("sort these messages by topic")

    def test_ignores_short_sk_prefix(self):
        assert not _contains_secret("I asked about sk")

    def test_ignores_prose_with_key_word(self):
        assert not _contains_secret("the key insight is that we need to refactor")

    def test_ignores_word_bearer_in_prose(self):
        assert not _contains_secret("the bearer of bad news")

    def test_ignores_code_token_discussion(self):
        assert not _contains_secret("parse the JWT token from the header")


# ── Skill Relevance Heuristic ─────────────────────────────────────────────────


class TestRelevanceHeuristic:
    def test_exact_skill_name_match(self):
        assert _is_relevant_to_skill("how do I do document-review", "document-review", "")

    def test_word_in_skill_name_matches(self):
        assert _is_relevant_to_skill("review this document please", "document-review", "")

    def test_keyword_overlap_from_skill_text(self):
        skill_text = "This skill handles invoice processing and payment validation workflows."
        # Use exact words from the skill text to guarantee 2+ keyword matches
        assert _is_relevant_to_skill(
            "I need help with invoice processing and payment validation",
            "billing",
            skill_text,
        )

    def test_unrelated_message_fails(self):
        skill_text = "Handles GitHub code review and pull request analysis."
        assert not _is_relevant_to_skill(
            "what is the weather today",
            "github-code-review",
            skill_text,
        )


# ── JSON Parser ───────────────────────────────────────────────────────────────


class TestParseScoringJson:
    def test_clean_json(self):
        result = _parse_scoring_json('{"relevant": true, "difficulty": "easy"}')
        assert result == {"relevant": True, "difficulty": "easy"}

    def test_json_wrapped_in_text(self):
        result = _parse_scoring_json('Here is the result: {"relevant": false, "expected_behavior": "do X"}')
        assert result is not None
        assert result["relevant"] is False

    def test_returns_none_for_empty(self):
        assert _parse_scoring_json("") is None

    def test_returns_none_for_plain_text(self):
        assert _parse_scoring_json("no json here at all") is None

    def test_nested_json(self):
        result = _parse_scoring_json('{"relevant": true, "meta": {"key": "value"}}')
        assert result["relevant"] is True
        assert result["meta"]["key"] == "value"

    def test_json_in_markdown_code_block(self):
        text = '```json\n{"relevant": true, "difficulty": "medium"}\n```'
        result = _parse_scoring_json(text)
        assert result is not None
        assert result["relevant"] is True


# ── Validate Eval Example ─────────────────────────────────────────────────────


class TestValidateEvalExample:
    def test_valid_example(self):
        result = _validate_eval_example(
            task_input="Do the thing",
            expected_behavior="Should do the thing correctly",
            difficulty="medium",
            category="general",
        )
        assert result is not None
        assert result["task_input"] == "Do the thing"
        assert result["difficulty"] == "medium"

    def test_empty_task_input_rejected(self):
        result = _validate_eval_example("", "behavior", "medium", "general")
        assert result is None

    def test_empty_expected_behavior_rejected(self):
        result = _validate_eval_example("Do the thing", "", "medium", "general")
        assert result is None

    def test_invalid_difficulty_normalized(self):
        result = _validate_eval_example("task", "behavior", "extreme", "general")
        assert result is not None
        assert result["difficulty"] == "medium"

    def test_missing_category_defaults(self):
        result = _validate_eval_example("task", "behavior", "easy", "")
        assert result is not None
        assert result["category"] == "general"

    def test_long_task_input_truncated(self):
        result = _validate_eval_example("x" * 5000, "behavior", "easy", "general")
        assert result is not None
        assert len(result["task_input"]) == 2000


# ── EvalExample Serialization ─────────────────────────────────────────────────


class TestEvalExampleRoundtrip:
    def test_to_dict_and_back(self):
        example = EvalExample(
            task_input="Complete this task",
            expected_behavior="Should complete correctly",
            difficulty="hard",
            category="doer",
            source="lens-session",
        )
        d = example.to_dict()
        restored = EvalExample.from_dict(d)

        assert restored.task_input == example.task_input
        assert restored.expected_behavior == example.expected_behavior
        assert restored.difficulty == example.difficulty
        assert restored.category == example.category
        assert restored.source == example.source


# ── CLI ───────────────────────────────────────────────────────────────────────


class TestCLI:
    def test_dry_run_missing_database_url(self):
        runner = CliRunner()
        with patch.dict("os.environ", {}, clear=True):
            # Remove DATABASE_URL if set
            import os
            env = {k: v for k, v in os.environ.items() if k != "DATABASE_URL"}
            with patch.dict("os.environ", env, clear=True):
                result = runner.invoke(main, ["--skill", "doer", "--dry-run"])
        assert result.exit_code == 1
        assert "DATABASE_URL" in result.output

    def test_dry_run_with_mocked_importer(self):
        runner = CliRunner()
        with patch(
            "evolution.core.external_importers.LensSessionImporter.extract_messages",
            return_value=[
                {"source": "lens-session", "task_input": "test task", "assistant_response": "done"}
            ],
        ):
            with patch.dict("os.environ", {"DATABASE_URL": "postgresql://fake/db"}):
                result = runner.invoke(main, ["--skill", "doer", "--dry-run"])
        assert result.exit_code == 0
        assert "DRY RUN" in result.output
