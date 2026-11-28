# 0102: Observation is declared by the provider, not assumed by the caller

Date: 2026-11-28

Status: Accepted

## Context

R1 (#791) gave an operator a read-only view of a running local sandbox, and decided whether one was on offer
by reading `DF_SANDBOX_ENDPOINT` and checking the host itself (`isLocalSandboxEndpoint`). That put the vendor's
knowledge in the **caller**: the console had to know where an OpenSandbox sandbox lives, and a second provider
would have to be taught to it. Epic #790's AC2 forbids exactly that - *"the observation address is obtained
through the provider seam, so a second provider can implement it without the caller changing"* - and AC6 adds
the other half: *"a provider that cannot be observed reports that, rather than failing silently."*

Nothing about the old shape was wrong for one provider. It was wrong as a **seam**: `local`, `dry-run` and
`refusing` execute on this filesystem and have no sandbox at all, and there was no way for them to say so. The
caller could only infer it, and an inference that happens to be right is not a declaration.

## Decision

**The provider declares whether (and where) its sandbox can be observed.**

- `SandboxObservation` is a closed union on the seam - `{ observable: true; address }` or
  `{ observable: false; reason }` - and `SandboxProvider` gains an **optional** `observe?()`, following the
  precedent `runGit?` and `dispose?` already set for "present only when the provider can do it". Optional on
  purpose: a required member would break every test double in the suite for a capability most have no opinion
  about. Absent means the provider declares no observation capability, which the caller **reports**.
- **Every in-repo provider answers.** OpenSandbox declares its own address from the same source its connection
  config reads, so the declaration and the connection cannot disagree. `local`, `dry-run` and `refusing`
  declare an explicit refusal with their own reason.
- **The caller asks the seam.** `openSandboxView` obtains the address from the resolved provider instead of the
  environment, and the address the provider declares is the one it **connects with** - so the declaration is
  not merely advisory.
- **R1's exposure policy stays, and changes what it judges.** The loopback check now applies to an address the
  *provider* supplied. That is a policy about what this console may read, which belongs to the caller; the
  vendor's address does not.
- **`not-observable` joins the refusal vocabulary**, so "there is no sandbox to observe" is not flattened into
  "the sandbox is elsewhere" - two different sentences, two different fixes.
- **The endpoint is plumbed through the resolver** (`SandboxEnv` → driver env), so a caller that supplies an
  environment gets an answer about *that* environment rather than one about `process.env` behind its back.

## Consequences

- A second provider is observable - or declines - **without the caller changing**, which is the point of a
  seam. The view names no vendor: the SDK imports that remain are the transport, not the address.
- A provider that cannot be observed is a **sentence for the operator** ("the local driver executes on this
  filesystem; there is no sandbox to observe") rather than an absence they must infer.
- A provider that refuses to resolve is **answered, not thrown**: `createSandboxProvider` refuses an
  unsupported driver and a vault/driver mismatch before returning, and the view turns both into a refusal
  rather than a 500.
- **The transport is still the vendor's.** #793 puts implementing a second provider out of scope, so
  `defaultSandboxManager`/`defaultSandboxConnect` still speak OpenSandbox. This release makes the ADDRESS
  pluggable, not the transport - and the seam now has somewhere for the transport to go when that changes.
- The capability is **additive**: no existing provider contract changed beyond the new optional member, so
  every existing provider and double keeps compiling.
