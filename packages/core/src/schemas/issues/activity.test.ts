import { describe, expect, it } from "vitest";
import {
  ACTIVITY_EVENT_ARCHIVED_CHANGE,
  ACTIVITY_EVENT_ASSIGNEE_CHANGE,
  ACTIVITY_EVENT_ATTACHMENT_ADDED,
  ACTIVITY_EVENT_ATTACHMENT_REMOVED,
  ACTIVITY_EVENT_DUE_DATE_CHANGE,
  ACTIVITY_EVENT_ESTIMATE_CHANGE,
  ACTIVITY_EVENT_IMPL_REF_LINKED,
  ACTIVITY_EVENT_ISSUE_BODY_MENTIONS_CHANGE,
  ACTIVITY_EVENT_ISSUE_TYPE_CHANGE,
  ACTIVITY_EVENT_LABELS_CHANGE,
  ACTIVITY_EVENT_PARENT_CHANGE,
  ACTIVITY_EVENT_PLANNING_LINK,
  ACTIVITY_EVENT_PRIORITY_CHANGE,
  ACTIVITY_EVENT_RELATION_CHANGE,
  ACTIVITY_EVENT_START_DATE_CHANGE,
  ACTIVITY_EVENT_STATUS_CHANGE,
  ACTIVITY_EVENT_TITLE_CHANGE,
  ActivityEventSchema,
  AttachmentAddedPayloadSchema,
  AttachmentRemovedPayloadSchema,
  DueDateChangePayloadSchema,
  EstimateChangePayloadSchema,
  ImplRefLinkedPayloadSchema,
  IssueTypeChangePayloadSchema,
  StartDateChangePayloadSchema,
} from "./activity";

const BASE = {
  id: "11111111-1111-4111-8111-111111111111",
  reef_id: "REEF-126",
  event_key: "k",
  actor: "alice",
  at: "2026-06-18T01:00:00.000Z",
  source: null,
};

describe("activity payload schemas (REEF-126)", () => {
  it("impl_ref_linked names the newly-linked ref", () => {
    expect(
      ImplRefLinkedPayloadSchema.parse({
        ref_type: "pull_request",
        ref: "42",
        repo: "dnotitia/reef",
      }),
    ).toEqual({ ref_type: "pull_request", ref: "42", repo: "dnotitia/reef" });
    expect(() =>
      ImplRefLinkedPayloadSchema.parse({
        ref_type: "pull_request",
        ref: "",
        repo: null,
      }),
    ).toThrow();
  });
});

describe("activity payload schemas (REEF-277)", () => {
  it("due_date_change accepts an ISO date or null, rejects junk", () => {
    expect(
      DueDateChangePayloadSchema.parse({
        from: null,
        to: "2026-07-01T00:00:00.000Z",
      }),
    ).toEqual({ from: null, to: "2026-07-01T00:00:00.000Z" });
    expect(() =>
      DueDateChangePayloadSchema.parse({ from: "not-a-date", to: null }),
    ).toThrow();
  });

  it("estimate_change accepts a non-negative number or null, rejects negatives", () => {
    expect(EstimateChangePayloadSchema.parse({ from: 3, to: 0 })).toEqual({
      from: 3,
      to: 0,
    });
    expect(EstimateChangePayloadSchema.parse({ from: null, to: 5 })).toEqual({
      from: null,
      to: 5,
    });
    expect(() =>
      EstimateChangePayloadSchema.parse({ from: -1, to: null }),
    ).toThrow();
  });

  it("attachment payloads carry stable file identity and display metadata", () => {
    const payload = {
      attachment_id: "att-1",
      file_uri: "akb://reef/issues/file/file-1",
      filename: "screenshot.png",
      mime_type: "image/png",
      size_bytes: 42,
    };
    expect(AttachmentAddedPayloadSchema.parse(payload)).toEqual(payload);
    expect(AttachmentRemovedPayloadSchema.parse(payload)).toEqual(payload);
    expect(() =>
      AttachmentAddedPayloadSchema.parse({ ...payload, size_bytes: -1 }),
    ).toThrow();
  });

  it("validates issue-type and start-date migration events losslessly", () => {
    expect(
      IssueTypeChangePayloadSchema.parse({ from: "story", to: "bug" }),
    ).toEqual({ from: "story", to: "bug" });
    expect(() =>
      IssueTypeChangePayloadSchema.parse({ from: "Feature", to: "bug" }),
    ).toThrow();
    expect(
      StartDateChangePayloadSchema.parse({ from: null, to: "2026-07-21" }),
    ).toEqual({ from: null, to: "2026-07-21" });
    expect(() =>
      StartDateChangePayloadSchema.parse({ from: null, to: "tomorrow" }),
    ).toThrow();
  });
});

