import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decideCodingWorkspace } from "../../scripts/dark-factory-runner";
import { resolveSandboxDriverName } from "../../agent/lib/dark-factory/sandbox-provider";

/**
 * #803 — where the Developer Agent's code executes is decided by the RESOLVED provider.
 *
 * The runner used to choose the coding phase's workspace from `vaultPath`, which needs
 * `DF_SANDBOX_VAULT_ENABLED` as well as the driver string. So a run that followed the docs exactly -
 * driver `opensandbox`, no vault flag - received `process.cwd()`, and the provider's lazily created
 * sandbox was never materialized: measured, `listSandboxInfos()` returned 0 for a whole run while the
 * log claimed no driver problem at all.
 *
 * The decision is a pure function on purpose. A raw `process.env` comparison cannot answer "where will
 * this code execute?" - an unset driver resolves to `opensandbox` (#620) - and a source-regex guard
 * alone would only prove a string exists. The refusal cases below are each paired with a CONTROL that
 * must genuinely proceed, because a function that refused everything would satisfy every refusal case.
 */

const SOURCE = readFileSync(
  path.resolve(process.cwd(), "scripts/dark-factory-runner.ts"),
  "utf8",
);

const HOST = "C:/host/target-checkout";
const SANDBOX = "/workspace";

function input(
  over: Partial<Parameters<typeof decideCodingWorkspace>[0]> = {},
): Parameters<typeof decideCodingWorkspace>[0] {
  return {
    isolated: true,
    driver: "opensandbox",
    sandboxWorkspace: SANDBOX,
    hostWorkspace: HOST,
    // The vault path is what lets the sandbox RECEIVE the repository; an isolated provider without it
    // cannot prepare a checkout, which is its own refusal case below.
    canPrepareCheckout: true,
    ...over,
  };
}

describe("#803 AC1 - the resolved driver and the workspace cannot disagree", () => {
  it("hands an isolated provider the SANDBOX workspace, never the host tree", () => {
    const decision = decideCodingWorkspace(input());

    expect(decision.refusal).toBeUndefined();
    expect(decision.workspace).toBe(SANDBOX);
    expect(decision.workspace).not.toBe(HOST);
  });

  it("CONTROL: the isolated case genuinely proceeds, so the refusals are not vacuous", () => {
    // Without this, a `decideCodingWorkspace` that refused EVERYTHING would pass every refusal case.
    expect(decideCodingWorkspace(input()).refusal).toBeUndefined();
    expect(decideCodingWorkspace(input({ isolated: true, driver: "opensandbox" })).workspace).toBe(
      SANDBOX,
    );
  });

  it("REFUSES a sandbox driver that reports non-isolated, and says why", () => {
    // The resolver cannot produce this shape today. It is the shape that would silently put generated
    // code on the host tree, so it must refuse rather than quietly fall back - the posture
    // `amm-scan-runner.ts` already takes ("AC5: refuse, never the host").
    const decision = decideCodingWorkspace(input({ isolated: false, driver: "opensandbox" }));

    expect(decision.refusal).toBeDefined();
    expect(decision.refusal).toMatch(/isolated/i);
    expect(decision.refusal).toMatch(/DF_SANDBOX_DRIVER/);
    // A generator of host paths is exactly the bug: the answer must never be the host tree here.
    expect(decision.workspace).not.toBe(HOST);
  });

  it("keeps the explicit `local` opt-out on the host tree, unchanged", () => {
    const decision = decideCodingWorkspace(input({ isolated: false, driver: "local" }));

    expect(decision.refusal).toBeUndefined();
    expect(decision.workspace).toBe(HOST);
  });

  it("keeps `dry-run` selectable rather than refusing it", () => {
    const decision = decideCodingWorkspace(input({ isolated: false, driver: "dry-run" }));

    expect(decision.refusal).toBeUndefined();
    expect(decision.workspace).toBe(HOST);
  });

  it("REFUSES an isolated provider that cannot prepare a checkout, naming the variable", () => {
    // Measured end to end (WebFeedPOC#282): the repository reaches the sandbox because the VAULT path
    // gives the provider `runGit`, and the runner prepares the checkout only `if (sandboxProvider.runGit)`.
    // An isolated provider WITHOUT it has no way to get the repo in at all, so the agent would edit an
    // empty /workspace - refuse rather than hand it one. This is the combination an unconfigured local
    // run lands in once isolation is the default, so it must be the loud case, not the silent one.
    const decision = decideCodingWorkspace(input({ isolated: true, canPrepareCheckout: false }));

    expect(decision.refusal).toBeDefined();
    expect(decision.refusal).toMatch(/DF_SANDBOX_VAULT_ENABLED/);
    expect(decision.refusal).toMatch(/checkout|repository/i);
    expect(decision.workspace).not.toBe(HOST);
  });

  it("CONTROL: an isolated provider that CAN prepare a checkout proceeds into the sandbox", () => {
    // Without this the refusal above would be satisfied by an implementation that refused every isolated
    // run - including the vault configuration that was proven to work on the live harness.
    const decision = decideCodingWorkspace(input({ isolated: true, canPrepareCheckout: true }));

    expect(decision.refusal).toBeUndefined();
    expect(decision.workspace).toBe(SANDBOX);
  });
});

