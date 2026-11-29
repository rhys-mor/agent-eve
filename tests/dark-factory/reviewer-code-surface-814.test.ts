/**
 * #814 - the role's runtime surface, exercised rather than merely present.
 *
 * The persona suite asserts what the instructions SAY and the wiring suite asserts the shape; this one runs the
 * parts that only exist at runtime, because the coverage ratchet is right to refuse a new module nothing
 * executes. It is deliberately built up front rather than after the ratchet asks.
 */
import { describe, expect, it } from "vitest";

/** The tool config's `execute`, however `defineTool` wraps it. */
const executeOf = (tool: unknown): ((input: never) => Promise<unknown>) => {
  const candidate = tool as { execute?: unknown; default?: { execute?: unknown } };
  const fn = candidate.execute ?? candidate.default?.execute;
  if (typeof fn !== "function") throw new Error("the tool exposes no execute()");
  return fn as (input: never) => Promise<unknown>;
};

describe("#814 the role builds", () => {
  it("wires a description, a model and a cost gate without a live model call", async () => {
    // The client is built on first use (#373), so a placeholder keeps the module from capturing an empty key
    // while nothing here reaches the network.
    process.env.OPENROUTER_API_KEY ??= "not-used-in-this-test";
    const mod = await import("../../agent/subagents/reviewer-code/agent");
    expect(mod.default).toBeDefined();
  });
});

describe("#814 the read tool refuses rather than throwing", () => {
  it("returns a refusal when no sandbox is observable, so the reviewer can report it", async () => {
    const tool = (await import("../../agent/subagents/reviewer-code/tools/read_revision")).default;
    const result = (await executeOf(tool)({ runId: "814-no-such-run" } as never)) as {
      readable: boolean;
      reason?: string;
      message?: string;
    };
    expect(result.readable).toBe(false);
    expect(typeof (result.reason ?? result.message)).toBe("string");
  }, 30_000);
});

describe("#814 the reporting tool renders end to end", () => {
  it("returns the rendered finding", async () => {
    const tool = (await import("../../agent/subagents/reviewer-code/tools/report_finding")).default;
    const result = (await executeOf(tool)({
      finding: "the empty state is unreachable",
      severity: "advisory",
      cause: "the branch returns early before the list can be empty",
      owner: "agent",
      location: "src/App.jsx:88",
    } as never)) as { reported: boolean; finding: string };
    expect(result.reported).toBe(true);
    expect(result.finding).toContain("the empty state is unreachable");
    expect(result.finding).toContain("src/App.jsx:88");
  });
});
