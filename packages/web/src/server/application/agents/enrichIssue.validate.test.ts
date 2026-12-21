import { LlmError } from "@reef/core";
import { describe, expect, it } from "vitest";
import {
  parseEnrichmentReferences,
  parseEnrichmentResponse,
  validateReferences,
  validateSuggestions,
} from "./enrichIssue/validation";
import { baseContext } from "./enrichIssue.testSupport";

describe("validateSuggestions", () => {
  it("keeps valid suggestions and drops malformed ones", () => {
    const out = validateSuggestions(
      [
        {
          field: "priority",
          value: "high",
          reasoning: "Important.",
          confidence: 0.9,
        },
        {
          field: "priority",
          value: "urgent",
          reasoning: "x",
          confidence: 0.5,
        }, // invalid enum
        { totally: "wrong" },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ field: "priority", value: "high" });
  });

  it("dedupes by field — first valid suggestion wins", () => {
    const out = validateSuggestions(
      [
        {
          field: "labels",
          value: ["one"],
          reasoning: "r1",
          confidence: 0.9,
        },
        {
          field: "labels",
          value: ["two"],
          reasoning: "r2",
          confidence: 0.9,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ field: "labels", value: ["one"] });
  });

  it("filters depends_on to ids that exist in context", () => {
    const out = validateSuggestions(
      [
        {
          field: "depends_on",
          value: ["REEF-002", "REEF-999"],
          reasoning: "Real + fake.",
          confidence: 0.8,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ field: "depends_on", value: ["REEF-002"] });
  });

  it("drops depends_on entirely when no ids match", () => {
    const out = validateSuggestions(
      [
        {
          field: "depends_on",
          value: ["REEF-999"],
          reasoning: "Hallucinated.",
          confidence: 0.8,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(0);
  });

  it("filters blocks to ids that exist in context", () => {
    const out = validateSuggestions(
      [
        {
          field: "blocks",
          value: ["REEF-002", "REEF-999"],
          reasoning: "Real + fake.",
          confidence: 0.8,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ field: "blocks", value: ["REEF-002"] });
  });

  it("grounds parent_id and related_to against known issues", () => {
    const out = validateSuggestions(
      [
        {
          field: "parent_id",
          value: "REEF-999",
          reasoning: "Hallucinated parent.",
          confidence: 0.8,
        },
        {
          field: "parent_id",
          value: "REEF-002",
          reasoning: "Matches the parent story.",
          confidence: 0.8,
        },
        {
          field: "related_to",
          value: ["REEF-002", "REEF-999"],
          reasoning: "Only one relation is present in context.",
          confidence: 0.8,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ field: "parent_id", value: "REEF-002" });
    expect(out[1]).toMatchObject({ field: "related_to", value: ["REEF-002"] });
  });

  it("drops start_date and due_date suggestions that are not valid dates", () => {
    const out = validateSuggestions(
      [
        {
          field: "start_date",
          value: "tomorrow",
          reasoning: "Inferred without an explicit date.",
          confidence: 0.7,
        },
        {
          field: "due_date",
          value: "next week",
          reasoning: "Inferred without an explicit date.",
          confidence: 0.7,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(0);
  });

  it("normalizes labels without requiring a whitelist", () => {
    const out = validateSuggestions(
      [
        {
          field: "labels",
          value: [" bug ", "totally-made-up-label", "bug", "enhancement"],
          reasoning: "Mix of existing and new labels.",
          confidence: 0.9,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      field: "labels",
      value: ["bug", "totally-made-up-label", "enhancement"],
    });
  });

  it("drops the labels suggestion entirely when all labels are blank", () => {
    const out = validateSuggestions(
      [
        {
          field: "labels",
          value: [" ", ""],
          reasoning: "No usable labels.",
          confidence: 0.9,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(0);
  });

  it("caps label suggestions to five entries", () => {
    const out = validateSuggestions(
      [
        {
          field: "labels",
          value: ["one", "two", "three", "four", "five", "six"],
          reasoning: "Many useful labels.",
          confidence: 0.9,
        },
      ],
      { context: baseContext },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      field: "labels",
      value: ["one", "two", "three", "four", "five"],
    });
  });

  it("filters planning IDs to those in the planning catalog", () => {
    const out = validateSuggestions(
      [
        {
          field: "sprint_id",
          value: "11111111-1111-4111-8111-111111111111",
          reasoning: "Sprint is explicitly named.",
          confidence: 0.8,
        },
        {
          field: "milestone_id",
          value: "99999999-9999-4999-8999-999999999999",
          reasoning: "Hallucinated milestone.",
          confidence: 0.8,
        },
        {
          field: "release_id",
          value: "33333333-3333-4333-8333-333333333333",
          reasoning: "Release is explicitly named.",
          confidence: 0.8,
        },
      ],
      {
        context: {
          ...baseContext,
          planningCatalog: {
            sprints: [
              {
                id: "11111111-1111-4111-8111-111111111111",
                name: "Sprint 12",
                status: "active",
                start_date: "2026-04-01",
                end_date: "2026-04-14",
                goal: "",
              },
            ],
            milestones: [],
            releases: [
              {
                id: "33333333-3333-4333-8333-333333333333",
                name: "April",
                status: "planned",
                target_date: "2026-04-30",
                notes: "",
              },
            ],
            rollover_resumes: [],
          },
        },
      },
    );
    expect(out.map((s) => s.field)).toEqual(["sprint_id", "release_id"]);
  });
});

describe("parseEnrichmentResponse", () => {
  it("returns [] when the response is shaped wrong but parses", () => {
    expect(parseEnrichmentResponse(JSON.stringify({}))).toEqual([]);
    expect(
      parseEnrichmentResponse(JSON.stringify({ suggestions: "no" })),
    ).toEqual([]);
  });

  it("throws LlmError on empty response", () => {
    expect(() => parseEnrichmentResponse("")).toThrow(LlmError);
    expect(() => parseEnrichmentResponse("   ")).toThrow(LlmError);
  });
});

const DOC = "akb://v/coll/specs/doc/oauth.md";

describe("parseEnrichmentReferences", () => {
  it("extracts the references array from enrichment JSON", () => {
    const raw = JSON.stringify({
      suggestions: [],
      references: [{ uri: DOC, reasoning: "supports", confidence: 0.8 }],
    });
    expect(parseEnrichmentReferences(raw)).toEqual([
      {
        uri: "akb://v/coll/specs/doc/oauth.md",
        reasoning: "supports",
        confidence: 0.8,
      },
    ]);
  });
});

describe("validateReferences", () => {
  it("keeps a reference whose title is null (akb hit without a title)", () => {
    const out = validateReferences([
      { uri: DOC, title: null, reasoning: "supports", confidence: 0.8 },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].uri).toBe(DOC);
  });

  it("drops non-document / malformed entries and dedupes by uri", () => {
    const out = validateReferences([
      { uri: DOC, reasoning: "supports", confidence: 0.8 },
      { uri: DOC, reasoning: "dup", confidence: 0.5 },
      { uri: "https://example.com", reasoning: "web", confidence: 0.9 },
      { uri: "akb://v/table/pipeline", reasoning: "table", confidence: 0.7 },
      { uri: DOC, confidence: 0.4 },
    ]);
    expect(out).toEqual([
      {
        uri: "akb://v/coll/specs/doc/oauth.md",
        reasoning: "supports",
        confidence: 0.8,
      },
    ]);
  });
});
