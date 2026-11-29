# #794 R4b-i part 2 — the gateway's secure_access is a signing key, not a bearer token

**Issue:** #794 (leg 4 of #790) · **Branch:** `feat/794-gateway-reach`, cut from `origin/main` @ `2a8426f`
**Status:** R4b-i part 1 (the credential boundary) merged (#817, #818). This PR corrects a wrong assumption in
that boundary and defers real authenticated gateway reach to R4b-ii (blocked on #668).

## Why we are doing this

This branch originally set out to prove observation **through** the local ingress gateway by sending the
gateway's `[ingress.secure_access]` value as a static connection header (`x-sandbox-gateway-key`) — the seam
added in #818. Investigating the live cluster *before* running the ≈12-minute cold-start proof showed that
assumption is **wrong**:

- the gateway runs `--provider-type=batchsandbox --mode=header --secure-access-keys=a=<base64>` — an
  **HMAC-SHA256 signing key ring** it uses to *verify signed route tokens*, not a bearer credential;
- the SDK (`@alibaba-group/opensandbox`) has **no client-side signing** — `secureAccess` is a server-side
  create flag and `ConnectionConfig.headers` is a generic default-header mechanism;
- a live probe (port-forward the gateway, `GET /`) returns `404 Not Found` **with or without** the static
  header: header-mode routing means a plain request never reaches a backend, and secure access is evaluated on
  the sandbox's signed route.

So the `x-sandbox-gateway-key` seam cannot authenticate — and worse, sending the raw value as a header would
**transmit the verification key**. It is a dormant leak (`OPEN_SANDBOX_INGRESS_KEY` is not set locally, so
nothing sends it today), but the design and its documentation invited the misuse. This PR removes the wrong
mechanism and the misleading docs, and keeps that credential's **redaction** in place.

## Scope (this PR)

1. **Remove the wrong mechanism.** Delete `sandboxConnectionHeaders()` and the driver wiring that put the raw
   key into `ConnectionConfig.headers`. The connection now carries no gateway header. RED → GREEN: the new test
   builds a connection config with `OPEN_SANDBOX_INGRESS_KEY` set and asserts the raw key is **not** among the
   headers it carries — it fails against the pre-change code (`[ 'gw-live-KEY-0099', … ]`).
2. **Keep the redaction.** `sandboxCredentialValues()` still reads `OPEN_SANDBOX_INGRESS_KEY`, so the view's
   credential boundary covers the value if an operator sets it. The redaction tests are retained.
3. **Correct the docs/env.** `.env.example` and `docs/pages/dark-factory-local-runs.md` now state that the
   `secure_access` value is a verification key that must never be sent as a header, and that authenticated
   gateway reach is R4b-ii.

## Explicitly OUT of scope

- **Real authenticated gateway reach** (a signed route token through the gateway) — that is the server-issued
  token flow and is R4b-ii; effectively blocked on #668's reachable deployed sandbox.
- **The address-credential "second pass"** (credential carried by ADDRESS / positional refusal) — a separate,
  deferred concern with its own untracked WIP test; not widened in.
- **R4b-ii (AKS end-to-end)** — blocked on #668.
- Any change to `WHITELIST`, the walker, or the redaction behaviour itself.

## Verification

- `npx vitest run tests/dark-factory/sandbox-view-credentials-794.test.ts` → green (RED first: the new
  "NEVER sends the signing key as a connection header" case fails against the pre-change code).
- `npx tsc --noEmit --incremental false` → 0; cspell → 0; markdownlint → 0; doc-drift guards green.
- Full suite with the Postgres test DSNs set → green; `coverage:ratchet` → 0 on a fresh report.
- Live evidence (recorded): `kubectl get deploy opensandbox-ingress-gateway -n opensandbox-system` shows
  `--secure-access-keys=…`; `GET /` via port-forward returns uvicorn `404` with and without the header.
- PR opened against `main`; CI green before the user merges.

## Finding (recorded for the issue)

The gateway's `[ingress.secure_access]` value is an HMAC-SHA256 signing key, not a bearer token. #818's
`sandboxConnectionHeaders()` therefore never authenticated, and would have leaked the key had anyone
configured `OPEN_SANDBOX_INGRESS_KEY` while pointing at the gateway. Authenticated gateway reach requires the
SDK's server-issued signed route token — R4b-ii.
