import { test as workspaceTest } from "../harness/workspace-fixture";
import { expect, type Page, type Request } from "@playwright/test";
import {
  REEF_E2E_VAULT,
  addLateUnreadNotification,
  readFixtureState,
  setNotificationControl,
  setResponseHold,
  setInstallationControl,
  setVaultListControl,
  signInThroughApi,
  continueToWorkspace,
  emitNotificationStreamEvent,
  waitForResponseHoldPending,
} from "../harness/fixture";

const test = workspaceTest.extend({ scenario: "notifications_personal" });

async function openNotificationWorkspace(page: Page): Promise<void> {
  await signInThroughApi(page);
  await page.goto(`/workspace/${REEF_E2E_VAULT}/issues`);
  await continueToWorkspace(page, REEF_E2E_VAULT);
}

function reefVault(state: Awaited<ReturnType<typeof readFixtureState>>) {
  const vault = workspaceVault(state, REEF_E2E_VAULT);
  return vault;
}

function workspaceVault(
  state: Awaited<ReturnType<typeof readFixtureState>>,
  workspace: string,
) {
  const vault = state.vaults.find((candidate) => candidate.name === workspace);
  if (!vault) throw new Error(`Missing fixture vault: ${workspace}`);
  return vault;
}

function primaryNotification(
  state: Awaited<ReturnType<typeof readFixtureState>>,
) {
  const notification = reefVault(state).notifications.find(
    (candidate) => candidate.source_ref === "comment-primary",
  );
  if (!notification) throw new Error("Missing primary notification fixture");
  return notification;
}

function alphaCommentNotification(
  state: Awaited<ReturnType<typeof readFixtureState>>,
) {
  const notification = workspaceVault(state, "reef-alpha").notifications.find(
    (candidate) => candidate.source_ref === "comment-primary",
  );
  if (!notification) throw new Error("Missing duplicate comment notification");
  return notification;
}

function schemaMutationSql(
  state: Awaited<ReturnType<typeof readFixtureState>>,
) {
  return state.sql_calls.filter(({ sql }) => {
    const lower = sql.toLowerCase();
    const writesSettings =
      /\b(delete|insert|update)\b/u.test(lower) &&
      lower.includes("reef_settings");
    const changesNotificationSchema =
      /\b(create|alter)\b/u.test(lower) && lower.includes("reef_notifications");
    return writesSettings || changesNotificationSchema;
  });
}

