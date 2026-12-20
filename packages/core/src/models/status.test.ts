import { describe, expect, it } from "vitest";
import {
  ACTIVE_STATUSES,
  isForwardStatus,
  isResolvedStatus,
  isStaleResolved,
} from "./status";

describe("isForwardStatus", () => {
  it("allows single-step forward moves", () => {
    expect(isForwardStatus("todo", "in_progress")).toBe(true);
    expect(isForwardStatus("in_progress", "in_review")).toBe(true);
    expect(isForwardStatus("in_review", "done")).toBe(true);
  });

  it("treats closed as terminal (highest rank)", () => {
    expect(isForwardStatus("done", "closed")).toBe(true);
    expect(isForwardStatus("todo", "closed")).toBe(true);
    expect(isForwardStatus("closed", "done")).toBe(false);
    expect(isForwardStatus("closed", "todo")).toBe(false);
  });

  it("ranks backlog before every other status (REEF-109)", () => {
    // Leaving the backlog is consistently forward; nothing moves *back* into it, so
    // the AI forward-moving guard can not suggest demoting an issue to backlog.
    expect(isForwardStatus("backlog", "todo")).toBe(true);
    expect(isForwardStatus("backlog", "in_progress")).toBe(true);
    expect(isForwardStatus("backlog", "done")).toBe(true);
    expect(isForwardStatus("todo", "backlog")).toBe(false);
    expect(isForwardStatus("in_progress", "backlog")).toBe(false);
    expect(isForwardStatus("backlog", "backlog")).toBe(false);
  });
});

describe("isResolvedStatus", () => {
  it("treats done and closed as resolved", () => {
    expect(isResolvedStatus("done")).toBe(true);
    expect(isResolvedStatus("closed")).toBe(true);
  });

  it("treats open lifecycle statuses as unresolved", () => {
    expect(isResolvedStatus("todo")).toBe(false);
    expect(isResolvedStatus("in_progress")).toBe(false);
    expect(isResolvedStatus("in_review")).toBe(false);
  });

  it("treats backlog as unresolved — uncommitted, not done (REEF-109)", () => {
    expect(isResolvedStatus("backlog")).toBe(false);
  });
});

describe("isStaleResolved", () => {
  // A fixed "now" so the windows are exercised deterministically (no Date.now()).
  const NOW = Date.parse("2026-06-19T00:00:00Z");
  const daysAgo = (days: number): string =>
    new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString();

  it("is never stale for an active (non-resolved) status", () => {
    for (const status of ACTIVE_STATUSES) {
      expect(
        isStaleResolved({ status, lastStatusChange: daysAgo(999), now: NOW }),
      ).toBe(false);
    }
    expect(
      isStaleResolved({
        status: "backlog",
        lastStatusChange: daysAgo(999),
        now: NOW,
      }),
    ).toBe(false);
  });

  it("is never stale without a parseable anchor (legacy rows stay visible)", () => {
    expect(isStaleResolved({ status: "done", now: NOW })).toBe(false);
    expect(
      isStaleResolved({ status: "done", lastStatusChange: null, now: NOW }),
    ).toBe(false);
    expect(
      isStaleResolved({
        status: "closed",
        lastStatusChange: "not-a-date",
        now: NOW,
      }),
    ).toBe(false);
  });

  it("hides a done issue only past the 28-day completed window", () => {
    expect(
      isStaleResolved({
        status: "done",
        lastStatusChange: daysAgo(27),
        now: NOW,
      }),
    ).toBe(false);
    expect(
      isStaleResolved({
        status: "done",
        lastStatusChange: daysAgo(29),
        now: NOW,
      }),
    ).toBe(true);
  });

  it("uses the shorter 7-day canceled window for non-completed close reasons", () => {
    for (const reason of [
      "duplicate",
      "wont_fix",
      "invalid",
      "stale",
    ] as const) {
      expect(
        isStaleResolved({
          status: "closed",
          closedReason: reason,
          lastStatusChange: daysAgo(6),
          now: NOW,
        }),
      ).toBe(false);
      expect(
        isStaleResolved({
          status: "closed",
          closedReason: reason,
          lastStatusChange: daysAgo(8),
          now: NOW,
        }),
      ).toBe(true);
    }
  });

  it("treats a closed issue with no reason as the canceled bucket (7 days)", () => {
    expect(
      isStaleResolved({
        status: "closed",
        closedReason: null,
        lastStatusChange: daysAgo(10),
        now: NOW,
      }),
    ).toBe(true);
    // …and a completed-bucket age (between the two windows) would NOT hide it if
    // it were completed — confirming the bucket split actually bites.
    expect(
      isStaleResolved({
        status: "closed",
        closedReason: "completed",
        lastStatusChange: daysAgo(10),
        now: NOW,
      }),
    ).toBe(false);
  });

  it("uses caller-provided workspace window days", () => {
    expect(
      isStaleResolved({
        status: "done",
        lastStatusChange: daysAgo(10),
        now: NOW,
        completedWindowDays: 5,
      }),
    ).toBe(true);
    expect(
      isStaleResolved({
        status: "closed",
        closedReason: "wont_fix",
        lastStatusChange: daysAgo(3),
        now: NOW,
        canceledWindowDays: 2,
      }),
    ).toBe(true);
  });

  it("falls back to default windows for invalid caller-provided days", () => {
    expect(
      isStaleResolved({
        status: "done",
        lastStatusChange: daysAgo(20),
        now: NOW,
        completedWindowDays: -1,
      }),
    ).toBe(false);
    expect(
      isStaleResolved({
        status: "closed",
        closedReason: "wont_fix",
        lastStatusChange: daysAgo(10),
        now: NOW,
        canceledWindowDays: Number.NaN,
      }),
    ).toBe(true);
  });
});
