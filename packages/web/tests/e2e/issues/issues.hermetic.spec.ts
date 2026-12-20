import { test } from "../harness/workspace-fixture";
import { type Page, expect } from "@playwright/test";
import {
  REEF_E2E_VAULT,
  clearPersistedQueryCacheOnLoad,
  openExistingWorkspace,
  readIndexedDbConfig,
} from "../harness/fixture";

async function applyTodoFilter(page: Page): Promise<void> {
  await page.locator('[data-testid="status-dropdown-trigger"]').click();
  await page.locator('[data-testid="status-option-todo"]').click();
  await page.keyboard.press("Escape");
  await page.waitForURL(/status=todo/, { timeout: 10_000 });
}

async function expectPersistedStatus(
  page: Page,
  vault: string,
  status: string,
): Promise<void> {
  await expect
    .poll(async () => {
      const raw = await readIndexedDbConfig(page, `filter:${vault}`);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as {
        filter?: { status?: string[] };
      };
      return parsed.filter?.status ?? [];
    })
    .toContain(status);
}

test.describe("Hermetic issue list flow", () => {
  test("keeps the milestone filter real and clears it without clearing another facet", async ({
    page,
  }) => {
    await openExistingWorkspace(page);
    await page.goto("/workspace/reef-e2e/issues?view=list");
    await expect(
      page.locator('[data-testid="issue-list-row"]').first(),
    ).toBeVisible({ timeout: 15_000 });

    await page.getByTestId("status-dropdown-trigger").click();
    await page.getByTestId("status-option-todo").click();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/status=todo/);

    await page.getByTestId("milestone-dropdown-trigger").click();
    const milestoneList = page.getByRole("listbox");
    await expect(
      milestoneList.getByRole("option", { name: /Coverage Complete/ }),
    ).toBeVisible();
    await expect(
      milestoneList.getByText("Any milestone", { exact: true }),
    ).toHaveCount(0);

    await milestoneList
      .getByRole("option", { name: /Coverage Complete/ })
      .click();
    await expect(page).toHaveURL(/milestone_id=/);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Clear Milestone filter" }).click();
    await expect
      .poll(() => new URL(page.url()).searchParams.has("milestone_id"))
      .toBe(false);
    await expect(page).toHaveURL(/status=todo/);
    await expect(
      page.getByRole("button", { name: "Clear Milestone filter" }),
    ).toHaveCount(0);
    await expect(page.getByTestId("active-filter-count")).toContainText(
      "1 filter",
    );
    await expect(page.getByTestId("clear-filters-button")).toBeVisible();

    await page.reload();
    await expect(
      page.locator('[data-testid="issue-list-row"]').first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/status=todo/);
    await expect(
      page.getByRole("button", { name: "Clear Milestone filter" }),
    ).toHaveCount(0);
    await expect(page.getByTestId("clear-filters-button")).toBeVisible();
  });

  test("restores the saved status filter on a bare /issues entry", async ({
    page,
    context,
  }) => {
    await openExistingWorkspace(page);

    await page.goto("/workspace/reef-e2e/issues?view=list");
    await expect(
      page.locator('[data-testid="issue-list-row"]').first(),
    ).toBeVisible({ timeout: 15_000 });

    await applyTodoFilter(page);
    await expectPersistedStatus(page, REEF_E2E_VAULT, "todo");

    // The bare entry must hit the server with the restored filter. The original
    // page's async query-cache persister (throttled ~1s flush) is a live writer:
    // it can re-write the localStorage snapshot after any reader-side clear, and
    // on slower CI that re-write lands in the window between the clear and the
    // restored page's QueryProvider rehydration — the restored page then serves
    // the todo list from cache and sends no /api/issues?status=todo, so the filter
    // still restores but the request assertion below times out (the flake REEF-280
    // tracked). Close the original page first to remove the writer entirely; with
    // no concurrent writer, clearing the snapshot at the restored page's
    // document-start is sufficient and deterministic. The saved filter lives in
    // IndexedDB (context-scoped, survives the page close), so it still restores.
    await page.close();

    const restored = await context.newPage();
    await clearPersistedQueryCacheOnLoad(restored);
    const todoIssueRequest = restored.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        request.method() === "GET" &&
        url.pathname === "/api/issues" &&
        url.searchParams.getAll("status").includes("todo")
      );
    });
    await restored.goto("/workspace/reef-e2e/issues?view=list");

    // The browser-local filter must survive closing the original page. Keep
    // this assertion separate from the URL mirror below so a persistence wipe
    // and a restore/writeback regression produce different failures.
    await expectPersistedStatus(restored, REEF_E2E_VAULT, "todo");
    await restored.waitForURL(/status=todo/, { timeout: 10_000 });
    await expect(restored.getByText("Initial issue Alpha")).toBeVisible();
    await expect(restored.getByText("Initial issue Beta")).toBeHidden();
    await todoIssueRequest;
  });
});
