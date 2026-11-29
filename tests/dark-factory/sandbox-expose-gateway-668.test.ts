/**
 * #668 (R4b-ii) — the local cluster must ANNOUNCE an address this host can actually reach, opt-in.
 *
 * WHY THIS EXISTS. The gateway exists on the local cluster, but it is a `ClusterIP` and the server
 * announces `opensandbox.example.com`, which does not resolve — so no client is ever sent through the
 * gateway, its authentication is never exercised, and R4b-ii's "observe a sandbox that is not on this
 * machine" could only ever be asserted in principle.
 *
 * WHAT WAS REJECTED, and why the control below matters. Publishing the two services as a NodePort pair was
 * the first attempt. It CANNOT work on this host: minikube's node IP lives inside Docker Desktop's VM,
 * `curl` to it times out, and minikube's own `service --url` answers on `127.0.0.1` — the very loopback this
 * proof exists to avoid. The reachable non-loopback address is the HOST's own, served by a port-forward
 * bound to it (the form `docs/pages/dark-factory-local-runs.md` already documents).
 *
 * A cluster cannot live in CI, so the runtime proof stays the manual `verify-sandbox-view-*` run. This file
 * pins the CAUSE statically — the same trade-off, for the same script, that #570 records.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(
  resolve(process.cwd(), "scripts/k8s-vault-proof/bootstrap.sh"),
  "utf8",
);

/** The opt-in reach block, bounded by the script's own numbered section markers. */
const START = SCRIPT.indexOf("# --- 4b.");
const END = SCRIPT.indexOf("# --- 5.", START);
const BLOCK = START === -1 || END === -1 ? "" : SCRIPT.slice(START, END);

describe("the announced sandbox address is an opt-in this host can reach (#668 R4b-ii)", () => {
  it("has a bounded reach block to reason about", () => {
    expect(START).toBeGreaterThan(-1);
    expect(END).toBeGreaterThan(START);
  });

  it("gates on a named flag rather than announcing unconditionally", () => {
    expect(BLOCK).toMatch(/DF_SANDBOX_EXPOSE/);
    const thenAt = BLOCK.indexOf("; then");
    expect(thenAt).toBeGreaterThan(-1);
    // A real conditional: the branch opens BEFORE the announced address is derived, and closes after it.
    const derivedAt = BLOCK.indexOf('GATEWAY_HOST="${EXPOSE_HOST}:${GATEWAY_FORWARD_PORT}"');
    expect(derivedAt).toBeGreaterThan(thenAt);
    expect(BLOCK.indexOf("\nfi")).toBeGreaterThan(derivedAt);
  });

  it("derives the announced address from the flag, so what it says is what can be reached", () => {
    expect(BLOCK).toMatch(/EXPOSE_HOST="\$\{DF_SANDBOX_EXPOSE:-\}"/);
    expect(BLOCK).toMatch(/GATEWAY_HOST="\$\{EXPOSE_HOST\}:\$\{GATEWAY_FORWARD_PORT\}"/);
  });

  it("hands the announced address to the Helm install at the CALL SITE", () => {
    // Anchored on the call, not the bare identifier: /GATEWAY_HOST/ alone is satisfied by its own default.
    const helmAt = SCRIPT.indexOf("upgrade --install opensandbox");
    expect(helmAt).toBeGreaterThan(-1);
    const argv = SCRIPT.slice(helmAt, SCRIPT.indexOf("\n\n", helmAt));
    expect(argv).toMatch(/opensandbox-server\.server\.gateway\.host="?\$\{GATEWAY_HOST\}/);
  });

  it("keeps the chart's announced host as the DEFAULT when the flag is absent", () => {
    expect(SCRIPT).toMatch(/GATEWAY_HOST="\$\{GATEWAY_HOST:-opensandbox\.example\.com\}"/);
  });

  it("tells the operator the forwards that serve the announced address", () => {
    // The address is reachable only because a forward is bound to it; saying so is part of the feature.
    expect(SCRIPT).toMatch(/port-forward --address \$\{EXPOSE_HOST\} svc\/opensandbox-server/);
    expect(SCRIPT).toMatch(
      /port-forward --address \$\{EXPOSE_HOST\} svc\/opensandbox-ingress-gateway/,
    );
  });

  it("CONTROL: the REJECTED mechanism (a NodePort pair) is not passed to Helm", () => {
    // Rejected with evidence: unreachable from Windows under the Docker driver. Without this control the
    // suite would happily accept the mechanism that cannot work here.
    expect(SCRIPT).not.toMatch(/service\.type=NodePort/);
    expect(SCRIPT).not.toMatch(/service\.nodePort/);
  });
});
