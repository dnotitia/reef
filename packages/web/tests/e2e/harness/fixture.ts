import { type APIRequestContext, type Page, expect } from "@playwright/test";
import { readE2eEnvironment } from "../../../scripts/e2e-environment.mjs";
import fixtureLogin from "./fixture-login.json";

const e2eEnvironment = readE2eEnvironment();
export const E2E_WEB_URL = e2eEnvironment.webOrigin;
export const E2E_MOCK_URL = e2eEnvironment.fixtureOrigin;
export const REPORTS_FIXTURE_NOW = "2026-06-30T00:00:00.000Z";

export const fixtureReaderLogin = {
  username: "bob",
  password: fixtureLogin.password,
};
export const fixtureWriterLogin = {
  username: "writer",
  password: fixtureLogin.password,
};
export type IssueListFailureMode = 409 | 500 | 503 | "network";

export type FixtureScenario =
  | "empty"
  | "public_nonmembers"
  | "public_mixed"
  | "configured"
  | "reports_outliers"
  | "configured_empty"
  | "configured_caught_up"
  | "updated_at_range"
  | "content_search"
  | "configured_multi"
  | "requester_unset"
  | "my_work_multi"
  | "assignee_picker"
  | "backlog_bulk_partial_failure"
  | "demo_board"
  | "plugin_recent_issues"
  | "raw_only"
  | "workspace_recovery"
  | "workspace_recovery_current_stamp"
  | "notifications_personal"
  | "skill_outdated"
  | "comment_mentions"
  | "activity_display_names"
  | "large_vault"
  | "markdown_fixture"
  | "markdown_mentions"
  | "typography"
  | "status_quick_edit"
  | "planning_overflow"
  | "epic_grouping"
  | "sprint_rollover"
  | "sprint_rollover_empty"
  | "installation_drift";
export const REEF_E2E_VAULT = "reef-e2e";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function resetFixture(
  request: APIRequestContext,
  scenario: FixtureScenario,
): Promise<void> {
  const response = await request.post(`${E2E_MOCK_URL}/__e2e/reset`, {
    data: { scenario },
  });
  expect(response.ok()).toBeTruthy();
}

export type HeldResponse =
  | "asset-upload"
  | "issue-list"
  | "notification-write"
  | "notification-read"
  | "planning-catalog"
  | "issue-reorder"
  | "content-search"
  | "tool-search"
  | "llm-text"
  | "llm-tool-call"
  | "installation-execution";

export async function setResponseHold(
  request: APIRequestContext,
  operation: HeldResponse,
  hold: boolean,
): Promise<void> {
  const response = await request.post(`${E2E_MOCK_URL}/__e2e/response-hold`, {
    data: { operation, hold },
  });
  expect(response.ok()).toBeTruthy();
}

export async function releaseResponseHold(
  request: APIRequestContext,
  operation: HeldResponse,
): Promise<void> {
  await waitForResponseHoldPending(request, operation);
  await setResponseHold(request, operation, false);
}

export async function waitForResponseHoldPending(
  request: APIRequestContext,
  operation: HeldResponse,
): Promise<void> {
  await expect
    .poll(
      async () =>
        (await readFixtureState(request)).response_hold_pending[operation] ?? 0,
    )
    .toBeGreaterThan(0);
}

