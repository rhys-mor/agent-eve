# All Developer Agent runs execute in the sandbox

**Issue:** #803 · **Branch:** `fix/803-developer-runs-in-sandbox`, cut from `main`
**Found while:** proving #790 R1 (#791)

## Why we are doing this

Two requirements, stated at review:

1. Every Developer Agent run executes **in the sandbox**. Generated code, tests and git never touch the host tree.
2. The sandbox view is offered **only while the run's sandbox is up**.

Requirement 2 already holds structurally (the view is re-derived from the live sandbox list on every
request). Requirement 1 does not hold, and until it does there is no sandbox for requirement 2 to observe.

## What is already there, read rather than assumed

| fact                                                                  | evidence                                                                                                      |
|:----------------------------------------------------------------------|:--------------------------------------------------------------------------------------------------------------|
| a provider knows whether it is isolated                               | `sandbox.ts:42` — `readonly isolated: boolean`; "`local`, `dry-run` and `refusing` are all NOT isolated"      |
| a sibling module already decides by isolation, not by driver name     | `amm-scan-runner.ts:115-119` — `if (!provider.isolated) return { refused: … }`, "AC5: refuse, never the host" |
| an unset driver already resolves to `opensandbox`                     | `sandbox-provider.ts:74`                                                                                      |
| the resolver already refuses a vault flag on a non-opensandbox driver | `sandbox-provider.ts:80-85` — throws `SandboxConfigError` before any selection                                |
| the coding phase's WORKSPACE is chosen by the VAULT flag              | `dark-factory-runner.ts:1347` — `vaultPath ? sandboxWorkspace : process.cwd()`                                |
| `vaultPath` requires BOTH vault flag and the exact driver string      | `dark-factory-runner.ts:668-670`                                                                              |
| the opensandbox provider creates its sandbox LAZILY                   | `opensandbox-driver.ts:386-409` — `pending ??= (async () => …)`                                               |
| the docs present the DRIVER as the switch                             | `docs/pages/dark-factory-local-runs.md:99,119`                                                                |
| R1's view already asks per request, and answers a reason              | `sandbox-view.ts` `openSandboxView` → `not-local` / `no-live-sandbox`                                         |

## Root cause, verified

The workspace handed to the coding phase is chosen by **`vaultPath`**, not by whether the resolved provider
is isolated:

```ts
// dark-factory-runner.ts
const vaultPath =
  (process.env.DF_SANDBOX_VAULT_ENABLED ?? "").trim() !== "" &&
  (process.env.DF_SANDBOX_DRIVER ?? "").trim() === "opensandbox";

loopResult = await runCodingPhase(
  createSandboxProvider(undefined, vaultPath ? { gitPushCredential: … } : undefined, runId),
  vaultPath ? sandboxWorkspace : process.cwd(),   // <- the host tree
  async (workspaceTools, sandboxProvider) => { … },
);
```

`vaultPath` also requires `DF_SANDBOX_VAULT_ENABLED`, so a run that follows the docs exactly — driver
`opensandbox`, no vault flag — still receives `process.cwd()`. The provider is a genuine opensandbox
provider, but its sandbox is created **lazily**, so with a host workspace nothing ever materializes one.
The run then reports `opensandbox` while it writes on the host tree.

Measured on `ricardoblackskye/WebFeedPOC#281`: `SandboxManager.listSandboxInfos()` returned **0** for the
entire run, and the run log contains no sandbox line at all.

## Intended fix

- **Decide the workspace by isolation, not by a driver string** — the pattern #437 already established in
  `amm-scan-runner.ts`. The provider is the one that knows; a raw `process.env` compare cannot.
- **`DF_SANDBOX_VAULT_ENABLED` gates only the credential-proxy wiring**, which is what it is actually for.
  It stops deciding where code is written. The resolver already enforces the driver requirement it implies,
  so the runner's duplicate `&&` goes with it.
- **Refuse, never the host.** When the resolved provider is not isolated and the operator has not explicitly
  asked for a host run, the coding phase refuses with a message naming the fix — matching the sibling
  module's posture rather than silently falling back. The explicit opt-out stays `DF_SANDBOX_DRIVER=local`,
  which the resolver already honours.
- **Two other raw-string reads follow the resolved driver**: the orphan-reaper gate
  (`dark-factory-runner.ts:1190`) and the preflight's endpoint requirement
  (`local-run-preflight.ts:259`). Both currently skip their guard when the driver is merely unset, which is
  the same mistake one layer out.
