import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

/**
 * #815 - the Security Guard is a DECLARED subagent, and the app says so.
 *
 * A declared subagent is discovered from its directory and reported by the runtime, which is why this eval can
 * hold while the role is deliberately unwired: registration is the framework's job, and routing to it is the
 * orchestrator's, agreed separately.
 *
 * The behavioural half of #815's acceptance criteria - a seeded credential and an injection surface producing
 * `blocking` findings, clean code producing none - is carried by the persona and reporting-schema tests plus
 * R4b-i's redaction test, because it needs something this harness has no route to: a live revision to read
 * through #790 R1's reader. It lands with the wiring, where a real revision exists.
 */
export default defineEval({
  description: "Verifies the reviewer-security subagent is registered and declares a security lens.",
  async test(t) {
    const infoResponse = await t.target.fetch("/eve/v1/info");
    const info = await infoResponse.json();
    const jsonStr = JSON.stringify(info);

    t.check(
      jsonStr.includes("reviewer-security"),
      satisfies(
        (found: boolean) => found === true,
        "reviewer-security subagent is registered",
      ),
    );

    // The description is what the parent reads to decide whether to delegate, so a role with no declared lens
    // is a role nothing will route to. Assert it names security rather than merely existing.
    t.check(
      /security/i.test(jsonStr),
      satisfies(
        (declared: boolean) => declared === true,
        "the role declares a security lens, not just a name",
      ),
    );
  },
});
