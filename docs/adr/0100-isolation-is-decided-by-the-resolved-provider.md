# 0100: Isolation is decided by the resolved provider, not by a driver string

Date: 2026-11-28

Status: Accepted

## Context

Where a Developer Agent's code executes was decided by comparing `DF_SANDBOX_DRIVER` against the string
`opensandbox` in three places, and by the vault flag in a fourth. An unset driver resolves to
`opensandbox` (#620, isolate-by-default), so every one of those comparisons silently **skipped the guard
it was written to apply**:

- the coding phase was handed `process.cwd()` unless the vault flag was also set, so a run that followed
  the docs wrote on the host tree while reporting `opensandbox`. Measured on a live local run:
  `listSandboxInfos()` returned **0 sandboxes** for the whole run, and no sandbox line appeared in the log.
- the local-run preflight skipped the endpoint, image and reachability checks - and the run then created a
  sandbox anyway.
- the orphan reaper skipped reclaiming a leaked sandbox, on exactly the runs most likely to have leaked one.

Nothing failed loudly, which is what makes this class of mistake expensive: the run reported the driver it
had configured and executed somewhere else entirely.

The same question had already been answered correctly one module over: `amm-scan-runner.ts` decides by the
provider's own `isolated` flag and refuses to run a command rather than run it on the host.

## Decision

Ask the **resolved provider**, never the environment string.

`resolveSandboxDriverName` becomes the single definition of which driver an environment resolves to, and
`createSandboxProvider` uses it, so the resolver and its callers cannot drift apart. `decideCodingWorkspace`
takes the resolved provider's `isolated` and decides the coding phase's workspace from it: an isolated run
executes **in the sandbox**; `local` and `dry-run` execute on the host tree because the operator named that
filesystem; anything else **refuses**, naming the variables to set. `DF_SANDBOX_VAULT_ENABLED` gates only
the credential-proxy wiring, which is what it is for - the driver requirement it used to duplicate is
enforced where it belongs, by `createSandboxProvider`.

## Consequences

- A run can no longer report one driver and execute somewhere else, which was invisible in the log because
  nothing errored: the sandbox was simply never created.
- The preflight now demands the sandbox prerequisites whenever the resolved driver needs them, so a missing
  endpoint is one block of output rather than a failure deep inside a run.
- **The host tree is still reachable - by naming it.** `DF_SANDBOX_DRIVER=local` remains the explicit
  opt-out; isolation is the default, not the only option.
- A non-vault local run now needs a reachable sandbox, and on the local K8s harness that means
  `DF_SANDBOX_USE_SERVER_PROXY` (#354) as well as the endpoint. An operator who only wants a plan does not
  pay this: the planning phase creates no sandbox.
- R1's sandbox view (#791) becomes observable in the configuration operators actually use, because an
  isolated run now has a sandbox for the view to read - until this change it had none, so the feature was
  invisible where it mattered most.
