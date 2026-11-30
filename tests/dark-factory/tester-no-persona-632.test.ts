/**
 * #632 - the Tester is a deterministic role and deliberately has no persona prompt.
 *
 * The epic (#628) says every role's persona lives in one discoverable place. Applied literally to the Tester
 * that rule gives the wrong answer: the role wraps an injected CommandRunner and a list of ValidationChecks and
 * makes no model call at all, so it has no persona to relocate. What #632 closes is the SILENCE - a contributor
 * applying the rule meets a role with no persona, reads it as an omission, and invents a prompt for the only
 * role whose whole value is being deterministic.
 *
 * Soundness notes, because this file guards prose and prose is easy to guard uselessly:
 * - The "no model call" case is an INVARIANT: it holds today and must keep holding. It carries a POSITIVE
 *   CONTROL asserting machinery the module really does contain, because a guard reading the wrong path (or an
 *   empty slice) reports the same zero as a genuine absence.
 * - Its negative assertions are made against the IMPORT and the CALL SHAPE, never against keywords, so the
 *   prose that explains the decision cannot satisfy them.
 * - AC2's "alongside/before" is asserted as ADJACENCY: an appended section satisfies a presence check while
 *   violating the placement, so the heading indices are compared too.
 * - The two decision cases (AC1, AC2) are RED until the documents say it; that split is deliberate and
 *   reported, not hidden.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const TESTER = join(process.cwd(), "agent", "lib", "dark-factory", "tester-agent.ts");
const AGENTS_MD = join(process.cwd(), "AGENTS.md");

const tester = () => readFileSync(TESTER, "utf8");
const agents = () => readFileSync(AGENTS_MD, "utf8");

/** The module's leading block comment: the first thing a reader of the source meets. */
function header(src: string): string {
  const end = src.indexOf("*/");
  return end === -1 ? src : src.slice(0, end);
}

/**
 * Slice a `## ` section from its heading to the next `## ` heading, by pattern rather than exact wording, so
 * the section's title stays free to improve. Returns an empty body when the heading is absent, which is what
 * makes the non-vacuity assertion below meaningful.
 */
function section(text: string, headingPattern: RegExp): { body: string; start: number } {
  const match = headingPattern.exec(text);
  if (match === null || match.index === undefined) return { body: "", start: -1 };
  const rest = text.slice(match.index + match[0].length);
  const end = rest.indexOf("\n## ");
  return { body: end === -1 ? rest : rest.slice(0, end), start: match.index };
}

describe("#632 the Tester documents why it has no persona prompt", () => {
  it("AC1: states the decision in the module's own header", () => {
    const head = header(tester());
    expect(head, "tester-agent.ts should open with a block comment").toMatch(/^\/\*\*/);
    const lower = head.toLowerCase();
    expect(lower).toContain("deterministic");
    expect(lower).toContain("persona");
    expect(lower).toMatch(/no (llm )?persona|has no persona|without a persona/);
  });

  it("AC1: requires an ADR before a persona is added", () => {
    const lower = header(tester()).toLowerCase();
    expect(lower).toContain("adr");
  });

  it("AC2: AGENTS.md states the convention and names the Tester as its exception", () => {
    const s = section(agents(), /^##\s+.*persona.*$/im);
    expect(s.start, "no persona section in AGENTS.md").toBeGreaterThan(-1);
    expect(s.body.length, "the persona section must not be empty").toBeGreaterThan(0);
    expect(s.body).toContain("instructions.md");
    expect(s.body).toMatch(/Tester/);
    expect(s.body.toLowerCase()).toMatch(/exception|by design|deterministic/);
  });

  it("AC2: the section sits after the generated blocks and before the Coverage section", () => {
    const text = agents();
    const persona = section(text, /^##\s+.*persona.*$/im).start;
    const generated = text.indexOf("<!-- END:nextjs-agent-rules -->");
    const coverage = text.indexOf("\n## Coverage");
    expect(persona).toBeGreaterThan(-1);
    expect(generated).toBeGreaterThan(-1);
    expect(coverage).toBeGreaterThan(-1);
    // `next dev` rewrites its own block, so hand-written content must sit after it...
    expect(persona, "the section must sit after the generated blocks").toBeGreaterThan(generated);
    // ...and adjacency is part of the requirement, so appending at the end of the file would fail here.
    expect(persona, "the section must sit before the Coverage section").toBeLessThan(coverage);
  });

  it("the role stays deterministic: the module takes no model dependency (invariant)", () => {
    const src = tester();
    // POSITIVE CONTROL - machinery this module genuinely contains, so a wrong-path or empty read cannot pass.
    expect(src).toContain("CommandRunner");
    expect(src).toContain("timeoutMs");
    // THE INVARIANT. Scoped to the import and the call shape, so explanatory prose cannot satisfy it.
    expect(src).not.toMatch(/from\s+["'](@ai-sdk|eve)/);
    expect(src).not.toMatch(/\b(generateText|generateObject|streamText|streamObject|createOpenAI)\s*\(/);
  });
});
