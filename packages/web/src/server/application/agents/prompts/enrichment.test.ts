import type { EnrichmentUserPromptRequest } from "@reef/core";
import { describe, expect, it } from "vitest";
import {
  buildEnrichmentSystemPrompt,
  buildEnrichmentUserPrompt,
} from "./enrichment";

describe("buildEnrichmentSystemPrompt", () => {
  it("includes current date and timezone context for date suggestions", () => {
    const prompt = buildEnrichmentSystemPrompt();
    expect(prompt).toMatch(/Today is \d{4}-\d{2}-\d{2}/);
    expect(prompt).toContain("Timezone:");
  });
});

describe("buildEnrichmentUserPrompt", () => {
  const baseRequest: EnrichmentUserPromptRequest = {
    issueId: "REEF-042",
    draft: {
      fields: {
        title: "Login issue",
        issue_type: "bug",
        priority: null,
        assigned_to: null,
        requester: null,
        reporter: null,
        start_date: null,
        due_date: null,
        milestone_id: null,
        sprint_id: null,
        release_id: null,
        estimate_points: null,
        severity: null,
        parent_id: null,
        labels: [],
        depends_on: [],
        blocks: [],
        related_to: [],
        external_refs: [],
      },
      content: "Users cannot log in sometimes.",
    },
    context: {
      labels: [],
      members: [],
      templates: [],
      knownIssueIds: [],
    },
    repoContext: {
      owner: "octo",
      repo: "cat",
    },
  };

  it("contains the issue ID", () => {
    const prompt = buildEnrichmentUserPrompt(baseRequest);
    expect(prompt).toContain("REEF-042");
  });

  it("contains the issue content", () => {
    const prompt = buildEnrichmentUserPrompt(baseRequest);
    expect(prompt).toContain("Users cannot log in sometimes.");
  });

  it("shows no-context messages when context lists are empty", () => {
    const prompt = buildEnrichmentUserPrompt(baseRequest);
    expect(prompt).toContain(
      "Vault Label Context (reference only; new labels are allowed):\n  (none)\n",
    );
    expect(prompt).toContain("Current People Fields:\n  (none)\n");
    expect(prompt).toContain("Issue Templates:\n  (none)\n");
    expect(prompt).toContain("Planning Context: (unavailable)\n");
  });

  it("includes vault label, current people, template, and planning context lines", () => {
    const prompt = buildEnrichmentUserPrompt({
      ...baseRequest,
      draft: {
        ...baseRequest.draft,
        fields: {
          ...baseRequest.draft.fields,
          assigned_to: "minsu",
        },
      },
      context: {
        labels: [{ name: "auth", issue_count: 2, template_count: 1 }],
        members: [{ login: "minsu", name: "Minsu", avatar_url: null }],
        templates: [
          {
            name: "bug",
            label: "Bug",
            description: "Broken behavior",
            priority: "high",
            default_labels: ["bug"],
          },
        ],
        knownIssueIds: ["REEF-001"],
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
          releases: [],
          rollover_resumes: [],
        },
      },
    });
    expect(prompt).toContain("auth | issues:2 | templates:1");
    expect(prompt).toContain("assigned_to:minsu");
    expect(prompt).not.toContain("minsu | Minsu");
    expect(prompt).toContain("name:bug");
    expect(prompt).toContain("11111111-1111-4111-8111-111111111111");
  });
});
