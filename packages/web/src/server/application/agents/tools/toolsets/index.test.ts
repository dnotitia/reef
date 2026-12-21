import {
  type GitHubAdapter,
  createGitHubAdapter,
} from "@/server/adapters/githubAdapter";
import { SchemaValidationError } from "@reef/core";
import { type Tool, asSchema } from "ai";
import { describe, expect, it, vi } from "vitest";
import { makeTestAkbAdapter } from "../__test-helpers__/fetchMock";
import {
  createIssueAuthoringToolset,
  createRepoReadToolset,
  createWorkspaceReadToolset,
} from "./index";

describe("agent toolsets", () => {
  it("builds repoRead as allowlist-scoped unbound or closure-bound to the selected repo", () => {
    const githubAdapter = createGitHubAdapter({ token: "test-token" });

    // Unbound tools require a monitored-repo allowlist (REEF-243).
    expect(
      Object.keys(
        createRepoReadToolset({
          githubAdapter,
          allowedRepos: [{ owner: "acme", repo: "platform" }],
        }),
      ).sort(),
    ).toEqual(["dev_read_file", "search_code"]);

    expect(
      Object.keys(
        createRepoReadToolset({
          githubAdapter,
          repoContext: { owner: "acme", repo: "platform" },
        }),
      ).sort(),
    ).toEqual(["dev_read_file", "search_code"]);
  });

  it("scopes unbound repo tools to the allowlist (rejects others) even when empty", async () => {
    const searchCode = vi.fn().mockResolvedValue([]);
    const readFile = vi
      .fn()
      .mockResolvedValue({ path: "file.txt", content: "" });
    const githubAdapter = { searchCode, readFile } as unknown as GitHubAdapter;
    const toolset = createRepoReadToolset({ githubAdapter, allowedRepos: [] });
    if (!toolset.search_code.execute || !toolset.dev_read_file.execute) {
      throw new Error("repo read tools must be executable");
    }
    const options = { toolCallId: "test", messages: [], context: {} };
    await expect(
      toolset.search_code.execute(
        { query: "x", owner: "any", repo: "repo", maxResults: 10 },
        options,
      ),
    ).rejects.toBeInstanceOf(SchemaValidationError);
    await expect(
      toolset.dev_read_file.execute(
        {
          owner: "any",
          repo: "repo",
          path: "file.txt",
          ref: null,
          startLine: null,
          endLine: null,
        },
        options,
      ),
    ).rejects.toBeInstanceOf(SchemaValidationError);
    expect(searchCode).not.toHaveBeenCalled();
    expect(readFile).not.toHaveBeenCalled();
  });

  it("executes repoRead tools against the server-selected repo context", async () => {
    const calls: Array<{
      query: string;
      owner: string;
      repo: string;
      maxResults: number;
    }> = [];
    const githubAdapter = {
      searchCode: async (input: {
        query: string;
        owner: string;
        repo: string;
        maxResults: number;
      }) => {
        calls.push(input);
        return [
          {
            path: "src/server.ts",
            line: 1,
            snippet: "const server = true;",
          },
        ];
      },
    } as unknown as GitHubAdapter;

    const toolset = createRepoReadToolset({
      githubAdapter,
      repoContext: { owner: "safe-owner", repo: "safe-repo" },
    });

    const searchCodeTool = toolset.search_code as unknown as {
      execute?: (
        input: { query: string; maxResults: number },
        options: never,
      ) => Promise<{
        results: Array<{ path: string; line: number; snippet: string }>;
      }>;
    };
    if (!searchCodeTool.execute) throw new Error("search_code has no execute");

    const result = await searchCodeTool.execute(
      {
        query: "repo:evil-owner/secret-repo const server",
        maxResults: 3,
      },
      {
        toolCallId: "test",
        messages: [],
      } as never,
    );

    expect(result).toEqual({
      results: [
        {
          path: "src/server.ts",
          line: 1,
          snippet: "const server = true;",
        },
      ],
    });
    expect(calls[0]).toMatchObject({
      query: "const server",
      owner: "safe-owner",
      repo: "safe-repo",
      maxResults: 3,
    });
  });

  it("builds the issueAuthoring catalog with optional assignee discovery", () => {
    const adapter = makeTestAkbAdapter();

    expect(
      Object.keys(
        createIssueAuthoringToolset({ adapter, vault: "reef-test" }),
      ).sort(),
    ).toEqual([
      "read_issue",
      "read_template",
      "search_documents",
      "search_issues",
    ]);

    expect(
      Object.keys(
        createIssueAuthoringToolset({
          adapter,
          vault: "reef-test",
          includeAssignees: true,
        }),
      ).sort(),
    ).toEqual([
      "list_assignees",
      "read_issue",
      "read_template",
      "search_documents",
      "search_issues",
    ]);
  });

  it("keeps every tool name snake_case and its input schema strict-JSON-Schema compatible", async () => {
    const adapter = makeTestAkbAdapter();
    const githubAdapter = createGitHubAdapter({ token: "test-token" });
    const repo = { owner: "acme", repo: "platform" };
    const toolsetsByExport: Record<
      keyof typeof import("./index"),
      Array<Record<string, Tool>>
    > = {
      createWorkspaceReadToolset: [
        createWorkspaceReadToolset({
          adapter,
          vault: "reef-test",
          includeAssignees: true,
          includeDocuments: true,
        }),
      ],
      createRepoReadToolset: [
        createRepoReadToolset({ githubAdapter, allowedRepos: [repo] }),
        createRepoReadToolset({ githubAdapter, repoContext: repo }),
      ],
      createIssueAuthoringToolset: [
        createIssueAuthoringToolset({
          adapter,
          vault: "reef-test",
          includeAssignees: true,
        }),
      ],
    };

    const nonSnakeCaseNames = new Set<string>();
    const violations = new Set<string>();
    for (const toolset of Object.values(toolsetsByExport).flat()) {
      for (const [name, tool] of Object.entries(toolset)) {
        if (!/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/.test(name)) {
          nonSnakeCaseNames.add(name);
        }
        const schema = await asSchema(tool.inputSchema).jsonSchema;
        const required = new Set(schema.required ?? []);
        for (const [property, definition] of Object.entries(
          schema.properties ?? {},
        )) {
          const hasDefault =
            typeof definition === "object" && "default" in definition;
          if (!required.has(property) && !hasDefault) {
            violations.add(`${name}.${property}`);
          }
        }
      }
    }
    expect(
      [...nonSnakeCaseNames],
      "AI tool names are snake_case: rename each listed toolset key to lowercase words joined by underscores, such as search_issues.",
    ).toEqual([]);
    expect(
      [...violations],
      "Tool input schemas must be strict-JSON-Schema compatible: make every listed property required or give it .default(value), and use .nullable() instead of .optional() for nullable values.",
    ).toEqual([]);
  });
});
