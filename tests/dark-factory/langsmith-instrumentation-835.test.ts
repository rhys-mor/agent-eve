/**
 * #835 - the LangSmith destination, and the one property that must hold.
 *
 * A tracing misconfiguration must not become a run failure: with no key the destination declares NOTHING, so
 * tracing is off and a run behaves exactly as it does today. That is acceptance criterion 4, and it is the
 * reason this file asserts the DECLARATION rather than the exporter's behaviour - what matters is that an
 * unconfigured environment is a genuine no-op rather than a throw at import.
 *
 * The configured case constructs the exporter but sends nothing: construction reads environment and builds a
 * client, so no network is touched and no credential is real.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { isOtelIntegration } from "eve/instrumentation/otel";

/** Load the destination with LANGSMITH_API_KEY set exactly as given (undefined = absent). */
async function load(key: string | undefined): Promise<unknown> {
  vi.resetModules();
  if (key === undefined) delete process.env.LANGSMITH_API_KEY;
  else process.env.LANGSMITH_API_KEY = key;
  const mod = await import("../../agent/instrumentation/langsmith");
  return mod.default;
}

afterEach(() => {
  delete process.env.LANGSMITH_API_KEY;
  vi.resetModules();
});

describe("#835 the LangSmith destination", () => {
  it("declares a destination when a key is configured", async () => {
    const destination = await load("lsv2_pt_" + "0".repeat(24));
    expect(isOtelIntegration(destination)).toBe(true);
  });

  it("declares NOTHING with no key, so a tracing misconfiguration cannot fail a run", async () => {
    const destination = await load(undefined);
    expect(isOtelIntegration(destination)).toBe(false);
  });

  it("treats a blank key as unconfigured, not as configured with an empty value", async () => {
    const destination = await load("   ");
    expect(isOtelIntegration(destination)).toBe(false);
  });

  it("does not record model inputs or outputs - metadata only", async () => {
    // eve's defaults, asserted here because content in a trace is a data-egress decision rather than a toggle:
    // a run's inputs are an operator's source, their issue bodies, and values the reviewers read.
    const destination = (await load("lsv2_pt_" + "0".repeat(24))) as { recordInputs?: boolean; recordOutputs?: boolean };
    expect(destination.recordInputs ?? false).toBe(false);
    expect(destination.recordOutputs ?? false).toBe(false);
  });
});
