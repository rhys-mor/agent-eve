/**
 * #838 — a refusal is narrated, so the deployed path can be read with a grep.
 *
 * `cost-gate.ts` logs one line per refusal (#458): "THIS is the surface that makes the next incident a log
 * grep instead of a database query". Nothing asserted that line, so it could be edited away without a test
 * noticing - which would put #838's AC1 back where it started.
 *
 * The assertion describes behaviour that already exists, so it passes on its first run by design. It is pinned
 * by mutating the narration and requiring this file to flip; an assertion about existing behaviour proves it
 * reads something only when breaking the behaviour breaks the assertion.
 */

import { describe, expect, it } from "vitest";

import { createCostGate } from "../../agent/lib/dark-factory/cost-gate";

/** A governor whose every decision is a refusal, so the gate narrates and throws deterministically. */
function refusingGovernor(reason: string) {
  return {
    admit: async () => ({
      allowed: false,
      reason,
      period: "2026-11",
      error: "cap reached",
    }),
  } as never;
}

describe("#838 a refusal is narrated, so the deployed path can be read with a grep", () => {
  it("logs one line naming the category, period, reason and the store's own error", async () => {
    const logged: string[] = [];
    const gate = createCostGate({
      env: {},
      model: "deepseek/deepseek-pro-latest",
      inputTokens: 100,
      category: "developer",
      governor: refusingGovernor("budget_exceeded"),
      log: (message: string) => logged.push(message),
    });

    await expect(gate?.admit()).rejects.toThrow();

    expect(logged).toHaveLength(1);
    const line = logged[0];
    expect(line).toContain("[dark-factory] cost gate refused the call");
    expect(line).toContain("category=developer");
    expect(line).toContain("period=2026-11");
    // the whole point of the line: the reason is readable without querying the budget store
    expect(line).toContain("reason=budget_exceeded");
    expect(line).toContain('store="cap reached"');
  });
});
