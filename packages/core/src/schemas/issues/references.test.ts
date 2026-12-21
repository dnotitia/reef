import { describe, expect, it } from "vitest";
import {
  AddIssueReferenceRequestSchema,
  MarkdownResourceSearchResponseSchema,
  ResolveDocumentTitlesRequestSchema,
} from "./references";

describe("MarkdownResourceSearchResponseSchema", () => {
  it("accepts canonical document and file targets", () => {
    expect(
      MarkdownResourceSearchResponseSchema.parse({
        results: [
          {
            uri: "akb://v/coll/research/doc/plan.md",
            title: "Plan",
            kind: "document",
            snippet: "A short summary",
          },
          {
            uri: "akb://v/issues/file/evidence-1",
            title: "evidence.log",
            kind: "file",
          },
        ],
      }).results,
    ).toHaveLength(2);
  });

  it.each([
    ["empty title", { uri: "akb://v/doc/x", title: "", kind: "document" }],
    [
      "runtime URL",
      { uri: "https://akb.test/signed/file", title: "File", kind: "file" },
    ],
  ])("rejects %s", (_name, result) => {
    expect(
      MarkdownResourceSearchResponseSchema.safeParse({
        results: [result],
      }).success,
    ).toBe(false);
  });
});

describe("AddIssueReferenceRequestSchema", () => {
  it("accepts a canonical akb:// URI", () => {
    expect(
      AddIssueReferenceRequestSchema.safeParse({
        target_uri: "akb://v/coll/overview/doc/spec.md",
      }).success,
    ).toBe(true);
  });

  it("rejects a non-akb URL so a web link can't masquerade as a reference", () => {
    expect(
      AddIssueReferenceRequestSchema.safeParse({
        target_uri: "https://example.com/spec",
      }).success,
    ).toBe(false);
  });

  it("rejects a non-document akb URI (table/file) so only documents link", () => {
    expect(
      AddIssueReferenceRequestSchema.safeParse({
        target_uri: "akb://v/table/pipeline",
      }).success,
    ).toBe(false);
    expect(
      AddIssueReferenceRequestSchema.safeParse({
        target_uri: "akb://v/file/abc-123",
      }).success,
    ).toBe(false);
  });
});

describe("ResolveDocumentTitlesRequestSchema", () => {
  it("accepts document URI batches", () => {
    expect(
      ResolveDocumentTitlesRequestSchema.safeParse({
        uris: ["akb://v/doc/root.md", "akb://v/coll/research/doc/report.md"],
      }).success,
    ).toBe(true);
  });

  it("rejects empty batches and non-document akb resources", () => {
    expect(
      ResolveDocumentTitlesRequestSchema.safeParse({ uris: [] }).success,
    ).toBe(false);
    expect(
      ResolveDocumentTitlesRequestSchema.safeParse({
        uris: ["akb://v/table/pipeline"],
      }).success,
    ).toBe(false);
  });
});
