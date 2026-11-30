/**
 * #835 - what leaves the process, decided by us rather than by a default.
 *
 * Measured on the first real trace: the model-call spans arrived in LangSmith carrying the prompt AND the
 * completion, while every workflow span stayed empty. Eve documents metadata without content "by default", and
 * its declaration explains the discrepancy - `recordInputs`/`recordOutputs` are deprecated because content is
 * captured upstream, and `exportPolicy` is not available on a custom `otelIntegration`. So the default is not a
 * control here, and this is: a transform the exporter runs on every span before it is sent.
 *
 * The behaviour is a pure function so it can be asserted without a network, a key or a real span.
 */

/** The attribute prefixes that carry model or tool CONTENT rather than metadata. */
const CONTENT_PREFIXES = [
  "ai.prompt", // the exact messages sent to the model
  "ai.response", // the completion, its text and any object it produced
  "ai.toolCall", // tool arguments and results
  "gen_ai.prompt", // the OpenTelemetry semconv spellings of the same content
  "gen_ai.completion",
  "input.value",
  "output.value",
];

/** Is this attribute key content rather than metadata? */
export function isContentAttribute(key: string): boolean {
  return CONTENT_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Anything with an attribute bag - the shape the exporter hands to a transform. */
interface SpanLike {
  readonly attributes: Record<string, unknown>;
}

/**
 * Drop content attributes, keep everything else. Token usage survives on purpose: `ai.usage.*` is the whole
 * reason a trace is useful for cost and throughput, and it is metadata rather than content.
 *
 * Returns a COPY rather than mutating, so an exporter that shares the span with another destination cannot be
 * surprised by a destination-specific policy.
 */
export function stripSpanContent<T extends SpanLike>(span: T): T {
  const kept = Object.fromEntries(Object.entries(span.attributes).filter(([key]) => !isContentAttribute(key)));
  return { ...span, attributes: kept };
}
