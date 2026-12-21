import {
  JIRA_RANK_MAPPED,
  type JiraRankMappingResult,
  type JiraRankUnmappedReason,
  mapJiraRanksToIssueOrder,
} from "@reef/core";

export interface JiraRankInput {
  reefId: string;
  jiraKey: string;
  jiraRank?: string | null;
}

export type JiraRankReportClassification =
  JiraRankMappingResult["classification"];

export interface JiraRankImportPlan {
  reefId: string;
  jiraKey: string;
  rank: number | null;
  reportClassification: JiraRankReportClassification;
  reportReason?: JiraRankUnmappedReason;
  provenance: {
    source: "jira";
    field: "Rank";
    value: string | null;
  };
  issueFields: {
    rank?: number;
    custom_fields: Record<string, unknown>;
  };
}

function jiraCustomFieldsForPlan(
  plan: Pick<
    JiraRankImportPlan,
    "jiraKey" | "rank" | "reportClassification" | "reportReason" | "provenance"
  >,
): Record<string, unknown> {
  return {
    jira: {
      key: plan.jiraKey,
      rank: plan.provenance.value,
      rank_mapping: {
        classification: plan.reportClassification,
        ...(plan.reportReason !== undefined && { reason: plan.reportReason }),
        ...(plan.rank !== null && { rank: plan.rank }),
      },
    },
  };
}

function planFromMapping(
  input: JiraRankInput,
  mapping: JiraRankMappingResult,
): JiraRankImportPlan {
  const basePlan = {
    reefId: input.reefId,
    jiraKey: input.jiraKey,
    rank: mapping.rank,
    reportClassification: mapping.classification,
    ...(mapping.reason !== undefined && { reportReason: mapping.reason }),
    provenance: {
      source: "jira" as const,
      field: "Rank" as const,
      value: mapping.jiraRank,
    },
  };
  return {
    ...basePlan,
    issueFields: {
      ...(mapping.classification === JIRA_RANK_MAPPED &&
        mapping.rank !== null && { rank: mapping.rank }),
      custom_fields: jiraCustomFieldsForPlan(basePlan),
    },
  };
}

export function buildJiraRankImportPlan(
  inputs: readonly JiraRankInput[],
): JiraRankImportPlan[] {
  const mappings = mapJiraRanksToIssueOrder(
    inputs.map((input) => ({
      id: input.reefId,
      jiraRank: input.jiraRank,
    })),
  );
  return inputs.map((input, index) => planFromMapping(input, mappings[index]));
}
