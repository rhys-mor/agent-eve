import { describe, expect, it } from "vitest";
import { recordExecutedTestResults } from "../../scripts/dark-factory-runner";

/**
 * #764 - REPLACES `runner-step5-969.test.ts`, whose three cases pinned the behaviour this change removes. That file
 * asserted that `recordPassingTestResults` "records a passing result for each mapped AC when the map is present" - a
 * PASSING result for criteria the PLAN named, taken from the plan itself.
 *
 * That assertion is inverted here rather than deleted, because it is the mechanism by which a `done` verdict
 * certified criteria whose tests were never written: WebFeedPOC#269 certified three criteria while `src/App.test.jsx`
 * was never authored, and none of the three certified names matches any of that file's 14 real cases.
 *
 * The evidence now comes from the run's own OUTPUT. The two tolerance cases the old file carried (a missing or null
 * `acceptanceCriteriaMap`) survive in substance on a stronger footing: the new function does not read the plan at
 * all, so that shape is structurally irrelevant rather than tolerated by a guard.
 */

type Captured = { testFile: string; testCaseName: string; passed: boolean }[];

/** A grouped run, in the shape real output actually has: a file header, then its cases. */
const GROUPED_RUN = ` ✓ tests/a.test.ts (2 tests) 12ms
   ✓ a passes
   × b fails`;

describe("recordExecutedTestResults (#764, replacing #503 AC4)", () => {
  it("REVERSED: a plan's map alone earns nothing - the run's output is the evidence", () => {
    // The case that used to assert two synthesized passes. An empty output records nothing, however many criteria
    // the plan mapped.
    const captured: Captured = [];

    recordExecutedTestResults("", captured);

    expect(captured).toEqual([]);
  });

  it("records the cases the OUTPUT reported, each against the file it ran in", () => {
    const captured: Captured = [];

    recordExecutedTestResults(GROUPED_RUN, captured);

    expect(captured).toEqual([
      { testFile: "tests/a.test.ts", testCaseName: "a passes", passed: true },
      // A red run is evidence too: reporting only the green cases would hide a failure behind an absence.
      { testFile: "tests/a.test.ts", testCaseName: "b fails", passed: false },
    ]);
  });

  it("unreadable output records nothing, rather than a guess", () => {
    const captured: Captured = [];

    expect(() => recordExecutedTestResults(undefined, captured)).not.toThrow();
    expect(captured).toEqual([]);
  });

  it("skips a case the output never attributed to a file, since it cannot honestly certify one", () => {
    const captured: Captured = [];

    // No file header, so the case cannot be attributed - recording it against a guess would certify one file's
    // criterion from another file's green run.
    recordExecutedTestResults(` ✓ a passes`, captured);

    expect(captured).toEqual([]);
  });
});
