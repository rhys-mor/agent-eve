/**
 * #815 - the Security Guard's REPORTING surface: the shape it must emit, and the one rule its own output obeys.
 *
 * Two properties are structural rather than prompt-level, which is why they are asserted here:
 *
 *  1. the reporting shape (#743: finding + severity + cause + owner) is a schema, so "cause and owner are named"
 *     is enforced at the boundary instead of hoped for in prose; and
 *  2. finding text passes through the redactor built for R4b-i, because a security reviewer's output is itself a
 *     security surface - a finding that quotes the secret it found discloses it to everyone who reads the review.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { findingSchema, renderFinding } from "../../agent/subagents/reviewer-security/tools/report_finding";

const ROLE = join(process.cwd(), "agent", "subagents", "reviewer-security");
const TOOLS = join(ROLE, "tools");

describe("#815 the reporting shape is enforced, not requested", () => {
  it("accepts a well-formed finding naming cause and owner", () => {
    const result = findingSchema.safeParse({
      finding: "user input reaches a shell command",
      severity: "blocking",
      cause: "the value is interpolated into exec()",
      owner: "agent",
      location: "src/run.js:42",
    });
    expect(result.success).toBe(true);
  });

  it("rejects a finding that names no cause or no owner - the two fields #743 added", () => {
    const base = { finding: "x", severity: "blocking", location: "a:1" };
    expect(findingSchema.safeParse({ ...base, owner: "agent" }).success).toBe(false);
    expect(findingSchema.safeParse({ ...base, cause: "why" }).success).toBe(false);
  });

  it("rejects a severity outside blocking / advisory", () => {
    expect(
      findingSchema.safeParse({ finding: "x", severity: "critical", cause: "y", owner: "agent", location: "a:1" })
        .success,
    ).toBe(false);
  });

  it("requires a location, because 'somewhere in the code' is not actionable", () => {
    const result = findingSchema.safeParse({
      finding: "x",
      severity: "advisory",
      cause: "y",
      owner: "agent",
    });
    expect(result.success).toBe(false);
  });
});

describe("#815 a finding never discloses the credential it found", () => {
  const SECRET = "sk-live-abcdef0123456789";

  it("replaces a configured credential value with a marker, naming only the location", () => {
    const rendered = renderFinding(
      {
        finding: `hard-coded token ${SECRET} in source`,
        severity: "blocking",
        cause: "the value is written into the file rather than read from the environment",
        owner: "agent",
        location: "src/config.js:7",
      },
      { OPEN_SANDBOX_API_KEY: SECRET },
    );
    expect(rendered).not.toContain(SECRET);
    expect(rendered).toContain("[redacted]");
    // The location survives: the finding is still actionable.
    expect(rendered).toContain("src/config.js:7");
  });

  it("leaves a finding with no credential in it untouched", () => {
    const rendered = renderFinding(
      {
        finding: "unvalidated redirect",
        severity: "advisory",
        cause: "the next parameter is used without an allow-list",
        owner: "agent",
        location: "src/router.js:19",
      },
      { OPEN_SANDBOX_API_KEY: SECRET },
    );
    expect(rendered).toContain("unvalidated redirect");
    expect(rendered).not.toContain("[redacted]");
  });

  it("redacts with no credential configured without corrupting the text (an empty value matches everywhere)", () => {
    const rendered = renderFinding(
      { finding: "clean", severity: "advisory", cause: "c", owner: "agent", location: "l:1" },
      {},
    );
    expect(rendered).toContain("clean");
    expect(rendered).not.toContain("[redacted]");
  });
});

describe("#815 the role cannot mutate the revision it reads", () => {
  it("ships only read and report tools - no write or exec surface", () => {
    const files = readdirSync(TOOLS).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(file, `a mutation-shaped tool name: ${file}`).not.toMatch(
        /^(write|exec|run|delete|patch|apply|create|edit|move|remove|rename)_/,
      );
    }
  });

  it("names no write, exec or filesystem-mutation API anywhere in the tool sources", () => {
    const forbidden = /\b(writeFile|appendFile|unlink|rmSync|rm\(|mkdir|rename|chmod|execSync|spawnSync|spawn\()/;
    for (const file of readdirSync(TOOLS).filter((f) => f.endsWith(".ts"))) {
      const source = readFileSync(join(TOOLS, file), "utf8");
      expect(source, `${file} reaches a mutation API`).not.toMatch(forbidden);
    }
  });

  it("reads through R1's read-only workspace reader, which has no write path at all", () => {
    const source = readFileSync(join(TOOLS, "read_revision.ts"), "utf8");
    expect(source).toMatch(/sandbox-view/);
  });
});
