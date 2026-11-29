# #819 — Document the env-var-reference coverage gate

**Issue:** https://github.com/ricardoblackskye/agent-eve/issues/819
**Branch:** `chore/env-var-reference-gate` (off `origin/main` @ `ea49dbb`)

## Why we are doing this

#818 tripped `tests/env-example-coverage.test.ts`: `OPEN_SANDBOX_INGRESS_KEY` was read in source
but had no active row in `.env.example`, so the full suite went RED after the change landed. The
rule behind that gate was only implicit — buried in the Dark Factory testing skill, with no
contributor note in the repo, and a failure message that named the var + `.env.example` but not
where it is read.

The cost of that gap is a red CI run the author has to reverse-engineer. This change makes the
rule discoverable where contributors actually look (`.env.example` itself and the testing skill)
and makes the failure message name the exact source file, so the next person gets a local,
obvious fix instead of a mystery.

## Scope (3 steps)
1. **Record the rule in the `agent-eve-dark-factory-testing` skill** (Hermes profile — not the repo).
2. **Add a one-line contributor note in `.env.example`** (its own header section), next to the file
   the gate checks. `AGENTS.md` is intentionally left untouched: it carries an unrelated in-flight
   markdownlint edit that must not be folded into this PR.
3. **Make the guard's failure message name each missing var AND the source file that references it**,
   so the fix stays local.

## Out of scope
- No change to `WHITELIST` or the walker's skip set.
- No new env vars; no behaviour change beyond a clearer failure message + a new test locking it.
- R4b-i part 2 (gateway reach) is a separate task and is NOT started here.

## Verification
- `npx vitest run tests/env-example-coverage.test.ts` → green (incl. new "names the source file" test).
- `npx cspell --no-progress tests/env-example-coverage.test.ts .env.example` → clean.
- `npx tsc --noEmit` → clean (test-only + doc change; types unaffected).
- PR opened against `main`; CI must be green before the user merges.
