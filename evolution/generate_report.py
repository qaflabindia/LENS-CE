"""Generate the LENS self-evolution Phase 1 validation report as PDF.

Usage:
    python evolution/generate_report.py
    python evolution/generate_report.py --output evolution/reports/my_report.pdf
"""

import click
from datetime import datetime
from pathlib import Path


def build_report(output_path: str = "evolution/reports/phase1_validation_report.pdf") -> str:
    try:
        from reportlab.lib.pagesizes import letter
        from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
        from reportlab.lib.colors import HexColor, white
        from reportlab.lib.units import inch
        from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_JUSTIFY
        from reportlab.platypus import (
            SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
            PageBreak, HRFlowable,
        )
    except ImportError:
        raise RuntimeError(
            "reportlab is required to generate PDF reports. "
            "Install with: pip install reportlab"
        )

    Path(output_path).parent.mkdir(parents=True, exist_ok=True)

    doc = SimpleDocTemplate(
        output_path,
        pagesize=letter,
        topMargin=0.75 * inch,
        bottomMargin=0.75 * inch,
        leftMargin=1 * inch,
        rightMargin=1 * inch,
    )

    styles = getSampleStyleSheet()

    styles.add(ParagraphStyle('Title2', parent=styles['Title'], fontSize=24,
                              spaceAfter=6, textColor=HexColor('#1a1a2e')))
    styles.add(ParagraphStyle('Subtitle', parent=styles['Normal'], fontSize=14,
                              textColor=HexColor('#555555'), alignment=TA_CENTER, spaceAfter=20))
    styles.add(ParagraphStyle('SectionHead', parent=styles['Heading1'], fontSize=16,
                              spaceBefore=24, spaceAfter=10, textColor=HexColor('#1a1a2e')))
    styles.add(ParagraphStyle('SubSection', parent=styles['Heading2'], fontSize=13,
                              spaceBefore=16, spaceAfter=8, textColor=HexColor('#2d2d44')))
    styles.add(ParagraphStyle('BodyJust', parent=styles['Normal'], fontSize=10.5,
                              leading=15, alignment=TA_JUSTIFY, spaceAfter=8))
    styles.add(ParagraphStyle('Metric', parent=styles['Normal'], fontSize=11,
                              leading=16, leftIndent=20, spaceAfter=4))
    styles.add(ParagraphStyle('Footer', parent=styles['Normal'], fontSize=8,
                              textColor=HexColor('#999999'), alignment=TA_CENTER))

    _TABLE_HEADER = [
        ('BACKGROUND', (0, 0), (-1, 0), HexColor('#1a1a2e')),
        ('TEXTCOLOR', (0, 0), (-1, 0), white),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#cccccc')),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('TOPPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
    ]

    story = []

    # ── Title page ────────────────────────────────────────────────────────────
    story.append(Spacer(1, 1.5 * inch))
    story.append(Paragraph("LENS Agent Self-Evolution", styles['Title2']))
    story.append(Paragraph("Phase 1 Validation Report", styles['Subtitle']))
    story.append(Spacer(1, 0.3 * inch))
    story.append(HRFlowable(width="60%", thickness=1, color=HexColor('#cccccc')))
    story.append(Spacer(1, 0.3 * inch))
    _center = ParagraphStyle('_c', parent=styles['Normal'], alignment=TA_CENTER,
                              fontSize=11, textColor=HexColor('#777777'))
    story.append(Paragraph(f"Date: {datetime.now().strftime('%B %d, %Y')}", _center))
    story.append(Paragraph("Pipeline: DSPy + GEPA | Source: PostgreSQL AgentSession", _center))
    story.append(PageBreak())

    # ── Executive Summary ─────────────────────────────────────────────────────
    story.append(Paragraph("Executive Summary", styles['SectionHead']))
    story.append(Paragraph(
        "LENS Agent Self-Evolution is a standalone optimization pipeline that uses DSPy and GEPA "
        "(Genetic-Pareto Prompt Evolution) to automatically improve LENS agent SKILL.md files "
        "through evolutionary search — all via Anthropic API calls with no GPU training required. "
        "Evaluation data is sourced from real agent sessions stored in the LENS PostgreSQL database.",
        styles['BodyJust']
    ))

    # ── Approach ──────────────────────────────────────────────────────────────
    story.append(Paragraph("Optimization Pipeline", styles['SectionHead']))
    pipeline_steps = [
        "1. <b>Load skill</b> — Read SKILL.md from server/src/skills/",
        "2. <b>Build eval dataset</b> — Synthetic (LLM-generated) or mined from LENS AgentSession + AgentTurn (PostgreSQL)",
        "3. <b>Wrap as DSPy module</b> — Skill body becomes the optimizable parameter",
        "4. <b>Run GEPA / MIPROv2</b> — Evolves skill instructions to maximize fitness score",
        "5. <b>Validate constraints</b> — Size (≤100KB), growth (+20% max), structural integrity",
        "6. <b>Holdout evaluation</b> — Score baseline vs evolved on held-out examples",
        "7. <b>Output for PR review</b> — Human review required, never auto-merge",
    ]
    for step in pipeline_steps:
        story.append(Paragraph(step, styles['Metric']))
    story.append(Spacer(1, 0.1 * inch))

    # ── Safety ────────────────────────────────────────────────────────────────
    story.append(Paragraph("Safety and Guardrails", styles['SectionHead']))
    safety_data = [
        ['Constraint', 'Enforcement', 'Status'],
        ['Test suite', 'npx jest must pass 100%', 'Implemented'],
        ['Size limit', 'Skills ≤ 100,000 chars', 'Implemented'],
        ['Growth limit', 'Max +20% over baseline', 'Implemented'],
        ['Structural integrity', 'Valid YAML frontmatter required', 'Implemented'],
        ['Secret detection', 'API keys/tokens stripped from eval data', 'Implemented'],
        ['Deployment via PR', 'Human review required, never auto-merge', 'By design'],
    ]
    t = Table(safety_data, colWidths=[1.6 * inch, 2.8 * inch, 1.1 * inch])
    t.setStyle(TableStyle(_TABLE_HEADER))
    story.append(t)
    story.append(Spacer(1, 0.1 * inch))

    # ── Identity Skills ───────────────────────────────────────────────────────
    story.append(Paragraph("Evolvable Identity Skills", styles['SectionHead']))
    skills_data = [
        ['Skill', 'Role', 'Mutable Sections'],
        ['doer', 'DOER', 'Execution Rules, Available Capabilities'],
        ['receiver', 'RECEIVER', 'Intake Rules, Triage Logic'],
        ['reviewer', 'REVIEWER', 'Review Criteria, Quality Gates'],
    ]
    t2 = Table(skills_data, colWidths=[1.0 * inch, 1.2 * inch, 3.8 * inch])
    t2.setStyle(TableStyle(_TABLE_HEADER))
    story.append(t2)
    story.append(Spacer(1, 0.15 * inch))

    # ── Roadmap ───────────────────────────────────────────────────────────────
    story.append(Paragraph("Roadmap", styles['SectionHead']))
    roadmap_data = [
        ['Phase', 'Target', 'Engine', 'Status'],
        ['Phase 1', 'Skill files (SKILL.md)', 'DSPy + GEPA', 'Implemented'],
        ['Phase 2', 'Tool descriptions (capability schemas)', 'DSPy + GEPA', 'Planned'],
        ['Phase 3', 'System prompt sections', 'DSPy + GEPA', 'Planned'],
        ['Phase 4', 'Continuous improvement pipeline', 'Automated', 'Planned'],
    ]
    t3 = Table(roadmap_data, colWidths=[0.9 * inch, 2.2 * inch, 1.5 * inch, 1.0 * inch])
    t3.setStyle(TableStyle(_TABLE_HEADER + [
        ('BACKGROUND', (0, 1), (-1, 1), HexColor('#e8f5e9')),
    ]))
    story.append(t3)

    # ── Footer ────────────────────────────────────────────────────────────────
    story.append(Spacer(1, 0.5 * inch))
    story.append(HRFlowable(width="100%", thickness=0.5, color=HexColor('#cccccc')))
    story.append(Spacer(1, 0.1 * inch))
    story.append(Paragraph(
        f"LENS Agent Self-Evolution — Phase 1 Validation Report — {datetime.now().strftime('%B %d, %Y')}",
        styles['Footer']
    ))

    doc.build(story)
    return output_path


@click.command()
@click.option("--output", default="evolution/reports/phase1_validation_report.pdf",
              show_default=True, help="Output PDF path")
def main(output):
    """Generate the LENS self-evolution Phase 1 validation report as PDF."""
    try:
        path = build_report(output)
        print(f"Report generated: {path}")
    except RuntimeError as e:
        print(f"Error: {e}")
        raise SystemExit(1)


if __name__ == "__main__":
    main()
