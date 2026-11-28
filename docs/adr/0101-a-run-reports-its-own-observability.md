# 0101: A run reports its own observability, through the surface that already carries sandbox events

Date: 2026-11-28

Status: Accepted

## Context

R1 (#791) gave an operator a read-only window into a running local sandbox. Nothing recorded that it
happened: a run could not say afterwards whether its sandbox was ever observable, when the view was released,
or why it ended.

That gap is not cosmetic, because **silence is what R1 leaves behind**. A run with no sandbox and a run whose
observability was simply never recorded produce the same report - nothing - so an operator reviewing a run
cannot tell *"nobody could look"* from *"nothing was written down"*. It is the same shape this factory keeps
finding elsewhere: an absent field reading as a clean result.

The epic constrained the answer: visibility reports through `sandbox-events.ts`, the surface that already
carries sandbox lifecycle events, rather than inventing a second one.

## Decision

**Report the facts on the run's own record, using the vocabulary that already exists.**

- The vocabulary lives in `sandbox-events.ts`. `ProvisionStep` gains `observe`; `ProvisionEvent` gains
  `reason`; `visibilityEvent` is its single definition, so a call site cannot invent a step or a reason.
- The run report is the **persisted `RunSummary`**: an optional `visibility` block, derived by
  `runVisibilityFor` from the run's own facts and rendered by `renderVisibilityLine`.
- **`observed: false` is a measurement, not an absence.** `RunSummary.latencyMs` already documents the
  convention - *"Absent unless actually measured; explicit zero remains a measurement"* - and a run that had
  nothing to observe is exactly a measurement worth keeping.
- **The reason is derived from the timestamps**, not passed in, so "released" without a release time is
  unrepresentable rather than merely discouraged.
- **The events name WHAT happened, never how to reach it.** The observation address belongs to the provider
  seam (#793); naming a vendor's address here would bake it into a contract the next provider has to live
  with.
- The release is reported from `runCodingPhase`'s `finally`, **after** the dispose, so a report cannot claim
  the view ended while it was still live.

## Consequences

- A run whose sandbox was never observable now **says so** - in the ticket comment and in the record - instead
  of leaving the field out.
- The ticket comment and the persisted summary share one renderer and one derivation, so they cannot report
  different observability for the same run.
- A consumer that already renders the sandbox lifecycle events renders this without a new contract, which was
  the epic's constraint.
- **The run's observability is the CODING phase's sandbox.** The fix pass opens its own (#718, ADR 0093), and
  that one is not what the view reads.
- The reason set is closed. A new way for a view to end is a deliberate change to it, not a new string at a
  call site.
- A run that never measured observability still carries no block: absence remains the honest signal for
  "not asked", and only an explicit `false` claims the run looked and found nothing.
