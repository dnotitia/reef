import { test } from "../harness/workspace-fixture";
import { expect } from "@playwright/test";

const inputSelector = '[data-testid="global-search-input"]';
const contentItemSelector = '[data-testid="global-search-content-item"]';

test.describe("Global body and comment search (REEF-347)", () => {
  test.use({ scenario: "content_search" });

  test("shows English field/content headings and inline comment provenance", async ({
    openWorkspace,
    context,
    page,
  }) => {
    await openWorkspace();
    await page.keyboard.press("Control+K");
    const input = page.locator(inputSelector);
    await input.fill("Initial issue Alpha");
    await expect(
      page.getByText("Issue field matches", { exact: true }),
    ).toBeVisible();
    await input.fill("comment-only lighthouse");
    await expect(
      page.getByText("Issue content matches", { exact: true }),
    ).toBeVisible();

    const row = page
      .getByRole("option")
      .filter({ has: page.getByText("REEF-003", { exact: true }) })
      .first();
    await expect(row).toBeVisible();
    const source = row.getByText("Comment", { exact: true });
    await expect(source).toBeVisible();
    await expect(row.locator("mark")).toHaveText("comment-only lighthouse");
    const sourceStyle = await source.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        backgroundColor: style.backgroundColor,
        borderWidths: [
          style.borderTopWidth,
          style.borderRightWidth,
          style.borderBottomWidth,
          style.borderLeftWidth,
        ],
        borderRadius: style.borderRadius,
      };
    });
    expect(sourceStyle).toEqual({
      backgroundColor: "rgba(0, 0, 0, 0)",
      borderWidths: ["0px", "0px", "0px", "0px"],
      borderRadius: "0px",
    });
    const accessibleText = await row.ariaSnapshot();
    let cursor = 0;
    for (const expected of [
      "REEF-003",
      "Backlog issue Gamma",
      "Comment",
      "comment-only lighthouse",
    ]) {
      const index = accessibleText.indexOf(expected, cursor);
      expect(index).toBeGreaterThanOrEqual(cursor);
      cursor = index + expected.length;
    }
    expect(accessibleText).not.toContain("·");
    const anchor = row.locator("a");
    await expect(anchor).toHaveAttribute(
      "href",
      "/workspace/reef-e2e/issues/REEF-003",
    );
    await expect(anchor).not.toHaveAttribute("target");
    expect(await anchor.evaluate((element) => element.tagName)).toBe("A");

    const [modifiedPage] = await Promise.all([
      context.waitForEvent("page"),
      anchor.click({
        modifiers: [process.platform === "darwin" ? "Meta" : "Control"],
      }),
    ]);
    await expect(modifiedPage).toHaveURL(
      /\/workspace\/reef-e2e\/issues\/REEF-003/,
    );
    await modifiedPage.close();

    const [middlePage] = await Promise.all([
      context.waitForEvent("page"),
      anchor.click({ button: "middle" }),
    ]);
    await expect(middlePage).toHaveURL(
      /\/workspace\/reef-e2e\/issues\/REEF-003/,
    );
    await middlePage.close();

    await expect(page.locator(inputSelector)).toBeVisible();
  });

  test("treats SQL and regex metacharacters as literal highlighted text", async ({
    openWorkspace,
    page,
  }) => {
    await openWorkspace();
    await page.keyboard.press("Control+K");
    await page.locator(inputSelector).fill("%_[\\");

    const row = page.locator(contentItemSelector, {
      has: page.getByText("REEF-003", { exact: true }),
    });
    await expect(row).toBeVisible();
    await expect(row.locator("mark")).toHaveText("%_[\\");
    await expect(row.locator("script")).toHaveCount(0);
  });

  test("guards rapid query changes and includes content in the teal busy state", async ({
    openWorkspace,
    page,
  }) => {
    await openWorkspace();
    await page.keyboard.press("Control+K");
    // UI-only delivery control: real Reef routes and upstream payloads run.
    const releases = new Map<string, () => Promise<void>>();
    await page.route(
      (url) => url.pathname === "/api/issues/search-content",
      async (route) => {
        const response = await route.fetch();
        const query =
          new URL(route.request().url()).searchParams.get("q") ?? "";
        await new Promise<void>((resolve) =>
          releases.set(query, async () => {
            await route.fulfill({ response });
            resolve();
          }),
        );
      },
    );
    const input = page.locator(inputSelector);
    await input.fill("한국어 본문 전용");
    await expect.poll(() => releases.has("한국어 본문 전용")).toBe(true);
    await page.evaluate(() => {
      const state = window as Window & { __staleContentSeen?: boolean };
      state.__staleContentSeen = false;
      new MutationObserver(() => {
        if (
          document.querySelector<HTMLInputElement>(
            '[data-testid="global-search-input"]',
          )?.value === "comment-only lighthouse" &&
          document.querySelector(
            '[data-testid="global-search-content-item"][data-issue-id="REEF-002"]',
          )
        )
          state.__staleContentSeen = true;
      }).observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    });
    await input.fill("comment-only lighthouse");
    await expect.poll(() => releases.has("comment-only lighthouse")).toBe(true);
    await expect(page.getByTestId("search-progress-bar")).toBeVisible();
    await expect(page.getByRole("listbox")).toHaveAttribute(
      "aria-busy",
      "true",
    );
    await expect(page.getByRole("dialog")).toHaveAttribute("aria-busy", "true");
    const latest = page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get("q") ===
          "comment-only lighthouse" &&
        new URL(response.url()).pathname === "/api/issues/search-content",
    );
    await releases.get("comment-only lighthouse")?.();
    expect((await latest).status()).toBe(200);
    await expect(
      page.locator(`${contentItemSelector}[data-issue-id="REEF-003"]`),
    ).toBeVisible();
    const old = page.waitForResponse(
      (response) =>
        new URL(response.url()).searchParams.get("q") === "한국어 본문 전용" &&
        new URL(response.url()).pathname === "/api/issues/search-content",
    );
    await releases.get("한국어 본문 전용")?.();
    await (await old).finished();
    await expect(page.getByRole("listbox")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(
      page.locator(`${contentItemSelector}[data-issue-id="REEF-002"]`),
    ).toHaveCount(0);
    await expect(page.locator(contentItemSelector)).toHaveCount(1);
    expect(
      await page.evaluate(
        () =>
          (window as Window & { __staleContentSeen?: boolean })
            .__staleContentSeen,
      ),
    ).toBe(false);
  });

  test("keeps long content rows contained and selected in light and narrow dark layouts", async ({
    openWorkspace,
    page,
  }) => {
    const observeLayout = async () =>
      page.locator(contentItemSelector).evaluateAll((rows) =>
        rows.map((row) => {
          const anchor = row.querySelector("a");
          const source = row.querySelector(
            '[data-testid^="global-search-content-source-"]',
          );
          const snippet = row.querySelector(
            '[data-testid^="global-search-content-snippet-"]',
          );
          const dialog = row.closest('[role="dialog"]');
          if (!(anchor && source && snippet && dialog)) return null;
          const rowRect = row.getBoundingClientRect();
          const dialogRect = dialog.getBoundingClientRect();
          const sourceRect = source.getBoundingClientRect();
          const snippetRect = snippet.getBoundingClientRect();
          return {
            contained:
              rowRect.left >= dialogRect.left - 1 &&
              rowRect.right <= dialogRect.right + 1 &&
              sourceRect.left >= rowRect.left - 1 &&
              sourceRect.right <= rowRect.right + 1 &&
              snippetRect.left >= rowRect.left - 1 &&
              snippetRect.right <= rowRect.right + 1,
            noHorizontalOverflow:
              row.scrollWidth <= row.clientWidth + 1 &&
              anchor.scrollWidth <= anchor.clientWidth + 1,
          };
        }),
      );

    await page.setViewportSize({ width: 1280, height: 900 });
    await openWorkspace();
    await page.keyboard.press("Control+K");
    const input = page.locator(inputSelector);
    await input.fill("bounded expansion phrase");
    await expect(page.locator(contentItemSelector)).toHaveCount(10);
    await expect(input).toBeFocused();
    await expect(page.locator(contentItemSelector).first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await observeLayout()).toEqual(
      Array.from({ length: 10 }, () => ({
        contained: true,
        noHorizontalOverflow: true,
      })),
    );

    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 760, height: 720 });
    await page.keyboard.press("Control+K");
    await page.getByTestId("command-mode-entry").click();
    await page
      .locator('[data-testid="command-page-entry"][data-command-page="theme"]')
      .click();
    await page
      .locator('[data-testid="command-action"][data-command-id="theme.dark"]')
      .click();
    await expect(page.locator("html")).toHaveClass(/dark/);

    await page.keyboard.press("Control+K");
    await page.locator(inputSelector).fill("bounded expansion phrase");
    await expect(page.locator(contentItemSelector)).toHaveCount(10);
    await expect(page.locator(inputSelector)).toBeFocused();
    await expect(page.locator(contentItemSelector).first()).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(await observeLayout()).toEqual(
      Array.from({ length: 10 }, () => ({
        contained: true,
        noHorizontalOverflow: true,
      })),
    );
  });
});
