import { describe, expect, it } from "vitest";
import {
  AgentRunRequestSchema,
  WorkspaceChatAgentInputSchema,
  WorkspaceChatRequestBodySchema,
} from "./agentRun";

describe("agent run request schemas", () => {
  it("validates workspace chat task input", () => {
    expect(
      AgentRunRequestSchema.parse({
        task_id: "chat.workspace",
        input: {
          messages: [
            {
              id: "m-1",
              role: "user",
              parts: [{ type: "text", text: "Show project status" }],
            },
          ],
        },
      }),
    ).toMatchObject({
      task_id: "chat.workspace",
      input: { messages: expect.any(Array) },
    });
  });

  it("keeps chat message validation strict for text parts", () => {
    expect(
      WorkspaceChatAgentInputSchema.safeParse({
        messages: [{ id: "m-1", role: "user", parts: [{ type: "text" }] }],
      }).success,
    ).toBe(false);
  });

  it("requires chat message ids for AI SDK UIMessage compat", () => {
    expect(
      WorkspaceChatAgentInputSchema.safeParse({
        messages: [
          {
            role: "user",
            parts: [{ type: "text", text: "Show project status" }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it("normalizes older chat request messages without ids", () => {
    expect(
      WorkspaceChatRequestBodySchema.parse({
        messages: [
          {
            role: "user",
            parts: [{ type: "text", text: "Show project status" }],
          },
        ],
      }).messages[0]?.id,
    ).toBe("chat-message-0");
  });

  it("allows AI SDK transport metadata around chat messages", () => {
    expect(
      WorkspaceChatAgentInputSchema.safeParse({
        id: "chat-1",
        trigger: "submit-message",
        messageId: "message-1",
        messages: [
          {
            id: "m-1",
            role: "user",
            metadata: { traceId: "trace-1" },
            parts: [{ type: "text", text: "Show project status" }],
          },
        ],
      }).success,
    ).toBe(true);
  });

  it("allows AI SDK text part state and provider metadata", () => {
    expect(
      WorkspaceChatAgentInputSchema.safeParse({
        messages: [
          {
            id: "m-2",
            role: "assistant",
            parts: [
              {
                type: "text",
                text: "Project status is green.",
                state: "done",
                providerMetadata: { openai: { cachedTokens: 12 } },
              },
            ],
          },
        ],
      }).success,
    ).toBe(true);
  });
});
