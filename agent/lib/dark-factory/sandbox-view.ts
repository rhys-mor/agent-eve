/**
 * #790 R1 (#791) - observing a local sandbox, read-only.
 *
 * Route A (expose a port and run code-server inside the sandbox) was rejected: it hands the operator a shell, which
 * contradicts AC2 - "the view grants no write access". Route B reads the workspace through the file API the driver
 * already has, and is read-only BY CONSTRUCTION: there is no write path to reach and no shell to reach one through.
 *
 * Two properties are decided here rather than at the call site, because both are the kind that get lost when left to
 * whoever wires the feature up:
 *
 *   1. The reader cannot write and cannot exec. `WorkspaceReader` requires only the read operations, so the write path
 *      is not merely unused - it is not reachable through the type this module accepts.
 *
 *   2. The reader refuses credential-bearing paths. The vault is write-only (#354, the egress sidecar substitutes
 *      downstream) so vault values never touch the filesystem, but a workspace cloned from a real repository can hold
 *      `.env`, `.git-credentials` and key material. "Assume there are none" is not a guard; a filter is.
 *
 * Scope is R1's: local sandboxes only. No ingress, no tunnel, no new provider, and - under route B - no new listener
 * either. The view is served by the app the operator already has open.
 */

import { type SandboxObservation, sandboxCredentialValues } from "./sandbox";

/** One entry in the workspace, as the sandbox's own directory listing reports it. */
export interface WorkspaceEntry {
  path: string;
  type?: string;
  name?: string;
}

/**
 * The slice of a sandbox handle this module accepts.
 *
 * Deliberately read-only. `writeFiles`, `commands.run` and the rest exist on the real handle; they are absent here so
 * an implementation cannot quietly reach for one, and so the compiler refuses if it tries.
 */
export interface WorkspaceReader {
  files: {
    listDirectory(entry: { path: string; depth?: number }): Promise<WorkspaceEntry[]>;
    readFile(path: string): Promise<unknown>;
  };
}

/** Exact filenames that carry credentials wherever they sit in the tree. */
const DENIED_BASENAMES = new Set([
  ".git-credentials",
  ".netrc",
  "_netrc",
  ".npmrc",
  ".htpasswd",
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
  "credentials.json",
]);

/** Filename prefixes that carry credentials with a varying suffix (.env.local, .env.production, ...). */
const DENIED_BASENAME_PREFIXES = [".env"];

/** Extensions that are key or certificate material rather than source. */
const DENIED_EXTENSIONS = new Set([".pem", ".key", ".crt", ".cer", ".p12", ".pfx", ".jks"]);

/** Path segments that are a write-shaped surface, or simply not the operator's business in a read-only view. */
const DENIED_SEGMENTS = new Set([".git", ".ssh", ".aws", ".gnupg", "node_modules"]);

function normalize(path: string): string {
  // Both separators, because a Windows-run sandbox reports whichever it reports, and a filter that only understands one
  // is a filter with a way around it.
  return path.replace(/\\/g, "/").trim();
}

function basename(path: string): string {
  const parts = normalize(path).split("/");
  return parts[parts.length - 1] ?? "";
}

/**
 * May this path be served through the view?
 *
 * Refuses credential-bearing files, key material, git and cloud credential directories, and any path that escapes the
 * workspace. Traversal is refused on the way in rather than trusted from a listing, because a listing is exactly what
 * a compromised workspace would control.
 */
export function isViewablePath(path: string): boolean {
  const normalized = normalize(path);
  if (normalized === "") return false;

  const segments = normalized.split("/");

  // Escape the workspace - the one input that could leave it entirely.
  if (segments.includes("..")) return false;

  if (segments.some((segment) => DENIED_SEGMENTS.has(segment.toLowerCase()))) return false;

  const name = basename(normalized);
  const lower = name.toLowerCase();

  if (DENIED_BASENAMES.has(lower)) return false;
  if (DENIED_BASENAME_PREFIXES.some((prefix) => lower.startsWith(prefix))) return false;

  const dot = lower.lastIndexOf(".");
  if (dot > 0 && DENIED_EXTENSIONS.has(lower.slice(dot))) return false;

  return true;
}

export interface ListViewableOptions {
  handle: WorkspaceReader;
  /** Workspace-relative or sandbox-absolute directory to list. */
  path: string;
  depth?: number;
}

/**
 * List the workspace, omitting anything the view may not serve.
 *
 * A denied entry is dropped rather than thrown on: one secret in the tree must not blind the operator to the rest of
 * the run. Only `files.listDirectory` is called - the type makes any other route unrepresentable here.
 */
