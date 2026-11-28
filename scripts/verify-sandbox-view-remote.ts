/**
 * #794 (R4 of #790) - prove the REACH half of the remote view, on this machine.
 *
 * R4's full claim is "an operator observes a remote sandbox", and the deployment half of that is #668 (a
 * deployed executor and a reachable AKS sandbox), which is parked. What CAN be proved here is the part R4
 * actually changes: a sandbox reached at a NON-LOOPBACK address is refused by default and served only when the
 * operator has named that host.
 *
 *   npx tsx scripts/verify-sandbox-view-remote.ts
 *
 * The endpoint MUST be non-loopback, and the script refuses to run otherwise: proving the policy against
 * `127.0.0.1` would prove nothing, because loopback is already allowed.
 *
 * Env: DF_SANDBOX_ENDPOINT (required, non-loopback, `host[:port]`), DF_SANDBOX_PROTOCOL (http|https),
 *      DF_SANDBOX_IMAGE, DF_SANDBOX_TIMEOUT_SECONDS, DF_SANDBOX_REQUEST_TIMEOUT_SECONDS,
 *      DF_SANDBOX_USE_SERVER_PROXY (the local harness needs it, #354).
 *
 * Teardown: the SDK tears down with kill() + close(). Closing alone does NOT terminate the remote sandbox -
 * an orphan is a leak and spend - so both are called, on the failure path too.
 */
import { ConnectionConfig, Sandbox, SandboxException, type Sandbox as SandboxHandle } from "@alibaba-group/opensandbox";
import { openSandboxView, isLocalSandboxEndpoint } from "../agent/lib/dark-factory/sandbox-view";

const endpoint = (process.env.DF_SANDBOX_ENDPOINT ?? "").trim();
const protocol = (process.env.DF_SANDBOX_PROTOCOL ?? "http").trim();
const apiKey = (process.env.OPEN_SANDBOX_API_KEY ?? "").trim();
const image = (process.env.DF_SANDBOX_IMAGE ?? "python:3.12").trim();
const timeoutSeconds = Number.parseInt(process.env.DF_SANDBOX_TIMEOUT_SECONDS ?? "600", 10);
const requestTimeoutSeconds = Number.parseInt(
  process.env.DF_SANDBOX_REQUEST_TIMEOUT_SECONDS ?? "180",
  10,
);
const useServerProxy = (process.env.DF_SANDBOX_USE_SERVER_PROXY ?? "").trim().length > 0;

/** The run id the sandbox carries, so the view finds it exactly as it finds a real run's. */
const RUN_ID = `r4-proof-${Date.now()}`;
const WORKSPACE = "/workspace";
const PROOF_FILE = `${WORKSPACE}/df-r4-proof.txt`;
const PROOF_TEXT = "written for the #794 reach proof";

const hostOf = (address: string): string => {
  const value = address.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split("/")[0] ?? "";
  const trimmed = value.trim();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? trimmed.slice(1) : trimmed.slice(1, end);
  }
  return trimmed.split(":").length - 1 === 1 ? (trimmed.split(":")[0] ?? "") : trimmed;
};

const results: Array<{ name: string; ok: boolean; detail: string }> = [];

