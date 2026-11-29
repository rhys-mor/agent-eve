import { describe, expect, it, vi } from "vitest";
import {
  credentialValues,
  openSandboxView,
  redactCredentials,
  type SandboxManagerLike,
  type SandboxViewClient,
} from "../../agent/lib/dark-factory/sandbox-view";
import { sandboxCredentialValues } from "../../agent/lib/dark-factory/sandbox";
import { sandboxConnectionConfig } from "../../agent/lib/dark-factory/opensandbox-driver";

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

describe("#794 R4b - the credential boundary tracks the connection the view actually builds", () => {
  it("collects every credential the process knows, including the gateway's secure_access key", () => {
    const values = sandboxCredentialValues({
      OPEN_SANDBOX_API_KEY: KEY,
      OPEN_SANDBOX_INGRESS_KEY: "gw-live-KEY-0099",
    });
    expect(values).toContain(KEY);
    // The gateway's `[ingress.secure_access]` value is read from the environment, so the redactor must
    // cover it even though it is never transmitted (see the next case).
    expect(values).toContain("gw-live-KEY-0099");
  });

  it("NEVER sends the gateway's signing key as a connection header", () => {
    // R4b-i part 2 (#794): the gateway's `[ingress.secure_access]` value is an HMAC-SHA256 SIGNING key
    // (the gateway runs `--secure-access-keys`), not a bearer token. Sending it as a header would both
    // fail to authenticate AND transmit the verification key, so the connection must not carry it.
    const config = sandboxConnectionConfig({ OPEN_SANDBOX_INGRESS_KEY: "gw-live-KEY-0099" });
    const sent = Object.values(config.headers ?? {});
    expect(sent).not.toContain("gw-live-KEY-0099");
  });

  it("removes a header credential from the error the view serves, not just the api key", async () => {
    const view = await openSandboxView({
      runId: "run-2",
      env: { OPEN_SANDBOX_API_KEY: KEY, OPEN_SANDBOX_INGRESS_KEY: "gw-live-KEY-0099" },
      manager: managerThatThrows(`unauthorized: gateway key gw-live-KEY-0099 rejected`),
      connect: connectThatThrows("never reached"),
      provider: declaring("127.0.0.1:18082"),
    } as never);

    expect(view.ok).toBe(false);
    if (view.ok) return;
    expect(view.message).not.toContain("gw-live-KEY-0099");
    expect(view.message).toContain("[redacted]");
  });
});
