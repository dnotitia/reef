// @vitest-environment node
import { TemplateSchema } from "@reef/core";
import { ISSUE_TYPE_OPTIONS } from "@reef/core/fields";
import { describe, expect, it } from "vitest";
import { DEFAULT_ISSUE_TEMPLATES } from "./defaultIssueTemplates";

const byName = new Map(DEFAULT_ISSUE_TEMPLATES.map((t) => [t.name, t]));

describe("DEFAULT_ISSUE_TEMPLATES", () => {
  // AC3: every shipped default should satisfy the template contract the seed
  // path (writeTemplate) and TemplatePicker validate against.
  it("each template validates against TemplateSchema", () => {
    for (const template of DEFAULT_ISSUE_TEMPLATES) {
      expect(() => TemplateSchema.parse(template)).not.toThrow();
    }
  });

  // AC1: the set is aligned 1:1 to reef's canonical IssueTypeEnum.
  it("names are exactly the six canonical issue types", () => {
    expect([...byName.keys()].sort()).toEqual([...ISSUE_TYPE_OPTIONS].sort());
  });
});
