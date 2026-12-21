import { describe, expect, it } from "vitest";
import { IssueContentSearchRequestSchema } from "./contentSearch";

describe("IssueContentSearchRequestSchema", () => {
  it("trims and accepts two Unicode code points", () => {
    expect(
      IssueContentSearchRequestSchema.parse({ q: "  검색  ", limit: 10 }),
    ).toEqual({ q: "검색", limit: 10 });
  });

  it.each([
    [{ q: "가", limit: 10 }],
    [{ q: "ok", limit: 11 }],
    [{ q: "a".repeat(181), limit: 10 }],
  ])("rejects invalid input %#", (value) => {
    expect(IssueContentSearchRequestSchema.safeParse(value).success).toBe(
      false,
    );
  });
});
