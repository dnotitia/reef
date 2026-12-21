import { describe, expect, it } from "vitest";
import type { IssueMetadata } from "../../../schemas/issues/metadata";
import { buildPutRequestBody } from "../core/shared";

const ISSUE: IssueMetadata = {
  id: "REEF-001",
  title: "Fix the login flow",
  status: "todo",
  created_at: "2026-05-01T00:00:00.000Z",
  created_by: "alice",
  updated_at: "2026-05-01T00:00:00.000Z",
  updated_by: "alice",
  labels: ["bug", "frontend"],
  depends_on: ["REEF-002"],
  blocks: ["REEF-003"],
  related_to: ["REEF-004"],
};
const RELATIONS = {
  depends_on: ["akb://reef-acme/doc/other.md"],
  related_to: ["akb://reef-acme/doc/third.md", "akb://reef-acme/doc/fourth.md"],
};

describe("buildPutRequestBody", () => {
  it("publishes the issue document as active (no draft noise in MCP grounding)", () => {
    // reef does not reads the document lifecycle status, but the akb default of
    // `draft` leaks into grounding and wastes agent tokens — REEF-035.
    expect(
      buildPutRequestBody("reef-acme", ISSUE, "body", RELATIONS).status,
    ).toBe("active");
  });
});
