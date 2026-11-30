/**
 * #835 - the LangSmith destination for this agent's traces.
 *
 * One file per destination: with `experimental.instrumentationProviders` on, eve requires this layout and
 * rejects a single `agent/instrumentation.ts`. `otelIntegration` hands the exporter to eve, which wraps it in
 * its own batching processor - so this is the whole declaration, and the edge cases (flush, shutdown) stay the
 * framework's.
 *
 * WHAT IS SENT. eve records metadata WITHOUT model or tool inputs and outputs, and both content categories are
 * opt-in, so a trace carries timing, token counts and structure rather than prompts and completions. That
 * matters here more than usual: a run's inputs are an operator's source, their issue bodies, and values the
 * reviewers read. The exporter is not asked to record content, and the day someone wants it, the reason to say
 * no should be a decision rather than a default.
 *
 * FAIL-OPEN. With no `LANGSMITH_API_KEY` this declares NOTHING, so tracing is off and a run behaves exactly as
 * it does today. A tracing misconfiguration must not be a run failure - the factory's job is to ship the story.
 */
import { disableInstrumentation } from "eve/instrumentation";
import { otelIntegration, type SpanExporter } from "eve/instrumentation/otel";
import { stripSpanContent } from "../lib/instrumentation/span-content";

const configured = (process.env.LANGSMITH_API_KEY ?? "").trim().length > 0;

/**
 * Imported LAZILY, and that is the fail-open property rather than a style choice: the exporter pulls in
 * `@opentelemetry/exporter-trace-otlp-proto`, an unmet peer of langsmith, so a STATIC import makes the whole
 * module fail to load in any environment that has no key - which is every environment that is not deliberately
 * tracing. The failing test for this file's own fail-open case is what caught it.
 *
 * The cast is the duplicate-OpenTelemetry-versions case rather than a behavioural workaround: the exporter
 * extends OTLPTraceExporter from the SDK copy langsmith pins, so it does carry the teardown method at runtime,
 * while eve's bundled types (a different copy of that SDK) do not declare it.
 */
async function langsmithDestination() {
  const { LangSmithOTLPTraceExporter } = await import("langsmith/experimental/otel/exporter");
  // The exporter runs this on every span before sending. Measured reason above: the content attributes were
  // arriving in LangSmith, and no Eve-side flag stops it on this surface.
  const exporter = new LangSmithOTLPTraceExporter({
    transformExportedSpan: (span) => stripSpanContent(span),
  }) as unknown as SpanExporter;
  // MEASURED, not assumed (#835): with only `traceExporter` set, the llm spans arrived in LangSmith carrying
  // the prompt AND the completion - inputs and outputs both present, on the model-call spans specifically. Eve
  // documents metadata without content "by default", and its declaration explains why that default does not
  // reach here: `recordInputs`/`recordOutputs` are deprecated because "content is captured upstream and redacted
  // by destination policies". The destination policy is therefore the control that counts, and a run's content
  // is an operator's private repository.
  return otelIntegration({
    traceExporter: exporter,
    // MEASURED, not assumed (#835): with ONLY `traceExporter` set, the llm spans arrived in LangSmith carrying
    // the prompt and the completion - inputs AND outputs present on the model-call spans, while every workflow
    // span stayed empty. A run's content is an operator's private repository, so it must not leave.
    //
    // `exportPolicy` is not available on a custom `otelIntegration` (tsc rejects it - it belongs to the managed
    // destinations), which leaves this pair: deprecated in the declaration in favour of that policy, but the
    // documented control on this surface, and the one the trace is used to verify.
    recordInputs: false,
    recordOutputs: false,
  });
}

export default configured ? await langsmithDestination() : disableInstrumentation();