- **The view needs no change**; it is already derived per request. Task 6 adds the test that pins it.

## Tasks, RED first

Every task commits its failing test before the code.

1. **RED: the coding phase's workspace follows the resolved provider** (not `vaultPath`). Assert with a fake
   provider that reports `isolated: true` while no vault flag is set: the phase must be handed the sandbox
   workspace, not `process.cwd()`.
2. **RED: a non-isolated provider is refused, and says why.** `DF_SANDBOX_DRIVER=local` still runs on the
   host; an unset driver that cannot reach a sandbox refuses instead of executing. Assert the REASON text,
   plus a CONTROL case that must genuinely proceed — a refusal-only test passes on a dead implementation.
3. **GREEN: the workspace decision keys off `provider.isolated`.**
4. **GREEN: `vaultPath` gates only the credential-proxy wiring.**
5. **GREEN: the reaper gate and the preflight endpoint requirement follow the resolved driver.**
6. **RED/GREEN: the view is offered only while a sandbox is live** — pin R1's existing behaviour so this
   change cannot regress it: available for a live local sandbox, `no-live-sandbox` once it is gone, and
   nothing at all for a remote endpoint.
7. **Docs:** `docs/pages/dark-factory-local-runs.md` states which configuration isolates a run, which does
   not, and every environment variable that selects each path — including that a local harness needs
   `DF_SANDBOX_USE_SERVER_PROXY`.
8. **ADR** recording the decision (numbering is a trap — see Risks).

## What this does not change

- The **architect/planning phase**, which needs no sandbox and still runs wherever the runner does.
- **`local` and `dry-run`** stay selectable, explicitly, by name.
- **R1's view contract** — the endpoint's shape, the filter, and the reasons it returns.
- **Remote and cluster sandboxes** (R4, blocked on #668).

## Gates

cspell 0 · markdownlint 0 against the pinned MegaLinter config · pinned table formatter last ·
`tsc --noEmit --incremental false` 0 · `npm run coverage:ratchet` exit 0 · `npm run eve:build` exit 0
(`agent/` files change) · full suite green with a single `darkfactory_test`.
Local run proof re-run on the real sandbox stack, as R1's was.

## Risks

| risk                                                                                                                                                              | mitigation                                                                                                                                                |
|:------------------------------------------------------------------------------------------------------------------------------------------------------------------|:----------------------------------------------------------------------------------------------------------------------------------------------------------|
| **ADR numbers must be CONTIGUOUS** — `adr-integrity.test.ts:51` asserts "uniquely and without gaps". Main's highest is 0098 and the open PR #804 carries **0099** | take **0099** on this branch (the next free number on this base); if #804 merges first, renumber to **0100** at rebase. The guard fails loudly either way |
| a local run now REQUIRES a reachable sandbox, and a local harness needs `DF_SANDBOX_USE_SERVER_PROXY=1` (#354)                                                    | the explicit `DF_SANDBOX_DRIVER=local` opt-out is retained, the refusal names the fix, and the docs state the prerequisite                                |
| the vault path's behaviour changes by accident                                                                                                                    | `vaultPath` keeps its meaning; only the workspace choice moves off it. A test asserts the vault path still wires `gitPushCredential`                      |
| fix-cycle passes share the seam and could diverge                                                                                                                 | their `workspaceDir()` already resolves `sandboxWorkspace`; assert it in the same task rather than assuming it                                            |
| a refusal-only test passes on a dead implementation                                                                                                               | every refusal case is paired with a CONTROL that must proceed (see task 2)                                                                                |

## How each acceptance criterion is proven

| AC                                                   | proven by                                                                                                                |
|:-----------------------------------------------------|:-------------------------------------------------------------------------------------------------------------------------|
| AC1 resolved driver and workspace cannot disagree    | task 1's RED test, driven by a fake provider whose `isolated` contradicts the env string                                 |
| AC2 a test fails if the phase gets `process.cwd()`   | task 1 and task 2, plus the reaper/preflight assertions in task 5 — the reproduction is pinned, not narrated             |
| AC3 the docs state which configuration isolates      | task 7, checked against the code paths rather than the prose alone                                                       |
| AC4 the isolated configuration yields a live sandbox | a real local run in the documented isolated configuration lists at least one sandbox, and R1's view serves its workspace |
