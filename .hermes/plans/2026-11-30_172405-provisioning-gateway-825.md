# #825 — The TS provisioning core cannot produce the ingress gateway

**Issue:** [#825](https://github.com/ricardoblackskye/agent-eve/issues/825) — *The TS provisioning core cannot
produce the ingress gateway (no --set or values), so df:sandbox-up deploys no gateway.* Labels `Release:R4`,
`follow-up`.

**Branch:** `fix/825-provisioning-gateway` (cut from `origin/main @ 919304a`)

## The gap, measured on this branch

`agent/lib/dark-factory/sandbox-provisioning.ts` runs:

```text
helm upgrade --install opensandbox <chartPath> -n <NS_CP> --create-namespace <contextArgs>
```

No `--set` of any kind, and no `-f`. So every value comes from the umbrella chart's committed `values.yaml`,
which ships `ingress-gateway.enabled: false` and inherits the server sub-chart's `gateway.enabled: false`.

The consequence is not a missing optional extra: the canonical path deploys **no gateway at all** and leaves the
server announcing a route in `direct` mode. The gateway that exists on the local cluster does so only because
`scripts/k8s-vault-proof/bootstrap.sh` sets those values by hand. **The two provisioning paths disagree about
what a provisioned cluster is**, which is the real defect - a fresh `df:sandbox-up` cannot reproduce the cluster
that the vault-capable work depends on.

## What the chart itself says to set

The committed `vendor/opensandbox-charts/opensandbox/values.yaml` names the knobs authoritatively, and the plan
follows it rather than inventing values:

> When enabled, also announce it from the server by setting `opensandbox-server.server.gateway.*`
> (`enabled`, `host`, `gatewayRouteMode`, `secureAccess`) so the server returns the gateway address to clients.

So parity means four things, not one:

1. `ingress-gateway.enabled=true` - the chart that actually serves the gateway.
2. `opensandbox-server.server.gateway.enabled=true` - the server announcing it.
3. `opensandbox-server.server.gateway.gatewayRouteMode` - matching what `bootstrap.sh` sets, so the mode is not
   implied by a default that could move.
4. `opensandbox-server.server.gateway.host` - a reachable address, defaulting to the same
   `opensandbox.example.com` that `bootstrap.sh` defaults to.

Setting (1) alone would enable the gateway chart while the server still announced nothing, which is a
half-provisioned cluster that looks provisioned - the worst of the available outcomes.

## The decision this plan makes explicitly

`secureAccess` is a **signing key ring**, and it must be *shared* by both charts. That makes its generation the
only genuinely subtle part of this change:

- **Regenerating it on every `df:sandbox-up` would rotate the secret** against a cluster that may already be
  running - so the deployment would not be idempotent, and an existing gateway's clients would start failing
  authentication for no visible reason.
- **Detecting an existing value and only setting it when absent is the obvious fix and the wrong one.** This
  repository has already paid for that pattern: `bootstrap.sh` carries a comment recording that a jsonpath
  detector reported "no foreign field manager" while one was plainly present, and that it was removed because
  *"a broken detector is worse than no detector."*

So the plan is to **derive the key from a stable input** rather than detect or regenerate: generated once on
first use, persisted where a re-run reads the same value, and passed with `--set`. The plan's RED test pins the
property that matters - a second provisioning run does not rotate it.

## Scope, and what it deliberately excludes

In scope: gateway values parity with `bootstrap.sh`, the shared key ring, and a `gateway.host` default.

**Out of scope, deliberately:** the opt-in reachable-address exposure. `bootstrap.sh` records why the obvious
approach cannot work here - a NodePort pair fails because minikube's node IP lives inside Docker Desktop's VM, so
an HTTP request to it times out, and `service --url` answers on loopback, which is the thing the proof exists to
avoid. The reachable address comes from a host-side port-forward, and the issue assigns that to **R4b-ii**
(#794), not here. This branch must not absorb it.

## Tests, written first

- **RED 1** - the provisioning argv carries the four gateway values, so `df:sandbox-up` produces a cluster whose
  server announces a gateway. Fails today: the argv has no `--set` at all.
- **RED 2** - a second `df:sandbox-up` against an already-provisioned cluster does not rotate the `secureAccess`
  key ring. This is the idempotence property the design exists to satisfy, and it is the test that would catch a
  well-meaning "just generate a new one each time" implementation.
- **RED 3** - the gateway values are derived from one source, so the served chart's `host` and the announced
  `host` cannot drift apart. Two independent literals in two places is how the current two-paths-disagree defect
  would be reintroduced inside a single path.
- **GREEN** - the provisioning core sets all four values and derives the key once.

## Evidence to gather while implementing

- The live cluster currently has the gateway built by `bootstrap.sh`; `helm get values opensandbox -n
  opensandbox-system` is the ground truth for the shape this core should produce, and should be read rather than
  guessed before writing the GREEN.

## Acceptance criteria mapping

| #825 proposed scope | how this branch answers it |
|:--------------------|:---------------------------|
| enable the gateway and the ingress-gateway chart | values (1) and (2), from one derivation |
| set route mode and a shared secureAccess key ring | values (3) and (4), the key derived and stable across runs |
| set `gateway.host` to a reachable address | the same default `bootstrap.sh` uses, from one source |
| not the opt-in NodePort exposure | excluded, and named as R4b-ii's |
