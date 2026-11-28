import { describe, expect, it } from "vitest";
import { renderVisibilityLine, runVisibilityFor } from "../../agent/lib/dark-factory/run-history";

/**
 * #792 (R2 of #790) - the run report says what was observable.
 *
 * The run report is the persisted `RunSummary`, and `latencyMs` already documents the convention this needs:
 * "Absent unless actually measured; explicit zero remains a measurement". So a run that never had a sandbox
 * records `observed: false` - a measurement - rather than silence, which is the state R1 leaves behind.
 *
 * The reason is DERIVED from the facts rather than passed in, so a caller cannot describe a run as released
 * while handing it no release time.
 */

describe("#792 - what the run report says about observability", () => {
  it("SAYS SO when the run never had a sandbox, rather than staying silent", () => {
    const visibility = runVisibilityFor({ observable: false });

    expect(visibility.observed).toBe(false);
    expect(visibility.reason).toBe("never-observed");
    // A run that was never observable has no times to report, and inventing them would be a false record.
    expect(visibility.observableAt).toBeUndefined();
    expect(visibility.releasedAt).toBeUndefined();
  });

  it("reports an observable sandbox, and that it has not been released yet", () => {
    const visibility = runVisibilityFor({ observable: true, observableAt: "2026-11-28T10:00:00.000Z" });

    expect(visibility.observed).toBe(true);
    expect(visibility.observableAt).toBe("2026-11-28T10:00:00.000Z");
    expect(visibility.reason).toBe("sandbox-ready");
    expect(visibility.releasedAt).toBeUndefined();
  });

  it("reports the release, with the time it happened", () => {
    const visibility = runVisibilityFor({
      observable: true,
      observableAt: "2026-11-28T10:00:00.000Z",
      releasedAt: "2026-11-28T10:07:30.000Z",
    });

    expect(visibility.observed).toBe(true);
    expect(visibility.observableAt).toBe("2026-11-28T10:00:00.000Z");
    expect(visibility.releasedAt).toBe("2026-11-28T10:07:30.000Z");
    expect(visibility.reason).toBe("run-finished");
  });

  it("CONTROL: the never-observed report is not the same shape as an observed one", () => {
    // Without this, a builder that returned one shape for every input would satisfy the cases above.
    const never = runVisibilityFor({ observable: false });
    const live = runVisibilityFor({ observable: true, observableAt: "2026-11-28T10:00:00.000Z" });

    expect(never).not.toEqual(live);
    expect(never.observed).not.toBe(live.observed);
    expect(never.reason).not.toBe(live.reason);
  });

  it("cannot describe a run as released without a release time", () => {
    // The reason is derived from the facts, so this pairing is unrepresentable rather than merely discouraged.
    const visibility = runVisibilityFor({ observable: true, observableAt: "2026-11-28T10:00:00.000Z" });
    expect(visibility.reason === "run-finished").toBe(visibility.releasedAt !== undefined);
  });
});

describe("#792 - the line a reader is shown", () => {
  it("says the run had no sandbox to look at, rather than nothing at all", () => {
    const line = renderVisibilityLine(runVisibilityFor({ observable: false }));

    expect(line).toMatch(/no sandbox/i);
  });

  it("reports a live sandbox as observable", () => {
    const line = renderVisibilityLine(
      runVisibilityFor({ observable: true, observableAt: "2026-11-28T10:00:00.000Z" }),
    );

    expect(line).toMatch(/observable/i);
    expect(line).toContain("2026-11-28T10:00:00.000Z");
    expect(line).not.toMatch(/released/i);
  });

  it("reports the release with the time it happened", () => {
    const line = renderVisibilityLine(
      runVisibilityFor({
        observable: true,
        observableAt: "2026-11-28T10:00:00.000Z",
        releasedAt: "2026-11-28T10:07:30.000Z",
      }),
    );

    expect(line).toMatch(/released/i);
    expect(line).toContain("2026-11-28T10:07:30.000Z");
  });

  it("CONTROL: the never-observable line is not the same as a live one", () => {
    // Without this, a renderer that returned one sentence for everything would satisfy the cases above.
    const never = renderVisibilityLine(runVisibilityFor({ observable: false }));
    const live = renderVisibilityLine(
      runVisibilityFor({ observable: true, observableAt: "2026-11-28T10:00:00.000Z" }),
    );

    expect(never).not.toBe(live);
  });
});
