# 0103: Reaching a sandbox that is not on this machine is an explicit act

Date: 2026-11-28

Status: Accepted

## Context

R1 (#791) bound the view to loopback deliberately: epic #790's MUST 2 is that exposure defaults to localhost and
*"reachability from elsewhere is an explicit act, never a default."* R4 (#794) has to reach a sandbox that is
**not on this laptop** - eventually one in **AKS**.

Two things make that tractable now rather than later. R3 (ADR 0102) made the observation address the
**provider's** to declare, so the caller no longer encodes a vendor or a location. And the local cluster
already has a non-loopback address into it, so the *reach* half can be built and measured here.

What cannot be done yet is the deployment half: #668 is parked and its first gap is that nothing runs the loop
out-of-band, so a deployed run does not survive long enough to have a sandbox to observe. R4's second AC is a
statement about that deployment, so it is *designed* here and *proven* only when #668 lands.

## Decision

**Keep localhost as the default, and make the widening a named host.**

- **The exposure model is the console's own authenticated session fronting a SERVER-SIDE read.** The operator's
  console reads the sandbox over its own already-authenticated request (`resolveViewer` gates the route), so
  nothing new is exposed to a browser - no new listener, no tunnel, no credential-bearing URL. That is how AC2
  holds without inventing a second authentication boundary.
- **`DF_SANDBOX_VIEW_ALLOWED_HOSTS` names the hosts**, comma-separated. A list of NAMES rather than a boolean,
  for the reason `sandbox-provider.ts` already gives about the driver: *"a boolean can default open while a
  driver NAME cannot."*
- **The match is EXACT on the host** - never a prefix or a substring - so allowing `10.0.0.5` does not serve
  `10.0.0.5.evil.example`.
- **Loopback stays the default**, pinned by a CONTROL in the suite, so the widening cannot quietly become the
  posture.
- **The refusal names the variable.** *"Reachability from elsewhere is an explicit act"* is only true if an
  operator who hits the boundary is told what the act is.
- **The reach half is PROVED here** by `scripts/verify-sandbox-view-remote.ts`, which creates a real sandbox,
  exercises the policy at a non-loopback address and terminates it - and which **refuses to run against a
  loopback endpoint**, because proving the policy there would prove nothing.

## Consequences

- An operator can observe a sandbox reached off-loopback by naming that host, with no new exposure and no
  change to the browser-facing surface.
- **AKS needs no caller change**, which is what ADR 0102 bought: the provider declares the AKS address and the
  operator names the host once.
- **The credential boundary is R4b's first task, not the topology's.** An AKS ingress will want a token, and
  epic MUST 3 forbids a credential value in the viewer's URL, the view's output, or the run's ledger. That is
  the test to write before the tunnel is built.
- **What remains unproven is stated, not glossed:** a deployed console observing a deployed run. R4's AC1 is
  therefore *partly* proven - the reach half here, the deployment half on #668.
- The default posture is unchanged for everyone who does not set the variable, so upgrading cannot widen
  anyone's exposure.
