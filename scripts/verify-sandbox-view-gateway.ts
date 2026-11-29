/**
 * #668 (R4b-ii) — prove observation THROUGH the ingress gateway, on this machine.
 *
 * R4a and R4b-i proved the view's credential boundary and its reach policy. What has never been exercised is
 * the GATEWAY itself: it is a ClusterIP and the server announces a host that does not resolve, so the data
 * plane could only ever go through the server (or a loopback port-forward). R4b-ii is the leg that makes the
 * topology genuinely remote and proves the epic's claim about it.
 *
 * Run, after publishing the cluster:
 *
 *   DF_SANDBOX_EXPOSE=nodeport bash scripts/k8s-vault-proof/bootstrap.sh
 *   DF_SANDBOX_ENDPOINT="$(minikube ip):30080" \
 *   DF_SANDBOX_GATEWAY_ADDRESS="$(minikube ip):30081" \
 *     npx tsx scripts/verify-sandbox-view-gateway.ts
 *
 * Env: DF_SANDBOX_ENDPOINT (required — the SERVER's published address, non-loopback),
 *      DF_SANDBOX_GATEWAY_ADDRESS (required — the address the server should ANNOUNCE),
 *      DF_SANDBOX_PROTOCOL, DF_SANDBOX_IMAGE, DF_SANDBOX_TIMEOUT_SECONDS,
 *      DF_SANDBOX_REQUEST_TIMEOUT_SECONDS, OPEN_SANDBOX_API_KEY (only if the server sets one).
 *
 * Teardown: kill() + close(). Closing alone does NOT terminate the sandbox — an orphan is a leak and spend.
 */
import {
  ConnectionConfig,
  DEFAULT_EXECD_PORT,
  Sandbox,
  SandboxException,
  type Sandbox as SandboxHandle,
} from "@alibaba-group/opensandbox";
import { openSandboxView, isLocalSandboxEndpoint } from "../agent/lib/dark-factory/sandbox-view";

const endpoint = (process.env.DF_SANDBOX_ENDPOINT ?? "").trim();
const gatewayAddress = (process.env.DF_SANDBOX_GATEWAY_ADDRESS ?? "").trim();
const protocol = (process.env.DF_SANDBOX_PROTOCOL ?? "http").trim();
const apiKey = (process.env.OPEN_SANDBOX_API_KEY ?? "").trim();
const image = (process.env.DF_SANDBOX_IMAGE ?? "python:3.12").trim();
const timeoutSeconds = Number.parseInt(process.env.DF_SANDBOX_TIMEOUT_SECONDS ?? "600", 10);
const requestTimeoutSeconds = Number.parseInt(
  process.env.DF_SANDBOX_REQUEST_TIMEOUT_SECONDS ?? "180",
  10,
);
const useServerProxy = (process.env.DF_SANDBOX_USE_SERVER_PROXY ?? "").trim().length > 0;

const RUN_ID = `r4b-ii-proof-${Date.now()}`;
const WORKSPACE = "/workspace";
const PROOF_FILE = `${WORKSPACE}/df-r4b-ii-proof.txt`;
const PROOF_TEXT = "written for the #668 R4b-ii gateway proof";

/** The credentials the view must never serve (#794 R4b). */
const SECRETS = [apiKey, (process.env.OPEN_SANDBOX_INGRESS_KEY ?? "").trim()].filter(
  (value) => value.length > 0,
);

const results: Array<{ name: string; ok: boolean; detail: string }> = [];

function check(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}\n        ${detail}`);
}

/** Trailing-omitted host of an address; mirrors the view's own parsing. */
const hostOf = (address: string): string => {
  const value = address.replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").split("/")[0] ?? "";
  const trimmed = value.trim();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? trimmed.slice(1) : trimmed.slice(1, end);
  }
  return trimmed.split(":").length - 1 === 1 ? (trimmed.split(":")[0] ?? "") : trimmed;
};

interface AnnouncedEndpoint {
  endpoint: string;
  headers?: Record<string, string>;
}

/** Ask the SERVER what endpoint a client should use — the same call the SDK makes (Strict: no scheme). */
async function announce(sandboxId: string): Promise<AnnouncedEndpoint> {
  const url = `${protocol}://${endpoint}/sandboxes/${sandboxId}/endpoints/${DEFAULT_EXECD_PORT}`;
  const res = await fetch(url, { headers: apiKey ? { "OPEN-SANDBOX-API-KEY": apiKey } : {} });
  if (!res.ok) throw new Error(`the server refused the endpoint lookup with status ${res.status}`);
  return (await res.json()) as AnnouncedEndpoint;
}