export async function listViewableEntries(options: ListViewableOptions): Promise<WorkspaceEntry[]> {
  const entries = await options.handle.files.listDirectory({
    path: options.path,
    ...(options.depth === undefined ? {} : { depth: options.depth }),
  });

  return entries.filter((entry) => isViewablePath(entry.path));
}
// ---------------------------------------------------------------------------
// Reaching a live LOCAL sandbox (#790 R1, tasks 4 and 6)
// ---------------------------------------------------------------------------
//
// Route B needs one thing route A did not: evidence that the sandbox it reads is on THIS machine. The view is served by
// the operator's own console, so "local" is not a UI decision - it is the endpoint the run's sandbox was reached at
// (`DF_SANDBOX_ENDPOINT`, documented as `host[:port]`, loopback by default). A remote or cluster endpoint yields NO
// view, and never a hint that one exists. That is AC3's risk in its honest route-B form: the exposure that cannot be
// created is the one that cannot default to 0.0.0.0.

/** The workspace inside the sandbox, matching the driver's own default. */
export const DEFAULT_VIEW_WORKSPACE = "/workspace";

/** Hosts that mean "this machine". Anything else is remote, and R1 does not serve remote sandboxes. */
export const LOOPBACK_HOSTS = new Set([
  "127.0.0.1",
  "localhost",
  "::1",
  "0:0:0:0:0:0:0:1",
]);

/**
 * The manager slice the view accepts: LISTING ONLY.
 *
 * The real `SandboxManager` can also `killSandbox`, `pauseSandbox` and `renewSandbox`. None of them belong within reach
 * of a read-only view of somebody's running run, so none of them are in this type - an implementation that reached for
 * one would not compile, and the run's own lifecycle stays the run's business.
 */
export interface SandboxManagerLike {
  listSandboxInfos(filter?: {
    metadata?: Record<string, string>;
    states?: string[];
  }): Promise<{ items: Array<{ id: string }> }>;
}

/** A connected sandbox client, narrowed to what the view may do with one: read, and release the transport. */
export interface SandboxViewClient extends WorkspaceReader {
  close?(): Promise<void>;
}

export interface SandboxViewSession {
  sandboxId: string;
  /** Absolute path inside the sandbox that the view lists and reads. */
  workspace: string;
  reader: WorkspaceReader;
  /**
   * Release the client transport this view opened.
   *
   * NOT a teardown of the sandbox: the run owns it, and an observer leaving must cost the run nothing.
   */
  release(): Promise<void>;
}

/** Why a view is not on offer. Each is a different sentence to the operator, so they are not flattened into one. */
export type SandboxViewReason =
  | "not-local"
  // #793 (R3 of #790): the provider's own account of why there is nothing to observe. Distinct from
  // `not-local`, which says the sandbox is ELSEWHERE - the two demand different fixes.
  | "not-observable"
  | "no-live-sandbox"
  | "unreachable"
  | "unreadable";

export type SandboxViewOpenResult =
  | { ok: true; session: SandboxViewSession }
  | { ok: false; reason: SandboxViewReason; message: string };

export interface OpenSandboxViewOptions {
  runId: string;
  env?: Record<string, string | undefined>;
  manager?: SandboxManagerLike;
  /**
   * #793 (R3 of #790) - the provider to ask whether (and where) this run's sandbox can be observed.
   *
   * Injected by a caller that already holds one, and by tests; otherwise the provider is resolved from `env`.
   */
  provider?: { observe?: () => SandboxObservation };
  connect?: (
    sandboxId: string,
    env: Record<string, string | undefined>,
  ) => Promise<SandboxViewClient>;
}

/**
 * Is this endpoint one this machine can read a sandbox through?
 *
 * Unset or blank counts as local because the driver's own default is `127.0.0.1:8080`; `0.0.0.0` does NOT, because it
 * is a listen-all address rather than a place to connect to.
 */
function hostOf(endpoint: string): string {
  // The port is stripped only when the colons are a port: `[::1]:18082` and `::1` are hosts, not host:port pairs.
  const value = endpoint
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .split("/")[0] ?? "";
  const trimmed = value.trim();
  if (trimmed.startsWith("[")) {
    const end = trimmed.indexOf("]");
    return end === -1 ? trimmed.slice(1) : trimmed.slice(1, end);
  }
  return trimmed.split(":").length - 1 === 1 ? trimmed.split(":")[0] ?? "" : trimmed;
}

export function isLocalSandboxEndpoint(endpoint: string | undefined): boolean {
  const raw = (endpoint ?? "").trim();
  if (raw === "") return true;
  return LOOPBACK_HOSTS.has(hostOf(raw).toLowerCase());
}

/**
 * #794 (R4 of #790) - the hosts an operator has EXPLICITLY allowed the console to read a sandbox at.
 *
 * A list of NAMES rather than a boolean, for the reason `sandbox-provider.ts` already gives about the driver:
 * a boolean can default open, a name cannot. Blank entries are dropped, so a trailing comma is not a wildcard.
 */
