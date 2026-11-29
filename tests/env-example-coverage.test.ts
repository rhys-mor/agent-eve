/**
 * Doc-consistency guard (issue #124 / #123).
 *
 * Extracts environment variables referenced by non-test application source
 * (`process.env.<NAME>` or an injected `env.<NAME>`) and asserts each
 * user-settable variable is documented in `.env.example`. This is the regression
 * guard so the documentation gap cannot silently re-open.
 *
 * Vars that are Vercel/CI auto-provided or Playwright-only are whitelisted
 * because they are NOT part of the operator's `.env.example` setup surface.
 */
import { afterEach, beforeEach, describe, it, expect } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = process.cwd();

// Vars that must NOT be required in `.env.example`:
//  - Playwright / CI runtime knobs (not app boot config)
//  - Vercel-provided built-ins (auto-injected, never set manually)
const WHITELIST = new Set<string>([
  "BASE_URL", // Playwright config only
  "CI", // set by CI
  "NODE_ENV", // set by Next.js / Vitest, never by the operator
  "PLAYWRIGHT_EXECUTABLE_PATH", // Playwright config only
  "VERCEL_ENV", // Vercel auto-provided
  "VERCEL_URL", // Vercel auto-provided deployment URL
  "VERCEL_GIT_REPO_OWNER", // Vercel auto-provided
  "VERCEL_GIT_REPO_SLUG", // Vercel auto-provided
  "GITHUB_EVENT_PATH", // GitHub Actions built-in (set by the Actions runner)
  "GITHUB_RUN_ID", // GitHub Actions built-in (unique per workflow run)
]);

// Directories to ignore when scanning for env usage.
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "tests", // test harness, not application config surface
  "evals", // eval harness
  "dist",
  ".next",
  // #563: the Dark Factory's scratch area. `df-workspaces/` is gitignored (.gitignore:19) and
  // holds sandbox checkouts of OTHER repositories - WebFeedPOC among them - whose settings would
  // otherwise be demanded in THIS repository's .env.example.
  "df-workspaces",
]);

const SOURCE_EXT = new Set([".ts", ".js", ".mjs", ".cjs"]);

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith(".") && entry !== ".env.example") continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(entry)) continue;
      out.push(...walk(full));
    } else if (st.isFile() && SOURCE_EXT.has(entry.slice(entry.lastIndexOf(".")))) {
      out.push(full);
    }
  }
  return out;
}

function extractSourceEnvVars(root: string = ROOT): Set<string> {
  const vars = new Set<string>();
  const re = /(?:process\.)?env\.([A-Z][A-Z0-9_]*)/g;
  for (const file of walk(root)) {
    // skip this test file itself (it references env var names as strings)
    if (file.endsWith("env-example-coverage.test.ts")) continue;
    const text = readFileSync(file, "utf8");
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) vars.add(m[1]);
  }
  return vars;
}

function extractDocumentedVars(root: string = ROOT): Set<string> {
  const text = readFileSync(join(root, ".env.example"), "utf8");
  const vars = new Set<string>();
  // A documented var is an ACTIVE (uncommented) line `NAME=...`. The file uses
  // CRLF line endings, so allow an optional leading \r after the line break.
  // Lines whose first non-whitespace character is `#` are examples/comments
  // and must NOT count — an uncommented KEY= line must exist for coverage.
  const re = /^\r?([A-Z][A-Z0-9_]*)\s*=/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) vars.add(m[1]);
  return vars;
}

/**
 * The vars the guard would report as missing, each with the source files that
 * reference it, for whatever tree it is pointed at. The failure message uses this
 * so a developer sees WHERE a missing var is read, not just its name.
 */
