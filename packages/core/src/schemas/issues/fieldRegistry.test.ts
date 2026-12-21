import { describe, expect, it } from "vitest";
import {
  ISSUE_FIELD_MESSAGES_EN,
  STATUS_OPTIONS,
  WORKFLOW_STATUS_OPTIONS,
  naturalSortOrder,
} from "./fieldRegistry";

describe("fieldRegistry", () => {
  describe("backlog status (REEF-109)", () => {
    it("derives WORKFLOW_STATUS_OPTIONS as STATUS_OPTIONS minus backlog", () => {
      expect(STATUS_OPTIONS).toContain("backlog");
      expect(WORKFLOW_STATUS_OPTIONS).not.toContain("backlog");
      expect([...WORKFLOW_STATUS_OPTIONS]).toEqual(
        STATUS_OPTIONS.filter((s) => s !== "backlog"),
      );
    });
  });

  describe("sort metadata (REEF-059)", () => {
    it("picks a forward-reading natural order for dates and titles, strongest-first otherwise", () => {
      expect(naturalSortOrder("due_date")).toBe("asc");
      expect(naturalSortOrder("start_date")).toBe("asc");
      expect(naturalSortOrder("title")).toBe("asc");
      expect(naturalSortOrder("priority")).toBe("desc");
      expect(naturalSortOrder("created_at")).toBe("desc");
      expect(naturalSortOrder("updated_at")).toBe("desc");
      expect(naturalSortOrder("estimate_points")).toBe("desc");
      expect(naturalSortOrder("reef_id")).toBe("desc");
      expect(ISSUE_FIELD_MESSAGES_EN.sortField.reef_id).toBe("Ticket number");
      expect(ISSUE_FIELD_MESSAGES_EN.sortDirection.reef_id.asc).toBe(
        "Smallest → Largest",
      );
    });
  });
});
