import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

/**
 * #814 - the Code Reviewer is a DECLARED subagent, and the app says so.
 *
 * A declared subagent is discovered from its directory and reported by the runtime, which is why this eval can
 * hold while the role is deliberately unwired: registration is the framework's job, and routing to it is the
 * orchestrator's, agreed separately.
 *
 * The behavioural half of #814's fourth criterion - a seeded defect per lens producing a finding, and clean code
 * producing none - is carried by the persona, shape and seam tests, because it needs something this harness has
 * no route to: a live revision to read through #790 R1's reader. It lands with the wiring, where a real revision
 * exists.
 */
export default defineEval({
  description: "Verifies the reviewer-code subagent is registered and declares its lens.",
  async test(t) {
    const infoResponse = await t.target.fetch("/eve/v1/info");
    const info = await infoResponse.json();
    const jsonStr = JSON.stringify(info);

    t.check(
      jsonStr.includes("reviewer-code"),
      satisfies(
        (found: boolean) => found === true,
        "reviewer-code subagent is registered",
      ),
    );

    // The description is what the parent reads to decide whether to delegate, so a role with no declared lens is
    // a role nothing will route to.
    t.check(
      /correctness/i.test(jsonStr),
      satisfies(
        (declared: boolean) => declared === true,
        "the role declares its correctness lens, not just a name",
      ),
    );

    // ...and the pair must not overlap: this role's description hands security to the other reviewer.
    t.check(
      /reviewer-security/i.test(jsonStr),
      satisfies(
        (disclaimed: boolean) => disclaimed === true,
        "the role disclaims security, naming reviewer-security",
      ),
    );
  },
});