describe("ActivityEventSchema discriminated union (REEF-126)", () => {
  it("routes each event_type to its matching payload", () => {
    const cases = [
      {
        event_type: ACTIVITY_EVENT_STATUS_CHANGE,
        payload: { from: "todo", to: "done" },
      },
      {
        event_type: ACTIVITY_EVENT_ASSIGNEE_CHANGE,
        payload: { from: "alice", to: "bob" },
      },
      {
        event_type: ACTIVITY_EVENT_PRIORITY_CHANGE,
        payload: { from: null, to: "low" },
      },
      {
        event_type: ACTIVITY_EVENT_PLANNING_LINK,
        payload: { field: "milestone", from: null, to: "ms-1" },
      },
      {
        event_type: ACTIVITY_EVENT_IMPL_REF_LINKED,
        payload: { ref_type: "commit", ref: "abc123", repo: null },
      },
      {
        event_type: ACTIVITY_EVENT_TITLE_CHANGE,
        payload: { from: "Old", to: "New" },
      },
      {
        event_type: ACTIVITY_EVENT_LABELS_CHANGE,
        payload: { added: ["bug"], removed: [] },
      },
      {
        event_type: ACTIVITY_EVENT_DUE_DATE_CHANGE,
        payload: { from: null, to: "2026-07-01T00:00:00.000Z" },
      },
      {
        event_type: ACTIVITY_EVENT_ESTIMATE_CHANGE,
        payload: { from: 3, to: 5 },
      },
      {
        event_type: ACTIVITY_EVENT_PARENT_CHANGE,
        payload: { from: null, to: "REEF-012" },
      },
      {
        event_type: ACTIVITY_EVENT_RELATION_CHANGE,
        payload: { relation: "blocks", added: ["REEF-010"], removed: [] },
      },
      {
        event_type: ACTIVITY_EVENT_ARCHIVED_CHANGE,
        payload: { from: false, to: true },
      },
      {
        event_type: ACTIVITY_EVENT_ATTACHMENT_ADDED,
        payload: {
          attachment_id: "att-1",
          file_uri: "akb://reef/issues/file/file-1",
          filename: "screenshot.png",
          mime_type: "image/png",
          size_bytes: 42,
        },
      },
      {
        event_type: ACTIVITY_EVENT_ATTACHMENT_REMOVED,
        payload: {
          attachment_id: "att-1",
          file_uri: "akb://reef/issues/file/file-1",
          filename: "screenshot.png",
          mime_type: "image/png",
          size_bytes: 42,
        },
      },
      {
        event_type: ACTIVITY_EVENT_ISSUE_TYPE_CHANGE,
        payload: { from: "story", to: "bug" },
      },
      {
        event_type: ACTIVITY_EVENT_START_DATE_CHANGE,
        payload: { from: null, to: "2026-07-21" },
      },
      {
        event_type: ACTIVITY_EVENT_ISSUE_BODY_MENTIONS_CHANGE,
        payload: {
          recipients: ["alice"],
          added: ["alice"],
          removed: [],
          document_commit: "commit-mentions",
        },
      },
    ];
    for (const c of cases) {
      const parsed = ActivityEventSchema.parse({ ...BASE, ...c });
      expect(parsed.event_type).toBe(c.event_type);
      expect(parsed.payload).toEqual(c.payload);
    }
  });

  it("rejects a payload that does not match its event_type", () => {
    expect(() =>
      ActivityEventSchema.parse({
        ...BASE,
        event_type: ACTIVITY_EVENT_STATUS_CHANGE,
        // an assignee-shaped payload is not a valid status transition
        payload: { from: "alice", to: "bob" },
      }),
    ).toThrow();
  });

  it("rejects an unknown event_type (forward-compat: reader skips it)", () => {
    expect(() =>
      ActivityEventSchema.parse({
        ...BASE,
        // content_change (REEF-127, body diff) is a deliberately-unmodeled
        // future type — a clean stand-in for an event this release does not read.
        event_type: "content_change",
        payload: { from: "a", to: "b" },
      }),
    ).toThrow();
  });
});
