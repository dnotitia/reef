import { AkbApiError } from "@reef/core";
import { describe, expect, it, vi } from "vitest";
import { isRetryableAkbReadError, retryAkbRead } from "./akbReadRetry.js";

describe("retryAkbRead", () => {
  it.each([429, 500])("classifies AKB status %i as retryable", (status) => {
    expect(
      isRetryableAkbReadError(
        new AkbApiError({ status, message: "temporarily unavailable" }),
      ),
    ).toBe(true);
  });

  it("stops after the configured attempt bound", async () => {
    const error = new AkbApiError({ status: 503, message: "unavailable" });
    const read = vi.fn(async () => {
      throw error;
    });
    const wait = vi.fn(async () => undefined);

    await expect(retryAkbRead(read, { wait, maxAttempts: 3 })).rejects.toBe(
      error,
    );
    expect(read).toHaveBeenCalledTimes(3);
    expect(wait).toHaveBeenCalledTimes(2);
  });
});
