import { describe, expect, it } from "vitest";
import { SchemaValidationError } from "../errors";
import {
  ISSUE_ID_PATTERN,
  type IssueIdParts,
  nextIssueId,
  parseIssueId,
} from "./id";

describe("ISSUE_ID_PATTERN", () => {
  it("accepts Jira-compatible numeric and underscore prefixes", () => {
    expect(ISSUE_ID_PATTERN.test("SAASV31-001")).toBe(true);
    expect(ISSUE_ID_PATTERN.test("TEAM_2-042")).toBe(true);
  });

  it("rejects unsafe or non-canonical ids", () => {
    expect(ISSUE_ID_PATTERN.test("reef-001")).toBe(false);
    expect(ISSUE_ID_PATTERN.test("../SAASV31-001")).toBe(false);
    expect(ISSUE_ID_PATTERN.test("31TEAM-001")).toBe(false);
  });
});

describe("nextIssueId", () => {
  describe("happy path", () => {
    it("returns REEF-001 when currentMax is 0 (empty repo)", () => {
      expect(nextIssueId({ prefix: "REEF", currentMax: 0 })).toBe("REEF-001");
    });

    it("returns REEF-1000 when currentMax is 999 (overflow — no truncation)", () => {
      expect(nextIssueId({ prefix: "REEF", currentMax: 999 })).toBe(
        "REEF-1000",
      );
    });
  });

  describe("error path", () => {
    it("throws SchemaValidationError when prefix is empty string", () => {
      expect(() => nextIssueId({ prefix: "", currentMax: 0 })).toThrow(
        SchemaValidationError,
      );
      expect(() => nextIssueId({ prefix: "", currentMax: 0 })).toThrow(
        expect.objectContaining({
          name: "SchemaValidationError",
          context: expect.objectContaining({ field: "prefix" }),
        }),
      );
    });

    it("throws SchemaValidationError when prefix is lowercase (round-trip invariant)", () => {
      expect(() => nextIssueId({ prefix: "reef", currentMax: 0 })).toThrow(
        SchemaValidationError,
      );
    });

    it("throws SchemaValidationError when prefix is mixed case", () => {
      expect(() => nextIssueId({ prefix: "Reef", currentMax: 0 })).toThrow(
        SchemaValidationError,
      );
    });

    it("throws SchemaValidationError when prefix contains a dash", () => {
      expect(() => nextIssueId({ prefix: "RE-EF", currentMax: 0 })).toThrow(
        SchemaValidationError,
      );
    });

    it("throws SchemaValidationError when currentMax is negative", () => {
      expect(() => nextIssueId({ prefix: "REEF", currentMax: -1 })).toThrow(
        SchemaValidationError,
      );
      expect(() => nextIssueId({ prefix: "REEF", currentMax: -1 })).toThrow(
        expect.objectContaining({
          name: "SchemaValidationError",
          context: expect.objectContaining({ field: "currentMax" }),
        }),
      );
    });

    it("throws SchemaValidationError when currentMax is a non-integer", () => {
      expect(() => nextIssueId({ prefix: "REEF", currentMax: 1.5 })).toThrow(
        SchemaValidationError,
      );
    });
  });

  describe("round-trip invariant", () => {
    it("every generated ID is parseable back to its inputs", () => {
      const cases: Array<{ prefix: string; currentMax: number }> = [
        { prefix: "REEF", currentMax: 0 },
        { prefix: "REEF", currentMax: 42 },
        { prefix: "REEF", currentMax: 99 },
        { prefix: "REEF", currentMax: 999 },
        { prefix: "PROJ", currentMax: 7 },
        { prefix: "SAASV31", currentMax: 154 },
        { prefix: "TEAM_2", currentMax: 9 },
      ];
      for (const { prefix, currentMax } of cases) {
        const id = nextIssueId({ prefix, currentMax });
        const parts: IssueIdParts = parseIssueId(id);
        expect(parts.prefix).toBe(prefix);
        expect(parts.number).toBe(currentMax + 1);
      }
    });
  });
});

describe("parseIssueId", () => {
  describe("happy path", () => {
    it("parses REEF-001 into { prefix: 'REEF', number: 1 }", () => {
      expect(parseIssueId("REEF-001")).toEqual({ prefix: "REEF", number: 1 });
    });
  });

  describe("error path — all should throw SchemaValidationError", () => {
    it("throws on 'invalid' (no dash)", () => {
      expect(() => parseIssueId("invalid")).toThrow(SchemaValidationError);
    });

    it("throws on 'REEF-' (no number after dash)", () => {
      expect(() => parseIssueId("REEF-")).toThrow(SchemaValidationError);
    });

    it("throws on '-042' (no prefix before dash)", () => {
      expect(() => parseIssueId("-042")).toThrow(SchemaValidationError);
    });

    it("throws on 'reef-042' (lowercase prefix is invalid)", () => {
      expect(() => parseIssueId("reef-042")).toThrow(SchemaValidationError);
    });

    it("throws on 'REEF-abc' (non-numeric suffix)", () => {
      expect(() => parseIssueId("REEF-abc")).toThrow(SchemaValidationError);
    });

    it("throws on 'REEF-0' (zero is not a valid issue number)", () => {
      expect(() => parseIssueId("REEF-0")).toThrow(SchemaValidationError);
    });

    it("throws on '123-042' (prefix must start with alpha A-Z)", () => {
      expect(() => parseIssueId("123-042")).toThrow(SchemaValidationError);
    });
  });
});
