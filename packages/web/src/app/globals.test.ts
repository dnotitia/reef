// @vitest-environment node

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function readGlobalCss(): string {
  const entryPath = fileURLToPath(new URL("./globals.css", import.meta.url));
  const visiting = new Set<string>();

  function expand(filePath: string): string {
    if (visiting.has(filePath)) {
      throw new Error(`Circular CSS import: ${filePath}`);
    }
    visiting.add(filePath);
    const css = readFileSync(filePath, "utf8");
    const expanded = css.replace(
      /@import\s+["']([^"']+)["']\s*;?/g,
      (statement, source: string) => {
        if (!source.startsWith(".")) {
          return statement;
        }
        return `${statement}\n${expand(resolve(dirname(filePath), source))}`;
      },
    );
    visiting.delete(filePath);
    return expanded;
  }

  return expand(entryPath);
}

function findCssBlockEnd(css: string, blockStart: number): number {
  const openBrace = css.indexOf("{", blockStart);
  if (openBrace === -1) {
    return -1;
  }

  let depth = 0;
  for (let index = openBrace; index < css.length; index += 1) {
    const char = css[index];
    if (char === "{") {
      depth += 1;
    } else if (char === "}") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }

  return -1;
}

type Rgb = [number, number, number];

function readHslToken(css: string, selector: string, token: string): Rgb {
  const selectorStart = css.indexOf(selector);
  expect(selectorStart).toBeGreaterThan(-1);
  const blockEnd = findCssBlockEnd(css, selectorStart);
  expect(blockEnd).toBeGreaterThan(selectorStart);
  const block = css.slice(selectorStart, blockEnd);
  const match = block.match(
    new RegExp(`${token}: hsl\\((\\d+) (\\d+)% (\\d+)%\\)`),
  );
  if (!match) throw new Error(`Missing ${token} in ${selector}`);

  const hue = Number(match[1]);
  const saturation = Number(match[2]) / 100;
  const lightness = Number(match[3]) / 100;
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    const a = saturation * Math.min(lightness, 1 - lightness);
    return 255 * (lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };

  return [channel(0), channel(8), channel(4)];
}

