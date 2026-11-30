Closes #748

## What this changes

- The run list is paged by **cursor** — the server already handed one back — with the page size and the cursor stack kept in the URL, written with `push` so Back walks the pages.
- `RunTable` is built on a TanStack Table instance with manual pagination, filtering and sorting: **the server owns the order**, and a client row model cannot re-sort or filter what it was handed.
- Reads go through TanStack Query with the page and size in the query key, so **a poll cannot reset the page**.
- Search and stage filters move **server-side, in both drivers**, so a row that matches on a later page is no longer silently hidden.
- One date-and-time field per row, rendered in the **viewer's** timezone.
- The dark factory shell is **operator-gated and fails closed**: entitlement is a membership, not a session.

## Decisions recorded

- [ADR 0095 — a list pages by cursor, not by offset](docs/adr/0095-a-list-pages-by-cursor.md)
- [ADR 0096 — the dark factory is operator-only, and fails closed](docs/adr/0096-the-dark-factory-is-operator-only.md)

## Correction to the issue's wording

The issue described "dead links". What was missing is a **server-side entitlement check**: a non-operator is refused *before* any navigation renders, rather than being offered a link that ends in a refusal. The size of the change differed from the wording; the requirement did not.

## Verification

- `npx tsc --noEmit --incremental false` clean, and `npx vitest run` across the whole repo: **3812 passed | 67 skipped (3879), 0 failed**, 409 files.
- The coverage ratchet passes and **improved** — lines 84.41% → 86.61%, statements +2.12pp, functions +2.23pp, branches +2.18pp — and the new floor is recorded.
- The lint gate ran on every changed file: cspell, markdownlint, the pinned table formatter last, and the link check (**0 broken**).
- The row count was answered rather than paged over: the local store holds 24 runs, so the 11 the operator saw is a viewer-scoping question, not truncation.

## Follow-ups filed, deliberately not included

- #749 — migrate the remaining data-layer consumers onto the shared query core.
- #750 — order the run ledger by when it last changed.
