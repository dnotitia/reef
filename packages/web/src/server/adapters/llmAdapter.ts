import { createOpenAI } from "@ai-sdk/openai";
import { SpanStatusCode, trace } from "@opentelemetry/api";
import { LlmError } from "@reef/core";
import { observe } from "@reef/core";
import { extractErrorDetail } from "@reef/core";
import {
  type LanguageModel,
  type LanguageModelMiddleware,
  generateText as aiGenerateText,
  wrapLanguageModel,
} from "ai";

const tracer = trace.getTracer("@reef/web");

export interface CreateLlmAdapterParams {
  apiKey: string;
  baseUrl: string;
  model: string;
}

export interface LlmAdapter {
  /** Each model step gets a fresh request identity and uses `maxRetries: 0`. */
  maxRetries: 0;
  /**
   * Returns the resolved AI SDK language model instance.
   * Created fresh on each call — no module-level singleton.
   */
  model(): LanguageModel;

  /**
   * Thin async wrapper over AI SDK `generateText`.
   * Wraps the call in an OTEL span with proper try/catch/finally hygiene.
   *
   * NOTE: Any `model` field supplied in `options` is **overridden** by the
   * adapter's own `model()` call.
   */
  generateText: typeof aiGenerateText;
}

/**
 * Factory function — per-request LLM adapter.
 *
 * Creates a new adapter instance for each HTTP request. The underlying
 * `createOpenAI` client is constructed lazily inside `model()` so that
 * credentials does not escape into module scope.
 */
export function createLlmAdapter(params: CreateLlmAdapterParams): LlmAdapter {
  const { apiKey, baseUrl, model: modelId } = params;
  const maxRetries = 0 as const;
  const requestIdentityMiddleware: LanguageModelMiddleware = {
    specificationVersion: "v4",
    transformParams: async ({ params: call }) => {
      const headers = Object.fromEntries(
        Object.entries(call.headers ?? {}).filter(
          ([key]) => key.toLowerCase() !== "idempotency-key",
        ),
      );
      return {
        ...call,
        headers: {
          ...headers,
          "Idempotency-Key": globalThis.crypto.randomUUID(),
        },
      };
    },
  };

  function model(): LanguageModel {
    // Constructed fresh each call — credentials scoped to this call frame.
    const openai = createOpenAI({ apiKey, baseURL: baseUrl });
    // Every Reef endpoint uses the same OpenAI-compatible Chat Completions
    // envelope and request identity contract. Core does not classify the
    // endpoint by provider or deployment topology.
    return wrapLanguageModel({
      model: openai.chat(modelId),
      middleware: requestIdentityMiddleware,
    });
  }

  async function generateText(
    ...args: Parameters<typeof aiGenerateText>
  ): Promise<Awaited<ReturnType<typeof aiGenerateText>>> {
    const [options] = args;
    return tracer.startActiveSpan("reef.generateText", async (span) => {
      span.setAttribute("llm.model", modelId);
      try {
        const result = await aiGenerateText({
          ...options,
          model: model(),
          maxRetries,
          telemetry: {
            ...options.telemetry,
            isEnabled: true,
            functionId: options.telemetry?.functionId ?? "reef.generateText",
            recordInputs: false,
            recordOutputs: false,
          },
        });
        // Capture token usage + finish reason (REEF-271). The wrapper previously
        // recorded just `llm.model` and discarded `result.usage`, leaving the
        // other agent paths' LLM cost invisible while `enrichIssue` already
        // captured it (an asymmetry). `observe` puts the same fields on the span (prod cost/
        // usage dashboards) AND, when wired, one dev stdout line per call.
        observe(
          span,
          {
            "llm.model": modelId,
            "llm.usage.prompt_tokens": result.usage?.inputTokens,
            "llm.usage.completion_tokens": result.usage?.outputTokens,
            "llm.finish_reason": result.finishReason ?? "unknown",
          },
          "llm.generateText",
        );
        span.setStatus({ code: SpanStatusCode.OK });
        return result;
      } catch (err) {
        const detail = extractErrorDetail(err);
        const error = err instanceof Error ? err : new Error(detail);
        span.recordException(error);
        span.setStatus({ code: SpanStatusCode.ERROR, message: detail });
        throw new LlmError({ message: detail });
      } finally {
        span.end();
      }
    });
  }

  return {
    maxRetries,
    model,
    generateText: generateText as typeof aiGenerateText,
  };
}