export function parseAllowedViewHosts(env: Record<string, string | undefined>): string[] {
  return (env.DF_SANDBOX_VIEW_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
}

/**
 * May this console read a sandbox at this address?
 *
 * Loopback always - that is the default posture R1 set and epic #790's MUST 2 keeps. Anything else only when
 * the operator has NAMED the host. The comparison is EXACT on the host, never a prefix or a substring, so
 * allowing `10.0.0.5` does not serve `10.0.0.5.evil.example`.
 */
export function isViewableSandboxAddress(
  address: string,
  allowedHosts: readonly string[],
): boolean {
  if (isLocalSandboxEndpoint(address)) return true;
  return allowedHosts.includes(hostOf(address).toLowerCase());
}

/**
 * #794 (R4b of #790) - the credential VALUES this view must never serve.
 *
 * The client authenticates to the sandbox server with a token (`OPEN_SANDBOX_API_KEY`), and behind that server
 * sits the ingress gateway's own `[ingress.secure_access]` key. An error from that path can carry the token in
 * its TEXT - a failed auth that echoes the request is the classic case - and this module serves error text to
 * the operator. So the values it KNOWS are removed from everything it serves, rather than trusted not to appear.
 *
 * The values come from `sandboxCredentialValues` in `./sandbox` - the SAME single source the connection the view
 * builds reads from. The boundary and the connection cannot disagree: when the gateway reach (#794 R4b-ii) adds a
 * credential to the connection's `headers`, it is added in that one place and the redaction follows.
 *
 * Only configured, known values are removed: a general "looks like a secret" filter would be a guess, and this
 * is not the place for one.
 */
export function credentialValues(env: Record<string, string | undefined>): string[] {
  return sandboxCredentialValues(env);
}

/** Remove every configured credential value from a message the view is about to serve. */
export function redactCredentials(text: string, values: readonly string[]): string {
  // Blank entries are dropped HERE as well as at the source: an empty value matches everywhere, so
  // `split("")` would insert the marker between every character and mangle the whole message.
  // `split`/`join` rather than a regex: a credential is opaque text and must not be read as a pattern.
  return values
    .map((value) => value.trim())
    .filter((value) => value.length > 0)
    .reduce((redacted, value) => redacted.split(value).join("[redacted]"), text);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The manager the route gets when nobody injected one. Loaded lazily: the SDK is only needed to observe a sandbox. */
async function defaultSandboxManager(
  env: Record<string, string | undefined>,
): Promise<SandboxManagerLike> {
  const [{ SandboxManager }, { sandboxConnectionConfig }] = await Promise.all([
    import("@alibaba-group/opensandbox"),
    import("./opensandbox-driver"),
  ]);
  return SandboxManager.create({
    connectionConfig: sandboxConnectionConfig(env),
  }) as unknown as SandboxManagerLike;
}

/**
 * Connect to the sandbox the run is using.
 *
 * `ownsTransport` transfers the connection config this call built to the SDK, so `close()` really releases it - the
 * view opens a client per request and must not leave one behind. It is NOT a claim on the sandbox.
 */
async function defaultSandboxConnect(
  sandboxId: string,
  env: Record<string, string | undefined>,
): Promise<SandboxViewClient> {
  const [{ Sandbox }, { sandboxConnectionConfig }] = await Promise.all([
    import("@alibaba-group/opensandbox"),
    import("./opensandbox-driver"),
  ]);
  return (await Sandbox.connect({
    sandboxId,
    connectionConfig: sandboxConnectionConfig(env),
    ownsTransport: true,
  })) as unknown as SandboxViewClient;
}

/**
 * Open a read-only view of the run's live sandbox, or say why there is none.
 */
export async function openSandboxView(
  options: OpenSandboxViewOptions,
): Promise<SandboxViewOpenResult> {
  const env = options.env ?? process.env;
  // #794 R4b: every message this function serves passes through here. Error text is where a token escapes -
  // a failed auth that echoes the request is the classic case - and the operator reads these messages.
  const secrets = credentialValues(env);
  const serve = (message: string): string => redactCredentials(message, secrets);

  // #793 (R3 of #790): the address is the PROVIDER's to declare. Asking it - rather than reading
  // `DF_SANDBOX_ENDPOINT` here - is what lets a second provider be observed without the caller changing
  // (epic #790's AC2), and it is how a provider that cannot be observed gets to SAY so (AC6) instead of
  // looking observable and failing later.
  let observation: SandboxObservation | undefined;
  try {
    observation = options.provider
      ? options.provider.observe?.()
      : // Lazy, like the SDK imports below: serving a refusal must not pull the driver in.
        (await import("./sandbox-provider")).createSandboxProvider(env).observe?.();
  } catch (error) {
    // `createSandboxProvider` refuses an unsupported driver and a vault/driver mismatch BEFORE returning. The
    // view ANSWERS: a configuration mistake is a sentence for the operator, not a 500.
    return {
      ok: false,
      reason: "not-observable",
      message: serve(`This run's sandbox provider could not be resolved: ${messageOf(error)}`),
    };
  }

  if (observation === undefined) {
    return {
      ok: false,
      reason: "not-observable",
      message:
        "This run's sandbox provider declares no observation capability, so there is nothing to view.",
    };
  }

  if (!observation.observable) {
    return {
      ok: false,
      reason: "not-observable",
      message: serve(`This run's sandbox cannot be observed: ${observation.reason}.`),
    };
  }

  const address = observation.address;

  // #794 (R4 of #790): loopback by default, a non-loopback address only as an EXPLICIT act. The refusal names
  // the act, because an operator who hits it should be told the fix rather than just the boundary.
  const allowedHosts = parseAllowedViewHosts(env);
  if (!isViewableSandboxAddress(address, allowedHosts)) {
    return {
      ok: false,
      reason: "not-local",
      message: serve(
        `This run's sandbox is reached at ${address}, which is not this machine. ` +
          `Reaching it from here is an explicit act: name that host in DF_SANDBOX_VIEW_ALLOWED_HOSTS.`,
      ),
    };
  }

  // The address the provider DECLARED is the one the view connects to, so the declaration is not merely
  // advisory: what the provider says and what the view reaches cannot disagree.
  const targetEnv = { ...env, DF_SANDBOX_ENDPOINT: address };

  const configured = (env.DF_SANDBOX_WORKSPACE ?? "").trim();
  const workspace = configured === "" ? DEFAULT_VIEW_WORKSPACE : configured;

  let sandboxId: string | undefined;
  try {
    const manager = options.manager ?? (await defaultSandboxManager(targetEnv));
    const listed = await manager.listSandboxInfos({
      metadata: { run: options.runId },
      states: ["Running"],
    });
    sandboxId = listed.items[0]?.id;
  } catch (error) {
    return {
      ok: false,
      reason: "unreachable",
      message: serve(`The sandbox server at ${address} did not answer: ${messageOf(error)}`),
    };
  }

  if (!sandboxId) {
    return {
      ok: false,
      reason: "no-live-sandbox",
      message: "No local sandbox is running for this run any more: the view has ended.",
    };
  }

  try {
    const client = await (options.connect ?? defaultSandboxConnect)(sandboxId, targetEnv);
    return {
      ok: true,
      session: {
        sandboxId,
        workspace,
        reader: client,
        release: async () => {
          await client.close?.();
        },
      },
    };
  } catch (error) {
    return {
      ok: false,
      reason: "unreachable",
      message: serve(`The sandbox ${sandboxId} did not answer: ${messageOf(error)}`),
    };
  }
}
// ---------------------------------------------------------------------------
// Serving the workspace through the view (#790 R1, task 5)
// ---------------------------------------------------------------------------

/**
 * The most content the view serves for one file.
 *
 * A view that streams a 40MB build artifact is not a view, and it is not what the operator is asking for either. The
 * cap is stated rather than discovered: the response carries `truncated` so nobody reads a partial file as a whole one.
 */
export const MAX_VIEW_CHARS = 200_000;

export type ReadViewableFileResult =
  | { ok: true; path: string; content: string; truncated: boolean }
  | { ok: false; reason: "refused" | "unreadable"; message: string };

/** One answer from the sandbox-view endpoint, as the console reads it. */
export type SandboxViewResponse =
  | { available: false; reason: SandboxViewReason; message: string }
  | {
      available: true;
      sandboxId: string;
      workspace: string;
      entries: WorkspaceEntry[];
      file?: { path: string; content: string; truncated: boolean };
    };

/**
 * Read one file through the view.
 *
 * The path is filtered BEFORE the sandbox is asked for it: a refused path must never be read and then discarded,
 * because the read is the exposure.
 */
export async function readViewableFile(options: {
  handle: WorkspaceReader;
  path: string;
}): Promise<ReadViewableFileResult> {
  if (!isViewablePath(options.path)) {
    return {
      ok: false,
      reason: "refused",
      message: `This path is not served through the sandbox view: ${options.path}`,
    };
  }

  let raw: unknown;
  try {
    raw = await options.handle.files.readFile(options.path);
  } catch (error) {
    return {
      ok: false,
      reason: "unreadable",
      message: `The sandbox could not read ${options.path}: ${messageOf(error)}`,
    };
  }

  const text = typeof raw === "string" ? raw : String(raw);
  const truncated = text.length > MAX_VIEW_CHARS;
  return {
    ok: true,
    path: options.path,
    content: truncated ? text.slice(0, MAX_VIEW_CHARS) : text,
    truncated,
  };
}
