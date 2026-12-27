---
name: math
description: >
  This skill should be used when the user asks to "solve this math problem",
  "optimise this function", "solve this linear programming problem",
  "find the optimal solution", "calculate this", "solve this equation",
  "work through this maths problem", "optimise these parameters",
  "solve this constraint satisfaction problem", "minimise or maximise this",
  "work out the statistics for this data", "solve this algebra problem",
  "produce a step-by-step mathematical solution",
  or "optimise this objective function".
version: 1.0.0
domain: research
policy: RESEARCH_OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - log_event
      - hold_task
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Math Solver and Optimiser Skill

## Purpose

Solves mathematical problems step-by-step from uploaded problem descriptions,
data files, or task descriptions. Covers: algebra, calculus, statistics,
linear programming, combinatorics, and numerical optimisation. Shows full
working so the solution can be verified. Does not execute code — derives
solutions analytically or via structured reasoning.

## Problem Type Reference

| Type | Examples |
|------|---------|
| Algebra / equations | Solve for x; systems of equations; quadratics |
| Calculus | Derivatives; integrals; optimisation of continuous functions |
| Statistics | Mean/variance; hypothesis testing; regression; probability |
| Linear programming | Minimise/maximise objective subject to constraints |
| Combinatorics | Permutations; combinations; counting problems |
| Numerical optimisation | Gradient descent steps; Newton's method; bisection |
| Financial maths | NPV; IRR; compound interest; amortisation |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (problem descriptions, data CSVs, constraint tables).

If the problem is ambiguous or under-specified:
```
hold_task({ reason: "Problem is under-specified. Provide: objective function, variables, constraints, and what to solve for." })
```

Identify:
- Problem type
- Variables and their domains
- Objective (minimise / maximise / solve / find)
- Constraints (if any)

Log:
```
log_event({ eventType: "PROGRESS", message: "Problem assessed",
  payload: { problemType: "[type]", variables: [N], constraints: [N] }})
```

### Step 2 — Solve with Full Working

Produce the solution with complete step-by-step derivation:

```
## Solution — [Problem Title or Type]

### Problem Statement
[Restate the problem in precise mathematical form]

### Given
[Variables, known values, constraints]

### Approach
[Which method is used and why — e.g. "Using Lagrange multipliers because..."]

### Working

**Step 1:** [First step with explanation]
[Mathematical expression]

**Step 2:** [Next step]
[Expression]

...

**Step N:** [Final step]
[Expression = Result]

### Answer
**[Variable] = [value]**
[Plain language interpretation of the result]

### Verification
[Check: substitute answer back; verify constraints are satisfied; sense-check magnitude]

### Sensitivity / Caveats (if applicable)
- [What changes if constraint X is relaxed]
- [Assumptions made]
```

For optimisation problems, also produce:
```
### Optimisation Summary
| Variable | Optimal value | Constraint | Binding? |
|---------|--------------|-----------|---------|
| [var] | [value] | [constraint] | Yes / No |

**Objective value at optimum:** [value]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Solution derived",
  payload: { problemType: "[type]", solutionSteps: [N] }})
```

### Step 3 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of problems solved
- `narration`: problem type, method used, answer summary, caveats
- `output`: complete solution with working as markdown

## Review Procedure (REVIEWER)

Check:
1. Every step of the working is shown
2. Answer verified by back-substitution or sense-check
3. Units stated where applicable
4. Constraints verified as satisfied at the solution
5. No steps skipped without explanation

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Show all working — never state an answer without derivation.
- If a problem has no closed-form solution, provide a numerical approach with stated precision.
- `actualQty` = number of distinct problems solved.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
