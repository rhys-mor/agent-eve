# R4b-ii (local): observe a sandbox through a reachable ingress gateway (#668 / #794)

**Issue:** #668 (epic: out-of-band executor + reachable sandbox) · #794 (R4 umbrella) · tracked on #822
**Branch:** `feat/r4b-ii-local-gateway-668` (off `origin/main`)
**ADR:** `docs/adr/0104-<slug>.md` (one decision; see below)

## Why we are doing this

Epic #790's fourth leg is "an operator observes a sandbox that is **not** on this laptop". R4a and R4b-i are
merged; the one piece left - R4b-ii - has been parked behind #668 because it was believed to need a *deployed*
sandbox. That blocker is not real on this machine. The local cluster already runs the lifecycle server **and**
the ingress gateway, but the gateway is a `ClusterIP` and the server announces `opensandbox.example.com`,
which does not resolve - so the gateway path has never once been exercised, and the local harness has only
ever reached a sandbox over a **loopback** port-forward. This change makes the local topology genuinely remote
(a NodePort the host can reach), proves observation **through the gateway** end to end on this laptop, and
proves the negative (a bad or absent route token is refused; no credential reaches the viewer's URL, output or
ledger). Without it, "authenticated observation of a remote sandbox" stays *asserted* rather than proven, and
the R4 leg cannot honestly close.

## Goal

On this laptop: a sandbox reached at a **non-loopback** address is observed **only through the ingress
gateway**, authenticated by a **server-issued signed route token**, and refused when that token is wrong or
absent - with nothing secret in the viewer's URL, output or ledger.

## Architecture

The lifecycle server issues the sandbox's data-plane `Endpoint { endpoint, headers }`; in `[ingress]
mode="gateway"` that endpoint is the gateway and the headers carry the OSEP-0011 signed route token. The
client holds no key (#822/#823). So R4b-ii adds **no client secret handling** - it makes the gateway
*reachable* and proves the token is what authenticates. The one create-time client input is
`secureAccess: true` (already shipped as `DF_SANDBOX_SECURE_ACCESS`, #823).

## Tech stack

TypeScript + the `@alibaba-group/opensandbox` SDK; minikube + the vendored `opensandbox` Helm chart
(`server` + `ingress-gateway` subcharts); the existing proof harness
`scripts/verify-sandbox-view-remote.ts`.

## Verified current state

| Fact                                                                                         | Evidence                                                                                                                    |
|----------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------|
| minikube Running; `opensandbox-server` and `opensandbox-ingress-gateway` both `ClusterIP:80` | `minikube status`, `kubectl get svc -A`                                                                                     |
| Server is in gateway mode; announces an **unresolvable** host                                | `[ingress] mode="gateway"`, `gateway.address="opensandbox.example.com"`                                                     |
| Both charts support `NodePort` (and a fixed `nodePort`)                                      | `ingress-gateway/values.yaml:137-141`, `server/values.yaml:48-51`                                                           |
| The local harness reaches the sandbox over a **loopback** forward                            | `package.json` `df:sandbox-forward` = `kubectl -n opensandbox-system port-forward svc/opensandbox-server 18082:80`          |
| The proof harness exists and **refuses a loopback** endpoint                                 | `scripts/verify-sandbox-view-remote.ts:59-68`                                                                               |
| The view allows loopback always, a remote host only when **exactly named**                   | `agent/lib/dark-factory/sandbox-view.ts:232-264`                                                                            |
| Create-time secured endpoint is already wired                                                | `DF_SANDBOX_SECURE_ACCESS` -> `SandboxCreateSpec.secureAccess` (#823)                                                       |
| Gateway values are set in the **shell** path, not (yet) the TS core                          | `scripts/k8s-vault-proof/bootstrap.sh:201-209`; `agent/lib/dark-factory/sandbox-provisioning.ts:318` runs helm without them |

## Release split

| Release               | Deliverable                                                                                                                                                                                                                   | Branch                          | ADRs  |
|-----------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|---------------------------------|-------|
| **R1** (this PR)      | Local topology is reachable: the server ANNOUNCES a host address this machine can serve (opt-in `DF_SANDBOX_EXPOSE`), served by a bound port-forward; the TS-core gap is #825. Harness green against a non-loopback endpoint. | `feat/r4b-ii-local-gateway-668` | 0104  |
| **R2**                | Prove observation **through the gateway** (not the server proxy) + the negative: bad/absent route token refused; MUST 3 (no credential in URL/output/ledger).                                                                 | same branch                     | 0104  |
| **R3** (out of scope) | The out-of-band executor half of #668 (label -> PR uncapped, stuck-`running` recovery).                                                                                                                                       | `feat/668-out-of-band-runner`   | later |

R1 and R2 stay on one branch because R2's proof is only meaningful once R1's topology exists.

## Decision (ADR 0104)

**The local "remote" topology is a NodePort pair, not a loopback forward.** The gateway and the server are
each exposed with `service.type=NodePort` (fixed `nodePort`), and `server.gateway.host` is set to the
host-reachable `$(minikube ip):<gatewayNodePort>`. Rationale: a `port-forward` is loopback by construction and
therefore cannot prove reach; a NodePort reproduces the deployed shape (a client hits a routable address and
the gateway authenticates) without any cloud infrastructure. Consequence: the exposure is **opt-in**
(`DF_SANDBOX_EXPOSE=nodeport`), local-only, and never a default - a NodePort is a real network exposure and
must not appear unless the operator asks for it.

## Task 0 findings (settled)

1. **The TS core passes no `--set`.** `sandbox-provisioning.ts:317-330` runs `helm upgrade --install opensandbox
   <chart> -n <NS_CP> --create-namespace <ctx>` and nothing else, so every value comes from the umbrella chart's
   committed `values.yaml` - which ships `ingress-gateway.enabled: false` and inherits the server's
   `gateway.enabled: false`. The live gateway exists only because `bootstrap.sh` sets those values by hand. So
   the opt-in `--set` pairs belong in the TS core's argv (Task 1).
2. **`host:port` is a legal endpoint host - no forced `:80`, no tunnel.** The data plane is built as
   `` `${protocol}://${endpoint.endpoint}` `` (SDK `index.js:1037`, `:1185`) and `endpoint.endpoint` comes from
   `GET /sandboxes/{sandboxId}/endpoints/{port}` as a host-plus-path string. A NodePort address therefore needs
   neither a host file entry nor `minikube tunnel`.
