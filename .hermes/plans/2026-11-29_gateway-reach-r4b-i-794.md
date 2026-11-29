# #794 R4b-i part 2 — observe a sandbox through the ingress gateway (local proof)

**Issue:** #794 (leg 4 of #790) · **Branch:** `feat/794-gateway-reach`, cut from `origin/main` @ `2a8426f`
**Status:** R4b-i part 1 (the credential boundary) is merged (#817, #818). This is the *reach* half — proving
observation works through the local cluster's ingress gateway. R4b-ii (AKS end-to-end) stays blocked on #668.

## Why we are doing this

The local cluster already runs an ingress gateway — `opensandbox-ingress-gateway` (ClusterIP:80, `2/2` ready)
with `[ingress] mode="gateway"`, `gateway.route.mode="header"`, and a real `[ingress.secure_access]` key
(`opensandbox-server-config`). Today the view reaches the sandbox **server** directly over a loopback
port-forward; the gateway is unused by the view.

R4b-i is two provable-locally pieces: (1) the credential boundary — **done** in #817/#818 — and (2)
**reaching a sandbox through the gateway instead of the server port-forward**. The seam for (2) already
exists: `sandboxConnectionHeaders()` returns `{ "x-sandbox-gateway-key": <key> }` and
`sandboxConnectionConfig()` feeds it into `ConnectionConfig.headers`, which the view's
`defaultSandboxManager` / `defaultSandboxConnect` consume. What is missing is the **configured reach**
(point `DF_SANDBOX_ENDPOINT` at the gateway, name the host as allowed) and a **real proof** that observation
through the gateway works with the key — using the same cluster AKS will present, before #668 lands.

Without this, "observe a remote/cluster sandbox" is unproven for the exact topology R4b-ii will use.

## Scope (this PR)

1. **Unit test — pin the seam.** `sandboxConnectionConfig({ OPEN_SANDBOX_INGRESS_KEY: "k" })`
   includes `headers["x-sandbox-gateway-key"] === "k"`. (RED → GREEN.) Added to
   `tests/dark-factory/sandbox-view-credentials-794.test.ts`.
2. **Real local proof — `scripts/verify-sandbox-view-gateway.ts`:**
   - port-forward `svc/opensandbox-ingress-gateway` to a **non-loopback** address on this machine (the
     minikube IP `192.168.49.2`);
   - obtain the gateway `secure_access` key **at runtime** from the cluster configmap (never committed,
     redacted in any output);
   - set `DF_SANDBOX_ENDPOINT` to that address, `OPEN_SANDBOX_INGRESS_KEY` to the key, and
     `DF_SANDBOX_VIEW_ALLOWED_HOSTS` to the gateway host;
   - create a sandbox on the cluster, call `openSandboxView`, and assert it **lists and reads** the
     workspace **through the gateway**;
   - assert the credential boundary still holds (no key value in the served output);
   - tear the sandbox down.
   - **Must be RUN**, with real output recorded — not described.
3. **Docs.** Update `docs/pages/dark-factory-local-runs.md` to document the gateway-reach configuration
   (endpoint + key + allowed host) and correct the claim that `gateway.enabled` defaults to false (this
   harness has the block).

## Explicitly OUT of scope

- **The address-credential "second pass"** (credential carried by ADDRESS / positional refusal, R4 plan §"R4b-i,
  second pass"). That is a separate, deferred concern with its own untracked WIP test
  (`tests/dark-factory/sandbox-view-address-credential-794.test.ts`). It is **not** widened into this PR —
  per the standing no-scope-widening rule and because it was explicitly deferred.
- **R4b-ii (AKS end-to-end)** — blocked on #668.
- Any change to `WHITELIST`, the walker, or the credential-boundary redaction beyond what the seam already does.

## Verification

- `npx vitest run tests/dark-factory/sandbox-view-credentials-794.test.ts` → green (with the new seam test).
- `npx tsx scripts/verify-sandbox-view-gateway.ts` → runs against the live local cluster; records real output;
  demonstrates BOTH the default refusal (host not allowed) AND gateway reach (allowed host + key).
- Full suite with the Postgres test DSNs set → green; `tsc --noEmit --incremental false` 0; cspell 0;
  markdownlint 0; doc-drift guards green; `coverage:ratchet` 0 on a freshly generated report.
- PR opened against `main`; CI must be green before the user merges.

## Risks

| risk | mitigation |
| --- | --- |
| the SDK does not forward `ConnectionConfig.headers` on `SandboxManager.create` / `Sandbox.connect` | the proof will fail at the gateway with an auth error — a finding to surface (likely `useServerProxy` or header shape), not a silent pass |
| the gateway expects a different header name than `x-sandbox-gateway-key` | the proof reveals it and we align `sandboxConnectionHeaders` |
| secret handling | the gateway key is read from the cluster at runtime and never written to the repo or logs in cleartext |
| widening into the address-credential second pass | excluded above; kept as its own deferred item |
