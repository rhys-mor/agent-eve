/**
 * #835 - the runner's tracing bootstrap, and the property that must hold.
 *
 * A tracing misconfiguration must never fail a run: with no key, nothing is registered and a run behaves exactly
 * as it does today. That is acceptance criterion 4 on this second surface, and it is asserted rather than assumed.
 *
 * The configured path is deliberately NOT exercised here: it calls the AI SDK's global registration and hands
 * LangSmith a client, so asserting it would need a real key and a network. What is asserted is the decision -
 * whether this process should trace at all - which is the part that has been wrong before.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { bootstrapRunnerTelemetry, telemetryConfigured } from "../../agent/lib/instrumentation/runner-telemetry";

afterEach(() => {
  delete process.env.LANGSMITH_API_KEY;
  vi.resetModules();
});

describe("#835 the runner traces only when it is configured to", () => {
  it("registers nothing with no key, so a tracing misconfiguration cannot fail a run", () => {
    expect(telemetryConfigured({})).toBe(false);
    expect(bootstrapRunnerTelemetry({})).toBe(false);
    expect(telemetryConfigured({ LANGSMITH_API_KEY: "" })).toBe(false);
    expect(bootstrapRunnerTelemetry({ LANGSMITH_API_KEY: "" })).toBe(false);
  });

  it("treats a blank key as unconfigured rather than as configured with an empty value", () => {
    expect(telemetryConfigured({ LANGSMITH_API_KEY: "   " })).toBe(false);
    expect(bootstrapRunnerTelemetry({ LANGSMITH_API_KEY: "   " })).toBe(false);
  });

  it("reports itself configured when a key is present, without registering anything for an empty env", () => {
    // the pure decision, which is what the runner logs; the registration itself needs a real destination
    expect(telemetryConfigured({ LANGSMITH_API_KEY: "lsv2_pt_" + "0".repeat(24) })).toBe(true);
  });
});

describe("#835 the configured path registers exactly once, with the content policy", () => {
  it("hands the AI SDK a destination when a key is present", async () => {
    const register = vi.fn();
    const seen: unknown[] = [];
    vi.doMock("ai", () => ({ registerTelemetry: register }));
    vi.doMock("langsmith/experimental/vercel", () => ({
      LangSmithTelemetry: (config: unknown) => {
        seen.push(config);
        return { config };
      },
    }));
    vi.resetModules();
    const mod = await import("../../agent/lib/instrumentation/runner-telemetry");
    const enabled = mod.bootstrapRunnerTelemetry({ LANGSMITH_API_KEY: "lsv2_pt_" + "0".repeat(24) });

    expect(enabled).toBe(true);
    expect(register).toHaveBeenCalledTimes(1);
    // the policy travels with the registration, so an empty transform is what the destination receives
    const config = seen[0] as Record<string, (...args: unknown[]) => unknown>;
    expect(config.processChildLLMRunInputs({ any: "content" })).toEqual({});
    expect(config.processChildLLMRunOutputs({ any: "content" })).toEqual({});
    vi.doUnmock("ai");
    vi.doUnmock("langsmith/experimental/vercel");
  });
});