3. **The view's file and command traffic does traverse the gateway.** With `use_server_proxy=false` (the
   default) the server returns the GATEWAY endpoint and `createDataPlaneHeaders` attaches the endpoint's
   headers - the OSEP-0011 signed route token - to every data-plane request. "Observation through the gateway"
   is therefore literal, and the GATEWAY must be reachable, not only the server.

## Tasks

Each task is RED -> GREEN, with the repo's local lint gate before any push.

### Task 0: Discovery (no code, record findings in this plan)

**Objective:** Settle the three facts the design rests on.

**Steps:**
1. Read `agent/lib/dark-factory/sandbox-provisioning.ts:290-345` - the exact `helm upgrade --install` argv the
   TS core builds, to place the NodePort values.
2. Confirm whether the endpoint the server returns carries a **port** (create one sandbox, print
   `getSandboxEndpoint()`), because `gateway.host` is a host string, not a URL.
3. Confirm whether the SDK's data-plane calls go to the gateway when `DF_SANDBOX_USE_SERVER_PROXY` is UNSET
   (that is what "through the gateway" means).

**Expected:** three one-line answers appended to this plan before Task 1 starts.

### Task 1: Announce an address this host can reach (opt-in)

**Objective:** A client is sent to an address the operator can actually serve, instead of one that does not
resolve - so the gateway is exercised at all.

**Re-scoped twice, both times on evidence.**

1. `provisionSandbox` (`agent/lib/dark-factory/sandbox-provisioning.ts`) cannot produce a gateway at all - it
   passes no `--set` and no values file, and the umbrella chart ships the gateway disabled. Bringing the TS
   core to parity is its own work, tracked as **#825**, and is OUT OF SCOPE here; this task changes only
   `scripts/k8s-vault-proof/bootstrap.sh`, the path that actually builds this cluster.
2. The FIRST mechanism - publishing both services as a `NodePort` pair - was implemented and then **rejected
   by measurement**: minikube's node IP (`192.168.49.2`) sits inside Docker Desktop's VM, `curl` to it times
   out, and `minikube service --url` answers on `127.0.0.1` - the very loopback this proof exists to avoid.
   The mechanism is therefore an ANNOUNCED address this host owns, served by a `port-forward --address` bound
   to it, which is the form `docs/pages/dark-factory-local-runs.md:354` already documents. Measured after the
   correction: `HTTP 200` at `http://192.168.0.131:30080/health`, and `HTTP 400` (an unauthenticated refusal)
   at `http://192.168.0.131:30081/`.

