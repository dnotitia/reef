import { describe, expect, it } from "vitest";
import { buildJiraRankImportPlan } from "./rank";

describe("buildJiraRankImportPlan", () => {
  it("maps Jira Rank into reef rank and preserves the source rank in provenance", () => {
    const plans = buildJiraRankImportPlan([
      { reefId: "REEF-2", jiraKey: "ALPHA-2", jiraRank: "0|i00020:" },
      { reefId: "REEF-1", jiraKey: "ALPHA-1", jiraRank: "0|i00010:" },
    ]);

    expect(plans[0]).toMatchObject({
      reefId: "REEF-2",
      jiraKey: "ALPHA-2",
      rank: 2000,
      reportClassification: "rank_mapped",
      provenance: {
        source: "jira",
        field: "Rank",
        value: "0|i00020:",
      },
      issueFields: {
        rank: 2000,
        custom_fields: {
          jira: {
            key: "ALPHA-2",
            rank: "0|i00020:",
            rank_mapping: {
              classification: "rank_mapped",
              rank: 2000,
            },
          },
        },
      },
    });
    expect(plans[1].rank).toBe(1000);
  });

  it("reports unmapped Jira Rank values without writing a reef rank", () => {
    const plans = buildJiraRankImportPlan([
      { reefId: "REEF-1", jiraKey: "ALPHA-1", jiraRank: "0|same:" },
      { reefId: "REEF-2", jiraKey: "ALPHA-2", jiraRank: "0|same:" },
      { reefId: "REEF-3", jiraKey: "ALPHA-3", jiraRank: null },
    ]);

    expect(plans.map((p) => p.reportClassification)).toEqual([
      "rank_unmapped",
      "rank_unmapped",
      "rank_unmapped",
    ]);
    expect(plans[0].reportReason).toBe("duplicate_jira_rank");
    expect(plans[2].reportReason).toBe("missing_jira_rank");
    expect(plans[0].issueFields).not.toHaveProperty("rank");
    expect(plans[2].issueFields.custom_fields).toMatchObject({
      jira: {
        key: "ALPHA-3",
        rank: null,
        rank_mapping: {
          classification: "rank_unmapped",
          reason: "missing_jira_rank",
        },
      },
    });
  });
});
