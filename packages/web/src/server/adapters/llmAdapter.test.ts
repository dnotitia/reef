import { LlmError } from "@reef/core";
import { type CoreLogger, setCoreLogger } from "@reef/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLlmAdapter } from "./llmAdapter";

// ─── AI SDK Mocks ─────────────────────────────────────────────────────────────
// vi.mock is hoisted to the top of the module by Vitest. Use vi.hoisted() to
// declare mock function refs that can be referenced both in vi.mock factories
// and in test bodies.

const { mockGenerateText, mockOpenAiProvider, mockWrapLanguageModel } =
  vi.hoisted(() => {
    const mockModelInstance = { type: "stub-language-model" };
    const mockOpenAiProvider = Object.assign(
      vi.fn(() => mockModelInstance),
      {
        chat: vi.fn(() => mockModelInstance),
      },
    );
    const mockGenerateText = vi.fn();
    const mockWrapLanguageModel = vi.fn(({ model }) => ({
      type: "identified-language-model",
      wrapped: model,
    }));
    return {
      mockGenerateText,
      mockOpenAiProvider,
      mockWrapLanguageModel,
    };
  });

vi.mock("ai", () => ({
  generateText: mockGenerateText,
  wrapLanguageModel: mockWrapLanguageModel,
}));

vi.mock("@ai-sdk/openai", () => ({
  createOpenAI: vi.fn(() => mockOpenAiProvider),
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeParams() {
  return {
    apiKey: "test-api-key",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o",
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("createLlmAdapter", () => {
  describe("adapter.generateText", () => {
    it("merges telemetry into the AI SDK call without recording inputs or outputs", async () => {
      mockGenerateText.mockResolvedValueOnce({
        text: "ok",
        finishReason: "stop",
      });

      const adapter = createLlmAdapter(makeParams());
      await adapter.generateText({
        model: adapter.model(),
        prompt: "test",
      });

      const callArgs = mockGenerateText.mock.calls[0][0] as {
        telemetry: {
          isEnabled: boolean;
          functionId: string;
          recordInputs: boolean;
          recordOutputs: boolean;
        };
      };
      expect(callArgs.telemetry).toMatchObject({
        isEnabled: true,
        functionId: "reef.generateText",
        recordInputs: false,
        recordOutputs: false,
      });
    });

    describe("token usage + finish reason capture (REEF-271)", () => {
      afterEach(() => {
        setCoreLogger(null);
      });

      function captureObserve() {
        const calls: Array<{
          fields: Record<string, unknown>;
          msg: string;
        }> = [];
        const record = () => (fields: Record<string, unknown>, msg: string) => {
          calls.push({ fields, msg });
        };
        const logger: CoreLogger = {
          info: record(),
          warn: record(),
          debug: record(),
        };
        setCoreLogger(logger);
        return calls;
      }

      it("records result usage and finish reason in the backend measurement", async () => {
        mockGenerateText.mockResolvedValueOnce({
          text: "ok",
          usage: { inputTokens: 11, outputTokens: 22 },
          finishReason: "stop",
        });
        const calls = captureObserve();

        const adapter = createLlmAdapter(makeParams());
        await adapter.generateText({ model: adapter.model(), prompt: "hi" });

        const line = calls.find((c) => c.msg === "llm.generateText");
        expect(line).toBeDefined();
        expect(line?.fields).toMatchObject({
          "llm.model": "gpt-4o",
          "llm.usage.prompt_tokens": 11,
          "llm.usage.completion_tokens": 22,
          "llm.finish_reason": "stop",
        });
      });
    });

    it("LlmError preserves the original error message in context", async () => {
      mockGenerateText.mockRejectedValueOnce(new Error("rate limited"));

      const adapter = createLlmAdapter(makeParams());
      try {
        await adapter.generateText({ model: adapter.model(), prompt: "test" });
        expect.fail("should have thrown");
      } catch (err) {
        expect(err).toBeInstanceOf(LlmError);
        // The detail is now flattened via extractErrorDetail so the original
        // message is embedded ("err=Error: rate limited"); we just care that
        // the substring survives so callers can still diagnose.
        expect((err as LlmError).context.message).toMatch(/rate limited/);
      }
    });
  });
});
