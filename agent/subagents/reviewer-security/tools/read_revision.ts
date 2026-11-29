import { defineTool } from "eve/tools";
import { z } from "zod";
import { openSandboxView } from "../../../lib/dark-factory/sandbox-view";

/**
 * #815 - the Security Guard's only way to see the revision.
 *
 * This is #790 R1's read-only workspace reader, and it is read-only BY CONSTRUCTION: the reader's surface
 * exposes list and read and no write path at all, so this role cannot change the code it reviews even if the
 * model decides to try. That is what makes "only the Developer makes changes" true rather than aspirational.
 *
 * A refusal from the reader is returned as a refusal - never worked around. In particular this tool will not
 * disable certificate or TLS verification to make a read succeed (ADR 0039), and it does not fall back to the
 * host filesystem when the sandbox is unreachable: "could not read" is a result the reviewer must report, not
 * a problem this tool may paper over.
 */
export default defineTool({
  description:
    "Read the Developer's revision from the live sandbox. With no `path`, list the workspace root; with a " +
    "`path`, return that file's contents as text. Read-only: there is no way to write, execute or change " +
    "anything in the sandbox through this tool. If the sandbox cannot be reached or the path cannot be read, " +
    "the refusal is returned verbatim and must be reported rather than retried differently.",
  inputSchema: z.object({
    runId: z.string().min(1).describe("the run whose sandbox should be read"),
    path: z
      .string()
      .optional()
      .describe("a path inside the workspace to read; omit to list the workspace root"),
  }),
  async execute({ runId, path }: { runId: string; path?: string }) {
    const view = await openSandboxView({ runId });
    if (!view.ok) {
      return { readable: false as const, reason: view.reason, message: view.message };
    }
    try {
      const session = view.session;
      if (!path) {
        const entries = await session.reader.files.listDirectory({ path: session.workspace });
        return { readable: true as const, workspace: session.workspace, entries: entries.map((e) => e.path) };
      }
      const raw: unknown = await session.reader.files.readFile(path);
      // The sandbox handle types its read as `unknown`; R1 narrows it exactly this way, and so does this.
      return { readable: true as const, path, contents: typeof raw === "string" ? raw : String(raw) };
    } finally {
      // Release the VIEW, never the sandbox: the run owns it, and reaping it is the runner's business.
      await view.session.release();
    }
  },
});
