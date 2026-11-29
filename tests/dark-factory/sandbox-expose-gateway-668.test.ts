/**
 * #668 (R4b-ii) — the local cluster can be published to the host, opt-in.
 *
 * WHY THIS EXISTS. The gateway exists on the local cluster, but it is a `ClusterIP` and the server
 * announces `opensandbox.example.com`, which does not resolve — so nothing off-cluster can reach a
 * sandbox through it, and R4b-ii's "observe a sandbox that is not on this machine" could only ever be
 * asserted in principle.
 *
 * A cluster cannot live in CI, so the runtime proof stays the manual `verify-sandbox-view-*` run. What
 * this file pins is the CAUSE, statically — the same trade-off, for the same script, that
 * `sandbox-setup-single-owner.test.ts` records (#570).
 *
 * The whole point is that publishing is OPT-IN: a published port is a real network exposure, so a
 * default provision must publish nothing. The last case is the control that keeps that honest.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SCRIPT = readFileSync(
  resolve(process.cwd(), "scripts/k8s-vault-proof/bootstrap.sh"),
  "utf8",
);

/** The opt-in exposure block, bounded by the script's own numbered section markers. */
const START = SCRIPT.indexOf("# --- 4b.");
const END = SCRIPT.indexOf("# --- 5.", START);
const BLOCK = START === -1 || END === -1 ? "" : SCRIPT.slice(START, END);

describe("the local cluster exposure is opt-in (#668 R4b-ii)", () => {
  it("has a bounded exposure block to reason about", () => {
    expect(START).toBeGreaterThan(-1);
    expect(END).toBeGreaterThan(START);
  });

  it("gates on a named flag rather than publishing unconditionally", () => {
    expect(BLOCK).toMatch(/DF_SANDBOX_EXPOSE/);
    const thenAt = BLOCK.indexOf("; then");
    expect(thenAt).toBeGreaterThan(-1);
    // A real conditional: the branch opens BEFORE the first published value, and closes after it.
    expect(BLOCK.indexOf("NodePort")).toBeGreaterThan(thenAt);
    expect(BLOCK.indexOf("\nfi")).toBeGreaterThan(BLOCK.indexOf("NodePort"));
  });

  it("publishes BOTH services, so the client reaches the server off-loopback too", () => {
    expect(BLOCK).toMatch(/ingress-gateway\.gateway\.service\.type=NodePort/);
    expect(BLOCK).toMatch(/opensandbox-server\.server\.service\.type=NodePort/);
  });

  it("announces a gateway address the host can actually reach", () => {
    // The chart's announced host does not resolve; the published port is what makes it reachable.
    expect(BLOCK).toMatch(/NODE_IP="\$\(minikube ip\)"/);
    expect(BLOCK).toMatch(/GATEWAY_HOST="\$\{NODE_IP\}:\$\{GATEWAY_NODEPORT\}"/);
  });

  it("hands the exposure arguments to the Helm install at the CALL SITE", () => {
    // Anchored on the call, not on the bare identifier: `/EXPOSE_ARGS/` alone is satisfied by the
    // array's own declaration and would pass with the wiring absent.
    const helmAt = SCRIPT.indexOf("upgrade --install opensandbox");
    expect(helmAt).toBeGreaterThan(-1);
    const argv = SCRIPT.slice(helmAt, SCRIPT.indexOf("\n\n", helmAt));
    expect(argv).toMatch(/EXPOSE_ARGS\[@\]/);
    expect(argv).toMatch(/opensandbox-server\.server\.gateway\.host="?\$\{GATEWAY_HOST\}/);
  });

  it("keeps the chart's announced host as the DEFAULT when the flag is absent", () => {
    expect(SCRIPT).toMatch(/GATEWAY_HOST="\$\{GATEWAY_HOST:-opensandbox\.example\.com\}"/);
  });

  it("CONTROL: nothing outside the block ever publishes a port", () => {
    const outside = SCRIPT.slice(0, START) + SCRIPT.slice(END);
    expect(outside).not.toMatch(/NodePort/);
  });
});
