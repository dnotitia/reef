import { createQueryWrapper } from "@/test-support/query";

import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/apiClient", () => ({ apiFetch: vi.fn() }));

import { apiFetch } from "@/lib/apiClient";
import { useAiAvailable } from "./useAiAvailable";

const mockFetch = vi.mocked(apiFetch);

describe("useAiAvailable", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  it("returns deployment AI availability from /api/ai/status", async () => {
    mockFetch.mockResolvedValueOnce(
      Response.json({
        isConfigured: true,
        model: "deepseek/deepseek-v4-flash",
      }),
    );

    const { result } = renderHook(() => useAiAvailable(), {
      wrapper: createQueryWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current).toEqual({
      isAvailable: true,
      isLoading: false,
      model: "deepseek/deepseek-v4-flash",
    });
    expect(mockFetch).toHaveBeenCalledWith("/api/ai/status");
  });

  it("treats failed status requests as unavailable", async () => {
    mockFetch.mockResolvedValueOnce(new Response("nope", { status: 500 }));

    const { result } = renderHook(() => useAiAvailable(), {
      wrapper: createQueryWrapper(),
    });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isAvailable).toBe(false);
    expect(result.current.model).toBeNull();
  });
});