**Files:**

- Modify: `scripts/k8s-vault-proof/bootstrap.sh:197-215`
- Test: `tests/dark-factory/sandbox-expose-gateway-668.test.ts`

**Step 1: RED** - a STATIC guard (a cluster cannot live in CI - the same reason
`sandbox-setup-single-owner.test.ts` gives, pinning the CAUSE the same way) asserting the script derives the
announced host from `DF_SANDBOX_EXPOSE`, hands it to Helm at the call site, keeps the chart's host as the
default, prints the forwards that serve it, and - as a CONTROL - passes NO `service.type=NodePort` or
`service.nodePort` to Helm, so the rejected mechanism cannot creep back.

**Step 2:** run it; expect FAIL (the script still publishes NodePorts).

**Step 3: GREEN** - derive the address from the flag and stop publishing service ports.

**Step 4:** run the test; expect PASS; run the full suite.
### Task 2: Prove observation through the gateway

**Objective:** The view reads a secured sandbox at a non-loopback address, through the gateway.

**Files:**
- Reuse: `scripts/verify-sandbox-view-remote.ts` (reach policy)
- Create: `scripts/verify-sandbox-view-gateway.ts` (gateway path: create with `secureAccess: true`, assert the
  resolved endpoint host is the gateway, read a file, assert it came back)

**Steps:** create the sandbox with `DF_SANDBOX_SECURE_ACCESS=1`; resolve the endpoint; assert its host equals
the announced gateway host; list + read the workspace; print PASS/FAIL per check and exit non-zero on any FAIL.

### Task 3: The negative and MUST 3

**Objective:** A wrong or missing route token is refused, and no credential leaks.

**Files:** extend `scripts/verify-sandbox-view-gateway.ts`; a unit test in
`tests/dark-factory/sandbox-view-credentials-794.test.ts`

**Steps:** (a) tamper the route token -> the gateway refuses (non-2xx); (b) assert the viewer's served text and
URL carry no token/key (the existing `redactCredentials` boundary, #821); (c) assert the ledger/URL never
received the token.

### Task 4: Docs + ADR

**Files:** `docs/pages/dark-factory-local-runs.md` (the reachable-topology section; replace the "needs a
signed route token, deferred to R4b-ii" note at :640-648), `docs/adr/0104-*.md`, `docs/adr/README.md`,
`.env.example` (`DF_SANDBOX_EXPOSE`).

## Validation

- `npx tsx scripts/verify-sandbox-view-remote.ts` against `DF_SANDBOX_ENDPOINT=$(minikube ip):<serverNodePort>`
  - all checks PASS (it must NOT be a loopback endpoint, or the script exits early by design).
- `npx tsx scripts/verify-sandbox-view-gateway.ts` - observation through the gateway + the negative PASS.
- Full suite with the Postgres test DSNs + `tsc --noEmit` + cspell + `coverage:ratchet` no drop.

## Risks and open questions

- **Endpoint port - RESOLVED by Task 0.** The SDK composes `protocol://<endpoint.endpoint>` and the endpoint
  is a host-plus-path string, so a `host:port` `gateway.host` works. No host entry and no `minikube tunnel`.
- **Two pods from old ReplicaSets.** `opensandbox-ingress-gateway` has 2 Running pods from earlier revisions
  plus 1 stale Pending; a rollout may not be clean until they are reaped. Not a blocker for the proof.
- **`minikube ip` is not stable.** The proof pins the value at run time; docs must say so.
- **Local-only.** Nothing here changes the deployed path; #668's executor half is R3 and stays open.

## Follow-ups

- **#825** - the TS provisioning core cannot produce the gateway (no `--set` or values file).
  Out of scope here; recorded so the gap is not lost.

## ADRs

One ADR: **0104** - the local remote topology is an opt-in NodePort pair, not a loopback forward. It records
why a NodePort (reproduces the deployed shape without cloud infra) and why it must be opt-in (a NodePort is a
real exposure). Index row added in `docs/adr/README.md`.
