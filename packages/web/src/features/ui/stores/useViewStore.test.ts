// @vitest-environment node

import { beforeEach, describe, expect, it } from "vitest";
import { useViewStore } from "./useViewStore";

describe("useViewStore", () => {
  beforeEach(() => {
    // Reset store to initial state between tests
    useViewStore.setState({
      sidebarCollapsed: false,
      newIssueDialogOpen: false,
      newIssueDialogContext: null,
    });
  });

  it("toggleSidebar toggles multiple times correctly", () => {
    expect(useViewStore.getState().sidebarCollapsed).toBe(false);
    useViewStore.getState().toggleSidebar();
    expect(useViewStore.getState().sidebarCollapsed).toBe(true);
    useViewStore.getState().toggleSidebar();
    expect(useViewStore.getState().sidebarCollapsed).toBe(false);
  });

  it("openNewIssueDialog stores optional create context", () => {
    useViewStore.getState().openNewIssueDialog({
      kind: "subIssue",
      parent: { id: "REEF-1", title: "Parent issue" },
      defaults: {
        priority: "high",
        sprintId: "sprint-1",
        milestoneId: "m1",
        labels: ["ui"],
      },
    });

    expect(useViewStore.getState().newIssueDialogOpen).toBe(true);
    expect(useViewStore.getState().newIssueDialogContext).toEqual({
      kind: "subIssue",
      parent: { id: "REEF-1", title: "Parent issue" },
      defaults: {
        priority: "high",
        sprintId: "sprint-1",
        milestoneId: "m1",
        labels: ["ui"],
      },
    });
  });
});
