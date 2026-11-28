import { describe, expect, it, vi } from "vitest";
import {
  openSandboxView,
  type SandboxManagerLike,
  type SandboxViewClient,
} from "../../agent/lib/dark-factory/sandbox-view";

/**
 * #794 (R4 of #790) - observing a sandbox that is NOT on this laptop.
 *
 * R1 bound the view to loopback, deliberately: exposure defaulting to localhost is epic #790's MUST 2. R4 adds
 * reach without weakening that default, so the widening is an EXPLICIT ACT - the operator names the host in
 * `DF_SANDBOX_VIEW_ALLOWED_HOSTS` - and a name is used rather than a boolean, for the reason `sandbox-provider.ts`
 * already gives about the driver: a boolean can default open, a name cannot.
 *
 * The exposure model is unchanged and is why AC2 holds: the console reads the sandbox SERVER-SIDE through its own
 * authenticated request, so nothing new is exposed to a browser.
 */

const NON_LOOPBACK = "192.168.49.2:18082";

function managerReturning(ids: string[]) {
  const listSandboxInfos = vi.fn(async () => ({ items: ids.map((id) => ({ id })) }));
  return {
    manager: {
      listSandboxInfos,
      killSandbox: async () => {
        throw new Error("the view must never touch the run's sandbox lifecycle");
      },
    } as unknown as SandboxManagerLike,
    listSandboxInfos,
  };
}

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

/** A provider that declares a given address, so the cases are about the POLICY rather than about OpenSandbox. */
const declaring = (address: string) => ({ observe: () => ({ observable: true, address }) });

async function viewFor(
  address: string,
  env: Record<string, string | undefined> = {},
) {
  const { manager } = managerReturning(["sbx-1"]);
  const { seen, connect } = connectStub();
  const view = await openSandboxView({
    runId: "run-1",
    env,
    manager,
    connect,
    provider: declaring(address),
  } as never);
  return { view, seen };
}

describe("#794 AC3 - a non-loopback address is an EXPLICIT act", () => {
  it("refuses it by default, and names the act that would allow it", async () => {
    const { view, seen } = await viewFor(NON_LOOPBACK);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.reason).toBe("not-local");
    // An operator who hits this must be told the act, not just the refusal.
    expect(view.message).toMatch(/DF_SANDBOX_VIEW_ALLOWED_HOSTS/);
    // And nothing was reached: the refusal happens before any connection.
    expect(seen).toHaveLength(0);
  });

  it("serves it once the operator has NAMED that host", async () => {
    const { view, seen } = await viewFor(NON_LOOPBACK, {
      DF_SANDBOX_VIEW_ALLOWED_HOSTS: "192.168.49.2",
    });

    expect(view.ok).toBe(true);
    // Served at the address the PROVIDER declared, not at one the environment substituted.
    expect(seen[0]?.DF_SANDBOX_ENDPOINT).toBe(NON_LOOPBACK);
  });

  it("CONTROL: loopback is still served with no allowlist at all", async () => {
    // The default posture must survive the widening: this is the case that fails if R4 loosens it.
    const { view } = await viewFor("127.0.0.1:18082");

    expect(view.ok).toBe(true);
  });
});

describe("#794 - the allowlist is a list of NAMES, not a switch", () => {
  it("does not admit a different host", async () => {
    const { view } = await viewFor(NON_LOOPBACK, {
      DF_SANDBOX_VIEW_ALLOWED_HOSTS: "10.0.0.5",
    });

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.reason).toBe("not-local");
  });

  it("does not admit a host that merely CONTAINS an allowed one", async () => {
    // A substring or suffix match would serve this; the comparison has to be exact.
    const { view } = await viewFor("evil.example.10.0.0.5:80", {
      DF_SANDBOX_VIEW_ALLOWED_HOSTS: "10.0.0.5",
    });

    expect(view.ok).toBe(false);
  });

  it("does not admit a lookalike of an allowed host", async () => {
    const { view } = await viewFor("10.0.0.5.evil.example:80", {
      DF_SANDBOX_VIEW_ALLOWED_HOSTS: "10.0.0.5",
    });

    expect(view.ok).toBe(false);
  });

  it("does not admit a lookalike of loopback", async () => {
    // `isLocalSandboxEndpoint` already refuses this; the case pins it against a looser R4 policy.
    const { view } = await viewFor("127.0.0.1.evil.example:80");

    expect(view.ok).toBe(false);
  });

  it("matches exactly, tolerating surrounding space and case", async () => {
    const { view } = await viewFor(NON_LOOPBACK, {
      DF_SANDBOX_VIEW_ALLOWED_HOSTS: " 10.0.0.5 , 192.168.49.2 ",
    });

    expect(view.ok).toBe(true);
  });
});