function check(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}\n        ${detail}`);
}

async function main(): Promise<void> {
  if (endpoint === "") {
    throw new Error("DF_SANDBOX_ENDPOINT is required (and must be non-loopback for this proof to mean anything)");
  }
  if (isLocalSandboxEndpoint(endpoint)) {
    throw new Error(
      `DF_SANDBOX_ENDPOINT is '${endpoint}', which is LOOPBACK. This proof is about a sandbox that is not on ` +
        `this machine, and loopback is already allowed - point it at a non-loopback address (for the local ` +
        `harness: a NodePort, so '$(minikube ip):<nodePort>').`,
    );
  }

  const host = hostOf(endpoint);
  console.log(`#794 reach proof against ${protocol}://${endpoint} (host '${host}', image ${image})`);
  console.log(`  server proxy: ${useServerProxy ? "on (#354)" : "off"}`);

  const connectionConfig = new ConnectionConfig({
    domain: endpoint,
    protocol: protocol as "http" | "https",
    requestTimeoutSeconds,
    useServerProxy,
    ...(apiKey ? { apiKey } : {}),
  });

  let sandbox: SandboxHandle | undefined;
  try {
    console.log("  -> creating a sandbox at the non-loopback address");
    sandbox = await Sandbox.create({
      connectionConfig,
      image,
      timeoutSeconds,
      metadata: { run: RUN_ID },
    } as unknown as Parameters<typeof Sandbox.create>[0]);
    const sandboxId = String(sandbox.id);
    console.log(`  -> created ${sandboxId}`);

    // The view lists `DF_SANDBOX_WORKSPACE` (default /workspace), which a bare image may not have.
    await sandbox.commands.run(`mkdir -p ${WORKSPACE}`);
    await sandbox.files.writeFiles([{ path: PROOF_FILE, data: PROOF_TEXT }]);
    console.log(`  -> wrote ${PROOF_FILE}`);

    const env = {
      DF_SANDBOX_ENDPOINT: endpoint,
      DF_SANDBOX_PROTOCOL: protocol,
      ...(apiKey ? { OPEN_SANDBOX_API_KEY: apiKey } : {}),
      ...(useServerProxy ? { DF_SANDBOX_USE_SERVER_PROXY: "1" } : {}),
      DF_SANDBOX_WORKSPACE: WORKSPACE,
    };

    // 1) DEFAULT: a non-loopback address is refused, and the refusal names the explicit act.
    const refused = await openSandboxView({ runId: RUN_ID, env });
    check(
      "default: a non-loopback address is refused",
      !refused.ok && refused.reason === "not-local",
      refused.ok ? "the view was SERVED, which is the regression this proof exists for" : `reason=${refused.reason}`,
    );
    check(
      "default: the refusal names DF_SANDBOX_VIEW_ALLOWED_HOSTS",
      !refused.ok && /DF_SANDBOX_VIEW_ALLOWED_HOSTS/.test(refused.message),
      refused.ok ? "(served)" : refused.message,
    );

    // 2) A DIFFERENT host allowed: still refused, so the act is specific rather than a switch.
    const otherHost = await openSandboxView({
      runId: RUN_ID,
      env: { ...env, DF_SANDBOX_VIEW_ALLOWED_HOSTS: "10.0.0.5" },
    });
    check(
      "a different host does not admit this one",
      !otherHost.ok,
      otherHost.ok ? "the view was SERVED by an unrelated allowlist entry" : `reason=${otherHost.reason}`,
    );

    // 3) THIS host named: served, and read from the address the provider declared.
    const served = await openSandboxView({
      runId: RUN_ID,
      env: { ...env, DF_SANDBOX_VIEW_ALLOWED_HOSTS: host },
    });
    if (!served.ok) {
      check("named host: the view is served", false, `reason=${served.reason}: ${served.message}`);
    } else {
      check("named host: the view is served", true, `sandboxId=${served.session.sandboxId}`);
      const entries = await served.session.reader.files.listDirectory({ path: WORKSPACE });
      const listed = entries.some((entry) => entry.path.endsWith("df-r4-proof.txt"));
      check(
        "named host: the workspace is listed through the non-loopback address",
        listed,
        `entries=${entries.map((entry) => entry.path).join(", ") || "(none)"}`,
      );
      const raw = await served.session.reader.files.readFile(PROOF_FILE);
      const text = typeof raw === "string" ? raw : String(raw);
      check(
        "named host: a file's contents are read back",
        text.includes(PROOF_TEXT),
        `read ${JSON.stringify(text.slice(0, 60))}`,
      );
      await served.session.release();
    }
  } finally {
    if (sandbox) {
      console.log("  -> terminating the sandbox (kill + close)");
      await sandbox.kill().catch((error: unknown) => console.error(`  !! kill failed: ${String(error)}`));
      await sandbox.close().catch(() => undefined);
    }
  }

  const failed = results.filter((result) => !result.ok);
  console.log(`\n${failed.length === 0 ? "REACH PROOF OK" : "REACH PROOF FAILED"} (${results.length - failed.length}/${results.length})`);
  if (failed.length > 0) process.exit(1);
}

main().catch((error: unknown) => {
  if (error instanceof SandboxException) {
    console.error(`REACH PROOF FAILED: [${error.error.code}] ${error.error.message ?? ""}`);
    if (error.requestId) console.error(`request id: ${error.requestId}`);
  } else {
    console.error(`REACH PROOF FAILED: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(1);
});