function relativeLuminance(rgb: Rgb): number {
  const linear = rgb.map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrastRatio(first: Rgb, second: Rgb): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

const STATUS_IDENTITIES = [
  "backlog",
  "open",
  "in-progress",
  "in-review",
  "done",
  "closed",
] as const;

const ROLE_SUFFIXES = ["text", "fill", "glyph", "focus", "chart"] as const;

function tokenRgb(css: string, selector: string, token: string): Rgb {
  return readHslToken(css, selector, token);
}

describe("global focus styles", () => {
  it("keeps primary foreground text accessible on page and subtle surfaces", () => {
    const css = readGlobalCss();
    for (const selector of [":root {", ":root.dark"]) {
      const foreground = readHslToken(css, selector, "--foreground");
      expect(
        contrastRatio(
          foreground,
          readHslToken(css, selector, "--surface-page"),
        ),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrastRatio(
          foreground,
          readHslToken(css, selector, "--surface-subtle"),
        ),
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps page/subtle/card/elevated/popover surfaces distinct and role contrast AA-safe", () => {
    const css = readGlobalCss();
    const surfaces = [
      "--surface-page",
      "--surface-subtle",
      "--surface-elevated",
      "--surface-card",
      "--surface-popover",
    ] as const;
    const identities = ["brand", "destructive", ...STATUS_IDENTITIES] as const;
    for (const [selector, focus] of [
      [":root {", "hsl(173 80% 25%)"],
      [":root.dark", "hsl(173 70% 78%)"],
    ]) {
      const start = css.indexOf(selector);
      expect(css.slice(start, findCssBlockEnd(css, start))).toContain(
        `--brand-focus: ${focus};`,
      );
    }
    const lightStart = css.indexOf(":root {");
    expect(css.slice(lightStart, findCssBlockEnd(css, lightStart))).toContain(
      "--brand-on-fill: hsl(0 0% 100%);",
    );

    for (const selector of [":root {", ":root.dark"]) {
      const surfaceColors = surfaces.map((token) =>
        tokenRgb(css, selector, token),
      );
      expect(new Set(surfaceColors.map((color) => color.join(","))).size).toBe(
        surfaces.length,
      );

      for (const identity of identities) {
        const prefix =
          identity === "brand" || identity === "destructive"
            ? `--${identity}`
            : `--status-${identity}`;
        const colorPrefix =
          identity === "brand" || identity === "destructive"
            ? identity
            : `status-${identity}`;
        for (const role of ROLE_SUFFIXES) {
          expect(css).toContain(`${prefix}-${role}:`);
          expect(css).toContain(
            `--color-${colorPrefix}-${role}: var(${prefix}-${role});`,
          );
        }

        const text = tokenRgb(css, selector, `${prefix}-text`);
        const glyph = tokenRgb(css, selector, `${prefix}-glyph`);
        const focus = tokenRgb(css, selector, `${prefix}-focus`);
        const chart = tokenRgb(css, selector, `${prefix}-chart`);
        const fill = tokenRgb(css, selector, `${prefix}-fill`);

        for (const surface of surfaceColors) {
          expect(
            contrastRatio(text, surface),
            `${selector} ${identity} text`,
          ).toBeGreaterThanOrEqual(4.5);
          expect(
            contrastRatio(glyph, surface),
            `${selector} ${identity} glyph`,
          ).toBeGreaterThanOrEqual(3);
          expect(
            contrastRatio(focus, surface),
            `${selector} ${identity} focus`,
          ).toBeGreaterThanOrEqual(3);
          expect(
            contrastRatio(chart, surface),
            `${selector} ${identity} chart`,
          ).toBeGreaterThanOrEqual(3);
          expect(
            contrastRatio(fill, surface),
            `${selector} ${identity} fill`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("maps every surface role directly into its semantic Tailwind utility", () => {
    const css = readGlobalCss();
    const surfaceRoles = [
      "page",
      "subtle",
      "card",
      "elevated",
      "popover",
    ] as const;

    for (const role of surfaceRoles) {
      expect(css).toContain(`--color-surface-${role}: var(--surface-${role});`);
    }
  });

  it("keeps the planning family distinct while meeting non-text contrast", () => {
    const css = readGlobalCss();
    const planningTokens = [
      "--planning-pending",
      "--planning-open",
      "--planning-active",
      "--planning-closed",
      "--planning-released",
    ] as const;
    const surfaces = [
      "--surface-page",
      "--surface-subtle",
      "--surface-elevated",
      "--surface-card",
      "--surface-popover",
    ] as const;

    for (const selector of [":root {", ":root.dark"]) {
      const planningColors = planningTokens.map((token) =>
        tokenRgb(css, selector, token).join(","),
      );
      expect(new Set(planningColors).size, selector).toBe(
        planningTokens.length,
      );
      expect(tokenRgb(css, selector, "--planning-open")).not.toEqual(
        tokenRgb(css, selector, "--status-open-glyph"),
      );
      for (const token of planningTokens) {
        const planningColor = tokenRgb(css, selector, token);
        expect(css).toContain(`--color-${token.slice(2)}: var(${token});`);
        for (const surface of surfaces) {
          expect(
            contrastRatio(planningColor, tokenRgb(css, selector, surface)),
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("does not reintroduce removed neutral aliases or collapse semantic roles", () => {
    const css = readGlobalCss();
    for (const obsolete of [
      "--background:",
      "--card:",
      "--card-foreground:",
      "--popover:",
      "--popover-foreground:",
      "--brand:",
      "--brand-foreground:",
      "--destructive:",
      "--destructive-foreground:",
      "--ring:",
      "--status-open:",
    ]) {
      expect(css).not.toContain(obsolete);
    }

    for (const selector of [":root {", ":root.dark"]) {
      for (const identity of ["brand", "destructive", ...STATUS_IDENTITIES]) {
        const prefix =
          identity === "brand" || identity === "destructive"
            ? identity
            : `status-${identity}`;
        const roleValues = ROLE_SUFFIXES.map((role) =>
          tokenRgb(css, selector, `--${prefix}-${role}`).join(","),
        );
        expect(new Set(roleValues).size, `${selector} ${identity}`).toBe(
          ROLE_SUFFIXES.length,
        );
      }
    }
  });
});
