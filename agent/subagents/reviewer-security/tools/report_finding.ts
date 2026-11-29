import { defineTool } from "eve/tools";
import { z } from "zod";
import { credentialValues, redactCredentials } from "../../../lib/dark-factory/sandbox-view";

/**
 * #815 - how the Security Guard reports, and the one rule its own output obeys.
 *
 * The shape is a schema rather than a request in prose, because "cause and owner are named" (#743) is what
 * makes a finding actionable and routable; a free-text report can omit either and still look complete.
 *
 * `renderFinding` is where a security reviewer's own output is treated as a security surface. A finding that
 * quotes the credential it found discloses that value to everyone who can read the review - and the review is
 * read in more places than the code. So finding text passes through the redactor built for R4b-i, and only
 * CONFIGURED values are removed: a "looks like a secret" filter would be a guess.
 */
export const findingSchema = z.object({
  finding: z.string().min(1),
  severity: z.enum(["blocking", "advisory"]),
  cause: z.string().min(1),
  owner: z.string().min(1),
  location: z.string().min(1),
});

export type Finding = z.infer<typeof findingSchema>;

/** Render one finding for the operator. Pure, so the redaction is testable without the model in the loop. */
export function renderFinding(finding: Finding, env: Record<string, string | undefined>): string {
  const text =
    `[${finding.severity}] ${finding.finding} ` +
    `(at ${finding.location}) - cause: ${finding.cause}; owner: ${finding.owner}`;
  return redactCredentials(text, credentialValues(env));
}

export default defineTool({
  description:
    "Report one security or robustness finding about the Developer's revision. Call this once per finding, with " +
    "the mechanism (`cause`) and the party responsible (`owner`) named. Severity is `blocking` only for a " +
    "reachable exploit path, a crash or unbounded leak, or a credential exposure; otherwise `advisory`. Name the " +
    "LOCATION of a credential, never its value. Reporting is not editing: findings are returned for the " +
    "operator and the Developer to act on.",
  inputSchema: findingSchema,
  async execute(finding: Finding) {
    return { reported: true as const, finding: renderFinding(finding, process.env) };
  },
});
