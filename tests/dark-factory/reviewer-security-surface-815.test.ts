/**
 * #815 - the role's runtime surface, exercised rather than merely present.
 *
 * The persona test asserts what the instructions SAY and the wiring test asserts the reporting shape; this one
 * runs the parts that only exist at runtime, because the coverage ratchet is right to refuse a new module that
 * nothing executes. Three things are worth covering in their own right:
 *
 *  1. the agent module builds (a lazy client, a cost gate, and the two `defineAgent` branches);
 *  2. the reader RETURNS a refusal instead of throwing when there is nothing to read - that is the reviewer's
 *     fail-direction in code, and a reviewer that throws cannot report "I could not assess this"; and
 *  3. the reporting tool renders a finding end to end.
 */
import { describe, expect, it } from "vitest";

/** The tool config's `execute`, however `defineTool` wraps it. */
const executeOf = (tool: unknown): ((input: never) => Promise<unknown>) => {
  const candidate = tool as { execute?: unknown; default?: { execute?: unknown } };
  const fn = candidate.execute ?? candidate.default?.execute;
  if (typeof fn !== "function") throw new Error("the tool exposes no execute()");
  return fn as (input: never) => Promise<unknown>;
};

describe("#815 the role builds", () => {
  it("wires a description, a model and a cost gate without a live model call", async () => {
    // The client is built on first use (#373) and reads the key at that moment, so a placeholder keeps the
    // module from capturing an empty key while nothing here reaches the network.
    process.env.OPENROUTER_API_KEY ??= "not-used-in-this-test";
    const mod = await import("../../agent/subagents/reviewer-security/agent");
    expect(mod.default).toBeDefined();
  });
});

describe("#815 the reader refuses rather than throwing", () => {
  it("returns a refusal when no sandbox is observable, so the reviewer can report it", async () => {
    const tool = (await import("../../agent/subagents/reviewer-security/tools/read_revision")).default;
    const result = (await executeOf(tool)({ runId: "815-no-such-run" } as never)) as {
      readable: boolean;
      reason?: string;
      message?: string;
    };
    // The point is the SHAPE: a structured refusal the reviewer must report, never an exception that would
    // read as "nothing found".
    expect(result.readable).toBe(false);
    expect(typeof (result.reason ?? result.message)).toBe("string");
  }, 30_000);
});

describe("#815 the reporting tool renders end to end", () => {
  it("returns the rendered finding", async () => {
    const tool = (await import("../../agent/subagents/reviewer-security/tools/report_finding")).default;
    const result = (await executeOf(tool)({
      finding: "an unvalidated redirect",
      severity: "advisory",
      cause: "the target is taken from the request",
      owner: "agent",
      location: "src/router.js:19",
    } as never)) as { reported: boolean; finding: string };
    expect(result.reported).toBe(true);
    expect(result.finding).toContain("unvalidated redirect");
    expect(result.finding).toContain("src/router.js:19");
  });
});