describe("#803 AC2 - the reproduction is pinned, not narrated", () => {
  it("does not choose the coding phase's workspace from the vault flag", () => {
    // The exact construct that caused the defect. It fails today and cannot come back unnoticed.
    expect(SOURCE).not.toMatch(/vaultPath\s*\?\s*sandboxWorkspace\s*:\s*process\.cwd\(\)/);
  });

  it("wires the decision into the coding phase", () => {
    // Anchored on the CALL SITE rather than the bare identifier: `decideCodingWorkspace(` alone is
    // satisfied by the function's own declaration, which is exactly how this guard passed VACUOUSLY in
    // the RED run. A guard a declaration can satisfy proves nothing about the wiring.
    expect(SOURCE).toMatch(/const codingWorkspace = decideCodingWorkspace\(\{/);
    expect(SOURCE).toMatch(/runCodingPhase\(\s*codingProvider,\s*codingWorkspace\.workspace,/);
  });
});

describe("#803 AC3 - the raw driver string is not the question anywhere", () => {
  it("names the driver through the resolver rather than comparing the environment", () => {
    // Two sites did this: the orphan-reaper gate and the vault-path gate. Both skipped their check when
    // the driver was merely unset - which resolves to opensandbox, i.e. a real sandbox provider.
    expect(SOURCE).not.toMatch(
      /\(process\.env\.DF_SANDBOX_DRIVER \?\? ""\)\.trim\(\) === "opensandbox"/,
    );
    expect(SOURCE).toMatch(/resolveSandboxDriverName\(\) === "opensandbox"/);
  });

  it("resolves an unset or blank driver to opensandbox, and passes anything else through", () => {
    expect(resolveSandboxDriverName({})).toBe("opensandbox");
    expect(resolveSandboxDriverName({ DF_SANDBOX_DRIVER: "   " })).toBe("opensandbox");
    expect(resolveSandboxDriverName({ DF_SANDBOX_DRIVER: "opensandbox" })).toBe("opensandbox");
    expect(resolveSandboxDriverName({ DF_SANDBOX_DRIVER: " local " })).toBe("local");
    expect(resolveSandboxDriverName({ DF_SANDBOX_DRIVER: "dry-run" })).toBe("dry-run");
  });
});

describe("#803 AC4 - isolation and observability agree", () => {
  const VIEW = readFileSync(
    path.resolve(process.cwd(), "agent/lib/dark-factory/sandbox-view.ts"),
    "utf8",
  );

  it("does not gate the view on the vault flag that stopped deciding the workspace", () => {
    // R1's own suite owns the view's behaviour - available for a live local sandbox, `no-live-sandbox`
    // once it is gone, nothing at all for a remote endpoint - so this does not restate those. What #803
    // must not do is leave the view depending on the vault path, the flag it just stopped using to decide
    // where code runs: a view gated that way would be invisible in exactly the configuration #803 makes
    // isolated, which is the whole point of the two changes fitting together.
    expect(VIEW).not.toMatch(/DF_SANDBOX_VAULT_ENABLED/);
    // The live sandbox list stays the only state the view answers from.
    expect(VIEW).toMatch(/listSandboxInfos/);
  });
});
