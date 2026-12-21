import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packageRoot = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const forbiddenRuntimeDeps = ["@reef/web", "next", "react", "react-dom"];

describe("jira-migrator runtime boundary", () => {
  it("does not depend on web, Next.js, or React runtime packages", () => {
    const packageJson = JSON.parse(
      readFileSync(join(packageRoot, "package.json"), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const runtimeDeps = Object.keys(packageJson.dependencies ?? {});

    expect(
      runtimeDeps.filter((dependency) =>
        forbiddenRuntimeDeps.includes(dependency),
      ),
    ).toEqual([]);
  });
});
