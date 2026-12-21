import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const srcRoot = resolve(fileURLToPath(new URL(".", import.meta.url)));

// RFC 2606 and RFC 6761 reserve these names for documentation and tests.
const reservedDomains = ["example.com", "example.org", "example.net"];
const reservedTopLevelDomains = ["example", "test", "invalid", "localhost"];

// URL userinfo (`https://user:secret@host`) is not an email address.
const emailAddress =
  /(?<!\/\/[^\s/@"'`]*)(?<![\w.%+-])[\w.%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})/gu;

const isReserved = (domain: string): boolean => {
  const name = domain.toLowerCase();
  return (
    reservedDomains.some(
      (reserved) => name === reserved || name.endsWith(`.${reserved}`),
    ) || reservedTopLevelDomains.includes(name.split(".").at(-1) ?? "")
  );
};

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.isFile() ? [path] : [];
  });

describe("jira-migrator fixture emails", () => {
  it("uses only reserved example domains for email addresses", () => {
    const violations = files(srcRoot).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(emailAddress)]
        .filter((match) => !isReserved(match[1] as string))
        .map((match) => `${relative(srcRoot, file)}: ${match[0]}`),
    );

    expect(violations).toEqual([]);
  });
});
