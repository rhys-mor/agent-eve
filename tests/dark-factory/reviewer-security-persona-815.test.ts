/**
 * #815 - the Security Guard's persona is the deliverable, and #815 makes five fields the contract.
 *
 * A reviewer that declares no non-scope duplicates the Code Reviewer's findings, which is the failure #815
 * exists to prevent - so the non-scope is asserted here rather than left to prose discipline. Same for the
 * fail-direction: a check that could not run must not read as "no findings".
 *
 * The fields are asserted as headings so the contract is machine-checkable in one place, and the prose behind
 * them is free to change without breaking this test.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PERSONA = join(process.cwd(), "agent", "subagents", "reviewer-security", "instructions.md");

const persona = (): string => readFileSync(PERSONA, "utf8");

/** Find a `## `-level section by name, so the assertion does not depend on the prose around it. */
function section(name: string): string {
  const text = persona();
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.trim().toLowerCase() === `## ${name}`.toLowerCase());
  if (start === -1) return "";
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith("## "));
  return (end === -1 ? rest : rest.slice(0, end)).join("\n");
}

describe("#815 the Security Guard persona declares the five fields", () => {
  it("declares all five, as headings", () => {
    for (const field of ["the lens", "the non-scope", "how it reports", "fail-direction", "may it edit?"]) {
      expect(section(field), `missing section: ${field}`).not.toBe("");
    }
  });

  it("names the security categories the lens is responsible for", () => {
    const lens = section("the lens").toLowerCase();
    // The FULL words, so the assertion is exactly as strict as the persona: neither is abbreviated there.
    for (const term of ["credential", "injection", "authorization", "tenancy", "deserialization", "tls", "supply"]) {
      expect(lens, `lens does not name ${term}`).toContain(term);
    }
  });

  it("names the ways code fails or degrades - this role's extension of #815", () => {
    const lens = section("the lens").toLowerCase();
    for (const term of ["leak", "growth", "race", "blocking"]) {
      expect(lens, `lens does not name ${term}`).toContain(term);
    }
  });

  it("disclaims code style and the design system explicitly, rather than merely omitting them", () => {
    const nonScope = section("the non-scope").toLowerCase();
    expect(nonScope).toContain("style");
    expect(nonScope).toContain("design");
    // ...and the criterion the Code Reviewer owns, so the two reviewers cannot both report it.
    expect(nonScope).toMatch(/acceptance criteria|story asked/);
  });

  it("reports in the shape #743 established: severity, cause and owner", () => {
    const reporting = section("how it reports").toLowerCase();
    expect(reporting).toContain("blocking");
    expect(reporting).toContain("advisory");
    expect(reporting).toContain("cause");
    expect(reporting).toContain("owner");
  });

  it("keeps 'could not run' distinct from 'no findings'", () => {
    const fail = section("fail-direction").toLowerCase();
    expect(fail).toMatch(/could not|cannot/);
    expect(fail).toContain("no findings");
    // The distinction is the point: one is a failure, the other is a clean result.
    expect(fail).toMatch(/not the same|distinct|different|never/);
  });

  it("answers 'may it edit?' with No, and says the Developer applies", () => {
    const edit = section("may it edit?").toLowerCase();
    expect(edit).toMatch(/^\s*no\b|\bno\b/);
    expect(edit).toContain("developer");
  });

  it("carries the factory's standing rules: trust the root, never echo a credential", () => {
    const text = persona().toLowerCase();
    expect(text).toMatch(/never disable|do not disable|verification stays on/);
    expect(text).toContain("0039");
    expect(text).toMatch(/never (echo|copy|quote|reproduce)/);
  });
});
