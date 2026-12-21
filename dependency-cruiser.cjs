const packageRoots = {
  core: "packages/core",
  web: "packages/web",
  jira: "packages/jira-migrator",
  eventProcessor: "packages/event-processor",
};

const packagePath = (root) => `^${root}/(?:src|dist)(?:/|$)`;
const sourcePath =
  "^packages/(?:core|web|jira-migrator|event-processor)/(?:src|dist)(?:/|$)";
const sourceExtension = "(?:js|jsx|ts|tsx|mjs|mts|cjs|cts)";
const testOrFixturePath = `(?:^|/)(?:__(?:test-helpers|stories|fixtures)__(?:/|$)|[^/]+\\.(?:test|spec|testSupport|stories)\\.${sourceExtension}|[^/]+(?:TestSupport|Fixtures)\\.${sourceExtension}|fixtures(?:/|\\.${sourceExtension}$))`;
const productionSource = {
  path: sourcePath,
  pathNot: testOrFixturePath,
};
const workspacePackageNames = Object.keys(packageRoots);
const dependencyTypes = [
  "npm",
  "npm-dev",
  "npm-optional",
  "npm-peer",
  "npm-bundled",
  "npm-no-pkg",
];

function forbiddenWorkspaceDirection(name, allowedNames) {
  const forbiddenNames = workspacePackageNames.filter(
    (candidate) => candidate !== name && !allowedNames.includes(candidate),
  );
  return {
    name: `workspace-${name}-boundary`,
    comment: `The ${name} package may only depend on its declared workspace package directions.`,
    severity: "error",
    from: { path: packagePath(packageRoots[name]) },
    to: {
      path: forbiddenNames.map((candidate) =>
        packagePath(packageRoots[candidate]),
      ),
    },
  };
}

module.exports = {
  forbidden: [
    {
      name: "no-circular",
      comment: "Workspace modules must not contain circular dependencies.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "no-unresolved",
      comment:
        "Every imported module must resolve to a file or declared package.",
      severity: "error",
      from: productionSource,
      to: { couldNotResolve: true },
    },
    {
      name: "no-production-to-test-or-fixture",
      comment:
        "Production modules must not depend on tests, fixtures, or test helpers.",
      severity: "error",
      from: productionSource,
      to: { path: testOrFixturePath },
    },
    {
      name: "web-server-only",
      comment:
        "packages/web/src/server is server-only: client code under features/, components/, or providers/ must not reach it, directly or transitively.",
      severity: "error",
      from: { path: "^packages/web/src/(?:features|components|providers)/" },
      to: { path: "^packages/web/src/server/", reachable: true },
    },
    {
      name: "web-agents-barrel",
      comment:
        "Import the agent application only through packages/web/src/server/application/agents/index.ts, never its implementation files.",
      severity: "error",
      from: {
        path: "^packages/web/src/",
        pathNot: "^packages/web/src/server/application/agents/",
      },
      to: {
        path: "^packages/web/src/server/application/agents/",
        pathNot: "^packages/web/src/server/application/agents/index\\.ts$",
      },
    },
    {
      name: "core-no-framework-deps",
      comment:
        "core stays framework-agnostic: do not import React, Next.js, the AI SDK, Octokit, LLM clients, Dexie, Zustand, or TanStack. Put that code in packages/web and pass core plain data.",
      severity: "error",
      from: { path: "^packages/core/src/" },
      to: {
        path: "(?:^|/node_modules/)(?:react|react-dom|next|ai|openai|dexie|zustand|@ai-sdk/[^/]+|@octokit/[^/]+|@tanstack/[^/]+)(?:/|$)",
      },
    },
    forbiddenWorkspaceDirection("core", []),
    forbiddenWorkspaceDirection("web", ["core"]),
    forbiddenWorkspaceDirection("jira", ["core"]),
    forbiddenWorkspaceDirection("eventProcessor", ["core"]),
  ],
  options: {
    doNotFollow: {
      path: "node_modules",
      dependencyTypes,
    },
    preserveSymlinks: false,
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: "tsconfig.dependency-cruiser.json",
    },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "node", "default", "types"],
      extensions: [
        ".js",
        ".jsx",
        ".ts",
        ".tsx",
        ".mjs",
        ".cjs",
        ".mts",
        ".cts",
      ],
    },
  },
};