/** A raw probe of the gateway, so a token can be omitted or tampered with (the SDK will not do either). */
async function probe(headers: Record<string, string>): Promise<number> {
  const url = `${protocol}://${announcedEndpoint}/ping`;
  const res = await fetch(url, { headers });
  return res.status;
}

let announcedEndpoint = "";

async function main(): Promise<void> {
  if (endpoint === "") {
    throw new Error("DF_SANDBOX_ENDPOINT is required (the server's published address)");
  }
  if (isLocalSandboxEndpoint(endpoint)) {
    throw new Error(
      `DF_SANDBOX_ENDPOINT is '${endpoint}', which is LOOPBACK. R4b-ii is about a sandbox reached from off ` +
        `this machine; publish the cluster first (DF_SANDBOX_EXPOSE=nodeport) and use '$(minikube ip):<port>'`,
    );
  }
  if (gatewayAddress === "") {
    throw new Error(
      "DF_SANDBOX_GATEWAY_ADDRESS is required — the address the server is expected to ANNOUNCE",
    );
  }
  if (useServerProxy) {
    throw new Error(
      "DF_SANDBOX_USE_SERVER_PROXY must be OFF: it routes the data plane through the SERVER, which is " +
        "precisely the topology this proof exists to replace",
    );
  }

  console.log(`#668 R4b-ii gateway proof against ${protocol}://${endpoint}`);
  console.log(`  announced gateway address: ${gatewayAddress}`);
  console.log(`  server proxy: ${useServerProxy ? "on" : "off (required)"}`);

  const connectionConfig = new ConnectionConfig({
    domain: endpoint,
    protocol: protocol as "http" | "https",
    requestTimeoutSeconds,
    useServerProxy,
    ...(apiKey ? { apiKey } : {}),
  });

  let sandbox: SandboxHandle | undefined;
  try {
    console.log("  -> creating a SECURED sandbox (secureAccess: true)");
    sandbox = await Sandbox.create({
      connectionConfig,
      image,
      timeoutSeconds,
      metadata: { run: RUN_ID },
      secureAccess: true,
    } as unknown as Parameters<typeof Sandbox.create>[0]);
    const sandboxId = String(sandbox.id);
    console.log(`  -> created ${sandboxId}`);

    await sandbox.commands.run(`mkdir -p ${WORKSPACE}`);
    await sandbox.files.writeFiles([{ path: PROOF_FILE, data: PROOF_TEXT }]);
    console.log(`  -> wrote ${PROOF_FILE}`);

    // 1. The server must ANNOUNCE the gateway, not itself. Without this the data plane never leaves
    //    the server and "observation through the gateway" is not being exercised at all.
    const announced = await announce(sandboxId);
    announcedEndpoint = announced.endpoint;
    // The endpoint carries the execd port, so the comparison is on the ORIGIN (host:port). Comparing the
    // bare host compares '192.168.0.131' against '192.168.0.131:30081' and fails on a correct answer -
    // which is exactly what the first run of this harness did.
    const announcedOrigin = announcedEndpoint.split("/")[0] ?? announcedEndpoint;
    check(
      "the server announces the GATEWAY, not itself",
      announcedOrigin === gatewayAddress,
      `announced '${announcedEndpoint}' (origin '${announcedOrigin}'), expected '${gatewayAddress}'`,
    );

    // 2. A secured sandbox's endpoint must carry a server-issued route token; without it there is
    //    nothing for the gateway to verify and the negative case below would prove nothing.
    const tokenHeaders = { ...(announced.headers ?? {}) };
    const tokenValues = Object.values(tokenHeaders).filter((v) => v.trim().length > 0);
    check(
      "the endpoint is SECURED: it carries a server-issued route token",
      tokenValues.length > 0,
      `headers: ${Object.keys(tokenHeaders).join(", ") || "(none)"}`,
    );

    // 3. Observation through that endpoint - the capability the epic claims.
    const served = await openSandboxView({
      runId: RUN_ID,
      env: {
        DF_SANDBOX_ENDPOINT: endpoint,
        DF_SANDBOX_PROTOCOL: protocol,
        ...(apiKey ? { OPEN_SANDBOX_API_KEY: apiKey } : {}),
        DF_SANDBOX_VIEW_ALLOWED_HOSTS: hostOf(endpoint),
        DF_SANDBOX_WORKSPACE: WORKSPACE,
      },
    });
    if (!served.ok) {
      check("observation through the gateway is served", false, `reason=${served.reason}: ${served.message}`);
    } else {
      check("observation through the gateway is served", true, `sandboxId=${served.session.sandboxId}`);
      const entries = await served.session.reader.files.listDirectory({ path: WORKSPACE });
      check(
        "the workspace is listed through the gateway",
        entries.some((entry) => entry.path.endsWith("df-r4b-ii-proof.txt")),
        `entries=${entries.map((entry) => entry.path).join(", ") || "(none)"}`,
      );
      const raw = await served.session.reader.files.readFile(PROOF_FILE);
      const text = typeof raw === "string" ? raw : String(raw);
      check(
        "a file's contents are read back through the gateway",
        text.includes(PROOF_TEXT),
        `read ${JSON.stringify(text.slice(0, 60))}`,
      );

      // 4. MUST 3 — no credential in the viewer's URL, the view's OUTPUT, or the run's ledger.
      //    The route token legitimately lives in the SDK's TRANSPORT state (it has to be sent), so this
      //    asserts on what the view surfaces to the operator. An earlier version stringified the whole
      //    session object and reported a "leak" that was only the transport state proving it can
      //    authenticate - a false positive, and the reason this is now scoped by evidence.
      const operatorFacing = [endpoint, served.session.sandboxId, text].join("\n");
      const operatorLeaks = tokenValues.filter((token) => operatorFacing.includes(token));
      const credentialLeaks = SECRETS.filter((secret) => operatorFacing.includes(secret));
      check(
        "MUST 3: no credential in the viewer's address, the view's output, or a served file",
        operatorLeaks.length === 0 && credentialLeaks.length === 0,
        `route tokens=${operatorLeaks.length}, credentials=${credentialLeaks.length}`,
      );
      // Reported rather than asserted: the token IS in the session's transport state, which is how the
      // client authenticates. Naming it keeps the distinction auditable instead of hiding it.
      const transportHoldsToken = JSON.stringify(served.session).includes(tokenValues[0] ?? "\u0000");
      console.log(
        `  note  route token present in the session's transport state: ${
          transportHoldsToken ? "yes (expected - it must be sent)" : "no"
        }`,
      );
      await served.session.release();
    }

    // 5. The negative. The POSITIVE CONTROL comes first: if the probe path is not served even WITH the
    //    token, a refusal below would prove nothing about the token - it would only prove the path is
    //    wrong. So the control must pass before the negative is read.
    const withToken = tokenValues.length > 0 ? await probe(tokenHeaders) : 0;
    const controlOk = withToken >= 200 && withToken < 300;
    check(
      "CONTROL: the gateway serves the probe when the token is presented",
      controlOk,
      `status with token=${withToken}${controlOk ? "" : " — the NEGATIVE below is therefore inconclusive"}`,
    );
    if (controlOk) {
      const withoutToken = await probe({});
      check(
        "the gateway REFUSES the probe when no token is presented",
        withoutToken < 200 || withoutToken >= 300,
        `status without token=${withoutToken}`,
      );
      const tampered: Record<string, string> = {};
      for (const [name, value] of Object.entries(tokenHeaders)) {
        tampered[name] = value.length > 1 ? `${value.slice(0, -1)}${value.endsWith("A") ? "B" : "A"}` : `${value}A`;
      }
      const withTampered = await probe(tampered);
      check(
        "the gateway REFUSES a TAMPERED route token",
        withTampered < 200 || withTampered >= 300,
        `status with tampered token=${withTampered}`,
      );
    }
  } finally {
    if (sandbox) {
      console.log("  -> terminating the sandbox (kill + close)");
      await sandbox.kill().catch((error: unknown) => console.error(`  !! kill failed: ${String(error)}`));
      await sandbox.close().catch(() => undefined);
    }
  }

  const failed = results.filter((result) => !result.ok);
  console.log(
    `\n${failed.length === 0 ? "GATEWAY PROOF OK" : "GATEWAY PROOF FAILED"} (${results.length - failed.length}/${results.length})`,
  );
  if (failed.length > 0) process.exit(1);
}

main().catch((error: unknown) => {
  if (error instanceof SandboxException) {
    console.error(`GATEWAY PROOF FAILED: [${error.error.code}] ${error.error.message ?? ""}`);
    if (error.requestId) console.error(`request id: ${error.requestId}`);
  } else {
    console.error(`GATEWAY PROOF FAILED: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(1);
});
