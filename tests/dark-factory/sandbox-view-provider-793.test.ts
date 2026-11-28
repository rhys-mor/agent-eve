import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  openSandboxView,
  type SandboxManagerLike,
  type SandboxViewClient,
} from "../../agent/lib/dark-factory/sandbox-view";
import { createLocalSandboxProvider } from "../../agent/lib/dark-factory/local-sandbox";
import {
  createDryRunSandboxProvider,
  createRefusingSandboxProvider,
} from "../../agent/lib/dark-factory/sandbox";
import { createOpenSandboxProvider } from "../../agent/lib/dark-factory/opensandbox-driver";

/**
 * #793 (R3 of #790) - the observation address is the PROVIDER's to declare.
 *
 * R1 decided observability by reading `DF_SANDBOX_ENDPOINT` and checking the host itself, so a second provider
 * would have to be taught to the CALLER - which is what epic #790's AC2 forbids. These cases pin the seam
 * instead: the view asks the resolved provider what it can be observed at, and reports a provider that cannot
 * be observed rather than inferring it.
 *
 * The provider is injected here, so the cases assert the CONTRACT rather than the OpenSandbox implementation.
 */

const DECLARED = "127.0.0.1:9999";

function managerReturning(ids: string[]) {
  const listSandboxInfos = vi.fn(async () => ({ items: ids.map((id) => ({ id })) }));
  const killSandbox = vi.fn(async () => {
    throw new Error("the view must never touch the run's sandbox lifecycle");
  });
  return { manager: { listSandboxInfos, killSandbox } as unknown as SandboxManagerLike, listSandboxInfos, killSandbox };
}

/** Records the environment each connection was opened with, which is where the ADDRESS actually takes effect. */
function connectStub() {
  const seen: Array<Record<string, string | undefined>> = [];
  const client = {
    files: {
      listDirectory: async () => [{ path: "src/App.tsx", type: "file", name: "App.tsx" }],
      readFile: async (path: string) => `contents of ${path}`,
    },
    close: async () => {},
  } as unknown as SandboxViewClient;
  return {
    seen,
    connect: async (_id: string, env: Record<string, string | undefined>) => {
      seen.push(env);
      return client;
    },
  };
}

const env = (overrides: Record<string, string | undefined> = {}) => ({
  DF_SANDBOX_ENDPOINT: "127.0.0.1:1111",
  ...overrides,
});

/** A provider that declares exactly one thing: whether and where its sandbox can be observed. */
const declaring = (observe: (() => unknown) | undefined) => (observe === undefined ? {} : { observe });

describe("#793 AC1 - the address comes from the provider, not from the caller", () => {
  it("targets the address the PROVIDER declared, not the one the environment names", async () => {
    const { manager } = managerReturning(["sbx-1"]);
    const { seen, connect } = connectStub();

    const view = await openSandboxView({
      runId: "run-1",
      env: env(),
      manager,
      connect,
      provider: declaring(() => ({ observable: true, address: DECLARED })),
    } as never);

    expect(view.ok).toBe(true);
    // The environment says 1111; the provider says 9999. The provider wins, which is the whole point.
    expect(seen[0]?.DF_SANDBOX_ENDPOINT).toBe(DECLARED);
  });

  it("CONTROL: a different declaration changes the target, so the address is not a coincidence", async () => {
    const { manager } = managerReturning(["sbx-1"]);
    const { seen, connect } = connectStub();

    await openSandboxView({
      runId: "run-1",
      env: env(),
      manager,
      connect,
      provider: declaring(() => ({ observable: true, address: "127.0.0.1:2222" })),
    } as never);

    expect(seen[0]?.DF_SANDBOX_ENDPOINT).toBe("127.0.0.1:2222");
    expect(seen[0]?.DF_SANDBOX_ENDPOINT).not.toBe(DECLARED);
  });
});

