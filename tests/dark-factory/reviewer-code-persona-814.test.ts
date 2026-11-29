/**
 * #814 - the Code Reviewer's persona is the deliverable, and the five fields are the contract.
 *
 * The load-bearing field for THIS role is the non-scope: it must disclaim security explicitly, because
 * `reviewer-security` (#815) holds that lens and each reviewer disclaiming the other's work is what stops the
 * pair reporting the same finding twice. A vague non-scope is the failure both issues name, so it is asserted
 * here rather than left to prose discipline.
 *
 * The fields are asserted as headings so the contract is machine-checkable in one place, and the prose behind
 * them stays free to change.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PERSONA = join(process.cwd(), "agent", "subagents", "reviewer-code", "instructions.md");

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

describe("#814 the Code Reviewer persona declares the five fields", () => {
  it("declares all five, as headings", () => {
    for (const field of ["the lens", "the non-scope", "how it reports", "fail-direction", "may it edit?"]) {
      expect(section(field), `missing section: ${field}`).not.toBe("");
    }
  });

  it("names every lens it is responsible for", () => {
    const lens = section("the lens").toLowerCase();
    for (const term of ["correctness", "consistency", "maintainability", "loading", "empty", "accessibility", "design"]) {
      expect(lens, `lens does not name ${term}`).toContain(term);
    }
  });

  it("disclaims security EXPLICITLY, listing the parts the Security Guard owns", () => {
    const nonScope = section("the non-scope").toLowerCase();
    expect(nonScope).toContain("security");
    // The specific parts, so "we don't do security" cannot be read as covering only one of them.
    for (const term of ["credential", "injection", "authorization", "tenancy", "leak"]) {
      expect(nonScope, `non-scope does not name ${term}`).toContain(term);
    }
    // ...and names the role that DOES own it, so the hand-off is unambiguous.
    expect(nonScope).toContain("reviewer-security");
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
    expect(fail).toMatch(/not the same|distinct|different|never/);
  });

  it("answers 'may it edit?' with No, and says the Developer applies", () => {
    const edit = section("may it edit?").toLowerCase();
    expect(edit).toMatch(/\bno\b/);
    expect(edit).toContain("developer");
  });
});