export async function setAssetUploadControl(
  request: APIRequestContext,
  options: { hold?: boolean; failOnce?: readonly string[] },
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/asset-upload-control`,
    {
      data: {
        hold: options.hold ?? false,
        fail_once: options.failOnce ?? [],
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setActivityDisplayName(
  request: APIRequestContext,
  username: string,
  displayName: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/activity-identity-control`,
    { data: { vault, username, display_name: displayName } },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setIssueReadControl(
  request: APIRequestContext,
  options: {
    issueId: string;
    hold?: boolean;
    failureStatus?: 404 | 500 | 503 | null;
  },
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/issue-read-control`,
    {
      data: {
        vault,
        issue_id: options.issueId,
        hold: options.hold ?? false,
        failure_status: options.failureStatus ?? null,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function waitForIssueReadPending(
  request: APIRequestContext,
  issueId: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const key = `${vault}:${issueId.toUpperCase()}`;
  await expect
    .poll(
      async () =>
        (await readFixtureState(request)).issue_read_pending[key] ?? 0,
    )
    .toBeGreaterThan(0);
}

export async function waitForIssueReadIdle(
  request: APIRequestContext,
  issueId: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const key = `${vault}:${issueId.toUpperCase()}`;
  await expect
    .poll(
      async () =>
        (await readFixtureState(request)).issue_read_pending[key] ?? 0,
    )
    .toBe(0);
}

export async function setAttachmentReadControl(
  request: APIRequestContext,
  options: { issueId: string; hold?: boolean },
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/attachment-read-control`,
    {
      data: {
        vault,
        issue_id: options.issueId,
        hold: options.hold ?? false,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function waitForAttachmentReadPending(
  request: APIRequestContext,
  issueId: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const key = `${vault}:${issueId.toUpperCase()}`;
  await expect
    .poll(
      async () =>
        (await readFixtureState(request)).attachment_read_pending[key] ?? 0,
    )
    .toBeGreaterThan(0);
}

export async function readFixtureState(request: APIRequestContext): Promise<{
  scenario: string;
  auth_probe_pending: number;
  calls: Array<{ method: string; path: string }>;
  sql_calls: Array<{ vault: string; username: string; sql: string }>;
  notification: {
    roles: Record<string, string>;
    workspace_roles: Record<string, string>;
    schema_mode: string;
    data_mode: string;
    schema_modes: Record<string, string>;
    data_modes: Record<string, string>;
  };
  notification_stream: {
    connections: number;
    active: number;
    disconnects: number;
    events: number;
    checkpoints: number;
    heartbeats: number;
    fail_next_connections: number;
    event_gap_next_connections: number;
    event_gap_failures: number;
    last_event_by_vault: Record<
      string,
      { table: string; operation: string; cursor: string }
    >;
  };
  installation_drift: {
    lookup_modes: Record<
      string,
      { member_lookup: string; detail_lookup: string }
    >;
    roles: Record<string, string>;
  };
  issue_update_calls: Record<string, number>;
  issue_update_pending: Record<string, number>;
  issue_list_pending: Record<string, number>;
  issue_read_pending: Record<string, number>;
  attachment_read_pending: Record<string, number>;
  markdown_link_search_pending: Record<string, number>;
  response_hold_pending: Record<string, number>;
  asset_upload_attempts: Array<{
    filename: string;
    status: "failed" | "uploaded";
  }>;
  workspace_initialization: {
    failure_operation: "document" | "document_get" | "tables" | null;
    failures_remaining: number;
    successes_before_failure: number | null;
  };
  vaults: Array<{
    name: string;
    id: string;
    installation: {
      id: string;
      app_id: string;
      lifecycle: string;
    } | null;
    tables: string[];
    settings: Record<string, unknown>;
    monitored_repos: Array<{
      github_id: number;
      owner: string;
      name: string;
      description?: string;
    }>;
    issue_ids: string[];
    issues: Array<{
      id: string;
      title: string;
      status: string;
      priority: string | null;
      assigned_to: string | null;
      rank: number | null;
      parent_id: string | null;
      sprint_id: string | null;
      milestone_id: string | null;
      labels: string[];
    }>;
    sprints: Array<{ id: string; name: string; status: string }>;
    milestones: Array<{ id: string; name: string; status: string }>;
    releases: Array<{ id: string; name: string; status: string }>;
    templates: Array<{ name: string; label: string }>;
    activity: Array<{
      reef_id: string;
      event_type: string;
      payload: unknown;
    }>;
    subscriptions: Array<{
      reef_id: string;
      subscriber: string;
      source: string;
      status: string;
    }>;
    notifications: Array<{
      id: string;
      notification_key: string;
      recipient: string;
      reef_id: string;
      source_type: string;
      source_ref: string;
      event_type: string;
      actor: string;
      occurred_at: string;
      state: string;
      read_at: string | null;
      archived_at: string | null;
    }>;
    comments: Array<{
      id: string;
      reef_id: string;
      body: string;
      author: string | null;
      created_at: string | null;
      edited_at: string | null;
      mention_recipients: string[];
    }>;
    documents: Array<{
      path: string;
      title: string;
      type: string;
      summary: string | null;
      content: string;
      tags: string[];
      current_commit: string;
    }>;
    files: Array<{
      uri: string;
      filename: string;
      mime_type: string;
      confirmed: boolean;
    }>;
    assets: Array<{
      id: string;
      name: string;
      mime_type: string;
      size_bytes: number;
      claimed: boolean;
    }>;
  }>;
}> {
  const response = await request.get(`${E2E_MOCK_URL}/__e2e/state`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Awaited<
    ReturnType<typeof readFixtureState>
  >;
}

export async function setIssueListFailure(
  request: APIRequestContext,
  enabled: boolean,
  nextPageFailures = 0,
  hold = false,
  failureMode?: IssueListFailureMode,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/issue-list-failure`,
    {
      data: {
        enabled,
        next_page_failures: nextPageFailures,
        hold,
        failure_status: failureMode ?? null,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setPlanningCatalogFailure(
  request: APIRequestContext,
  enabled: boolean,
  hold = false,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/planning-catalog-failure`,
    { data: { enabled, hold } },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setContentSearchMode(
  request: APIRequestContext,
  mode: "healthy" | "degraded" | "error" | "missing-comments",
  hold = false,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/content-search-control`,
    { data: { mode, hold } },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setMarkdownLinkSearchControl(
  request: APIRequestContext,
  options: {
    query: string;
    hold?: boolean;
    failureStatus?: 500 | 503 | null;
  },
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/markdown-link-search-control`,
    {
      data: {
        vault,
        query: options.query,
        hold: options.hold ?? false,
        failure_status: options.failureStatus ?? null,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function waitForMarkdownLinkSearchPending(
  request: APIRequestContext,
  query: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const key = `${vault}:${query.trim().toLowerCase()}`;
  await expect
    .poll(
      async () =>
        (await readFixtureState(request)).markdown_link_search_pending[key] ??
        0,
    )
    .toBeGreaterThan(0);
}

export async function waitForMarkdownLinkSearchIdle(
  request: APIRequestContext,
  query: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const key = `${vault}:${query.trim().toLowerCase()}`;
  await expect
    .poll(
      async () =>
        (await readFixtureState(request)).markdown_link_search_pending[key] ??
        0,
    )
    .toBe(0);
}

export async function setNotificationControl(
  request: APIRequestContext,
  control: {
    vault?: string;
    schemaMode?: "healthy" | "missing" | "incompatible";
    dataMode?: "healthy" | "forbidden" | "error";
    role?: "owner" | "admin" | "writer" | "reader" | "none";
  },
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/notification-control`,
    {
      data: {
        schema_mode: control.schemaMode ?? "healthy",
        data_mode: control.dataMode ?? "healthy",
        vault: control.vault,
        role: control.role,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setNotificationStreamControl(
  request: APIRequestContext,
  control: {
    failNextConnections?: number;
    eventGapNextConnections?: number;
    disconnectAfterNextEvent?: boolean;
    closeExisting?: boolean;
  },
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/notification-stream-control`,
    {
      data: {
        fail_next_connections: control.failNextConnections ?? 0,
        event_gap_next_connections: control.eventGapNextConnections ?? 0,
        disconnect_after_next_event: control.disconnectAfterNextEvent ?? false,
        close_existing: control.closeExisting ?? false,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function emitNotificationStreamEvent(
  request: APIRequestContext,
  input: {
    vault: string;
    table: "reef_activity" | "reef_comments" | "reef_notifications";
    operation: "insert" | "update" | "delete";
  },
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/notification-stream-emit`,
    {
      data: {
        vault: input.vault,
        table: input.table,
        operation: input.operation,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function addLateUnreadNotification(
  request: APIRequestContext,
  vault: string,
  sourceRef: string,
): Promise<string> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/notification-add`,
    { data: { vault, source_ref: sourceRef } },
  );
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { notification_key: string };
  return body.notification_key;
}

export async function setInstallationControl(
  request: APIRequestContext,
  control: {
    vault?: string;
    lifecycle?:
      | "active"
      | "installing"
      | "upgrading"
      | "blocked"
      | "uninstalled";
    drift?: {
      release?: "in_sync" | "mismatch" | "unknown";
      schema?: "in_sync" | "mismatch" | "unknown";
      grant?: "in_sync" | "mismatch" | "unknown";
    };
    observation?: "current" | "stale" | "missing";
    blockedReason?:
      | "worker_timeout"
      | "step_failed"
      | "fixture_blocked"
      | "checksum_mismatch"
      | "unknown"
      | "null"
      | "malformed";
    memberLookup?: "healthy" | "forbidden" | "unavailable" | "invalid";
    detailLookup?: "healthy" | "forbidden" | "unavailable" | "invalid";
    publicNonMember?: boolean;
    roles?: Partial<
      Record<
        "alice" | "bob" | "writer",
        "owner" | "admin" | "writer" | "reader"
      >
    >;
  },
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/installation-control`,
    {
      data: {
        vault: control.vault ?? REEF_E2E_VAULT,
        lifecycle: control.lifecycle,
        drift: control.drift,
        observation: control.observation,
        blocked_reason: control.blockedReason,
        member_lookup: control.memberLookup,
        detail_lookup: control.detailLookup,
        public_non_member: control.publicNonMember,
        roles: control.roles,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setVaultListControl(
  request: APIRequestContext,
  control: {
    hold?: boolean;
    failures?: number;
    mode?:
      | "unavailable"
      | "invalid"
      | "forbidden"
      | "unauthorized"
      | "account_denial";
  },
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/vault-list-control`,
    {
      data: {
        hold: control.hold ?? false,
        failures: control.failures ?? 0,
        mode: control.mode,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setWorkspaceInitializationControl(
  request: APIRequestContext,
  control: {
    operation?: "document" | "document_get" | "tables" | null;
    failures?: number;
    successesBeforeFailure?: number | null;
  },
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/workspace-initialization-control`,
    {
      data: {
        operation: control.operation ?? null,
        failures: control.failures ?? 0,
        successes_before_failure: control.successesBeforeFailure ?? null,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setInstallationExecutionFailure(
  request: APIRequestContext,
  vault: string,
  fail: boolean,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/installation-execution-control`,
    { data: { vault, fail } },
  );
  expect(response.ok()).toBeTruthy();
}

export async function setIssueUpdateControl(
  request: APIRequestContext,
  controls: Array<{
    issueId: string;
    failures?: number;
    hold?: boolean;
  }>,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/issue-update-control`,
    {
      data: {
        vault,
        updates: controls.map((control) => ({
          issue_id: control.issueId,
          failures: control.failures ?? 0,
          hold: control.hold ?? false,
        })),
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function waitForIssueUpdatePending(
  request: APIRequestContext,
  issueId: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const key = `${vault}:${issueId}`;
  await expect
    .poll(
      async () =>
        (await readFixtureState(request)).issue_update_pending[key] ?? 0,
    )
    .toBeGreaterThan(0);
}

export async function waitForIssueListIdle(
  request: APIRequestContext,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  await expect
    .poll(
      async () =>
        (await readFixtureState(request)).issue_list_pending[vault] ?? 0,
    )
    .toBe(0);
}

export async function releaseIssueUpdate(
  request: APIRequestContext,
  issueId: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/issue-update-release`,
    { data: { vault, issue_id: issueId } },
  );
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { released: boolean };
  expect(body.released).toBe(true);
}

export async function setIssueReorderControl(
  request: APIRequestContext,
  control: { hold?: boolean; failures?: number },
): Promise<void> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/issue-reorder-control`,
    {
      data: {
        hold: control.hold ?? false,
        failures: control.failures ?? 0,
      },
    },
  );
  expect(response.ok()).toBeTruthy();
}

export async function removeFixtureIssue(
  request: APIRequestContext,
  id: string,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  const response = await request.post(`${E2E_MOCK_URL}/__e2e/remove-issue`, {
    data: { id, vault },
  });
  expect(response.ok()).toBeTruthy();
}

export async function setAkbAccountDenial(
  request: APIRequestContext,
  code:
    | "membership_required"
    | "account_suspended"
    | "identity_conflict"
    | null,
): Promise<void> {
  const response = await request.post(`${E2E_MOCK_URL}/__e2e/account-denial`, {
    data: { code },
  });
  expect(response.ok()).toBeTruthy();
}

export async function setAuthControl(
  request: APIRequestContext,
  control: {
    probeHold?: boolean;
    probeFailureStatus?: 500 | 503 | null;
    session?: "active" | "revoked";
    protectedResponse?: "healthy" | "unauthorized" | "forbidden";
  },
): Promise<void> {
  const response = await request.post(`${E2E_MOCK_URL}/__e2e/auth-control`, {
    data: {
      probe_hold: control.probeHold ?? false,
      probe_failure_status: control.probeFailureStatus ?? null,
      session: control.session ?? "active",
      protected_response: control.protectedResponse ?? "healthy",
    },
  });
  expect(response.ok()).toBeTruthy();
}

export async function releaseAuthProbe(
  request: APIRequestContext,
): Promise<number> {
  const response = await request.post(
    `${E2E_MOCK_URL}/__e2e/auth-probe-release`,
  );
  expect(response.ok()).toBeTruthy();
  const body = (await response.json()) as { released?: number };
  return body.released ?? 0;
}

export async function signInAsUser(
  page: Page,
  credentials: { username: string; password: string },
): Promise<void> {
  await page.goto("/login?redirect=%2Fonboarding");
  await waitForPasswordLogin(page);
  await page
    .locator('[data-testid="login-username"]')
    .fill(credentials.username);
  await page
    .locator('[data-testid="login-password"]')
    .fill(credentials.password);
  const loginResponsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/auth/akb/login" &&
      response.request().method() === "POST",
  );
  await page.locator('[data-testid="login-submit"]').click();
  const loginResponse = await loginResponsePromise;
  expect(
    loginResponse.ok(),
    `POST /api/auth/akb/login failed with ${loginResponse.status()}`,
  ).toBeTruthy();

  // Wait until LoginForm has finished account reconciliation and committed its
  // post-login navigation. Generic fixture setup must not depend on the root
  // page's subsequent client redirect: when that redirect stalls, every test in
  // a shard spends all retries waiting for /onboarding even though login and
  // the session cookie succeeded. Root routing has dedicated coverage.
  await page.waitForURL((url) => url.pathname !== "/login", {
    timeout: 10_000,
  });
  if (new URL(page.url()).pathname !== "/onboarding") {
    // Preserve the first mount when login already landed there; a second mount
    // would consume one-shot API controls before the caller can observe them.
    await page.goto("/onboarding");
  }
}

export async function signInAsAlice(page: Page): Promise<void> {
  await signInAsUser(page, fixtureLogin);
}

export async function signInAndSelectExistingWorkspace(
  page: Page,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  await signInAsAlice(page);
  await expect(page).toHaveURL(
    new RegExp(`/workspace/${escapeRegExp(vault)}/issues/?(?:\\?[^#]*)?$`),
    { timeout: 15_000 },
  );
}

export async function continueToWorkspace(
  page: Page,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  await expect(page).toHaveURL(
    new RegExp(`/workspace/${escapeRegExp(vault)}/issues/?(?:\\?[^#]*)?$`),
    { timeout: 15_000 },
  );

  // The shell publishes readiness after hydration and shortcut registration.
  await expect(page.locator('[data-interaction-ready="true"]')).toHaveCount(1);
}

/** Authenticate a fresh feature context through Reef's real login route. */
export async function signInThroughApi(page: Page): Promise<void> {
  const response = await page.request.post("/api/auth/akb/login", {
    data: fixtureLogin,
    maxRetries: 1,
  });
  expect(response.status()).toBe(200);
}

/** Feature setup uses the real login route without repeating the login form. */
export async function openExistingWorkspace(
  page: Page,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  await signInThroughApi(page);
  await page.goto(`/workspace/${encodeURIComponent(vault)}/issues`);
  await continueToWorkspace(page, vault);
  await expect.poll(() => readIndexedDbConfig(page, "vault")).toBe(vault);
}

/** Auth/account-switch contracts must retain LoginForm's reconciliation. */
export async function openWorkspaceThroughLogin(
  page: Page,
  vault = REEF_E2E_VAULT,
): Promise<void> {
  await signInAndSelectExistingWorkspace(page, vault);
  await continueToWorkspace(page, vault);
}

export async function waitForPasswordLogin(page: Page): Promise<void> {
  await expect(page.locator('[data-testid="akb-login-form"]')).toBeVisible();
  await expect(page.locator('[data-testid="sso-config-loading"]')).toHaveCount(
    0,
  );
}

export async function readIndexedDbConfig(
  page: Page,
  key: string,
): Promise<string | undefined> {
  return page.evaluate(async (configKey) => {
    const open = indexedDB.open("reef");
    return new Promise<string | undefined>((resolve, reject) => {
      open.onsuccess = () => {
        const db = open.result;
        try {
          const tx = db.transaction("config", "readonly");
          const store = tx.objectStore("config");
          const idx = store.index("key");
          const lookup = idx.get(configKey);
          lookup.onsuccess = () => {
            const value = lookup.result?.value;
            db.close();
            resolve(typeof value === "string" ? value : undefined);
          };
          lookup.onerror = () => {
            db.close();
            reject(lookup.error);
          };
        } catch (err) {
          db.close();
          reject(err);
        }
      };
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error("IndexedDB open blocked"));
    });
  }, key);
}

export async function writeIndexedDbConfig(
  page: Page,
  key: string,
  value: string,
): Promise<void> {
  await page.evaluate(
    async ({ configKey, configValue }) => {
      const open = indexedDB.open("reef");
      return new Promise<void>((resolve, reject) => {
        open.onsuccess = () => {
          const db = open.result;
          try {
            const tx = db.transaction("config", "readwrite");
            const store = tx.objectStore("config");
            const idx = store.index("key");
            const lookup = idx.get(configKey);
            lookup.onsuccess = () => {
              const existing = lookup.result as
                | { id?: number; key: string; value: string }
                | undefined;
              if (existing?.id !== undefined) {
                store.put({
                  id: existing.id,
                  key: configKey,
                  value: configValue,
                });
              } else {
                store.add({ key: configKey, value: configValue });
              }
            };
            lookup.onerror = () => reject(lookup.error);
            tx.oncomplete = () => {
              db.close();
              resolve();
            };
            tx.onerror = () => {
              db.close();
              reject(tx.error);
            };
          } catch (err) {
            db.close();
            reject(err);
          }
        };
        open.onerror = () => reject(open.error);
        open.onblocked = () => reject(new Error("IndexedDB open blocked"));
      });
    },
    { configKey: key, configValue: value },
  );
}

export async function clearPersistedQueryCache(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.localStorage.removeItem("REACT_QUERY_OFFLINE_CACHE");
  });
}

/**
 * Drop the persisted React Query snapshot at document-start on every navigation
 * of `page`, before `QueryProvider` rehydrates it. Unlike `clearPersistedQueryCache`
 * (which clears once on an already-loaded page), this guarantees a fresh entry
 * starts with no cached queries even if another open page's async/throttled
 * persister re-writes the snapshot between the clear and the new page booting.
 * Use it for "bare entry must hit the server" assertions so they cannot flake on
 * a cache hit. The saved view filter lives in IndexedDB, not this localStorage
 * key, so it still restores. (REEF-220)
 */
export async function clearPersistedQueryCacheOnLoad(
  page: Page,
): Promise<void> {
  await page.addInitScript(() => {
    try {
      window.localStorage.removeItem("REACT_QUERY_OFFLINE_CACHE");
    } catch {
      // localStorage can be unavailable before navigation; the app re-clears
      // are not needed — a missing key is the desired state anyway.
    }
  });
}
