# #823 — an env-gated secureAccess create option (gateway-mode sandboxes)

**Issue:** https://github.com/ricardoblackskye/agent-eve/issues/823
**Branch:** `feat/823-secure-access-create` (off `origin/main` @ `252efee`)

## Why we are doing this

The correct way to reach a sandbox through the OpenSandbox ingress gateway is server-signed **OSEP-0011** route
tokens that the SDK carries (the server-issued `Endpoint.headers` from `getSandboxEndpoint`) — the client holds
no key. See #822 for the finding, and #821 which removed the wrong static-header approach.

But a gateway-mode deployment still needs ONE thing from the client: the sandbox must be created with
`secureAccess: true`, so the **server** issues an endpoint that requires those secure headers
(`models/sandboxes.ts:508`). Today `createLiveSandbox` never sets it, so on a gateway-mode server the sandbox's
endpoint does not require secure access and the gateway's `secure_access` is never exercised — epic #790's
MUST 3 cannot hold for gateway-mode reach.

## Scope (this PR)

1. Add `secureAccess?: boolean` to `SandboxCreateSpec` and pass it into the `Sandbox.create` options in
   `createLiveSandbox` (mirrors how `metadata` / `credentialProxy` thread through).
2. Gate it on `DF_SANDBOX_SECURE_ACCESS` (opt-in; presence = enabled), mirroring `DF_SANDBOX_USE_SERVER_PROXY`.
   **Default off ⇒ the create options are unchanged when unset.**
3. Document the variable in `.env.example`.
4. Unit test (RED → GREEN): the provider threads `secureAccess` into the create spec ONLY when the flag is set.

## Out of scope

- The live proof of gateway reach — needs a reachable ingress host; that stays on #822 / #668.
- Any client-side token handling (there is none — the server signs and the SDK carries the headers).

## Verification

- `npx vitest run tests/dark-factory/opensandbox-driver-secure-access.test.ts` → RED first, then green.
- Full suite with the Postgres test DSNs → green; `tsc --noEmit --incremental false` 0; cspell 0;
  `coverage:ratchet` no drop.
- Behavioural safety: with the flag unset the create options are unchanged (pinned by a control case).
- PR opened against `main`; CI green before the user merges.

## Note

Forward-looking: cannot be proven end-to-end locally (no reachable gateway host). It is a small, safe, opt-in
capability so the sandbox endpoint is secured the moment a gateway-mode deployment exists (#668).
