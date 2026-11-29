# 0104: The local remote topology announces an address this host can serve

Date: 2026-11-29

Status: Accepted

## Context

R4b-ii (#794) is *"an operator observes a sandbox that is not on this machine."* ADR 0103 kept loopback as the
default and made the widening a named host, and proved the reach *policy* with
`scripts/verify-sandbox-view-remote.ts` - a harness that **refuses a loopback endpoint**. Until now no
non-loopback endpoint existed on this laptop: the local gateway is a `ClusterIP` and the lifecycle server
announces `opensandbox.example.com`, which does not resolve, so the data plane could only ever leave by the
server, and the gateway's authentication had never been exercised once.

## Decision

**Announce an address this host can actually serve, and only when an operator names it.**

- **`DF_SANDBOX_EXPOSE=<address>` is the opt-in**, carrying the address itself rather than a boolean. With it
  unset, the announced host stays the chart's `opensandbox.example.com` and nothing widens.
- **The announced address is derived from the flag** - `GATEWAY_HOST="${EXPOSE_HOST}:${GATEWAY_FORWARD_PORT}"` -
  and handed to Helm at the call site, so what the server announces and what a client can reach cannot
  disagree.
- **The reach is a port-forward bound to that address**, not a published Service port.
- **The authentication is unchanged.** The endpoint stays secured by a server-issued OSEP-0011 route token the
  SDK carries, and the client holds no key, so exposing an address exposes no credential.

## A NodePort pair was tried first, and rejected on evidence

The obvious shape - publish both services as `NodePort` - **cannot work on this host**. minikube's node IP
(`192.168.49.2`) lives inside Docker Desktop's VM: `curl` to `192.168.49.2:30080` times out and `:30081`
refuses, while minikube's own `minikube service --url` answers on `127.0.0.1` - the very loopback this proof
exists to avoid. The reachable non-loopback address is therefore the HOST's own, served by the
`port-forward --address <non-loopback-ip>` form that `docs/pages/dark-factory-local-runs.md` already
documents. Measured against the corrected topology: the server answers `HTTP 200 {"status":"healthy"}` at
`http://192.168.0.131:30080/health`, and the gateway answers `HTTP 400` - an unauthenticated refusal - at
`http://192.168.0.131:30081/`.

## Consequences

- **R4b-ii becomes provable here, and the proof is a real one:** the server announces the gateway, the endpoint
  is secured, observation works through it, and a tampered or missing token is refused.
- **The exposure is reconciled, not one-way.** Re-running the provision without the flag restores the chart's
  default host, so nothing stays widened.
- The announced address is the operator's own host address, so it is machine-specific and must be re-supplied
  on another laptop.
- **The canonical provisioning path cannot reproduce this yet.** `provisionSandbox` passes no `--set` and no
  values file, so it deploys no gateway at all; the reach lives in `bootstrap.sh`, the path that actually
  builds this cluster. That gap is tracked as **#825**, deliberately not widened into this decision.
- **Still unproven: the deployment half.** A deployed console observing a deployed run stays on #668.
