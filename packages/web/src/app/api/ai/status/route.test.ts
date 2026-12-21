// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

describe("GET /api/ai/status", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns unconfigured status without exposing secret values", async () => {
    vi.stubEnv("REEF_LLM_API_KEY", "");
    vi.stubEnv("REEF_LLM_BASE_URL", "");
    vi.stubEnv("REEF_LLM_MODEL", "");

    const res = GET();

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      isConfigured: false,
      state: "disabled",
      model: null,
    });
  });
});
