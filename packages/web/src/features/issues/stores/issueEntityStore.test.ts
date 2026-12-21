// @vitest-environment node
import type { IssueListItem } from "@reef/core";
import { beforeEach, describe, expect, it } from "vitest";
import {
  getIssueEntity,
  issueEntityStore,
  purgeAll,
  purgeAllExcept,
  purgeVault,
  removeIssue,
  upsertIssues,
} from "./issueEntityStore";

function item(id: string, over: Partial<IssueListItem> = {}): IssueListItem {
  return {
    id,
    title: id,
    status: "todo",
    created_at: "2026-01-01T00:00:00.000Z",
    created_by: "alice",
    updated_at: "2026-01-01T00:00:00.000Z",
    updated_by: "alice",
    ...over,
  } as IssueListItem;
}

beforeEach(() => purgeAll());

describe("issueEntityStore", () => {
  it("isolates vaults: a lookup never crosses workspaces", () => {
    upsertIssues("v1", [item("REEF-1")]);
    upsertIssues("v2", [item("REEF-9")]);
    expect(getIssueEntity("v2", "REEF-1")).toBeUndefined();
    expect(getIssueEntity("v1", "REEF-9")).toBeUndefined();
  });

  it("preserves entity refs for equal projections from another query key", () => {
    const first = item("REEF-1", { labels: ["search"] });
    upsertIssues("v1", [first]);
    const before = issueEntityStore.state;

    upsertIssues("v1", [item("REEF-1", { labels: ["search"] })]);

    expect(issueEntityStore.state).toBe(before);
    expect(getIssueEntity("v1", "REEF-1")).toBe(first);
  });

  it("treats omitted and undefined optional fields as the same projection", () => {
    const first = item("REEF-1");
    upsertIssues("v1", [first]);
    const before = issueEntityStore.state;

    upsertIssues("v1", [item("REEF-1", { labels: undefined })]);

    expect(issueEntityStore.state).toBe(before);
    expect(getIssueEntity("v1", "REEF-1")).toBe(first);
  });

  it("removeIssue drops one entity", () => {
    upsertIssues("v1", [item("REEF-1"), item("REEF-2")]);
    removeIssue("v1", "REEF-1");
    expect(getIssueEntity("v1", "REEF-1")).toBeUndefined();
    expect(getIssueEntity("v1", "REEF-2")?.id).toBe("REEF-2");
  });

  it("purgeVault clears one workspace only", () => {
    upsertIssues("v1", [item("REEF-1")]);
    upsertIssues("v2", [item("REEF-9")]);
    purgeVault("v1");
    expect(getIssueEntity("v1", "REEF-1")).toBeUndefined();
    expect(getIssueEntity("v2", "REEF-9")?.id).toBe("REEF-9");
  });

  it("purgeAllExcept keeps the active vault, drops the rest", () => {
    upsertIssues("v1", [item("REEF-1")]);
    upsertIssues("v2", [item("REEF-9")]);
    purgeAllExcept("v2");
    expect(getIssueEntity("v1", "REEF-1")).toBeUndefined();
    expect(getIssueEntity("v2", "REEF-9")?.id).toBe("REEF-9");
  });

  it("purgeAll empties the store", () => {
    upsertIssues("v1", [item("REEF-1")]);
    purgeAll();
    expect(issueEntityStore.state.byVault).toEqual({});
  });
});
