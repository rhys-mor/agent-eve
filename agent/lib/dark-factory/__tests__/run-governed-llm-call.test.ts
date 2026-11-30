import { runGovernedLlmCall } from "../governed-llm-call";

describe("runGovernedLlmCall – governor refusal handling", () => {
  // A minimal mock of the CostGovernor interface that forces a refusal.
  const mockGovernor = {
    async admit() {
      return {
        admitted: false,
        reason: "budget_unavailable",
        error: undefined,
        reservationId: undefined,
      };
    },
    async settle() {
      // No‑op – settlement is never reached on refusal.
    },
  } as any;

  it("throws a MODEL_SELECTION_FAILED error with the refusal reason", async () => {
    await expect(
      runGovernedLlmCall({
        governor: mockGovernor,
        category: "completion" as any,
        model: "gpt-4",
        inputTokens: 10,
        outputTokens: 10,
        run: async () => "should not be called",
      })
    ).rejects.toMatchObject({
      message: expect.stringContaining("MODEL_SELECTION_FAILED"),
      code: "MODEL_SELECTION_FAILED",
      reason: "budget_unavailable",
    });
  });
});