function missingEnvVarReferences(root: string = ROOT): Array<{ name: string; files: string[] }> {
  const documented = extractDocumentedVars(root);
  const refs = new Map<string, Set<string>>();
  for (const file of walk(root)) {
    // skip this test file itself (it references env var names as strings)
    if (file.endsWith("env-example-coverage.test.ts")) continue;
    const text = readFileSync(file, "utf8");
    const re = /(?:process\.)?env\.([A-Z][A-Z0-9_]*)/g;
    const fileRefs = new Set<string>();
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) fileRefs.add(m[1]);
    for (const name of fileRefs) {
      if (!refs.has(name)) refs.set(name, new Set());
      refs.get(name)!.add(file);
    }
  }
  return [...refs.entries()]
    .filter(([name]) => !WHITELIST.has(name) && !documented.has(name))
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, files]) => ({ name, files: [...files].sort() }));
}

/** The var names the guard would report as missing, for whatever tree it is pointed at. */
function missingFromEnvExample(root: string = ROOT): string[] {
  return missingEnvVarReferences(root).map((m) => m.name);
}

describe("env.example coverage", () => {
  const sourceVars = extractSourceEnvVars();

  it("documents every user-settable env var referenced by source code", () => {
    const missing = missingEnvVarReferences();
    const message = missing.length
      ? `These source-referenced env vars are missing an active NAME= row in .env.example (add the line next to where it is read):\n` +
        missing.map((m) => `  - ${m.name} (referenced in ${m.files.join(", ")})`).join("\n")
      : "all source-referenced env vars are documented in .env.example";
    expect(
      missing.map((m) => m.name),
      message,
    ).toEqual([]);
  });

  /**
   * #563 - a Dark Factory sandbox checkout of ANOTHER project must not be scanned. `df-workspaces/`
   * is gitignored and holds scratch checkouts (webfeedpoc-177, ...) whose settings are not this
   * repository's, yet every one of them was demanded in `.env.example`.
   *
   * The skip matches the directory NAME at any depth, so a temporary tree exercises the same path
   * without writing into - or depending on - the repo's own scratch directory.
   */
  describe("#563 the walker skips df-workspaces sandbox checkouts", () => {
    let root: string;

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "env-coverage-"));
      mkdirSync(join(root, "df-workspaces", "webfeedpoc-177", "src"), { recursive: true });
      mkdirSync(join(root, "src"), { recursive: true });
      writeFileSync(
        join(root, "df-workspaces", "webfeedpoc-177", "src", "sandbox.ts"),
        "const site = process.env.VITE_WIX_SITE_URL;\n",
      );
      writeFileSync(join(root, "src", "real.ts"), "const setting = process.env.UNDOCUMENTED_SETTING;\n");
      writeFileSync(join(root, ".env.example"), "# nothing is documented in this fixture\n");
    });

    afterEach(() => {
      rmSync(root, { recursive: true, force: true });
    });

    it("does not report a variable read inside a df-workspaces checkout", () => {
      expect(missingFromEnvExample(root)).not.toContain("VITE_WIX_SITE_URL");
    });

    it("CONTROL: still reports a real source variable, so the skip cannot be widened to everything", () => {
      // Without this, adding every directory to SKIP_DIRS would pass the test above.
      expect(missingFromEnvExample(root)).toContain("UNDOCUMENTED_SETTING");
    });

    it("names the source file that references a missing var", () => {
      const entry = missingEnvVarReferences(root).find((m) => m.name === "UNDOCUMENTED_SETTING");
      expect(entry, "expected UNDOCUMENTED_SETTING to be reported as missing").toBeDefined();
      const files = entry ? entry.files : [];
      expect(files.some((f) => f.endsWith(join("src", "real.ts")))).toBe(true);
    });
  });

  it("whitelist contains only vars actually referenced in source", () => {
    // Guard against dead whitelist entries: every whitelisted var MUST still
    // be referenced somewhere in source, otherwise the whitelist is silently
    // broader than the code requires and the "required" set is mis-scoped.
    const deadEntries = [...WHITELIST].filter((v) => !sourceVars.has(v));
    expect(
      deadEntries,
      `These whitelisted vars are NOT referenced in source — remove them or they hide a real required var: ${deadEntries.join(", ")}`,
    ).toEqual([]);
  });
});
