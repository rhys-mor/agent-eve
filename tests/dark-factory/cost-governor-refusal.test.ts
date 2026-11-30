import { describe, expect, it } from "vitest";
import { CostRefusedError } from "../../agent/lib/dark-factory/cost-governor";
import { createCostGovernor } from "../../agent/lib/dark-factory/cost-governor";
import { createInMemoryBudgetStore } from "../../agent/lib/dark-factory/cost-budget-store-in-memory";

describe("CostGovernor refusal reason propagation", () => {
  it("exposes budget_exceeded as a CostRefusedError", async () => {
    // Set up a store with a tiny budget so the first reservation exceeds it.
    const store = createInMemoryBudgetStore();
    await store.ensureBudget("2026-01", "orchestrator", 0.01); // $0.01 cap

    const governor = createCostGovernor(store, {
      DF_COST_BUDGET_ORCHESTRATOR_USD: "0.01",
    });

    // Attempt a call that will exceed the tiny cap.
    await expect(
      governor.admit({
        category: "orchestrator",
        model: "gpt-4o-mini",
        inputTokens: 10,
        outputTokens: 10,
      })
    ).resolves.toMatchObject({
      admitted: false,
      reason: "budget_exceeded",
    });

    // The higher‑level runModel should surface the same reason.
    const mockModel = {
      async call() {
        return "ok";
      },
    } as any;

    await expect(
      import("../../agent/lib/dark-factory/governed-model").then(m => m.runModel({
        governor,
        model: mockModel,
        input: {
          category: "orchestrator",
          model: "gpt-4o-mini",
          inputTokens: 10,
          outputTokens: 10,
        },
      }))
    ).rejects.toBeInstanceOf(CostRefusedError);
  });
});