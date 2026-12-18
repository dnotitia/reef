import { test } from "../harness/workspace-fixture";
import { type Page, expect } from "@playwright/test";
import {
  releaseResponseHold,
  setAkbAccountDenial,
  setContentSearchMode,
  E2E_WEB_URL,
} from "../harness/fixture";

const inputSelector = '[data-testid="global-search-input"]';
const contentItemSelector = '[data-testid="global-search-content-item"]';

async function settleContentSearch(
  page: Page,
  query: string,
  expectedStatus = 200,
) {
  const response = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === "/api/issues/search-content" &&
      url.searchParams.get("q") === query
    );
  });
  await page.locator(inputSelector).fill(query);
  const result = await response;
  expect(result.status()).toBe(expectedStatus);
  const body = await result.json();
  await expect(page.getByRole("listbox")).toHaveAttribute("aria-busy", "false");
  return body;
}

test.describe("Global body and comment search (REEF-347)", () => {
  test.use({ scenario: "content_search" });

  test("does not request content below two code points", async ({
    openWorkspace,
    page,
  }) => {
    await openWorkspace();
    const contentRequests: string[] = [];
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/issues/search-content") {
        contentRequests.push(request.url());
      }
    });

    await page.keyboard.press("Control+K");
    await page.clock.install();
    await page.locator(inputSelector).fill("한");
    await page.clock.runFor(500);
    expect(contentRequests).toEqual([]);
    await expect(page.getByText("No matching issues.")).toBeVisible();
  });

  test("shows Korean field/content headings and inline body provenance", async ({
    openWorkspace,
    context,
    page,
  }) => {
    await openWorkspace();
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "ko", url: E2E_WEB_URL },
    ]);
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: "이슈" }),
    ).toBeVisible();
    await expect(page.locator("[data-interaction-ready=true]")).toHaveCount(1);
    await page.keyboard.press("Control+K");
    await page.locator(inputSelector).fill("Initial issue Alpha");
    await expect(page.getByText("이슈 필드 검색 결과")).toBeVisible();
    await page.locator(inputSelector).fill("한국어 본문 전용");

    const row = page.locator(contentItemSelector, {
      has: page.getByText("REEF-002", { exact: true }),
    });
    await expect(row).toBeVisible();
    await expect(page.getByText("이슈 콘텐츠 검색 결과")).toBeVisible();
    await expect(row.getByText("본문", { exact: true })).toBeVisible();
    await expect(row.locator("mark")).toHaveText("한국어 본문 전용");
    const source = row.getByTestId("global-search-content-source-body");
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
    expect(sourceStyle).toMatchObject({
      backgroundColor: "rgba(0, 0, 0, 0)",
      borderWidths: ["0px", "0px", "0px", "0px"],
      borderRadius: "0px",
    });
    await expect(row.getByTestId("content-source-separator")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
    expect(
      await row.evaluate((rowElement) => {
        const sourceElement = rowElement.querySelector(
          '[data-testid^="global-search-content-source-"]',
        );
        const snippetElement = rowElement.querySelector(
          '[data-testid^="global-search-content-snippet-"]',
        );
        return Boolean(
          sourceElement &&
            snippetElement &&
            sourceElement.compareDocumentPosition(snippetElement) &
              Node.DOCUMENT_POSITION_FOLLOWING,
        );
      }),
    ).toBe(true);
    await expect(row.locator("a")).toHaveAccessibleName(
      /REEF-002.*Initial issue Beta.*본문.*한국어 본문 전용/,
    );
    const anchor = row.locator("a");
    await expect(anchor).toHaveAttribute(
      "href",
      "/workspace/reef-e2e/issues/REEF-002",
    );
    await anchor.click();
    await expect(page).toHaveURL(/\/workspace\/reef-e2e\/issues\/REEF-002/);
  });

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

  test("deduplicates metadata issues and preserves canonical exact-ID promotion", async ({
    openWorkspace,
    page,
  }) => {
    await openWorkspace();
    await page.keyboard.press("Control+K");
    const content = await settleContentSearch(page, "REEF-001");
    expect(content.results).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reef_id: "REEF-001", source: "body" }),
      ]),
    );

    const metadata = page.locator('[data-testid="global-search-item"]');
    await expect(metadata).toHaveCount(2);
    await expect(metadata.first()).toHaveAttribute("data-issue-id", "REEF-001");
    await expect(metadata.nth(1)).toHaveAttribute("data-issue-id", "REEF-199");
    await expect(
      page.locator(`${contentItemSelector}[data-issue-id="REEF-001"]`),
    ).toHaveCount(0);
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

  test("expands 10 to 20 while retaining rows and stops when exhausted", async ({
    openWorkspace,
    page,
    request,
  }) => {
    await openWorkspace();
    await page.keyboard.press("Control+K");
    await page.locator(inputSelector).fill("bounded expansion phrase");
    await expect(page.locator(contentItemSelector)).toHaveCount(10);
    const more = page.getByTestId("global-search-content-more");
    await expect(more).toHaveText("Load more");

    await setContentSearchMode(request, "healthy", true);
    await more.click();
    await expect(more).toBeDisabled();
    await expect(page.locator(contentItemSelector)).toHaveCount(10);
    await releaseResponseHold(request, "content-search");
    await expect(page.locator(contentItemSelector)).toHaveCount(12);
    await expect(more).toHaveCount(0);
    await expect(page.getByText(/10\s*\/\s*12|10 of 12/i)).toHaveCount(0);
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

  test("silently degrades to metadata-only and keeps body hits without comments", async ({
    openWorkspace,
    page,
    request,
  }) => {
    await openWorkspace();
    await setContentSearchMode(request, "degraded");
    await page.keyboard.press("Control+K");
    await settleContentSearch(page, "Initial issue Alpha", 502);
    await expect(
      page.locator(
        '[data-testid="global-search-item"][data-issue-id="REEF-001"]',
      ),
    ).toBeVisible();
    await expect(page.locator(contentItemSelector)).toHaveCount(0);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);

    await page.keyboard.press("Escape");
    await setContentSearchMode(request, "missing-comments");
    await page.keyboard.press("Control+K");
    await page.locator(inputSelector).fill("한국어 본문 전용");
    await expect(
      page.locator(`${contentItemSelector}[data-source="body"]`),
    ).toBeVisible();
    await expect(
      page.locator(`${contentItemSelector}[data-source="comment"]`),
    ).toHaveCount(0);

    await settleContentSearch(page, "comment-only lighthouse");
    await expect(page.locator(contentItemSelector)).toHaveCount(0);
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0);
  });

  test("validates the real route and returns schema-conforming JSON", async ({
    openWorkspace,
    page,
  }) => {
    await openWorkspace();
    const observations = await page.evaluate(async () => {
      const invalid = await fetch(
        "/api/issues/search-content?vault=reef-e2e&q=a&limit=10",
      );
      const valid = await fetch(
        "/api/issues/search-content?vault=reef-e2e&q=comment-only%20lighthouse&limit=10",
      );
      return {
        invalidStatus: invalid.status,
        validStatus: valid.status,
        validBody: await valid.json(),
      };
    });
    expect(observations.invalidStatus).toBe(400);
    expect(observations.validStatus).toBe(200);
    expect(observations.validBody).toEqual({
      results: [
        expect.objectContaining({
          reef_id: "REEF-003",
          source: "comment",
          score: null,
          match_id: expect.stringMatching(/^comment:/),
        }),
      ],
      has_more: false,
    });
  });

  test("exposes account denial through the real route and clears the session", async ({
    openWorkspace,
    context,
    request,
  }) => {
    await openWorkspace();
    const sessionCookie = (await context.cookies()).find(
      (cookie) => cookie.name === "__reef_session",
    );
    if (!sessionCookie) throw new Error("Expected an authenticated session");
    await setAkbAccountDenial(request, "membership_required");

    const response = await request.get(
      "/api/issues/search-content?vault=reef-e2e&q=comment-only%20lighthouse&limit=10",
      {
        headers: {
          cookie: `${sessionCookie.name}=${sessionCookie.value}`,
        },
      },
    );
    const observation = {
      status: response.status(),
      accountError: response.headers()["x-reef-account-error"],
      setCookie: response.headers()["set-cookie"],
    };

    expect(observation).toMatchObject({
      status: 403,
      accountError: "membership_required",
    });
    expect(observation.setCookie).toContain("__reef_session=");
    expect(observation.setCookie).toContain("Max-Age=0");
  });

  test("selects each issue's latest matching comment before applying the limit", async ({
    openWorkspace,
    page,
  }) => {
    await openWorkspace();
    const response = await page.evaluate(async () => {
      const result = await fetch(
        "/api/issues/search-content?vault=reef-e2e&q=dedupe-before-limit&limit=10",
      );
      return { status: result.status, body: await result.json() };
    });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      results: [
        expect.objectContaining({
          reef_id: "REEF-003",
          source: "comment",
          snippet: "Dedupe-before-limit comment 10",
        }),
        expect.objectContaining({
          reef_id: "REEF-001",
          source: "comment",
          snippet: "Dedupe-before-limit other issue",
        }),
      ],
      has_more: false,
    });
  });
});
