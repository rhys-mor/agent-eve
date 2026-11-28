# 0099: A sandbox view reads the workspace, and exposes nothing

Date: 2026-11-28

Status: Accepted

## Context

Issue #790 wants an operator to watch a running sandbox instead of inferring what happened from a log
and a diff afterwards. The obvious route, and the one the epic's own appendix works through, is to run a
GUI-enabled image - `opensandbox/vscode`, code-server bound to `/workspace` - and reach it over a port.

That route hands the operator a browser-hosted shell and editor **inside** the sandbox, and a sandbox
holds the credentials its run needs (`DF_SANDBOX_VAULT_ENABLED`). It also collides with the epic's own
constraints: decide *observe* versus *intervene*, bind to loopback by default, keep every credential out
of the viewer's URL, output and ledger, and release the view when the run ends. R1 may add no ingress, no
tunnel and no new provider.

Two facts already held in the repository and decided this. The operator's console runs on the same
machine as a local sandbox, and the sandbox driver already reaches the workspace through a file API.
Neither is an exposure.

## Decision

R1's view **reads** the workspace through the sandbox's existing file API and serves it from the
console's own authenticated API path. It creates no listener, no ingress, no tunnel, and no URL of its
own - so there is no tokenized URL to secure and nothing to release.

Three properties are enforced where they cannot be lost:

- **The reader is narrowed to reading.** `WorkspaceReader` declares `listDirectory` and `readFile` and
  nothing else, so `writeFiles` and `commands.run` are not merely unused - they are unrepresentable
  through the type the view accepts, and reaching for one does not compile.
- **Local-only is decided server-side, from the resolved host.** The endpoint the run used
  (`DF_SANDBOX_ENDPOINT`) is what makes a sandbox local; a remote or cluster endpoint yields no view at
  all. The browser never decides, so a deployed console cannot show a link to a `127.0.0.1` that is not
  there.
- **Reads are filtered before they happen.** Credential-bearing paths are refused before the sandbox is
  asked for them, because the read is the exposure.

Observing is not intervening. The console's existing controls stay where they are; write access is out
of R1's scope.

## Consequences

- No ingress, tunnel or port-forward to configure, prove or tear down. The exposure that cannot be
  created is the one that cannot default to `0.0.0.0`.
- The credential boundary holds structurally rather than by convention: no credential is a parameter
  anywhere, and a refused path never reaches the sandbox.
- Release becomes a property of the design rather than a mechanism: the live sandbox list is the only
  state, so a run that has ended reads as "the view has ended" instead of a stale link that hangs, and
  looking at a run can never end it.
- What is given up is richness. The view is text - no editor, no diff, no terminal. R1 accepted that
  deliberately; a richer view is a new decision, and one that would reintroduce the shell this decision
  refuses.
- Remote and cluster sandboxes are untouched by this and still need R4, which stays blocked on #668.