function notificationRevisionReads(
  state: Awaited<ReturnType<typeof readFixtureState>>,
) {
  return state.sql_calls.filter(({ sql }) => /MD5\(STRING_AGG\(/i.test(sql));
}

async function touchNotification(page: Page, workspace: string, key: string) {
  const response = await page.request.patch(
    `/api/notifications/${encodeURIComponent(key)}`,
    { data: { vault: workspace, state: "unread" } },
  );
  expect(response.status()).toBe(200);
}

test.describe("Hermetic notification Inbox", () => {
  test("refreshes the badge and Inbox after a committed notification change", async ({
    page,
    request,
  }) => {
    const feedRequests: string[] = [];
    let notificationListReads = 0;
    const pendingNotificationReads = new Set<
      import("@playwright/test").Request
    >();
    page.on("request", (browserRequest) => {
      const url = new URL(browserRequest.url());
      if (url.pathname === "/api/notifications/events") {
        feedRequests.push(browserRequest.url());
      }
      if (
        url.pathname === "/api/notifications" &&
        browserRequest.method() === "GET"
      ) {
        notificationListReads += 1;
        pendingNotificationReads.add(browserRequest);
      }
    });

    page.on("requestfinished", (request) =>
      pendingNotificationReads.delete(request),
    );
    page.on("requestfailed", (request) =>
      pendingNotificationReads.delete(request),
    );
    await signInThroughApi(page);
    await page.goto(`/workspace/${REEF_E2E_VAULT}/inbox`);
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();
    await expect(page.getByTestId("inbox-unread-badge")).toHaveText("9+");
    await expect
      .poll(
        async () =>
          notificationRevisionReads(await readFixtureState(request)).length,
      )
      .toBeGreaterThan(0);
    expect((await readFixtureState(request)).notification_stream.active).toBe(
      0,
    );
    expect(feedRequests).toHaveLength(1);
    const initialPolls = notificationRevisionReads(
      await readFixtureState(request),
    ).length;
    await expect
      .poll(
        async () =>
          notificationRevisionReads(await readFixtureState(request)).length,
      )
      .toBeGreaterThan(initialPolls);
    await expect.poll(() => pendingNotificationReads.size).toBe(0);
    const openedPolls = notificationRevisionReads(
      await readFixtureState(request),
    ).length;
    const readsDuringIdle = notificationListReads;
    await expect
      .poll(
        async () =>
          notificationRevisionReads(await readFixtureState(request)).length,
      )
      .toBeGreaterThan(openedPolls);
    expect(notificationListReads).toBe(readsDuringIdle);

    await page.getByRole("button", { name: "Mark all read" }).click();
    await expect(page.getByTestId("inbox-unread-badge")).toHaveCount(0);
    await expect
      .poll(async () => {
        const state = await readFixtureState(request);
        return state.vaults
          .flatMap((vault) => vault.notifications)
          .filter(
            (notification) =>
              notification.recipient === "alice" &&
              notification.state === "unread",
          ).length;
      })
      .toBe(0);
    await page.getByRole("button", { name: "Unread", exact: true }).click();
    await expect(page.getByTestId("notification-item")).toHaveCount(0);

    // Drain the mutation's own refresh and its next revision before measuring idle work.
    const pollsAfterReadAll = notificationRevisionReads(
      await readFixtureState(request),
    ).length;
    await expect
      .poll(
        async () =>
          notificationRevisionReads(await readFixtureState(request)).length,
      )
      .toBeGreaterThanOrEqual(pollsAfterReadAll + 2);
    await expect.poll(() => pendingNotificationReads.size).toBe(0);
    const readsBeforeIrrelevantEvent = notificationListReads;
    const pollsBeforeIrrelevantEvents = notificationRevisionReads(
      await readFixtureState(request),
    ).length;
    for (const table of ["reef_activity"] as const) {
      await emitNotificationStreamEvent(request, {
        vault: REEF_E2E_VAULT,
        table,
        operation: "insert",
      });
    }
    await expect
      .poll(
        async () =>
          notificationRevisionReads(await readFixtureState(request)).length,
      )
      .toBeGreaterThan(pollsBeforeIrrelevantEvents);
    expect(notificationListReads).toBe(readsBeforeIrrelevantEvent);

    // Start before fixture persistence so this monotonic measurement is a
    // conservative upper bound on saved-to-visible latency.
    const savedBeforeStartedAt = performance.now();
    const notificationKey = await addLateUnreadNotification(
      request,
      "reef-alpha",
      "live-notification-after-save",
    );
    await expect(page.getByTestId("inbox-unread-badge")).toHaveText("1");
    const insertedRow = page.locator(
      `[data-notification-key="${notificationKey}"]`,
    );
    await expect(insertedRow).toBeVisible();
    const badgeAndInboxVisibleAt = performance.now();
    expect(badgeAndInboxVisibleAt - savedBeforeStartedAt).toBeLessThanOrEqual(
      5_000,
    );
    expect(notificationListReads).toBeGreaterThan(readsBeforeIrrelevantEvent);
    expect(feedRequests).toHaveLength(1);

    const readsBeforeReconnect = notificationListReads;
    await page.context().setOffline(true);
    const missedDuringReconnect = await addLateUnreadNotification(
      request,
      "reef-e2e",
      "live-notification-during-reconnect",
    );
    await page.context().setOffline(false);
    await expect(page.getByTestId("inbox-unread-badge")).toHaveText("2");
    await expect(
      page.locator(`[data-notification-key="${missedDuringReconnect}"]`),
    ).toBeVisible();
    await expect
      .poll(
        async () =>
          notificationRevisionReads(await readFixtureState(request)).length,
      )
      .toBeGreaterThan(0);
    expect((await readFixtureState(request)).notification_stream.active).toBe(
      0,
    );
    await expect.poll(() => feedRequests.length).toBeGreaterThan(1);
    expect(notificationListReads).toBeGreaterThan(readsBeforeReconnect);
  });

  test("refreshes the persistent Inbox badge while the Inbox page is unmounted within five seconds", async ({
    page,
    request,
  }) => {
    await signInThroughApi(page);
    const cleared = await page.request.post("/api/notifications/read-all", {
      data: {},
    });
    expect(cleared.status()).toBe(200);

    await page.goto(`/workspace/${REEF_E2E_VAULT}/issues`);
    await continueToWorkspace(page, REEF_E2E_VAULT);
    await expect(page.getByTestId("notification-inbox-list")).toHaveCount(0);
    await expect(page.getByTestId("inbox-unread-badge")).toHaveCount(0);
    await expect
      .poll(
        async () =>
          notificationRevisionReads(await readFixtureState(request)).length,
      )
      .toBeGreaterThan(0);
    expect((await readFixtureState(request)).notification_stream.active).toBe(
      0,
    );

    // This starts before the fixture commits the row, so the measured interval
    // is a conservative upper bound on saved-to-badge latency.
    const savedBeforeStartedAt = performance.now();
    await addLateUnreadNotification(
      request,
      REEF_E2E_VAULT,
      "badge-refresh-without-inbox-page",
    );
    await expect(page.getByTestId("inbox-unread-badge")).toHaveText("1");
    const badgeVisibleAt = performance.now();
    expect(badgeVisibleAt - savedBeforeStartedAt).toBeLessThanOrEqual(5_000);
  });

  test("keeps a delayed notification read from reverting bulk-read and preserves its click-time target", async ({
    page,
    request,
  }) => {
    await signInThroughApi(page);
    const otherInbox = await page.context().newPage();
    try {
      await page.goto(`/workspace/${REEF_E2E_VAULT}/inbox`);
      await expect(page.getByTestId("notification-inbox-list")).toBeVisible();
      await otherInbox.goto(`/workspace/${REEF_E2E_VAULT}/inbox`);
      await expect(
        otherInbox.getByTestId("notification-inbox-list"),
      ).toBeVisible();

      const initial = await readFixtureState(request);
      const initialUnread = initial.vaults
        .filter((vault) =>
          [REEF_E2E_VAULT, "reef-alpha", "odd_workspace"].includes(vault.name),
        )
        .flatMap((vault) =>
          vault.notifications
            .filter(
              (notification) =>
                notification.recipient === "alice" &&
                notification.state === "unread" &&
                notification.archived_at == null,
            )
            .map((notification) => ({
              workspace: vault.name,
              notification_key: notification.notification_key,
            })),
        );
      expect(initialUnread.length).toBeGreaterThan(100);
      const staleTarget = primaryNotification(initial);
      await expect
        .poll(
          async () =>
            notificationRevisionReads(await readFixtureState(request)).length,
        )
        .toBeGreaterThanOrEqual(2);
      expect((await readFixtureState(request)).notification_stream.active).toBe(
        0,
      );

      await setResponseHold(request, "notification-read", true);
      await setResponseHold(request, "notification-write", true);
      const delayedReadPromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/notifications" &&
          response.request().method() === "GET",
      );
      await touchNotification(
        page,
        REEF_E2E_VAULT,
        primaryNotification(await readFixtureState(request)).notification_key,
      );
      await waitForResponseHoldPending(request, "notification-read");

      const readAllResponsePromise = otherInbox.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/notifications/read-all" &&
          response.request().method() === "POST",
      );
      await otherInbox.getByRole("button", { name: "Mark all read" }).click();
      await waitForResponseHoldPending(request, "notification-write");
      const lateKey = await addLateUnreadNotification(
        request,
        "odd_workspace",
        "late-after-bulk-snapshot",
      );
      await setResponseHold(request, "notification-write", false);

      const readAllResponse = await readAllResponsePromise;
      expect(readAllResponse.status()).toBe(200);
      const readAllBody = (await readAllResponse.json()) as {
        result: {
          targets: Array<{ workspace: string; notification_key: string }>;
        };
      };
      const targetIdentity = (target: {
        workspace: string;
        notification_key: string;
      }) => `${target.workspace}\u0000${target.notification_key}`;
      expect(readAllBody.result.targets.map(targetIdentity).toSorted()).toEqual(
        initialUnread.map(targetIdentity).toSorted(),
      );
      expect(
        readAllBody.result.targets.some(
          ({ workspace, notification_key }) =>
            workspace === "odd_workspace" && notification_key === lateKey,
        ),
      ).toBe(false);

      await setResponseHold(request, "notification-read", false);
      const delayedRead = await delayedReadPromise;
      expect(delayedRead.status()).toBe(200);
      const delayedBody = (await delayedRead.json()) as {
        notifications: Array<{
          notification_key: string;
          workspace: string;
          state: string;
        }>;
      };
      expect(
        delayedBody.notifications.find(
          (notification) =>
            notification.notification_key === staleTarget.notification_key &&
            notification.workspace === REEF_E2E_VAULT,
        )?.state,
      ).toBe("unread");

      await expect(page.getByTestId("inbox-unread-badge")).toHaveText("1");
      const lateRow = page.locator(
        `[data-testid="notification-item"][data-workspace="odd_workspace"][data-notification-key="${lateKey}"]`,
      );
      await expect(lateRow).toHaveAttribute("data-state", "unread");
      const final = await readFixtureState(request);
      expect(
        workspaceVault(final, "odd_workspace").notifications.find(
          ({ notification_key }) => notification_key === lateKey,
        )?.state,
      ).toBe("unread");
      expect(
        workspaceVault(final, REEF_E2E_VAULT).notifications.find(
          ({ notification_key }) =>
            notification_key === staleTarget.notification_key,
        )?.state,
      ).toBe("read");
    } finally {
      await setResponseHold(request, "notification-read", false);
      await setResponseHold(request, "notification-write", false);
      await otherInbox.close();
    }
  });

  test("drops a delayed response from the previous accessible-source generation", async ({
    page,
    request,
  }) => {
    const feedRequests: string[] = [];
    let notificationListReads = 0;
    let notificationListReadsInFlight = 0;
    const isNotificationListRead = (browserRequest: Request) =>
      new URL(browserRequest.url()).pathname === "/api/notifications" &&
      browserRequest.method() === "GET";
    page.on("request", (browserRequest) => {
      const url = new URL(browserRequest.url());
      if (url.pathname === "/api/notifications/events")
        feedRequests.push(browserRequest.url());
      if (isNotificationListRead(browserRequest)) {
        notificationListReads += 1;
        notificationListReadsInFlight += 1;
      }
    });
    const settleListRead = (browserRequest: Request) => {
      if (isNotificationListRead(browserRequest))
        notificationListReadsInFlight -= 1;
    };
    page.on("requestfinished", settleListRead);
    page.on("requestfailed", settleListRead);
    await openNotificationWorkspace(page);
    await page.getByRole("link", { name: /Inbox/ }).click();
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();
    const target = alphaCommentNotification(await readFixtureState(request));
    const alphaRows = page.locator(
      '[data-testid="notification-item"][data-workspace="reef-alpha"]',
    );
    await expect(alphaRows).toHaveCount(2);
    const readsBeforeGenerationChange = notificationListReads;
    await expect
      .poll(
        async () =>
          notificationRevisionReads(await readFixtureState(request)).length,
      )
      .toBeGreaterThan(0);
    expect((await readFixtureState(request)).notification_stream.active).toBe(
      0,
    );

    // Only the read that the touch triggers may reach the hold, so its
    // workspace scope is fixed before the generation changes.
    await expect.poll(() => notificationListReadsInFlight).toBe(0);
    await setResponseHold(request, "notification-read", true);
    const delayedReadRequest = page.waitForRequest(isNotificationListRead);
    await touchNotification(
      page,
      REEF_E2E_VAULT,
      primaryNotification(await readFixtureState(request)).notification_key,
    );
    await delayedReadRequest;
    await waitForResponseHoldPending(request, "notification-read");

    await setNotificationControl(request, {
      vault: "reef-alpha",
      role: "none",
    });
    await expect
      .poll(async () => {
        const reads = notificationRevisionReads(
          await readFixtureState(request),
        );
        return (
          reads.at(-1)?.sql.includes("reef_alpha__reef_notifications") ?? true
        );
      })
      .toBe(false);
    expect(feedRequests).toHaveLength(1);

    await setResponseHold(request, "notification-read", false);
    const delayedRead = await (await delayedReadRequest).response();
    if (!delayedRead) throw new Error("The delayed read has no response");
    expect(delayedRead.status()).toBe(200);
    const delayedBody = (await delayedRead.json()) as {
      notifications: Array<{
        notification_key: string;
        workspace: string;
        state: string;
      }>;
    };
    expect(
      delayedBody.notifications.some(
        (notification) =>
          notification.notification_key === target.notification_key &&
          notification.workspace === "reef-alpha",
      ),
    ).toBe(true);

    await expect(alphaRows).toHaveCount(0);
    expect(notificationListReads).toBeGreaterThan(
      readsBeforeGenerationChange + 1,
    );
  });

  test("scrolls an activity notification to the activity section on each open", async ({
    page,
    request,
  }) => {
    await openNotificationWorkspace(page);
    await page.getByRole("link", { name: /Inbox/ }).click();
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();

    const row = page
      .locator(
        '[data-testid="notification-item"][data-workspace="odd_workspace"]',
      )
      .filter({ hasText: "REEF-001" });
    await expect(row).toHaveCount(1);
    await row.getByTestId("notification-open").click();

    const issueUrl = "/workspace/odd_workspace/issues/REEF-001#issue-activity";
    await expect(page).toHaveURL(issueUrl);
    const activityHeading = page.locator("#issue-activity > h3");
    await expect(activityHeading).toBeInViewport({ ratio: 0.5 });
    await expect
      .poll(async () => {
        const notification = workspaceVault(
          await readFixtureState(request),
          "odd_workspace",
        ).notifications.find(
          (candidate) => candidate.source_ref === "odd-workspace-activity",
        );
        return notification?.state;
      })
      .toBe("read");

    await page.goto(`/workspace/${REEF_E2E_VAULT}/inbox`);
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();
    await expect(row).toHaveAttribute("data-state", "read");
    await row.getByTestId("notification-open").click();

    await expect(page).toHaveURL(issueUrl);
    await expect(activityHeading).toBeInViewport({ ratio: 0.5 });
  });

  test("keeps a global cap and changes only the selected source copy", async ({
    page,
    request,
  }) => {
    await openNotificationWorkspace(page);

    const initial = await readFixtureState(request);
    expect(reefVault(initial).settings.schema_version).toBe("2");
    const aliceUnread = reefVault(initial).notifications.filter(
      (notification) =>
        notification.recipient === "alice" && notification.state === "unread",
    );
    expect(aliceUnread).toHaveLength(100);

    const badge = page.getByTestId("inbox-unread-badge");
    await expect(badge).toHaveText("9+");
    await expect(badge).toHaveAccessibleName(
      "100 or more unread notifications",
    );

    const forgedRecipientResponse = await page.request.get(
      "/api/notifications?recipient=bob&vault=raw-vault&state=archived&limit=1",
    );
    expect(forgedRecipientResponse.ok()).toBe(true);
    const forgedRecipientBody = (await forgedRecipientResponse.json()) as {
      notifications: Array<{
        recipient: string;
        state: string;
        workspace: string;
      }>;
    };
    expect(
      forgedRecipientBody.notifications.filter(
        (item) => item.state === "unread",
      ),
    ).toHaveLength(100);
    expect(
      new Set(forgedRecipientBody.notifications.map((item) => item.recipient)),
    ).toEqual(new Set(["alice"]));

    await page.getByRole("link", { name: /Inbox/ }).click();
    await expect(page).toHaveURL(`/workspace/${REEF_E2E_VAULT}/inbox`);
    await expect(page.getByRole("heading", { name: "Inbox" })).toBeVisible();
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();
    await expect(
      page.getByText(/Recent collaboration changes across your workspaces/),
    ).toBeVisible();
    await expect(page.getByText("Comment created")).toHaveCount(2);
    await expect(page.getByText("bob").first()).toBeVisible();
    const alphaRow = page
      .locator('[data-testid="notification-item"][data-workspace="reef-alpha"]')
      .filter({ hasText: "Comment created" });
    const primaryRow = page
      .locator(
        `[data-testid="notification-item"][data-workspace="${REEF_E2E_VAULT}"]`,
      )
      .filter({ hasText: "Comment created" });
    await expect(alphaRow).toHaveCount(1);
    await expect(primaryRow).toHaveCount(1);
    const originalStatusRow = page
      .locator(
        `[data-testid="notification-item"][data-workspace="${REEF_E2E_VAULT}"]`,
      )
      .filter({ hasText: "Todo" })
      .filter({ hasText: "Done" });
    await expect(originalStatusRow).toHaveCount(1);
    await expect(originalStatusRow).toContainText(
      "Primary source status event",
    );
    await expect(originalStatusRow).toContainText("Todo");
    await expect(originalStatusRow).toContainText("Done");
    await expect(
      page
        .locator(
          '[data-testid="notification-item"][data-workspace="reef-alpha"]',
        )
        .filter({ hasText: "Alpha workspace source issue" }),
    ).toHaveCount(1);
    const unavailableSourceRow = page
      .getByTestId("notification-item")
      .filter({ hasText: "Issue title unavailable" })
      .filter({ hasText: "Status change details unavailable" });
    await expect(unavailableSourceRow).toHaveCount(1);

    const rowsBeforeWorkspaceChange = await page
      .getByTestId("notification-item")
      .evaluateAll((rows) =>
        rows.map(
          (row) =>
            `${row.getAttribute("data-workspace")}:${row.getAttribute("data-notification-key")}:${row.getAttribute("data-state")}`,
        ),
      );
    await page.goto("/workspace/reef-alpha/inbox");
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();
    await expect
      .poll(() =>
        page
          .getByTestId("notification-item")
          .evaluateAll((rows) =>
            rows.map(
              (row) =>
                `${row.getAttribute("data-workspace")}:${row.getAttribute("data-notification-key")}:${row.getAttribute("data-state")}`,
            ),
          ),
      )
      .toEqual(rowsBeforeWorkspaceChange);
    await page.goto(`/workspace/${REEF_E2E_VAULT}/inbox`);
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();

    const openNotification = primaryRow.getByTestId("notification-open");
    await expect(openNotification).toBeVisible();

    await alphaRow.getByTestId("notification-open").click();
    await expect(page).toHaveURL(
      "/workspace/reef-alpha/issues/REEF-001#comment-comment-primary",
    );
    await expect(page.locator("#comment-comment-primary")).toContainText(
      "reef-alpha",
    );
    await expect
      .poll(
        async () =>
          alphaCommentNotification(await readFixtureState(request)).state,
      )
      .toBe("read");

    await page.goto(`/workspace/${REEF_E2E_VAULT}/inbox`);
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();

    await openNotification.click();
    await expect(page).toHaveURL(
      `/workspace/${REEF_E2E_VAULT}/issues/REEF-001#comment-comment-primary`,
    );
    await expect(page.locator("#comment-comment-primary")).toBeVisible();
    await expect(page.locator("#comment-comment-primary")).toContainText(
      "mentioned source",
    );
    await expect
      .poll(
        async () => primaryNotification(await readFixtureState(request)).state,
      )
      .toBe("read");

    await page.goto(`/workspace/${REEF_E2E_VAULT}/inbox`);
    await expect(
      page
        .locator(
          `[data-testid="notification-item"][data-workspace="${REEF_E2E_VAULT}"]`,
        )
        .filter({ hasText: "Comment created" })
        .getByRole("button", { name: "Mark REEF-001 in reef-e2e unread" }),
    ).toBeVisible();
    const reloadedPrimaryRow = page
      .locator(
        `[data-testid="notification-item"][data-workspace="${REEF_E2E_VAULT}"]`,
      )
      .filter({ hasText: "Comment created" });
    await reloadedPrimaryRow
      .getByRole("button", { name: "Mark REEF-001 in reef-e2e unread" })
      .click();
    await expect
      .poll(
        async () => primaryNotification(await readFixtureState(request)).state,
      )
      .toBe("unread");

    await page
      .locator(
        `[data-testid="notification-item"][data-workspace="${REEF_E2E_VAULT}"]`,
      )
      .filter({ hasText: "Comment created" })
      .getByRole("button", {
        name: "Archive notification for REEF-001 in reef-e2e",
      })
      .click();
    await expect
      .poll(
        async () => primaryNotification(await readFixtureState(request)).state,
      )
      .toBe("archived");
    await expect(
      page
        .locator(
          `[data-testid="notification-item"][data-workspace="${REEF_E2E_VAULT}"]`,
        )
        .filter({ hasText: "Comment created" }),
    ).toHaveCount(0);

    await page.reload();
    await expect(page.getByTestId("notification-inbox")).toBeVisible();
    await expect(
      page
        .locator(
          `[data-testid="notification-item"][data-workspace="${REEF_E2E_VAULT}"]`,
        )
        .filter({ hasText: "Comment created" }),
    ).toHaveCount(0);

    const final = await readFixtureState(request);
    expect(reefVault(final).settings.schema_version).toBe("2");
    expect(alphaCommentNotification(final).state).toBe("read");
    expect(schemaMutationSql(final)).toEqual([]);
  });

  test("surfaces notification SQL and data failures instead of returning empty success", async ({
    page,
    request,
  }) => {
    await openNotificationWorkspace(page);
    const initial = await readFixtureState(request);
    const initialSettings = { ...reefVault(initial).settings };

    for (const schemaMode of ["missing", "incompatible"] as const) {
      await setNotificationControl(request, {
        vault: "reef-alpha",
        schemaMode,
      });
      const response = await page.request.get("/api/notifications");
      const body = (await response.json()) as {
        error?: string;
        notifications?: Array<{ workspace: string }>;
      };
      expect(response.ok(), JSON.stringify(body)).toBe(false);
      expect(body).toEqual(
        expect.objectContaining({ error: expect.any(String) }),
      );
      expect(body).not.toHaveProperty("notifications");
      await setNotificationControl(request, { vault: "reef-alpha" });
    }

    const controls = [
      { vault: "reef-alpha", dataMode: "forbidden" as const },
      { vault: "reef-alpha", dataMode: "error" as const },
    ];
    try {
      for (const control of controls) {
        await setNotificationControl(request, control);
        const response = await page.request.get(
          "/api/notifications?vault=raw-vault&state=unread&recipient=bob",
        );
        expect(response.ok()).toBe(false);
        expect(response.status()).not.toBe(200);
        const body = (await response.json()) as Record<string, unknown>;
        expect(body).toEqual(
          expect.objectContaining({ error: expect.any(String) }),
        );
        expect(body).not.toHaveProperty("notifications");

        const observed = await readFixtureState(request);
        expect(reefVault(observed).settings).toEqual(initialSettings);
        expect(schemaMutationSql(observed)).toEqual([]);
      }
    } finally {
      await setNotificationControl(request, {
        schemaMode: "healthy",
        dataMode: "healthy",
      });
    }
  });

  test("uses active inventory and retries workspace discovery and source errors", async ({
    page,
    request,
  }) => {
    await openNotificationWorkspace(page);
    await page.getByRole("link", { name: /Inbox/ }).click();
    await expect(page.getByTestId("notification-inbox-list")).toBeVisible();
    const persistedQueryKeys = await page.evaluate(() => {
      const serialized = window.localStorage.getItem(
        "REACT_QUERY_OFFLINE_CACHE",
      );
      if (!serialized) return [];
      const cache = JSON.parse(serialized) as {
        clientState?: {
          queries?: Array<{ queryKey?: unknown }>;
        };
      };
      return (cache.clientState?.queries ?? []).map(({ queryKey }) => queryKey);
    });
    expect(persistedQueryKeys).not.toContainEqual([
      "notifications",
      "personal",
      "alice",
    ]);

    const error = page.getByTestId("notification-inbox-error");
    const expectFailureThenRetry = async (
      label: string,
      fail: () => Promise<void>,
      recover: () => Promise<void>,
    ) => {
      await fail();
      const failedRead = await page.request.get("/api/notifications");
      const failedBody = (await failedRead.json()) as Record<string, unknown>;
      expect(failedRead.status(), label).not.toBe(200);
      expect(failedBody).toEqual(
        expect.objectContaining({ error: expect.any(String) }),
      );
      expect(failedBody).not.toHaveProperty("notifications");
      const reloadResponsePromise = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/notifications" &&
          response.request().method() === "GET" &&
          response.status() !== 200,
      );
      await page.evaluate(() =>
        window.localStorage.removeItem("REACT_QUERY_OFFLINE_CACHE"),
      );
      await page.reload();
      const reloadResponse = await reloadResponsePromise;
      expect(reloadResponse.status(), `${label} on page load`).not.toBe(200);
      await expect(error, label).toBeVisible();
      await expect(page.getByTestId("notification-inbox-list")).toHaveCount(0);
      await expect(page.getByTestId("inbox-unread-badge")).toHaveCount(0);
      await recover();
      await error.getByRole("button", { name: "Retry" }).click();
      await expect(page.getByTestId("notification-inbox-list")).toBeVisible();
      await expect(page.getByTestId("inbox-unread-badge")).toHaveText("9+");
    };

    await expectFailureThenRetry(
      "workspace discovery failure",
      () => setVaultListControl(request, { failures: 20 }),
      () => setVaultListControl(request, {}),
    );
    // Admin inventory is the authoritative active scope; detail diagnostics
    // are no longer a dependency of the personal read.
    await setInstallationControl(request, {
      vault: "reef-alpha",
      detailLookup: "forbidden",
    });
    const activeInventoryRead = await page.request.get("/api/notifications");
    expect(activeInventoryRead.ok()).toBe(true);
    expect(await activeInventoryRead.json()).toEqual(
      expect.objectContaining({
        notifications: expect.arrayContaining([
          expect.objectContaining({ workspace: "reef-alpha" }),
        ]),
      }),
    );
    await setInstallationControl(request, {
      vault: "reef-alpha",
      detailLookup: "healthy",
    });
    await expectFailureThenRetry(
      "source data failure",
      () =>
        setNotificationControl(request, {
          vault: "reef-alpha",
          dataMode: "error",
        }),
      () => setNotificationControl(request, { vault: "reef-alpha" }),
    );
  });
});
