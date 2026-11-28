import { describe, expect, it } from "vitest";
import { visibilityEvent, type ProvisionStep } from "../../agent/lib/dark-factory/sandbox-events";

/**
 * #792 (R2 of #790) - the run reports what was observable.
 *
 * The epic's constraint is that visibility reports through `sandbox-events.ts` rather than inventing a second
 * surface, so the vocabulary lives in one place: a consumer that already renders sandbox lifecycle events
 * renders these without a new contract.
 *
 * The reason set is CLOSED on purpose. `never-observed` is a reason rather than silence, because the state R1
 * leaves behind is indistinguishable from a run that was never recorded - and "nobody could look" must not
 * read the same as "nothing was written down".
 */

describe("#792 - the visibility event a consumer renders", () => {
  it("reports an observable sandbox under the existing step contract", () => {
    const event = visibilityEvent({ reason: "sandbox-ready" });

    expect(event.step).toBe("observe");
    expect(event.phase).toBe("success");
    expect(event.reason).toBe("sandbox-ready");
    expect(event.message.length).toBeGreaterThan(0);
    // The step must be one the documented union carries, or a consumer branching on it cannot render it.
    const steps: ProvisionStep[] = ["observe"];
    expect(steps).toContain(event.step as ProvisionStep);
  });

  it("reports the release with the reason it ended", () => {
    const event = visibilityEvent({ reason: "run-finished" });

    expect(event.step).toBe("observe");
    expect(event.reason).toBe("run-finished");
    // A release is the END of observability: it is not reported as a failure, and not as a start.
    expect(event.phase).not.toBe("failure");
    expect(event.phase).not.toBe("start");
  });

  it("SAYS SO when the run could never be observed, rather than staying silent", () => {
    const event = visibilityEvent({ reason: "never-observed" });

    expect(event.step).toBe("observe");
    expect(event.phase).toBe("skip");
    expect(event.reason).toBe("never-observed");
    expect(event.message).toMatch(/not observed|never/i);
  });

  it("CONTROL: the observable case is not a skip, so the skip above is not vacuous", () => {
    // Without this, an implementation that answered `skip` for everything would satisfy the case above.
    expect(visibilityEvent({ reason: "sandbox-ready" }).phase).not.toBe("skip");
    expect(visibilityEvent({ reason: "run-finished" }).phase).not.toBe("skip");
  });

  it("carries no exit code, because it is not a terminal event", () => {
    for (const reason of ["sandbox-ready", "run-finished", "never-observed"] as const) {
      expect(visibilityEvent({ reason }).exitCode).toBeUndefined();
    }
  });
});