describe("#793 AC2 - a provider that cannot be observed reports that", () => {
  it("surfaces the provider's own reason rather than failing silently", async () => {
    const { manager } = managerReturning(["sbx-1"]);
    const { connect } = connectStub();

    const view = await openSandboxView({
      runId: "run-1",
      env: env(),
      manager,
      connect,
      provider: declaring(() => ({
        observable: false,
        reason: "the local driver executes on this filesystem; there is no sandbox to observe",
      })),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.reason).toBe("not-observable");
    expect(view.message).toContain("no sandbox to observe");
  });

  it("says a provider declares no observation capability, rather than assuming one", async () => {
    const { manager } = managerReturning(["sbx-1"]);
    const { connect } = connectStub();

    const view = await openSandboxView({
      runId: "run-1",
      env: env(),
      manager,
      connect,
      provider: declaring(undefined),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.reason).toBe("not-observable");
    expect(view.message).toMatch(/declares no observation capability/);
  });

  it("CONTROL: a provider refusal is NOT reported as 'not-local', which demands a different fix", async () => {
    const { manager } = managerReturning(["sbx-1"]);
    const { connect } = connectStub();

    const view = await openSandboxView({
      runId: "run-1",
      env: env(),
      manager,
      connect,
      provider: declaring(() => ({ observable: false, reason: "nothing to look at" })),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.reason).not.toBe("not-local");
  });

  it("does not contact the sandbox server at all when the provider says there is nothing to observe", async () => {
    const { manager, listSandboxInfos } = managerReturning(["sbx-1"]);
    const { connect } = connectStub();

    await openSandboxView({
      runId: "run-1",
      env: env(),
      manager,
      connect,
      provider: declaring(() => ({ observable: false, reason: "nothing to look at" })),
    } as never);

    expect(listSandboxInfos).not.toHaveBeenCalled();
  });
});

describe("#793 - a provider that refuses to resolve is reported, not thrown", () => {
  it("answers rather than raising when the resolved driver is unsupported", async () => {
    const { manager } = managerReturning(["sbx-1"]);
    const { connect } = connectStub();

    // No provider injected: the view resolves one from the environment, and this driver is not supported.
    const view = await openSandboxView({
      runId: "run-1",
      env: env({ DF_SANDBOX_DRIVER: "not-a-driver" }),
      manager,
      connect,
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.reason).toBe("not-observable");
  });

  it("answers rather than raising when the vault flag and the driver disagree", async () => {
    const { manager } = managerReturning(["sbx-1"]);
    const { connect } = connectStub();

    const view = await openSandboxView({
      runId: "run-1",
      env: env({ DF_SANDBOX_DRIVER: "local", DF_SANDBOX_VAULT_ENABLED: "1" }),
      manager,
      connect,
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.reason).toBe("not-observable");
  });
});

describe("#793 - R1's exposure policy still judges a DECLARED address", () => {
  it("refuses a provider whose sandbox is not on this machine", async () => {
    const { manager } = managerReturning(["sbx-1"]);
    const { connect } = connectStub();

    const view = await openSandboxView({
      runId: "run-1",
      env: env(),
      manager,
      connect,
      provider: declaring(() => ({ observable: true, address: "10.0.0.5:8080" })),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.reason).toBe("not-local");
  });
});

describe("#793 - every in-repo provider ANSWERS, so none of them is silence", () => {
  it("declares that a filesystem provider cannot be observed, with a reason", () => {
    for (const provider of [
      createLocalSandboxProvider(),
      createDryRunSandboxProvider(),
      createRefusingSandboxProvider("the sandbox could not be created"),
    ]) {
      const observation = provider.observe?.();
      expect(observation?.observable, `${provider.driver} must declare observability`).toBe(false);
      expect(observation && "reason" in observation ? observation.reason.length : 0).toBeGreaterThan(0);
    }
  });

  it("declares the address the opensandbox driver actually connects to", () => {
    const provider = createOpenSandboxProvider(
      { DF_SANDBOX_ENDPOINT: "127.0.0.1:7777" } as never,
      {} as never,
    );

    expect(provider.observe?.()).toEqual({ observable: true, address: "127.0.0.1:7777" });
  });

  it("CONTROL: the vendor's declared address follows the environment it was built from", () => {
    // Without this, a declaration hard-coded to the default would satisfy the case above only by accident.
    const other = createOpenSandboxProvider(
      { DF_SANDBOX_ENDPOINT: "127.0.0.1:8888" } as never,
      {} as never,
    );

    expect(other.observe?.()).toEqual({ observable: true, address: "127.0.0.1:8888" });
  });
});

describe("#793 - the caller-side assumption cannot creep back", () => {
  const VIEW_SOURCE = readFileSync("agent/lib/dark-factory/sandbox-view.ts", "utf8");

  it("no longer decides the observation address from the environment", () => {
    // Reading the endpoint here is the assumption R3 removes. A later change must not reintroduce it
    // quietly, which is the failure mode a source guard exists for.
    expect(VIEW_SOURCE).not.toMatch(/const endpoint = env\.DF_SANDBOX_ENDPOINT/);
    expect(VIEW_SOURCE).not.toMatch(/isLocalSandboxEndpoint\(env\./);
  });

  it("asks the seam instead, so the address stays the provider's to declare", () => {
    expect(VIEW_SOURCE).toMatch(/createSandboxProvider\(env\)\.observe\?\.\(\)/);
    // And the declared address is the one it connects with, not merely one it checked.
    expect(VIEW_SOURCE).toMatch(/DF_SANDBOX_ENDPOINT: address/);
  });
});
