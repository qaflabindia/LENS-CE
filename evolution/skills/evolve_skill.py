"""Evolve a LENS SKILL.md using DSPy + GEPA.

Usage:
    # From repo root:
    python -m evolution.skills.evolve_skill --skill doer --iterations 10
    python -m evolution.skills.evolve_skill --skill doer --eval-source sessiondb
    python -m evolution.skills.evolve_skill --skill document-review --eval-source golden \\
        --dataset-path evolution/datasets/skills/document-review/
    python -m evolution.skills.evolve_skill --skill doer --dry-run

Environment variables:
    DATABASE_URL          PostgreSQL DSN (required for --eval-source sessiondb)
    ANTHROPIC_API_KEY     Anthropic API key
    LENS_SKILLS_PATH      Override path to server/src/skills/
"""

import json
import sys
import time
from pathlib import Path
from datetime import datetime
from typing import Optional

import click
import dspy
from rich.console import Console
from rich.panel import Panel
from rich.table import Table

from evolution.core.config import EvolutionConfig
from evolution.core.dataset_builder import SyntheticDatasetBuilder, EvalDataset, GoldenDatasetLoader
from evolution.core.fitness import skill_fitness_metric, LLMJudge
from evolution.core.constraints import ConstraintValidator
from evolution.skills.skill_module import SkillModule, load_skill, find_skill, reassemble_skill

console = Console()


