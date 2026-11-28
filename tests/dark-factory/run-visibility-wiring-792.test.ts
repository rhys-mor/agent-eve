import { describe, expect, it } from "vitest";
import { recordRunAttemptSummary, runCodingPhase } from "../../scripts/dark-factory-runner";
import type { SandboxProvider } from "../../agent/lib/dark-factory/sandbox";
import type { WorkspaceTools } from "../../agent/lib/dark-factory/developer-agent";
import type { RunSummary } from "../../agent/lib/dark-factory/run-history";

/**
 * #792 (R2 of #790) - the run RECORDS what was observable.
 *
 * Two seams, both reachable without a database:
 *
 * - `runCodingPhase` owns the sandbox's lifetime, so it is the only place that knows when observability
 *   ENDED. It already proves create -> phase -> dispose with a recording double, so the release callback
 *   belongs there and is asserted the same way.
 * - `recordRunAttemptSummary` is the run's terminal write, and it receives the run's state. Both of its
 *   write paths (the in-place update and the mint) must carry the visibility block, or a run persisted
 *   down one path would report nothing while a run down the other reports the truth.
 */

function recordingProvider() {
  const log: string[] = [];
  const tools: WorkspaceTools = {
    writeFile: async () => {},
    readFile: async () => "",
    listFiles: async () => [],
    runTests: async () => ({ passed: true, output: "", ran: true }),
  };
  const provider = {
    driver: "opensandbox" as const,
    isolated: true,
    create: () => {
      log.push("create");
      return tools;
    },
    dispose: async () => {
      log.push("dispose");
    },
  };
  return { provider: provider as unknown as SandboxProvider, log };
}

describe("#792 - when the view was released", () => {
  it("reports the release AFTER the sandbox is disposed, not before", async () => {
    const { provider, log } = recordingProvider();

    await runCodingPhase(provider, "/ws", async () => "done", () => {
      log.push("released");
    });

    // Order matters: a release reported before the dispose would claim the view ended while it was live.
    expect(log).toEqual(["create", "dispose", "released"]);
  });

  it("reports the release even when the phase throws", async () => {
    const { provider, log } = recordingProvider();

    await expect(
      runCodingPhase(
        provider,
        "/ws",
        async () => {
          throw new Error("boom");
        },
        () => {
          log.push("released");
        },
      ),
    ).rejects.toThrow("boom");

    expect(log).toEqual(["create", "dispose", "released"]);
  });

  it("CONTROL: the release is reported exactly once, so a double call cannot pass", async () => {
    const { provider, log } = recordingProvider();

    await runCodingPhase(provider, "/ws", async () => "done", () => {
      log.push("released");
    });

    expect(log.filter((x) => x === "released")).toHaveLength(1);
  });

  it("still runs a phase that passes no release callback", async () => {
    const { provider, log } = recordingProvider();

    await expect(runCodingPhase(provider, "/ws", async () => "done")).resolves.toBe("done");
    expect(log).toEqual(["create", "dispose"]);
  });
});

function recordingStore(existing?: RunSummary) {
  const written: RunSummary[] = [];
  return {
    written,
    store: {
      id: "recording-store",
      getRun: async () => ({ ok: true, value: existing }),
      recordRunSummary: async (summary: RunSummary) => {
        written.push(summary);
        return { ok: true, value: summary };
      },
    } as never,
  };
}

async function summaryWrittenFor(facts: {
  observableAt?: string;
  releasedAt?: string;
  ledgerRecorded?: boolean;
}): Promise<RunSummary | undefined> {
  const { written, store } = recordingStore({
    runId: "run-1",
    repo: "o/r",
    issue: 1,
    status: "running",
    stage: "worker",
    createdAt: "2026-11-28T09:59:00.000Z",
    updatedAt: "2026-11-28T09:59:00.000Z",
    attemptCount: 1,
    reviewCount: 0,
    iterationCount: 0,
    fixCycleCount: 0,
  });
  const active = {
    repo: "o/r",
    issue: 1,
    runId: "run-1",
    startedAt: "2026-11-28T09:59:00.000Z",
    runHistory: store,
    ...(facts.ledgerRecorded === undefined ? {} : { ledgerRecorded: facts.ledgerRecorded }),
    ...(facts.observableAt === undefined ? {} : { observableAt: facts.observableAt }),
    ...(facts.releasedAt === undefined ? {} : { releasedAt: facts.releasedAt }),
  } as never;

  await recordRunAttemptSummary(active, { status: "succeeded", completedAt: "2026-11-28T10:10:00.000Z" });
  return written[0];
}

describe("#792 - what the terminal write says", () => {
  it("records that a run was never observable, rather than leaving the field absent", async () => {
    const summary = await summaryWrittenFor({});

    expect(summary?.visibility).toEqual({ observed: false, reason: "never-observed" });
  });

  it("records an observable sandbox that has not been released", async () => {
    const summary = await summaryWrittenFor({ observableAt: "2026-11-28T10:00:00.000Z" });

    expect(summary?.visibility).toEqual({
      observed: true,
      observableAt: "2026-11-28T10:00:00.000Z",
      reason: "sandbox-ready",
    });
  });

  it("records the release with its time", async () => {
    const summary = await summaryWrittenFor({
      observableAt: "2026-11-28T10:00:00.000Z",
      releasedAt: "2026-11-28T10:07:30.000Z",
    });

    expect(summary?.visibility).toEqual({
      observed: true,
      observableAt: "2026-11-28T10:00:00.000Z",
      releasedAt: "2026-11-28T10:07:30.000Z",
      reason: "run-finished",
    });
  });

  it("carries the block down BOTH write paths, so neither can report nothing", async () => {
    const minted = await summaryWrittenFor({ ledgerRecorded: false });
    const inPlace = await summaryWrittenFor({ ledgerRecorded: true });

    expect(minted?.visibility).toBeDefined();
    expect(inPlace?.visibility).toBeDefined();
  });

  it("CONTROL: a never-observable run is distinguishable from an observable one", async () => {
    const never = await summaryWrittenFor({});
    const live = await summaryWrittenFor({ observableAt: "2026-11-28T10:00:00.000Z" });

    expect(never?.visibility).not.toEqual(live?.visibility);
    expect(never?.visibility?.observed).toBe(false);
    expect(live?.visibility?.observed).toBe(true);
  });
});
