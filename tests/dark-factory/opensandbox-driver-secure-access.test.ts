import { describe, expect, it } from "vitest";
import {
  createOpenSandboxProvider,
  type SandboxCreateSpec,
} from "../../agent/lib/dark-factory/opensandbox-driver";

/**
 * #823 — the env-gated `secureAccess` create option.
 *
 * The gateway's `[ingress.secure_access]` uses server-signed OSEP-0011 route tokens, so the CLIENT holds no
 * key (see #822, and #821 which removed the wrong static-header approach). The one client-side thing a
 * gateway-mode deployment needs is for the sandbox to be created with `secureAccess: true`, so the server
 * issues an endpoint that requires those secure headers (models/sandboxes.ts:508).
 *
 * It is OPT-IN and default OFF: unset ⇒ the create spec is unchanged.
 */
describe("#823 secureAccess create option", () => {
  it("threads secureAccess into the create spec when DF_SANDBOX_SECURE_ACCESS is set", async () => {
    let captured: SandboxCreateSpec | undefined;
    const provider = createOpenSandboxProvider(
      { DF_SANDBOX_EGRESS_ALLOW: "gw.example", DF_SANDBOX_SECURE_ACCESS: "1" },
      {
        createSandbox: async (spec) => {
          captured = spec;
          return {
            id: "sb-1",
            commands: {
              run: async () => ({
                exitCode: 0,
                logs: { stdout: [], stderr: [] },
              }),
            },
            files: {
              readFile: async () => "",
              writeFiles: async () => {},
              listDirectory: async () => [],
            },
            kill: async () => {},
            close: async () => {},
          };
        },
      },
    );
    // Force lazy creation by touching the sandbox.
    await provider.create("/workspace").readFile("a.ts");
    expect(captured?.secureAccess).toBe(true);
  });

  it("CONTROL: leaves secureAccess unset when the flag is absent, so create is unchanged", async () => {
    let captured: SandboxCreateSpec | undefined;
    const provider = createOpenSandboxProvider(
      { DF_SANDBOX_EGRESS_ALLOW: "gw.example" },
      {
        createSandbox: async (spec) => {
          captured = spec;
          return {
            id: "sb-1",
            commands: {
              run: async () => ({
                exitCode: 0,
                logs: { stdout: [], stderr: [] },
              }),
            },
            files: {
              readFile: async () => "",
              writeFiles: async () => {},
              listDirectory: async () => [],
            },
            kill: async () => {},
            close: async () => {},
          };
        },
      },
    );
    await provider.create("/workspace").readFile("a.ts");
    expect(captured?.secureAccess).toBe(undefined);
  });
});