def evolve(
    skill_name: str,
    iterations: int = 10,
    eval_source: str = "synthetic",
    dataset_path: Optional[str] = None,
    optimizer_model: str = "anthropic/claude-sonnet-4-6",
    eval_model: str = "anthropic/claude-haiku-4-5-20251001",
    run_tests: bool = False,
    dry_run: bool = False,
):
    """Main evolution function — orchestrates the full optimization loop."""

    config = EvolutionConfig(
        iterations=iterations,
        optimizer_model=optimizer_model,
        eval_model=eval_model,
        judge_model=eval_model,
        run_pytest=run_tests,
    )

    # ── 1. Find and load the skill ─────────────────────────────────────────
    console.print(f"\n[bold cyan]🧬 LENS Agent Self-Evolution[/bold cyan] — Evolving skill: [bold]{skill_name}[/bold]\n")

    skill_path = find_skill(skill_name, config.lens_skills_path)
    if not skill_path:
        console.print(f"[red]✗ Skill '{skill_name}' not found in {config.lens_skills_path}[/red]")
        console.print("  Available skills:")
        for p in sorted(config.lens_skills_path.rglob("SKILL.md")):
            if ".archive" not in str(p):
                console.print(f"    • {p.parent.name}")
        sys.exit(1)

    skill = load_skill(skill_path)
    console.print(f"  Loaded: {skill_path}")
    console.print(f"  Name: {skill['name']}")
    console.print(f"  Size: {len(skill['raw']):,} chars")
    console.print(f"  Description: {skill['description'][:80]}...")

    if dry_run:
        console.print(f"\n[bold green]DRY RUN — setup validated successfully.[/bold green]")
        console.print(f"  Would generate eval dataset (source: {eval_source})")
        console.print(f"  Would run GEPA optimization ({iterations} iterations)")
        console.print(f"  Would validate constraints and write output for PR review")
        return

    # ── 2. Build or load evaluation dataset ───────────────────────────────
    console.print(f"\n[bold]Building evaluation dataset[/bold] (source: {eval_source})")

    if eval_source == "golden" and dataset_path:
        dataset = GoldenDatasetLoader.load(Path(dataset_path))
        console.print(f"  Loaded golden dataset: {len(dataset.all_examples)} examples")

    elif eval_source == "sessiondb":
        from evolution.db.session_miner import SessionMiner
        miner = SessionMiner(config)

        console.print(f"  Mining AgentSession + AgentTurn from PostgreSQL…")
        sessions = miner.mine(skill_name=skill_name, limit=200)

        if not sessions:
            console.print("[red]✗ No COMPLETED sessions found for this skill/role[/red]")
            console.print("  Try --eval-source synthetic to generate test cases instead.")
            sys.exit(1)

        console.print(f"  Found {len(sessions)} sessions — deriving rubrics…")
        dataset = miner.build_dataset(sessions, skill_text=skill["raw"])

        if not dataset.all_examples:
            console.print("[red]✗ No usable examples after rubric derivation[/red]")
            sys.exit(1)

        save_path = Path(dataset_path) if dataset_path else Path("evolution/datasets/skills") / skill_name
        dataset.save(save_path)
        console.print(f"  Mined {len(dataset.all_examples)} examples → saved to {save_path}/")

    elif eval_source == "synthetic":
        builder = SyntheticDatasetBuilder(config)
        dataset = builder.generate(artifact_text=skill["raw"], artifact_type="skill")
        save_path = Path("evolution/datasets/skills") / skill_name
        dataset.save(save_path)
        console.print(f"  Generated {len(dataset.all_examples)} synthetic examples → {save_path}/")

    elif dataset_path:
        dataset = EvalDataset.load(Path(dataset_path))
        console.print(f"  Loaded dataset: {len(dataset.all_examples)} examples")

    else:
        console.print("[red]✗ Specify --dataset-path or use --eval-source synthetic[/red]")
        sys.exit(1)

    console.print(f"  Split: {len(dataset.train)} train / {len(dataset.val)} val / {len(dataset.holdout)} holdout")

    # ── 3. Validate baseline constraints ──────────────────────────────────
    console.print(f"\n[bold]Validating baseline constraints[/bold]")
    validator = ConstraintValidator(config)
    baseline_constraints = validator.validate_all(skill["body"], "skill")
    for c in baseline_constraints:
        icon, color = ("✓", "green") if c.passed else ("✗", "red")
        console.print(f"  [{color}]{icon} {c.constraint_name}[/{color}]: {c.message}")

    if config.run_pytest:
        console.print("  Running LENS test suite…")
        test_result = validator.run_test_suite()
        icon, color = ("✓", "green") if test_result.passed else ("✗", "red")
        console.print(f"  [{color}]{icon} {test_result.constraint_name}[/{color}]: {test_result.message}")
        if not test_result.passed:
            console.print("[yellow]⚠ Test suite failed on baseline — fix tests before evolving[/yellow]")
            sys.exit(1)

    # ── 4. Configure DSPy ─────────────────────────────────────────────────
    console.print(f"\n[bold]Configuring optimizer[/bold]")
    console.print(f"  Optimizer: GEPA ({iterations} iterations)")
    console.print(f"  Optimizer model: {optimizer_model}")
    console.print(f"  Eval model: {eval_model}")

    lm = dspy.LM(eval_model)
    dspy.configure(lm=lm)

    baseline_module = SkillModule(skill["body"])
    trainset = dataset.to_dspy_examples("train")
    valset = dataset.to_dspy_examples("val")

    # ── 5. Run GEPA ───────────────────────────────────────────────────────
    console.print(f"\n[bold cyan]Running GEPA optimization ({iterations} iterations)…[/bold cyan]\n")
    start_time = time.time()

    try:
        optimizer = dspy.GEPA(
            metric=skill_fitness_metric,
            max_steps=iterations,
        )
        optimized_module = optimizer.compile(baseline_module, trainset=trainset, valset=valset)
    except Exception as e:
        console.print(f"[yellow]GEPA not available ({e}), falling back to MIPROv2[/yellow]")
        optimizer = dspy.MIPROv2(
            metric=skill_fitness_metric,
            auto="light",
        )
        optimized_module = optimizer.compile(baseline_module, trainset=trainset)

    elapsed = time.time() - start_time
    console.print(f"\n  Optimization completed in {elapsed:.1f}s")

    # ── 6. Extract and reassemble evolved skill ────────────────────────────
    evolved_body = optimized_module.skill_text
    evolved_full = reassemble_skill(skill["frontmatter"], evolved_body)

    # ── 7. Validate evolved skill ──────────────────────────────────────────
    console.print(f"\n[bold]Validating evolved skill[/bold]")
    evolved_constraints = validator.validate_all(evolved_body, "skill", baseline_text=skill["body"])
    all_pass = True
    for c in evolved_constraints:
        icon, color = ("✓", "green") if c.passed else ("✗", "red")
        console.print(f"  [{color}]{icon} {c.constraint_name}[/{color}]: {c.message}")
        if not c.passed:
            all_pass = False

    if not all_pass:
        console.print("[red]✗ Evolved skill FAILED constraints — not deploying[/red]")
        output_path = Path("evolution/output") / skill_name / "evolved_FAILED.md"
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(evolved_full)
        console.print(f"  Saved failed variant to {output_path}")
        return

    # ── 8. Holdout evaluation ──────────────────────────────────────────────
    console.print(f"\n[bold]Evaluating on holdout set ({len(dataset.holdout)} examples)[/bold]")
    holdout_examples = dataset.to_dspy_examples("holdout")

    baseline_scores, evolved_scores = [], []
    for ex in holdout_examples:
        with dspy.context(lm=lm):
            bp = baseline_module(task_input=ex.task_input)
            baseline_scores.append(skill_fitness_metric(ex, bp))
            ep = optimized_module(task_input=ex.task_input)
            evolved_scores.append(skill_fitness_metric(ex, ep))

    avg_baseline = sum(baseline_scores) / max(1, len(baseline_scores))
    avg_evolved = sum(evolved_scores) / max(1, len(evolved_scores))
    improvement = avg_evolved - avg_baseline

    # ── 9. Results table ──────────────────────────────────────────────────
    table = Table(title="Evolution Results")
    table.add_column("Metric", style="bold")
    table.add_column("Baseline", justify="right")
    table.add_column("Evolved", justify="right")
    table.add_column("Δ", justify="right")

    change_color = "green" if improvement > 0 else "red"
    table.add_row("Holdout Score", f"{avg_baseline:.3f}", f"{avg_evolved:.3f}",
                  f"[{change_color}]{improvement:+.3f}[/{change_color}]")
    table.add_row("Skill Size",
                  f"{len(skill['body']):,} chars",
                  f"{len(evolved_body):,} chars",
                  f"{len(evolved_body) - len(skill['body']):+,} chars")
    table.add_row("Time", "", f"{elapsed:.1f}s", "")
    table.add_row("Iterations", "", str(iterations), "")
    console.print()
    console.print(table)

    # ── 10. Save output ────────────────────────────────────────────────────
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    output_dir = Path("evolution/output") / skill_name / timestamp
    output_dir.mkdir(parents=True, exist_ok=True)

    (output_dir / "evolved_skill.md").write_text(evolved_full)
    (output_dir / "baseline_skill.md").write_text(skill["raw"])
    (output_dir / "metrics.json").write_text(json.dumps({
        "skill_name": skill_name,
        "timestamp": timestamp,
        "iterations": iterations,
        "optimizer_model": optimizer_model,
        "eval_model": eval_model,
        "baseline_score": avg_baseline,
        "evolved_score": avg_evolved,
        "improvement": improvement,
        "baseline_size": len(skill["body"]),
        "evolved_size": len(evolved_body),
        "train_examples": len(dataset.train),
        "val_examples": len(dataset.val),
        "holdout_examples": len(dataset.holdout),
        "elapsed_seconds": elapsed,
        "constraints_passed": all_pass,
    }, indent=2))

    console.print(f"\n  Output saved to {output_dir}/")

    if improvement > 0:
        pct = improvement / max(0.001, avg_baseline) * 100
        console.print(f"\n[bold green]✓ Evolution improved skill by {improvement:+.3f} ({pct:+.1f}%)[/bold green]")
        console.print(f"  Review diff: diff {output_dir}/baseline_skill.md {output_dir}/evolved_skill.md")
        console.print(f"  To deploy: copy {output_dir}/evolved_skill.md → {skill_path}")
        console.print("  Then open a PR — never deploy without review.")
    else:
        console.print(f"\n[yellow]⚠ Evolution did not improve skill (Δ = {improvement:+.3f})[/yellow]")
        console.print("  Try: more iterations, sessiondb eval source, or different optimizer model.")


