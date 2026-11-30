/**
 * #835 - tracing for a run that is not a server.
 *
 * Eve invokes `agent/instrumentation/*` "at server startup", so the Dark Factory's own local run - a script that
 * drives the model through the AI SDK directly - registered nothing and produced no spans at all. This is the
 * runner's own registration: the AI SDK's global telemetry hook, pointed at the same destination as the server,
 * so the whole pipeline becomes visible rather than just the eval path.
 *
 * WHY THE AI SDK HOOK AND NOT EVE'S OTel SEAM. The runner does not go through Eve's harness, and the AI SDK's
 * OpenTelemetry integration is not a dependency this repo can import (Eve bundles its own copy). LangSmith's
 * integration for the AI SDK is, and it carries its own content hooks - so the policy is the vendor's documented
 * one rather than an internal path that shifts under an Eve upgrade.
 *
 * METADATA ONLY, for the same reason as the server path: a run's inputs are an operator's private repository and
 * their issue text. `processChildLLMRunInputs`/`Outputs` are what strip the model-level prompt and completion;
 * the run-level pair strips the same from parent runs. Nothing else is filtered, so timings, model names and
 * token usage survive - which is the entire point of tracing a run.
 *
 * FAIL-OPEN. No key means no registration, so a run behaves exactly as it does today and a tracing
 * misconfiguration can never fail a run.
 */
import { registerTelemetry } from "ai";
import { LangSmithTelemetry } from "langsmith/experimental/vercel";

type Env = Record<string, string | undefined>;

/** True when a destination is configured. Exported so the runner can report what it did. */
export function telemetryConfigured(env: Env = process.env): boolean {
  return (env.LANGSMITH_API_KEY ?? "").trim().length > 0;
}

/**
 * Register this process's model calls with LangSmith. Idempotent enough for a script entry point - called once,
 * from the runner's start, before any model call.
 *
 * Returns whether tracing was enabled, so a caller can log it without inspecting the environment again.
 */
export function bootstrapRunnerTelemetry(env: Env = process.env): boolean {
  if (!telemetryConfigured(env)) return false;
  registerTelemetry(
    LangSmithTelemetry({
      projectName: env.LANGSMITH_PROJECT,
      tracingEnabled: true,
      // The content policy, at the level the content actually appears.
      processChildLLMRunInputs: () => ({}),
      processChildLLMRunOutputs: () => ({}),
      processInputs: () => ({}),
      processOutputs: () => ({}),
    }),
  );
  return true;
}
