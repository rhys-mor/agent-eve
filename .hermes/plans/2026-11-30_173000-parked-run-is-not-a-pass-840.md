# #840 — A parked run must not report as a success

**Issue:** [#840](https://github.com/ricardoblackskye/agent-eve/issues/840) — _The run-failure helper reports a
parked run as a success, weakening the smoke and auth-valid gates._

**Branch:** `fix/840-parked-run-is-not-a-pass` (cut from `origin/main @ 919304a`)

## The defect, and that I introduced it

#839 replaced the bare `t.succeeded()` in `evals/smoke.eval.ts` and `evals/auth-valid.eval.ts` with
`describeRunFailure(t)`, computing `ok` as:

```text
failed = subject.status === "failed" || code !== undefined
```

Eve's subject carries `status: "completed" | "failed" | "waiting"`, and `succeeded()` asserts the run "did not
fail **and did not park** on an unanswered HITL input request". A parked run is `status: "waiting"` with no
`failureCode`, so this predicate returns `ok: true` for it.

The change was meant to make a failure attributable. It also made two gates **more permissive**, which is worse
than the reporting gap it closed: a parked run reported as a success is the exact shape the helper's own doc
says it exists to prevent, and the rule #816's AC states for a review round.

## Why the tests did not catch it

The three tests written with the helper covered a refusal, a completion, and a failure-with-no-reason. None
covered a park, and nothing else calls the helper - it is reachable only from the two evals, which run against a
deployment.

## The fix

`ok` mirrors both conditions `succeeded()` asserts, and the two non-pass outcomes are distinguished rather than
merged:

- **pass** only when `status === "completed"` and no `failureCode` is present;
- **parked** (`status === "waiting"`) reported as a park, so "the run is waiting for a human" is not confused
  with "the run failed for an unknown reason";
- **failed** keeps the existing refusal-reason extraction and the fail-closed fallback.

A park is a legitimate outcome for some evals and a failure for these two, but the helper should name which one
it saw and let the caller decide, rather than choosing for them by returning a pass.

## Tests

- **RED** - a parked subject (`status: "waiting"`, no `failureCode`) does not pass. This is the case that would
  have caught the defect.
- **RED** - a parked subject is reported as parked, not as an ordinary failure.
- **GREEN** - the three existing cases keep their behaviour: a refusal names its reason, a completion passes,
  and an unattributed failure stays fail-closed.
- A direct comparison against `succeeded()`'s semantics for all four subject shapes, so a future edit to the
  predicate has something to disagree with.

## Acceptance criteria mapping

| #840                         | how this branch answers it                                    |
| :--------------------------- | :------------------------------------------------------------ |
| `ok` mirrors both conditions | pass requires `completed` and no failure code                 |
| a park is named as a park    | its own message, distinguishable from an unattributed failure |
| the parked case is covered   | the RED that would have caught it                             |
