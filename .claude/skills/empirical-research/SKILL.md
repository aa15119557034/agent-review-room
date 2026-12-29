---
name: empirical-research
description: 只在两种情况用：花费大或难回头的改动动手前（换引擎、换依赖、改数据库结构、大重构）；或江浩要求先验证一个想法。日常小改动和普通修 bug 不用；符合上面任一情况时照用。
---

## 本仓库补充（和下文冲突时以这里为准）

- **缺文件时到事实为止。** `PRINCIPLES.md` 和 `GOALS.md`（根目录或 `docs/`）缺任何一份：照做事实收集和实验，交出「查到的事实、证据、缺哪份文件」就可以结束。这时**不下** adopt / adapt / reject / ask 结论，不引用 P/G 编号，下文清单和「Required output」里关于结论和编号的要求都不适用。可以顺带提议补文件，模板不算已批准的依据。
- 两份都在时，按下文完整流程走。
- 研究方法本身不给任何权限：线上试验（shadow / canary）等只在本来就授权时做。
- 本仓库的规则优先：冻结的设计要改走 ADR；`CLAUDE.md`、`AGENTS.md`、`docs/分工.md` 里的目录归属、互审和合并门禁照旧。

# Empirical Research

This is the skill that closes the loop. `design-principles` says how we
decide, `project-goals` says what success looks like, and this skill tests
new asks against both — with evidence, not vibes.

The core discipline: **find the cheapest check that could prove the idea
wrong, and run that first.** Not the check most likely to confirm it. Not a
full build. The smallest experiment whose failure would kill or reshape the
idea.

## Inputs

Before researching, load the project's `PRINCIPLES.md` and `GOALS.md`
(see the `design-principles` and `project-goals` skills). If they don't
exist, say so — research without them can still gather facts, but it cannot
produce a verdict, only a summary. Offer to create them first.

## Procedure

### 1. Restate the ask as a falsifiable claim

Turn "we should add X" into "Adding X will improve <goal metric> by <amount>
without breaking <guardrail>, and is consistent with <principles>."

If the proposer cannot say what would change and how we'd know, that is the
first finding. Help them sharpen it before spending anything.

### 2. Check against principles (desk check, minutes)

- Which principles does this ask touch? Does it violate any outright?
- A clear principle violation is a fast **reject** or **adapt** — no
  experiment needed. Record which principle decided it.
- If it exposes a gap or conflict in the principles, note that; it may be
  the principles that need to change, with this as evidence.

### 3. Check against goals (desk check, minutes)

- Which goal metric should move, by how much, measured how?
- What is the current baseline? If unknown, measuring the baseline is step
  one of the experiment.
- Which guardrails are at risk?

### 4. Design the cheapest falsifying check

Pick the lowest rung that can actually discriminate:

1. **Look it up** — docs, prior art, existing data, logs, analytics. Many
   asks die here, cheaply and correctly.
2. **Measure what exists** — run the benchmark/eval/query on the current
   system. Establishes the baseline and often the answer.
3. **Spike / prototype** — throwaway code in a branch or scratch dir that
   tests the riskiest assumption only. Timebox it; write the timebox down.
4. **Offline eval** — run the change against a fixed dataset/eval set and
   compare to baseline, including guardrail metrics.
5. **Shadow / canary** — run it for real on a slice, compare, roll back if
   guardrails move.
6. **Full build** — only after a cheaper rung has failed to kill it.

State in advance: what result would make you adopt, adapt, or reject.
Deciding the threshold after seeing the numbers is how confirmation bias
gets in.

### 5. Run it and record evidence

- Record the method exactly (command, dataset, commit, date) so anyone can
  reproduce the number.
- Report guardrail metrics alongside the target metric, always.
- Separate observation from interpretation: "p95 went 210ms → 160ms on the
  fixture corpus" is observation; "users will feel it's faster" is a claim
  that needs its own check.

### 6. Verdict

End every research pass with exactly one verdict:

- **Adopt** — evidence supports it; state the expected metric movement and
  how it will be verified after shipping.
- **Adapt** — the idea survives in modified form; state the modification and
  what evidence forced it.
- **Reject** — evidence or principles kill it; state the killing fact so the
  idea doesn't return next quarter without new evidence.
- **Ask** — the remaining unknown is a genuine human judgment call (taste,
  strategy, risk appetite), not a fact an agent can measure. Present the
  evidence and the specific question. Never use "ask" to dodge a measurable
  question.

### 7. Write it down

Save a short research note (use `templates/research-note.md`) where the
project keeps them — `docs/research/` by default. Future agents and humans
must be able to find why something was or wasn't built. A verdict that lives
only in chat history will be re-litigated.

If the research shows a principle or goal is wrong, propose the amendment
with the evidence attached. Do not edit those files unilaterally.

## Scaling effort to stakes

- **Reversible and cheap** (copy change, flag-flip, small refactor): rungs
  1–2 and a one-paragraph note. Don't bureaucratize.
- **Expensive or hard to reverse** (schema migration, public API, pricing,
  dependency adoption): full procedure, pre-registered thresholds, guardrails
  measured, note reviewed by a human before building.
- When unsure which bucket: ask what it costs to undo. That number sets the
  research budget.

## Anti-patterns

- **Research as advocacy:** gathering only supporting evidence for a decision
  already made. If the verdict was fixed in advance, skip the theater.
- **Benchmarking the wrong thing:** a beautiful measurement of a metric no
  goal cares about.
- **Prototype that becomes production:** the spike was timeboxed and
  throwaway; if it wins, rebuild it properly under the principles.
- **No baseline, big claims:** "40% faster" than what, measured how?
- **Verdict without a note:** see step 7. Unrecorded research is a rumor.

## Checklist (copy into your task list)

- [ ] Ask restated as a falsifiable claim (metric, amount, guardrail, principles)
- [ ] Principles desk-check done; violations named
- [ ] Goals desk-check done; baseline known or measuring it is step one
- [ ] Cheapest falsifying check chosen; adopt/reject thresholds set in advance
- [ ] Evidence recorded with reproducible method; guardrails reported
- [ ] Exactly one verdict: adopt / adapt / reject / ask
- [ ] Research note written to docs/research/ (or `elemental.py research new`)

## Required output

The verdict comes first, then the evidence: "**Reject.** Principle 2 forbids
server access to contents, and profiling shows thumbnails are only 2.2s of
the 8s problem anyway. Note: docs/research/2026-01-20-....md". A research
summary with no verdict, or a verdict with no recorded evidence, has failed
this skill — go back and finish it.

- **Cite by ID.** Every verdict cites the principle/goal IDs it answers to (P<n>/G<n>) that existed before the task started. `elemental.py check` errors on unknown IDs — naming a principle afterwards is not evidence the reasoning happened.
