import { describe, expect, it } from "vitest";
import {
  ConfigSchema,
  DEFAULT_STALE_HIDE_CANCELED_DAYS,
  DEFAULT_STALE_HIDE_COMPLETED_DAYS,
  LLMConfigSchema,
  MonitoredRepoSchema,
  PROJECT_PREFIX_PATTERN,
  StaleHideDaysSchema,
} from "./config";

const validLLMConfig = {
  api_key: "sk-test-key",
  base_url: "https://api.openai.com/v1",
  model: "gpt-4o",
};

const validMonitoredRepo = {
  github_id: 123456,
  owner: "acme-corp",
  name: "backend-service",
};

const validConfig = {
  project_prefix: "REEF",
  monitored_repos: [validMonitoredRepo],
};

describe("LLMConfigSchema", () => {
  it("parses a valid LLM config", () => {
    const result = LLMConfigSchema.safeParse(validLLMConfig);
    expect(result.success).toBe(true);
  });

  it("accepts http://localhost base_url (local dev)", () => {
    const result = LLMConfigSchema.safeParse({
      ...validLLMConfig,
      base_url: "http://localhost:11434",
    });
    expect(result.success).toBe(true);
  });

  it("rejects file:// base_url", () => {
    const result = LLMConfigSchema.safeParse({
      ...validLLMConfig,
      base_url: "file:///etc/passwd",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty api_key", () => {
    const result = LLMConfigSchema.safeParse({
      ...validLLMConfig,
      api_key: "",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty model", () => {
    const result = LLMConfigSchema.safeParse({ ...validLLMConfig, model: "" });
    expect(result.success).toBe(false);
  });
});

describe("MonitoredRepoSchema", () => {
  it("rejects non-integer github_id", () => {
    const result = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      github_id: 12.5,
    });
    expect(result.success).toBe(false);
  });

  it("rejects zero or negative github_id", () => {
    const zero = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      github_id: 0,
    });
    expect(zero.success).toBe(false);
    const negative = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      github_id: -1,
    });
    expect(negative.success).toBe(false);
  });

  it("rejects empty owner", () => {
    const result = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      owner: "",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty name", () => {
    const result = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      name: "",
    });
    expect(result.success).toBe(false);
  });

  it("rejects owner with invalid characters", () => {
    const space = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      owner: "acme corp",
    });
    expect(space.success).toBe(false);
    const slash = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      owner: "acme/corp",
    });
    expect(slash.success).toBe(false);
    const quote = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      owner: "acme'corp",
    });
    expect(quote.success).toBe(false);
  });

  it("rejects name with invalid characters", () => {
    const space = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      name: "backend service",
    });
    expect(space.success).toBe(false);
    const semicolon = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      name: "backend;service",
    });
    expect(semicolon.success).toBe(false);
  });

  it("accepts owner/name with periods, underscores, hyphens", () => {
    const result = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      owner: "acme.org_team-1",
      name: "front-end.app_v2",
    });
    expect(result.success).toBe(true);
  });

  it.each(["owner", "name"])("rejects %s over 100 characters", (field) => {
    const result = MonitoredRepoSchema.safeParse({
      ...validMonitoredRepo,
      [field]: "a".repeat(101),
    });
    expect(result.success).toBe(false);
  });
});

describe("ConfigSchema (team-shared _reef/config.md in akb vault)", () => {
  it("parses a valid config", () => {
    const result = ConfigSchema.safeParse(validConfig);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.project_prefix).toBe("REEF");
      expect(result.data.monitored_repos).toHaveLength(1);
      expect(result.data.stale_hide_completed_days).toBe(
        DEFAULT_STALE_HIDE_COMPLETED_DAYS,
      );
      expect(result.data.stale_hide_canceled_days).toBe(
        DEFAULT_STALE_HIDE_CANCELED_DAYS,
      );
    }
  });

  it("defaults monitored_repos to [] when absent", () => {
    const result = ConfigSchema.safeParse({ project_prefix: "REEF" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.monitored_repos).toEqual([]);
    }
  });

  it("rejects lowercase project_prefix", () => {
    const result = ConfigSchema.safeParse({
      ...validConfig,
      project_prefix: "reef",
    });
    expect(result.success).toBe(false);
  });

  it("strips unknown extra fields (forward-compat extension slots)", () => {
    const result = ConfigSchema.safeParse({
      ...validConfig,
      future_field: "ignored",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(Object.keys(result.data)).toEqual(
        expect.arrayContaining(["project_prefix", "monitored_repos"]),
      );
      expect(result.data).not.toHaveProperty("future_field");
    }
  });

  it("rejects negative or non-integer resolved auto-hide windows", () => {
    expect(
      ConfigSchema.safeParse({
        ...validConfig,
        stale_hide_completed_days: -1,
      }).success,
    ).toBe(false);
    expect(
      ConfigSchema.safeParse({
        ...validConfig,
        stale_hide_canceled_days: 1.5,
      }).success,
    ).toBe(false);
  });
});

describe("StaleHideDaysSchema", () => {
  it("accepts zero and positive whole days", () => {
    expect(StaleHideDaysSchema.safeParse(0).success).toBe(true);
    expect(StaleHideDaysSchema.safeParse(28).success).toBe(true);
  });

  it("rejects negative, fractional, or non-numeric values", () => {
    expect(StaleHideDaysSchema.safeParse(-1).success).toBe(false);
    expect(StaleHideDaysSchema.safeParse(2.5).success).toBe(false);
    expect(StaleHideDaysSchema.safeParse("7").success).toBe(false);
  });
});

describe("PROJECT_PREFIX_PATTERN", () => {
  it("matches Jira-compatible uppercase project keys", () => {
    expect(PROJECT_PREFIX_PATTERN.test("REEF")).toBe(true);
    expect(PROJECT_PREFIX_PATTERN.test("A")).toBe(true);
    expect(PROJECT_PREFIX_PATTERN.test("PROJECT")).toBe(true);
    expect(PROJECT_PREFIX_PATTERN.test("SAASV31")).toBe(true);
    expect(PROJECT_PREFIX_PATTERN.test("TEAM_2")).toBe(true);
  });

  it("rejects leading digits, hyphens, lowercase, and empty values", () => {
    expect(PROJECT_PREFIX_PATTERN.test("reef")).toBe(false);
    expect(PROJECT_PREFIX_PATTERN.test("31REEF")).toBe(false);
    expect(PROJECT_PREFIX_PATTERN.test("RE-EF")).toBe(false);
    expect(PROJECT_PREFIX_PATTERN.test("")).toBe(false);
  });
});
