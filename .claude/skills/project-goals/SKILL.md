---
name: project-goals
description: 只在两种情况用：要定或改「怎样算做好」的标准；或交付性能、画面这类优化结果前对照标准。日常小改动和普通修 bug 不用；符合上面任一情况时照用。
---

## 本仓库补充（和下文冲突时以这里为准）

- 「可以自行微调子目标」只改本来就归你改的文件，仍走 PR 和互审。
- 本仓库的规则优先：冻结的设计要改走 ADR；`CLAUDE.md`、`AGENTS.md`、`docs/分工.md` 里的目录归属、互审和合并门禁照旧。

# Project Goals

Principles say how to decide. Goals say whether it worked. A goal without a
measurement is a wish; a measurement without a baseline is a number looking
for meaning.

Every goal in this skill has four parts: **metric, baseline, target, and
guardrail**. If any part is missing, the goal is not ready to judge work by.

## Where goals live

One canonical file, mirroring where principles live:

1. `GOALS.md` at the repo root
2. `docs/GOALS.md`

Structure it in two layers:

- **Project goals** — the 3–5 outcomes the whole project exists for.
- **Subsystem goals** — for each major subsystem, the metrics it owns. A
  subsystem goal must trace up to a project goal; if it doesn't, either the
  subsystem is unimportant or the project goals are incomplete.

Use `templates/GOALS.md` as the starting shape.

## Defining goals

1. **Start from the user outcome, not the implementation.** "Restore a photo
   in under 5 seconds" is a goal. "Use Redis" is a decision. Decisions get
   judged by goals, never the reverse.
2. **Make every goal measurable by an agent.** Prefer metrics an agent can
   check itself: test suites, benchmarks, eval sets, logs, analytics queries,
   build times, bundle sizes. A goal only a human can eyeball will not be
   checked at 2 a.m. by an autonomous run.
3. **Record the baseline honestly.** Measure before setting the target. A
   target set against an imagined baseline produces fake progress.
4. **Set targets with a date or a milestone.** "p95 latency < 200ms" is a
   standard; "p95 latency < 200ms by the v1 launch" is a goal. Standards are
   fine too — label them as such.
5. **Pair every target with a guardrail.** The metric that must not get worse
   while chasing this one: accuracy vs. latency, conversion vs. refund rate,
   speed of shipping vs. escaped defects. Unguarded metrics get gamed, by
   humans and agents alike.
6. **Name the measurement method.** Exact command, query, or dashboard. "Check
   performance" is not a method; "`npm run bench` on the fixture corpus" is.

## Using goals to judge work

- Before starting a change, state which goal(s) it serves and how success
  will be measured. If it serves none, say so — it may still be worth doing
  (cleanup, exploration), but label it honestly.
- After the change, report the metric before/after using the named method.
  "Should be faster" is not a result.
- If a change improves its target metric but breaks a guardrail, it is not
  done; it is a tradeoff to escalate, judged against `design-principles`.
- When goals conflict, the ordering in `GOALS.md` is the priority. Flag
  recurring conflicts for revision, same as principles.

## Maintaining goals

- **Review on a cadence** (per release or monthly): baselines move; a target
  met long ago should be raised, retired, or converted to a standard.
- **Retire achieved goals visibly.** Move them to a "met" section with the
  date and final number. Quietly deleting them erases the evidence that the
  system works.
- **New subsystem = new goals section** before or alongside its first code,
  not after it becomes load-bearing.
- **Human approves changes** to project-level goals. Subsystem targets within
  an agreed project goal can be tuned by the agent with the change logged.

## Anti-patterns

- **Vanity metrics:** stars, lines of code, test count without coverage of
  what matters. If the number going up doesn't mean users are better off,
  it is not a goal.
- **Metric without method:** nobody can reproduce the number, so nobody
  trusts it, so it decides nothing.
- **All targets, no guardrails:** the fastest way to optimize a project into
  a wall.
- **Goals as documentation theater:** written once at kickoff, never read
  again. If `empirical-research` verdicts don't cite goals, the goals file
  is dead — fix the loop, not the file.

## Checklist (copy into your task list)

- [ ] Loaded GOALS.md (or confirmed it doesn't exist yet)
- [ ] Stated which goal(s) this work serves, or labeled it honestly as serving none
- [ ] Baseline measured (not imagined) before setting or judging a target
- [ ] Guardrail named alongside every target metric
- [ ] Measurement method is an exact command/query/dashboard
- [ ] Ran `elemental.py check` if available; no missing fields, no stale baselines

## Required output

Report results as before/after numbers from the named method, guardrail
included: "restore p95 8.1s → 3.4s (guardrail: success rate 99.2% → 99.3%)".
"Should be faster" or a target metric with no guardrail reading is not a
result and must not be presented as one.

- **Stable IDs.** Head every project goal `### G<n> — Name`. IDs never change or get reused; research notes cite goals by ID, and `elemental.py check` rejects citations to IDs that don't exist.
