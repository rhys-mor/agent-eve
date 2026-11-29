import { describe, expect, it } from "vitest";
import {
  credentialValues,
  openSandboxView,
  redactCredentials,
  type SandboxManagerLike,
  type SandboxViewClient,
} from "../../agent/lib/dark-factory/sandbox-view";

/**
 * #794 R4b (#790) - the credential boundary on the view's own output.
 *
 * The client authenticates to the sandbox server with a token, and the ingress gateway behind it has its own
 * secure-access key. Epic #790's MUST 3 is absolute: *"no credential value appears in the viewer's URL, its
 * output, or the run's ledger."*
 *
 * The view serves ERROR TEXT to the operator, and error text is where a credential escapes - a failed auth that
 * echoes the request puts the token straight into the message. So the values the view KNOWS are removed from
 * what it serves, rather than trusted not to appear.
 *
 * The cases below pin the leak VECTOR, not just the helper: a redactor that is never called would satisfy a
 * helper-only test.
 */

const KEY = "sbx-live-KEY-abcdef1234567890";

function managerThatThrows(message: string) {
  return {
    listSandboxInfos: async () => {
      throw new Error(message);
    },
  } as unknown as SandboxManagerLike;
}

const connectThatThrows = (message: string) =>
  async (): Promise<SandboxViewClient> => {
    throw new Error(message);
  };

const declaring = (address: string) => ({ observe: () => ({ observable: true, address }) });

describe("#794 R4b - the view never serves a credential", () => {
  it("removes a configured credential from an error the view serves", async () => {
    const view = await openSandboxView({
      runId: "run-1",
      env: { OPEN_SANDBOX_API_KEY: KEY },
      manager: managerThatThrows(`unauthorized: token ${KEY} rejected`),
      connect: connectThatThrows("never reached"),
      provider: declaring("127.0.0.1:18082"),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    // The message is served to the operator: it must not carry the token.
    expect(view.message).not.toContain(KEY);
    expect(view.message).toContain("[redacted]");
  });

  it("removes it from a CONNECTION error too, which is the other path that interpolates error text", async () => {
    const manager = {
      listSandboxInfos: async () => ({ items: [{ id: "sbx-1" }] }),
    } as unknown as SandboxManagerLike;

    const view = await openSandboxView({
      runId: "run-1",
      env: { OPEN_SANDBOX_API_KEY: KEY },
      manager,
      connect: connectThatThrows(`dial failed with key=${KEY}`),
      provider: declaring("127.0.0.1:18082"),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.message).not.toContain(KEY);
  });

  it("CONTROL: an unrelated message is served UNCHANGED, so the redaction is not blanket", async () => {
    const view = await openSandboxView({
      runId: "run-1",
      env: { OPEN_SANDBOX_API_KEY: KEY },
      manager: managerThatThrows("connection refused"),
      connect: connectThatThrows("never reached"),
      provider: declaring("127.0.0.1:18082"),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.message).toContain("connection refused");
    expect(view.message).not.toContain("[redacted]");
  });

  it("CONTROL: with no credential configured, the same text passes through", async () => {
    // Proves the removal is driven by the CONFIGURED value, not by the shape of the text.
    const view = await openSandboxView({
      runId: "run-1",
      env: {},
      manager: managerThatThrows(`unauthorized: token ${KEY} rejected`),
      connect: connectThatThrows("never reached"),
      provider: declaring("127.0.0.1:18082"),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.message).toContain(KEY);
  });
});

describe("#794 R4b - the redactor itself", () => {
  it("removes every occurrence of every configured value", () => {
    const redacted = redactCredentials(`a ${KEY} b ${KEY} c`, [KEY]);

    expect(redacted).not.toContain(KEY);
    expect(redacted).toBe("a [redacted] b [redacted] c");
  });

  it("ignores blank entries, so an unset variable is not treated as a credential", () => {
    expect(redactCredentials("nothing to hide", ["", "   "])).toBe("nothing to hide");
  });

  it("CONTROL: a value that was not configured survives", () => {
    expect(redactCredentials(`other ${KEY}`, ["a-different-key"])).toContain(KEY);
  });

  it("takes the values from the environment it is given", () => {
    expect(credentialValues({ OPEN_SANDBOX_API_KEY: KEY })).toEqual([KEY]);
    expect(credentialValues({})).toEqual([]);
    expect(credentialValues({ OPEN_SANDBOX_API_KEY: "   " })).toEqual([]);
  });
});
