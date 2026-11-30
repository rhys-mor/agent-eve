/**
 * #814 - the Code Reviewer's reporting shape, its read-only surface, and the seam AC3 demands.
 *
 * AC3 is why this file exists in this form: the role must be drivable with a FAKE sandbox reader, needing
 * neither a live sandbox nor a credential. So the reading logic takes #790 R1's structural slice as a
 * parameter, and the tests below drive that function with an object literal. No sandbox is constructed, no
 * run id is resolved, and nothing here reads a credential.
 *
 * The shape is a schema rather than a request in prose, so "cause and owner are named" (#743) is enforced at
 * the boundary, and finding text passes through the redactor built for R4b-i - output hygiene, which applies
 * to every reviewer's output regardless of which lens produced it.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { WorkspaceReader } from "../../agent/lib/dark-factory/sandbox-view";
import { findingSchema, renderFinding } from "../../agent/subagents/reviewer-code/tools/report_finding";
import { readRevision } from "../../agent/subagents/reviewer-code/tools/read_revision";

const ROLE = join(process.cwd(), "agent", "subagents", "reviewer-code");
const TOOLS = join(ROLE, "tools");

/** A fake over R1's structural slice: no sandbox, no run, no credential. */
function fakeReader(files: Record<string, string>): WorkspaceReader {
  return {
    files: {
      listDirectory: async ({ path }: { path: string; depth?: number }) =>
        Object.keys(files)
          .filter((f) => f.startsWith(path))
          .map((f) => ({ path: f })),
      readFile: async (path: string) => files[path],
    },
  };
}

describe("#814 the role is drivable with a fake reader", () => {
  it("lists the revision through the injected slice, with no sandbox involved", async () => {
    const reader = fakeReader({ "/workspace/src/App.jsx": "export default function App() {}" });
    const result = await readRevision(reader, { workspace: "/workspace" });
    expect(result.readable).toBe(true);
    if (!result.readable) return;
    expect(result.entries).toContain("/workspace/src/App.jsx");
  });

  it("reads a file's contents through the injected slice", async () => {
    const reader = fakeReader({ "/workspace/src/App.jsx": "export default function App() {}" });
    const result = await readRevision(reader, { workspace: "/workspace", path: "/workspace/src/App.jsx" });
    expect(result.readable).toBe(true);
    if (!result.readable) return;
    expect(result.contents).toContain("export default function App");
  });

  it("returns a refusal, not a throw, when the slice cannot read the path", async () => {
    const reader: WorkspaceReader = {
      files: {
        listDirectory: async () => [],
        readFile: async () => {
          throw new Error("no such file");
        },
      },
    };
    const result = await readRevision(reader, { workspace: "/workspace", path: "/workspace/gone.ts" });
    expect(result.readable).toBe(false);
    if (result.readable) return;
    expect(typeof result.message).toBe("string");
  });
});

describe("#814 the reporting shape is enforced, not requested", () => {
  it("accepts a well-formed finding naming cause and owner", () => {
    const result = findingSchema.safeParse({
      finding: "the empty state is unreachable",
      severity: "advisory",
      cause: "the branch returns early before the list can be empty",
      owner: "agent",
      location: "src/App.jsx:88",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a finding that names no cause or no owner", () => {
    const base = { finding: "x", severity: "blocking", location: "a:1" };
    expect(findingSchema.safeParse({ ...base, owner: "agent" }).success).toBe(false);
    expect(findingSchema.safeParse({ ...base, cause: "why" }).success).toBe(false);
  });

  it("rejects a severity outside blocking / advisory", () => {
    expect(
      findingSchema.safeParse({ finding: "x", severity: "major", cause: "y", owner: "agent", location: "a:1" })
        .success,
    ).toBe(false);
  });
});

describe("#814 a finding never discloses a credential it happened to read", () => {
  const SECRET = "sk-live-abcdef0123456789";

  it("replaces a configured credential value with a marker, naming only the location", () => {
    const rendered = renderFinding(
      {
        finding: `the provider is constructed inline with the token ${SECRET}`,
        severity: "advisory",
        cause: "the value is written at the call site rather than read from configuration",
        owner: "agent",
        location: "src/client.js:12",
      },
      { OPEN_SANDBOX_API_KEY: SECRET },
    );
    expect(rendered).toContain("src/client.js:12");
    expect(rendered).not.toContain(SECRET);
    expect(rendered).toContain("[redacted]");
  });
  it("redacts nothing when no credential is configured (an empty value would match everywhere)", () => {
    const rendered = renderFinding(
      {
        finding: "the empty state is unreachable",
        severity: "advisory",
        cause: "the branch returns early before the list can be empty",
        owner: "agent",
        location: "src/App.jsx:88",
      },
      {},
    );
    expect(rendered).toContain("the empty state is unreachable");
    expect(rendered).not.toContain("[redacted]");
  });

});

describe("#814 the role cannot mutate the revision it reads", () => {
  it("ships only read and report tools - no write or exec surface", () => {
    const files = readdirSync(TOOLS).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file, `a mutation-shaped tool name: ${file}`).not.toMatch(
        /^(write|exec|run|delete|patch|apply|create|edit|move|remove|rename)_/,
      );
    }
  });

  it("names no write, exec or filesystem-mutation API in any tool source", () => {
    const forbidden = /\b(writeFile|appendFile|unlink|rmSync|rm\(|mkdir|rename|chmod|execSync|spawnSync|spawn\()/;
    for (const file of readdirSync(TOOLS).filter((f) => f.endsWith(".ts"))) {
      const source = readFileSync(join(TOOLS, file), "utf8");
      expect(source, `${file} reaches a mutation API`).not.toMatch(forbidden);
    }
  });

  it("takes R1's structural read-only slice, which has no write path at all", () => {
    const source = readFileSync(join(TOOLS, "read_revision.ts"), "utf8");
    expect(source).toMatch(/WorkspaceReader|sandbox-view/);
  });
});