@click.command()
@click.option("--skill", required=True, help="Skill name to evolve (e.g. doer, document-review)")
@click.option("--iterations", default=10, show_default=True, help="Number of GEPA iterations")
@click.option(
    "--eval-source", default="synthetic", show_default=True,
    type=click.Choice(["synthetic", "golden", "sessiondb"]),
    help="Source for evaluation dataset",
)
@click.option("--dataset-path", default=None, help="Path to existing eval dataset dir or JSONL file")
@click.option("--optimizer-model", default="anthropic/claude-sonnet-4-6", show_default=True,
              help="DSPy model for GEPA reflections")
@click.option("--eval-model", default="anthropic/claude-haiku-4-5-20251001", show_default=True,
              help="DSPy model for evaluations")
@click.option("--run-tests", is_flag=True, help="Gate on LENS server test suite before and after")
@click.option("--dry-run", is_flag=True, help="Validate setup without running optimization")
def main(skill, iterations, eval_source, dataset_path, optimizer_model, eval_model, run_tests, dry_run):
    """Evolve a LENS SKILL.md using DSPy + GEPA optimization."""
    evolve(
        skill_name=skill,
        iterations=iterations,
        eval_source=eval_source,
        dataset_path=dataset_path,
        optimizer_model=optimizer_model,
        eval_model=eval_model,
        run_tests=run_tests,
        dry_run=dry_run,
    )


if __name__ == "__main__":
    main()
