import { createWorkspaceTools } from "./developer-agent";
import type { SandboxProvider } from "./sandbox";

/**
 * #280 (R1) — the local adapter, which must reproduce today's behaviour EXACTLY.
 *
 * It delegates to `createWorkspaceTools` rather than reimplementing it, so every existing guard
 * (path traversal, symlink containment, extension allowlist, test-command allowlist) keeps running
 * unchanged, and there is no second implementation to drift from the first.
 */
export function createLocalSandboxProvider(): SandboxProvider {
  return {
    driver: "local",
    isolated: false,
    create: (workspaceDir: string) => createWorkspaceTools(workspaceDir),
    // #793 (R3 of #790): the local driver executes on THIS filesystem, so there is no sandbox for a view to
    // read. Declared here rather than left for the caller to infer from an endpoint it would have to read
    // itself - which is the caller-side assumption R3 removes.
    observe: () => ({
      observable: false,
      reason: "the local driver executes on this filesystem; there is no sandbox to observe",
    }),
  };
}
