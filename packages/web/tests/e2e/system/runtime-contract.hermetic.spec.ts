import { Buffer } from "node:buffer";
import {
  type Locator,
  type Page,
  type TestInfo,
  expect,
  test,
} from "@playwright/test";
import {
  ControlPlaneIdSchema,
  REEF_VAULT_SKILL_VERSION,
  akbBuildReefVaultSkillDocuments,
} from "@reef/core";
import { DEFAULT_ISSUE_TEMPLATES } from "../../../src/features/settings/lib/defaultIssueTemplates";
import {
  E2E_MOCK_URL,
  clearPersistedQueryCacheOnLoad,
  openExistingWorkspace,
  readFixtureState,
  resetFixture,
  setMarkdownLinkSearchControl,
  signInAsAlice,
  waitForMarkdownLinkSearchIdle,
  waitForMarkdownLinkSearchPending,
  writeIndexedDbConfig,
} from "../harness/fixture";
import fixtureLogin from "../harness/fixture-login.json";

const IMAGE_UPLOAD_FIXTURE_BYTES = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAGAAAAAwCAYAAADuFn/PAAAAs0lEQVR42u3ZsQmAQBAEQHMTezA3sQfLEmxEEGzC0D5sQ9O3g/vgeUSYYMNNbqLlmmlLKUo/P2FK++O1h+mOJUxpP51DmHttw5T2GwAAAAAAAAAAAAAAPgCofeBcv/aBc/3aB871AQAAAAAAAAAAAAD4AsAQs4QBAAAAAAAAAAAA+AcYYpYwAAAAAAAAAAAAAP8AQ8wSBgAAAAAAAAAAAOAfYIhZwgAAAAAAAAAAAAB+D/ACWn8C0ZKjwsMAAAAASUVORK5CYII=",
  "base64",
);

async function expectNamedEmptyRegion(locator: Locator) {
  const heading = locator.locator("h2");
  const description = locator.locator("p");
  await expect(locator).toBeVisible();
  await expect(heading).toHaveCount(1);
  await expect(description).toHaveCount(1);

  const headingText = await heading.innerText();
  const descriptionText = await description.innerText();
  await expect(locator).toHaveAccessibleName(headingText);
  await expect(locator).toHaveAccessibleDescription(descriptionText);

  const references = await locator.evaluate((element) => {
    const headingId = element.getAttribute("aria-labelledby");
    const descriptionId = element.getAttribute("aria-describedby");
    return {
      tagName: element.tagName,
      headingId,
      descriptionId,
      headingText: headingId
        ? document.getElementById(headingId)?.textContent
        : null,
      descriptionText: descriptionId
        ? document.getElementById(descriptionId)?.textContent
        : null,
    };
  });

  expect(references.tagName).toBe("SECTION");
  expect(references.headingId).toBeTruthy();
  expect(references.descriptionId).toBeTruthy();
  expect(references.headingId).not.toBe(references.descriptionId);
  expect(references.headingText?.trim()).toBe(headingText.trim());
  expect(references.descriptionText?.trim()).toBe(descriptionText.trim());
}

async function expectVisibleFocus(
  page: Page,
  locator: Locator,
  testInfo: TestInfo,
  screenshotName: string,
) {
  await locator.focus();
  await expect(locator).toBeFocused();

  await expect
    .poll(() =>
      locator.evaluate((element) => {
        const styles = getComputedStyle(element);
        return styles.outlineStyle === "solid" || styles.boxShadow !== "none";
      }),
    )
    .toBe(true);

  const proof = await locator.evaluate((element) => {
    const styles = getComputedStyle(element);
    const rootStyles = getComputedStyle(document.documentElement);
    const focusProbe = document.createElement("span");
    focusProbe.style.color = rootStyles.getPropertyValue("--brand-focus");
    document.body.append(focusProbe);
    const focusColor = getComputedStyle(focusProbe).color;
    focusProbe.remove();
    const ringColor = styles.getPropertyValue("--tw-ring-color").trim();
    const ringProbe = document.createElement("span");
    ringProbe.style.color = ringColor;
    document.body.append(ringProbe);
    const ringColorResolved = ringColor
      ? getComputedStyle(ringProbe).color
      : "";
    ringProbe.remove();

    const rect = element.getBoundingClientRect();
    return {
      focusColor,
      outlineColor: styles.outlineColor,
      outlineOffset: styles.outlineOffset,
      outlineStyle: styles.outlineStyle,
      outlineWidth: styles.outlineWidth,
      ringColor,
      ringColorResolved,
      boxShadow: styles.boxShadow,
      rect: {
        height: rect.height,
        width: rect.width,
        x: rect.x,
        y: rect.y,
      },
      viewport: { height: innerHeight, width: innerWidth },
    };
  });

  const hasOutline = proof.outlineStyle === "solid";
  const hasRing = proof.boxShadow !== "none";
  expect(hasOutline || hasRing).toBe(true);
  if (hasOutline) {
    expect(Number.parseFloat(proof.outlineWidth)).toBeGreaterThanOrEqual(2);
    expect(proof.outlineOffset).toBe("2px");
    expect(proof.outlineColor).not.toBe("transparent");
    expect(proof.outlineColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(proof.outlineColor).toBe(proof.focusColor);
  } else {
    expect(proof.ringColor).not.toBe("");
    expect(proof.ringColor).not.toBe("transparent");
    expect(proof.ringColorResolved).toBe(proof.focusColor);
    expect(proof.boxShadow).toContain("2px");
  }
  expect(proof.rect.width).toBeGreaterThan(0);
  expect(proof.rect.height).toBeGreaterThan(0);
  expect(proof.rect.x).toBeGreaterThanOrEqual(0);
  expect(proof.rect.y).toBeGreaterThanOrEqual(0);
  expect(proof.rect.x + proof.rect.width).toBeLessThanOrEqual(
    proof.viewport.width,
  );
  expect(proof.rect.y + proof.rect.height).toBeLessThanOrEqual(
    proof.viewport.height,
  );

  const screenshot = await page.screenshot({
    animations: "disabled",
    path: testInfo.outputPath(`${screenshotName}-focus.png`),
  });
  expect(screenshot.byteLength).toBeGreaterThan(0);
}

const RUNTIME_VISUAL_VIEWPORTS = [
  { name: "320", width: 320, height: 844 },
  { name: "375", width: 375, height: 844 },
  { name: "414", width: 414, height: 844 },
  { name: "768", width: 768, height: 844 },
  { name: "desktop", width: 1440, height: 900 },
] as const;

const RUNTIME_SURFACE_ROLES = [
  "page",
  "subtle",
  "card",
  "elevated",
  "popover",
] as const;

type RuntimeSurfaceRole = (typeof RUNTIME_SURFACE_ROLES)[number];

type RuntimeSurfaceObservation = {
  roleCounts: Record<RuntimeSurfaceRole, number>;
  roleTokenColors: Record<RuntimeSurfaceRole, string>;
  unresolvedSurfaceFills: Array<{
    role: RuntimeSurfaceRole;
    className: string;
  }>;
  clippedText: Array<{
    tag: string;
    text: string;
    className: string;
  }>;
  outOfViewportControls: Array<{ tag: string; text: string }>;
  documentOverflow: boolean;
  bodyOverflow: boolean;
  mainOverflow: boolean;
};

async function setRuntimeTheme(page: Page, theme: "light" | "dark") {
  await writeIndexedDbConfig(page, "theme", theme);
  await page.evaluate((nextTheme) => {
    window.localStorage.setItem("reef.theme", nextTheme);
  }, theme);
  await page.emulateMedia({ colorScheme: theme });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect
    .poll(() =>
      page
        .locator("html")
        .evaluate((element) => element.classList.contains("dark")),
    )
    .toBe(theme === "dark");
}

async function setPublicRuntimeTheme(page: Page, theme: "light" | "dark") {
  await page.emulateMedia({ colorScheme: theme });
  await page.evaluate((nextTheme) => {
    window.localStorage.setItem("reef.theme", nextTheme);
    document.documentElement.classList.toggle("dark", nextTheme === "dark");
  }, theme);
  await expect
    .poll(() =>
      page
        .locator("html")
        .evaluate((element) => element.classList.contains("dark")),
    )
    .toBe(theme === "dark");
}

async function observeRuntimeSurface(
  page: Page,
): Promise<RuntimeSurfaceObservation> {
  return page.evaluate((roles) => {
    const rolePattern =
      /^bg-surface-(page|subtle|card|elevated|popover)(?:\/.*)?$/u;
    const roleCounts = Object.fromEntries(
      roles.map((role) => [role, 0]),
    ) as Record<RuntimeSurfaceRole, number>;
    const unresolvedSurfaceFills: RuntimeSurfaceObservation["unresolvedSurfaceFills"] =
      [];
    const roleTokenColors = Object.fromEntries(
      roles.map((role) => {
        const probe = document.createElement("span");
        probe.style.backgroundColor = `var(--surface-${role})`;
        probe.style.position = "fixed";
        probe.style.visibility = "hidden";
        document.body.append(probe);
        const color = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return [role, color];
      }),
    ) as Record<RuntimeSurfaceRole, string>;

    for (const element of Array.from(
      document.querySelectorAll<HTMLElement>("*"),
    )) {
      const rect = element.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      for (const className of Array.from(element.classList)) {
        const match = className.match(rolePattern);
        if (!match) continue;
        const role = match[1] as RuntimeSurfaceRole;
        roleCounts[role] += 1;
        const background = getComputedStyle(element).backgroundColor;
        if (
          background === "transparent" ||
          background === "rgba(0, 0, 0, 0)" ||
          background === ""
        ) {
          unresolvedSurfaceFills.push({ role, className });
        }
      }
    }

    const isVisible = (element: HTMLElement) => {
      const styles = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        styles.display !== "none" &&
        styles.visibility !== "hidden" &&
        styles.opacity !== "0" &&
        rect.width > 0 &&
        rect.height > 0 &&
        element.getAttribute("aria-hidden") !== "true"
      );
    };
    const hasHorizontalScrollOwner = (element: HTMLElement) => {
      let owner = element.parentElement;
      while (owner) {
        const styles = getComputedStyle(owner);
        const scrollable = [styles.overflowX, styles.overflow].some(
          (value) => value === "auto" || value === "scroll",
        );
        if (scrollable && owner.scrollWidth > owner.clientWidth + 1) {
          return true;
        }
        owner = owner.parentElement;
      }
      return false;
    };
    const intersectsViewport = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      return (
        rect.right > 0 &&
        rect.left < window.innerWidth &&
        rect.bottom > 0 &&
        rect.top < window.innerHeight
      );
    };
    const hasScrollableOwnerBetween = (
      element: HTMLElement,
      ancestor: HTMLElement,
      axis: "x" | "y",
    ) => {
      let owner = element.parentElement;
      while (owner && owner !== ancestor) {
        const styles = getComputedStyle(owner);
        const overflow = axis === "x" ? styles.overflowX : styles.overflowY;
        const scrollExtent =
          axis === "x" ? owner.scrollWidth : owner.scrollHeight;
        const clientExtent =
          axis === "x" ? owner.clientWidth : owner.clientHeight;
        if (
          (overflow === "auto" || overflow === "scroll") &&
          scrollExtent > clientExtent + 1
        ) {
          return true;
        }
        owner = owner.parentElement;
      }
      return false;
    };
    const hasClippedText = (element: HTMLElement) => {
      const textRects: DOMRect[] = [];
      const textNodes = document.createTreeWalker(
        element,
        NodeFilter.SHOW_TEXT,
      );
      let textNode = textNodes.nextNode();
      while (textNode) {
        const parent = textNode.parentElement;
        if (!parent?.closest('.sr-only,[aria-hidden="true"]')) {
          const range = document.createRange();
          range.selectNodeContents(textNode);
          textRects.push(...Array.from(range.getClientRects()));
        }
        textNode = textNodes.nextNode();
      }
      let ancestor: HTMLElement | null = element;

      while (ancestor) {
        const styles = getComputedStyle(ancestor);
        const clipsX =
          styles.overflowX === "hidden" || styles.overflowX === "clip";
        const clipsY =
          styles.overflowY === "hidden" || styles.overflowY === "clip";
        if (clipsX || clipsY) {
          const clippingAncestor = ancestor;
          const bounds = clippingAncestor.getBoundingClientRect();
          if (
            textRects.some(
              (rect) =>
                (clipsX &&
                  !hasScrollableOwnerBetween(element, clippingAncestor, "x") &&
                  (rect.left < bounds.left - 1 ||
                    rect.right > bounds.right + 1)) ||
                (clipsY &&
                  !hasScrollableOwnerBetween(element, clippingAncestor, "y") &&
                  (rect.top < bounds.top - 1 ||
                    rect.bottom > bounds.bottom + 1)),
            )
          ) {
            return true;
          }
        }
        ancestor = ancestor.parentElement;
      }

      return false;
    };
    const outOfViewportControls = Array.from(
      document.querySelectorAll<HTMLElement>(
        "button,a,input,textarea,select,[role=button],[role=link]",
      ),
    )
      .filter(isVisible)
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.left >= -1 && rect.right <= window.innerWidth + 1) {
          return false;
        }
        return !hasHorizontalScrollOwner(element);
      })
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        text: (element.textContent ?? element.getAttribute("aria-label") ?? "")
          .trim()
          .slice(0, 80),
        rect: element.getBoundingClientRect(),
      }))
      .map(({ tag, text }) => ({ tag, text }));

    const clippedText = Array.from(
      document.querySelectorAll<HTMLElement>("h1,h2,h3,h4,p,button,a,label"),
    )
      .filter(isVisible)
      .filter(intersectsViewport)
      .filter((element) => {
        if (element.classList.contains("sr-only")) return false;
        const styles = getComputedStyle(element);
        if (
          styles.textOverflow === "ellipsis" ||
          element.hasAttribute("title") ||
          /(?:truncate|line-clamp)/u.test(element.className)
        ) {
          return false;
        }
        if (hasHorizontalScrollOwner(element)) return false;
        return hasClippedText(element);
      })
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        text: (element.textContent ?? "").trim().slice(0, 80),
        className: element.className,
      }));

    const main = document.querySelector<HTMLElement>("main");
    return {
      roleCounts,
      roleTokenColors,
      unresolvedSurfaceFills,
      clippedText,
      outOfViewportControls,
      documentOverflow:
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
      bodyOverflow: document.body.scrollWidth > document.body.clientWidth,
      mainOverflow: main ? main.scrollWidth > main.clientWidth : false,
    };
  }, RUNTIME_SURFACE_ROLES);
}

async function expectRuntimeFocus(locator: Locator) {
  await locator.focus();
  await expect(locator).toBeFocused();
  const viewport = locator.page().viewportSize();
  if (!viewport) throw new Error("Missing Playwright viewport size");
  const focus = await locator.evaluate((element) => {
    const styles = getComputedStyle(element);
    const outlineWidth = Number.parseFloat(styles.outlineWidth) || 0;
    return {
      ring:
        (styles.outlineStyle !== "none" &&
          outlineWidth >= 2 &&
          styles.outlineColor !== "transparent" &&
          styles.outlineColor !== "rgba(0, 0, 0, 0)") ||
        styles.boxShadow !== "none",
      rect: element.getBoundingClientRect(),
    };
  });
  expect(focus.ring).toBe(true);
  expect(focus.rect.left).toBeGreaterThanOrEqual(-1);
  expect(focus.rect.top).toBeGreaterThanOrEqual(-1);
  expect(focus.rect.right).toBeLessThanOrEqual(viewport.width + 1);
  expect(focus.rect.bottom).toBeLessThanOrEqual(viewport.height + 1);
}

test.describe("Hermetic runtime discovery", () => {
  test("keeps raw, configured, new vault, and installation identifiers valid Core UUIDs", async ({
    page,
    request,
  }) => {
    await resetFixture(request, "configured");
    const state = await readFixtureState(request);
    const raw = state.vaults.find((vault) => vault.name === "raw-vault");
    const configured = state.vaults.find((vault) => vault.name === "reef-e2e");

    expect(raw).toBeDefined();
    expect(configured).toBeDefined();
    if (!raw || !configured?.installation) {
      throw new Error("missing raw or configured fixture");
    }
    for (const [name, id] of [
      ["raw vault", raw.id],
      ["configured vault", configured.id],
      ["installation", configured.installation.id],
      ["app", configured.installation.app_id],
    ]) {
      expect(ControlPlaneIdSchema.safeParse(id).success, name).toBe(true);
    }

    await openExistingWorkspace(page);
    const create = await page
      .context()
      .request.post(new URL("/api/vaults", page.url()).toString(), {
        data: {
          name: "reef-new",
          project_prefix: "REEF",
          monitored_repos: [],
        },
      });
    expect(create.ok()).toBe(true);
    const created = (await create.json()) as { vault_id: string };
    expect(ControlPlaneIdSchema.safeParse(created.vault_id).success).toBe(true);
  });

  test("seeds canonical setup only into active configured fixtures", async ({
    request,
  }) => {
    await resetFixture(request, "configured");
    const configuredState = await readFixtureState(request);
    const configured = configuredState.vaults.find(
      (vault) => vault.name === "reef-e2e",
    );
    expect(configured).toBeDefined();
    if (!configured) throw new Error("missing configured fixture");

    expect(configured.templates.map(({ name }) => name).sort()).toEqual(
      DEFAULT_ISSUE_TEMPLATES.map(({ name }) => name).sort(),
    );
    expect(configured.settings.vault_skill).toMatchObject({
      version: REEF_VAULT_SKILL_VERSION,
    });
    for (const document of akbBuildReefVaultSkillDocuments("reef-e2e")) {
      expect(configured.documents).toContainEqual(
        expect.objectContaining({
          path: document.path,
          title: document.title,
          content: document.content,
        }),
      );
    }

    await resetFixture(request, "workspace_recovery");
    const recoveryState = await readFixtureState(request);
    const recovery = recoveryState.vaults.find(
      (vault) => vault.name === "raw-vault",
    );
    expect(recovery).toBeDefined();
    if (!recovery) throw new Error("missing recovery fixture");
    expect(recovery.installation).toBeNull();
    expect(recovery.templates).toEqual([]);
    expect(recovery.settings.project_prefix).toBeUndefined();
  });

  test("exposes loaded issue detail content for a cold deep-link readiness probe", async ({
    page,
    request,
  }) => {
    await resetFixture(request, "assignee_picker");
    await openExistingWorkspace(page);
    await page.goto("/workspace/reef-e2e/issues/REEF-001");

    await expect(page.getByTestId("issue-detail")).toBeVisible();
    await expect(page.getByTestId("issue-close")).toBeVisible();
    await expect(
      page.locator('[data-testid="issue-detail-modal"]'),
    ).toHaveCount(1);
  });

  test("distinguishes unsupported SQL from supported empty and mutation results", async ({
    request,
  }) => {
    await resetFixture(request, "configured_empty");
    const loginResponse = await request.post(
      `${E2E_MOCK_URL}/akb/api/v1/auth/login`,
      { data: fixtureLogin },
    );
    expect(loginResponse.ok()).toBeTruthy();
    const { token } = await loginResponse.json();
    const headers = { Authorization: `Bearer ${token}` };

    const unsupportedResponse = await request.post(
      `${E2E_MOCK_URL}/akb/api/v1/tables/reef-e2e/sql`,
      {
        data: { sql: "SELECT 1" },
        headers,
      },
    );
    expect(unsupportedResponse.status()).toBe(400);
    expect(await unsupportedResponse.json()).toMatchObject({
      error: "unsupported_sql",
    });

    const emptyResponse = await request.post(
      `${E2E_MOCK_URL}/akb/api/v1/tables/reef-e2e/sql`,
      {
        data: {
          sql: "SELECT * FROM reef_issues WHERE \"reef_id\" = 'REEF-999'",
        },
        headers,
      },
    );
    expect(emptyResponse.status()).toBe(200);
    expect(await emptyResponse.json()).toMatchObject({
      kind: "table_query",
      total: 0,
      items: [],
    });

    await resetFixture(request, "configured");
    const refreshedLoginResponse = await request.post(
      `${E2E_MOCK_URL}/akb/api/v1/auth/login`,
      { data: fixtureLogin },
    );
    expect(refreshedLoginResponse.ok()).toBeTruthy();
    const { token: refreshedToken } = await refreshedLoginResponse.json();
    const refreshedHeaders = { Authorization: `Bearer ${refreshedToken}` };
    const updateResponse = await request.post(
      `${E2E_MOCK_URL}/akb/api/v1/tables/reef-e2e/sql`,
      {
        data: {
          sql: "UPDATE reef_issues SET \"status\" = 'done' WHERE \"reef_id\" = 'REEF-001'",
        },
        headers: refreshedHeaders,
      },
    );
    expect(updateResponse.status()).toBe(200);
    expect(await updateResponse.json()).toMatchObject({
      kind: "table_sql",
    });

    const updatedIssueResponse = await request.post(
      `${E2E_MOCK_URL}/akb/api/v1/tables/reef-e2e/sql`,
      {
        data: {
          sql: "SELECT * FROM reef_issues WHERE \"reef_id\" = 'REEF-001'",
        },
        headers: refreshedHeaders,
      },
    );
    expect(updatedIssueResponse.status()).toBe(200);
    expect(await updatedIssueResponse.json()).toMatchObject({
      kind: "table_query",
      items: [{ reef_id: "REEF-001", status: "done" }],
    });
  });

  test("publishes runtime controls and resets My View fixtures idempotently", async ({
    request,
  }) => {
    // Task start paths derive from the seeded issues, so read the contract
    // from a known scenario instead of the previous test's fixture state.
    await resetFixture(request, "configured");
    const response = await request.get(`${E2E_MOCK_URL}/__e2e/runtime`);
    expect(response.ok()).toBeTruthy();
    const contract = await response.json();

    expect(contract).toMatchObject({
      schema_version: 2,
      status: "ready",
      operations: {
        response_hold: {
          method: "POST",
          path: "/__e2e/response-hold",
          content_type: "application/json",
          body: {
            operation:
              "asset-upload|issue-list|notification-write|notification-read|planning-catalog|issue-reorder|content-search|tool-search|llm-text|llm-tool-call|installation-execution",
            hold: "<boolean>",
          },
        },
        health: { method: "GET", path: "/__e2e/health" },
        reset: {
          method: "POST",
          path: "/__e2e/reset",
          content_type: "application/json",
          body: { scenario: "<supported_scenario>" },
        },
        activity_identity_control: {
          method: "POST",
          path: "/__e2e/activity-identity-control",
          content_type: "application/json",
          body: {
            vault: "<vault>",
            username: "<username>",
            display_name: "<display_name>",
          },
        },
        account_denial: {
          method: "POST",
          path: "/__e2e/account-denial",
          content_type: "application/json",
          body: {
            code: "membership_required|account_suspended|identity_conflict|null",
          },
        },
        auth_control: {
          method: "POST",
          path: "/__e2e/auth-control",
          content_type: "application/json",
          body: {
            probe_failure_status: "null|500|503",
            session: "active|revoked",
            protected_response: "healthy|unauthorized|forbidden",
          },
        },
        issue_reorder_control: {
          method: "POST",
          path: "/__e2e/issue-reorder-control",
          content_type: "application/json",
          body: {
            vault: "<vault>",
            hold: "<boolean>",
            failures: "<count>",
          },
        },
        vault_list_control: {
          method: "POST",
          path: "/__e2e/vault-list-control",
          content_type: "application/json",
          body: {
            hold: { type: "boolean", optional: true, default: false },
            failures: {
              type: "number",
              optional: true,
              default: 0,
              minimum: 0,
            },
          },
          effects: {
            hold: "hold subsequent GET /akb/api/v1/my/vaults responses until hold is false",
            failures:
              "return HTTP 500 for the next N GET /akb/api/v1/my/vaults requests",
            reset:
              "send hold=false and failures=0, or reset the fixture scenario",
          },
        },
        markdown_link_search_control: {
          method: "POST",
          path: "/__e2e/markdown-link-search-control",
          content_type: "application/json",
          body: {
            vault: "<vault>",
            query: "<query>",
            hold: "<boolean>",
            failure_status: "null|500|503",
          },
        },
        notification_control: {
          method: "POST",
          path: "/__e2e/notification-control",
          content_type: "application/json",
          body: {
            schema_mode: {
              type: "string",
              values: ["healthy", "missing", "incompatible"],
              optional: true,
              default: "healthy",
              null_or_unsupported: "uses_default",
            },
            data_mode: {
              type: "string",
              values: ["healthy", "forbidden", "error"],
              optional: true,
              default: "healthy",
              null_or_unsupported: "uses_default",
            },
            vault: {
              type: "string",
              optional: true,
              value_source: "current_fixture_vault_names",
              null_or_empty: "all_vaults",
              unknown_vault_status: 404,
            },
            role: {
              type: "string",
              values: ["owner", "admin", "writer", "reader", "none"],
              optional: true,
              target_username: "alice",
              applies_to: "named_vault_only",
              null_or_unsupported: "leave_scoped_role_override_unchanged",
              none: "remove Alice's access to the named vault",
            },
          },
          semantics: {
            vault_scope:
              "a non-empty vault applies to that existing vault; omitted, null, or empty vault applies to all current vaults",
            global_scope_update:
              "sets global schema/data modes and clears per-vault schema, data, and role overrides; role is ignored",
            scoped_update:
              "sets schema/data modes for the named vault; a valid role updates only Alice's role override in that vault",
            schema_modes: {
              healthy: "compatible notification table is present",
              missing: "notification table is absent",
              incompatible: "notification table is present without archived_at",
            },
            data_modes: {
              healthy: "normal notification query results",
              forbidden: "notification query returns permission_denied",
              error: "notification query returns a source error",
            },
          },
        },
        installation_control: {
          method: "POST",
          path: "/__e2e/installation-control",
          content_type: "application/json",
          body: {
            vault: "<vault>",
            lifecycle: "active|installing|upgrading|blocked|uninstalled",
            drift: {
              release: "in_sync|mismatch|unknown",
              schema: "in_sync|mismatch|unknown",
              grant: "in_sync|mismatch|unknown",
            },
            observation: "current|stale|missing",
            blocked_reason:
              "worker_timeout|step_failed|fixture_blocked|checksum_mismatch|unknown|null|malformed",
            member_lookup: "healthy|forbidden|unavailable|invalid",
            detail_lookup: "healthy|forbidden|unavailable|invalid",
            roles: {
              alice: "owner|admin|writer|reader",
              bob: "owner|admin|writer|reader",
              writer: "owner|admin|writer|reader",
            },
          },
          semantics: {
            vault_scope: "one existing vault with an installation",
            omitted_or_null_vault: "reef-e2e",
            missing_installation_status: 404,
            lookup_scope: "per_vault",
            omitted_or_unsupported_lookup_mode:
              "omitted, null, or unsupported lookup mode leaves that vault's current value unchanged",
            reset_lookup_mode: "healthy",
          },
        },
      },
      fixture_login: {
        ...fixtureLogin,
      },
      fixture_inputs: {
        image_upload: {
          method: "GET",
          path: "/__e2e/assets/reef-markdown-editor-image.png",
          file_name: "reef-markdown-editor-image.png",
          content_type: "image/png",
        },
        markdown_link_search: {
          scenario: "markdown_fixture",
          document_query: "Alpha",
          file_query: "incident",
        },
      },
      tasks: {
        installation_drift: {
          scenario: "installation_drift",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/settings/workspace",
          identities: {
            owner: {
              username: fixtureLogin.username,
              role: "owner",
              installation_detail_access: "allowed",
            },
            writer: {
              username: "writer",
              role: "writer",
              installation_detail_access: "not exposed",
            },
            reader: {
              username: "bob",
              role: "reader",
              installation_detail_access: "not exposed",
            },
          },
        },
        auth_soft_navigation: {
          scenario: "configured",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues",
          controls: {
            auth_control: [
              "session revoke",
              "hold/release auth probes, including application timeout and retry",
              "temporary auth-probe 5xx response",
              "healthy, plain 401, or resource 403 protected responses",
            ],
            account_denial: [
              "membership_required|account_suspended|identity_conflict|null",
            ],
            protected_response: [
              "forbidden on an ordinary user-directory or member-search interaction (for example assignee or settings) to observe the resource access-denied surface",
            ],
          },
          interaction: {
            type: "auth_soft_navigation",
            operation:
              "verify cold and warm protected destinations stay behind the auth conclusion, revoked sessions converge to same-origin login, stale held probes do not win, cross-tab auth changes redirect, and valid slow probes preserve the destination",
          },
        },
        status_quick_edit: {
          scenario: "status_quick_edit",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues?view=list",
          interaction: {
            type: "status_quick_edit",
            operation:
              "hold priority, assignee, labels, and status updates, observe optimistic target values and field-near pending state in List, Backlog, and Board, repeat the same issue activation while pending, and verify independent held success, failure rollback, retry, and concurrent success confirmation",
          },
        },
        planning_overflow: {
          scenario: "planning_overflow",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues?view=list",
          interaction: {
            type: "planning_overflow_tooltip",
            operation: expect.stringContaining("adjacent short option"),
          },
        },
        assignee_picker: {
          scenario: "assignee_picker",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues/REEF-001",
          interaction: {
            type: "assignee_picker",
            operation:
              "open issue detail, browse the complete writer/admin/owner roster, search by display name or login, select a candidate, reload to verify recent-first ordering, and verify a failed save leaves the existing assignment and recent history unchanged",
          },
        },
        activity_display_names: {
          scenario: "activity_display_names",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues/REEF-001",
          controls: {
            activity_identity_control: [
              "change a member display name without changing the stable username",
            ],
          },
          identities: {
            current_roster: "fixture.editor",
            blank_display_name: "fixture.blank",
            historical_fallback: "Historical Editor",
            missing_roster_fallback: "retired.editor",
          },
          interaction: {
            type: "activity_display_names",
            operation:
              "inspect creator, status, priority, delivery, assignee, and expanded body-history actors against the current roster; change the editor display name and reload to verify that the stable username resolves to its latest label",
          },
        },
        issue_drill_navigation: {
          scenario: "demo_board",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues?view=list",
        },
        named_issue_filters: {
          scenario: "configured_multi",
          workspace: "reef-e2e",
          secondary_workspace: "reef-zeta",
          start_path: "/workspace/reef-e2e/issues?view=list",
        },
        backlog_bulk_partial_failure: {
          scenario: "backlog_bulk_partial_failure",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues?scope=backlog&view=list",
          interaction: {
            type: "bulk_status_update",
            operation:
              "select the visible Backlog issues, choose In Review from the bulk Status control, observe one successful issue leave Backlog while one failed issue keeps its original Backlog state and selection, then open the failure tray and retry the failed update",
          },
        },
        content_search: {
          scenario: "content_search",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues",
          interaction: {
            type: "global_search",
            shortcut: "Mod+K",
            platform_shortcuts: {
              macos: "Meta+K",
              other: "Control+K",
            },
            query: "issue title, body, or comment phrase",
          },
        },
        chat: {
          scenario: "configured",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues",
          interaction: {
            type: "workspace_chat",
            operation:
              "open Ask AI, submit distinct questions, and observe each assistant response",
          },
        },
        updated_at_range: {
          scenario: "updated_at_range",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues?view=list",
        },
        notifications_personal: {
          scenario: "notifications_personal",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/inbox",
          recipient_scope: "authenticated_actor",
          workspace_scope: "all_ready_accessible_workspaces",
          sources: {
            ready: ["reef-e2e", "reef-alpha", "odd_workspace"],
            non_ready: ["raw-vault"],
            stale_schema_version: "2",
          },
          controls: {
            notification_control: { operation: "notification_control" },
            vault_list_control: { operation: "vault_list_control" },
            installation_control: {
              operation: "installation_control",
              per_workspace_failure_field: "detail_lookup",
            },
          },
          identities: {
            alice: {
              username: "alice",
              password: fixtureLogin.password,
              login_path: "/login?password=1",
              credential_scope: "test_only",
              role: "owner",
              start_path: "/workspace/reef-e2e/inbox",
            },
            writer: {
              username: "writer",
              password: fixtureLogin.password,
              login_path: "/login?password=1",
              credential_scope: "test_only",
              role: "writer",
              start_path: "/workspace/reef-e2e/inbox",
            },
            bob: {
              username: "bob",
              password: fixtureLogin.password,
              login_path: "/login?password=1",
              credential_scope: "test_only",
              role: "reader",
              start_path: "/workspace/reef-e2e/inbox",
            },
          },
          interaction: {
            type: "notification_inbox",
            operation:
              "verify account-wide scope, workspace-specific duplicate keys and navigation, per-state caps, reader PATCH 403 with session preservation, no partial results on discovery/readiness/source failure, retry recovery, and inaccessible workspace exclusion",
          },
        },
        comments: {
          scenario: "comment_mentions",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/issues",
          interaction: {
            type: "issue_activity",
            operation:
              "open an issue, add a comment, and observe it in the activity timeline",
          },
        },
        markdown_fixture: {
          scenario: "markdown_fixture",
          workspace: "reef-e2e",
          start_path: expect.stringMatching(
            /^\/workspace\/reef-e2e\/issues\/[^/]+$/u,
          ),
          controls: {
            markdown_link_search_control: [
              expect.stringContaining("real Reef search route"),
            ],
          },
          interaction: {
            type: "markdown_editor",
            operation: expect.stringContaining("incident.log"),
          },
        },
        empty_states: {
          scenario: "configured_empty",
          workspace: "reef-e2e",
          start_paths: {
            my_work: "/workspace/reef-e2e/my-work",
            inbox: "/workspace/reef-e2e/inbox",
            reports: "/workspace/reef-e2e/reports",
            planning: "/workspace/reef-e2e/planning",
          },
        },
        caught_up_states: {
          scenario: "configured_caught_up",
          workspace: "reef-e2e",
          start_path: "/workspace/reef-e2e/my-work",
        },
      },
    });
    expect(contract.operations.state).toEqual({
      method: "GET",
      path: "/__e2e/state",
    });
    expect(
      contract.operations.workspace_initialization_control.body.operation,
    ).toBe("document|document_get|tables|null");
    expect(contract.tasks.workspace_initialization.fixture_login).toEqual({
      username: "writer",
      password: fixtureLogin.password,
      role: "writer",
      is_admin: false,
    });
    const stateResponse = await request.get(`${E2E_MOCK_URL}/__e2e/state`);
    expect(stateResponse.status()).toBe(200);
    const imageInput = contract.fixture_inputs?.image_upload;
    expect(imageInput).toMatchObject({
      method: "GET",
      path: "/__e2e/assets/reef-markdown-editor-image.png",
      file_name: "reef-markdown-editor-image.png",
      content_type: "image/png",
    });
    if (!imageInput?.path || !imageInput.file_name) {
      throw new Error("missing discovered image upload fixture");
    }
    const imageUrl = new URL(imageInput.path, E2E_MOCK_URL);
    expect(imageUrl.origin).toBe(new URL(E2E_MOCK_URL).origin);
    expect(imageUrl.search).toBe("");
    expect(imageUrl.hash).toBe("");
    const imageResponse = await request.get(imageUrl.toString());
    expect(imageResponse.status()).toBe(200);
    expect(imageResponse.headers()["content-type"]).toBe("image/png");
    expect(imageResponse.headers()["content-disposition"]).toContain(
      `filename="${imageInput.file_name}"`,
    );
    expect(await imageResponse.body()).toEqual(IMAGE_UPLOAD_FIXTURE_BYTES);
    const discoveredLogin = contract.fixture_login as typeof fixtureLogin;
    const { username, password } = discoveredLogin;
    const loginResponse = await request.post(
      `${E2E_MOCK_URL}/akb/api/v1/auth/login`,
      {
        data: {
          username,
          password,
        },
      },
    );
    expect(loginResponse.ok()).toBeTruthy();
    expect((await loginResponse.json()).user.username).toBe(username);

    const markdownSearchInput = contract.fixture_inputs?.markdown_link_search;
    expect(markdownSearchInput).toEqual({
      scenario: "markdown_fixture",
      document_query: "Alpha",
      file_query: "incident",
    });
    await resetFixture(request, "markdown_fixture");
    const markdownFixture = await readFixtureState(request);
    const markdownVault = markdownFixture.vaults.find(
      (vault) => vault.name === "reef-e2e",
    );
    expect(markdownVault?.files).toEqual(
      expect.arrayContaining([
        {
          uri: "akb://reef-e2e/issues/file/incident-log",
          filename: "incident.log",
          mime_type: "text/plain",
          confirmed: true,
        },
        {
          uri: "akb://reef-e2e/issues/file/incident-log-unconfirmed",
          filename: "incident-draft.log",
          mime_type: "text/plain",
          confirmed: false,
        },
      ]),
    );
    const markdownLoginResponse = await request.post(
      `${E2E_MOCK_URL}/akb/api/v1/auth/login`,
      { data: { username, password } },
    );
    const markdownSession = await markdownLoginResponse.json();
    const searchHeaders = {
      authorization: `Bearer ${markdownSession.token}`,
    };
    const fixtureSearchUrl = (query: string) =>
      `${E2E_MOCK_URL}/akb/api/v1/search?vault=reef-e2e&q=${encodeURIComponent(query)}&limit=10`;

    await setMarkdownLinkSearchControl(request, {
      query: "incident",
      hold: true,
    });
    const heldSearch = request.get(fixtureSearchUrl("incident"), {
      headers: searchHeaders,
    });
    await waitForMarkdownLinkSearchPending(request, "incident");
    await setMarkdownLinkSearchControl(request, { query: "incident" });
    const heldSearchResponse = await heldSearch;
    expect(heldSearchResponse.status()).toBe(200);
    await waitForMarkdownLinkSearchIdle(request, "incident");
    const fileSearchResponse = await request.get(fixtureSearchUrl("incident"), {
      headers: searchHeaders,
    });
    expect(fileSearchResponse.status()).toBe(200);
    const fileSearch = await fileSearchResponse.json();
    expect(
      fileSearch.results.filter(
        (hit: { source_type?: string }) => hit.source_type === "file",
      ),
    ).toEqual([
      expect.objectContaining({
        uri: "akb://reef-e2e/issues/file/incident-log",
        title: "incident.log",
        source_type: "file",
      }),
    ]);
    expect(fileSearch.results).not.toContainEqual(
      expect.objectContaining({
        uri: "akb://reef-e2e/issues/file/incident-log-unconfirmed",
      }),
    );

    await setMarkdownLinkSearchControl(request, {
      query: "forced failure",
      failureStatus: 503,
    });
    const forcedFailureResponse = await request.get(
      fixtureSearchUrl("forced failure"),
      { headers: searchHeaders },
    );
    expect(forcedFailureResponse.status()).toBe(503);
    await setMarkdownLinkSearchControl(request, { query: "forced failure" });
    expect(contract.scenarios).toEqual(
      expect.arrayContaining([
        "installation_drift",
        "configured_multi",
        "assignee_picker",
        "backlog_bulk_partial_failure",
        "demo_board",
        "configured_empty",
        "configured_caught_up",
        "content_search",
        "large_vault",
        "markdown_fixture",
        "status_quick_edit",
        "planning_overflow",
        "updated_at_range",
      ]),
    );

    await resetFixture(request, "configured_multi");
    const first = await readFixtureState(request);
    await resetFixture(request, "configured_multi");
    const second = await readFixtureState(request);
    const summarize = (state: Awaited<ReturnType<typeof readFixtureState>>) =>
      state.vaults.map((vault) => ({
        name: vault.name,
        issue_ids: vault.issue_ids,
      }));

    expect(first.scenario).toBe("configured_multi");
    expect(summarize(second)).toEqual(summarize(first));
    expect(first.vaults.map((vault) => vault.name)).toEqual(
      expect.arrayContaining(["reef-e2e", "reef-zeta"]),
    );

    await resetFixture(request, "configured_empty");
    const emptyState = await readFixtureState(request);
    const emptyVault = emptyState.vaults.find(
      (vault) => vault.name === "reef-e2e",
    );
    expect(emptyState.scenario).toBe("configured_empty");
    expect(emptyVault).toMatchObject({
      name: "reef-e2e",
      issue_ids: [],
      sprints: [],
      milestones: [],
      releases: [],
      notifications: [],
    });
    expect(emptyVault?.tables).toEqual(
      expect.arrayContaining([
        "reef_issues",
        "reef_notifications",
        "reef_sprints",
        "reef_milestones",
        "reef_releases",
      ]),
    );
  });

  test("describes personal notification actors and controls for external clients", async ({
    request,
  }) => {
    await resetFixture(request, "notifications_personal");
    const response = await request.get(`${E2E_MOCK_URL}/__e2e/runtime`);
    expect(response.ok()).toBeTruthy();
    const contract = (await response.json()) as {
      operations: {
        response_hold: {
          method: "POST";
          path: string;
          body: { operation: string; hold: string };
        };
        notification_control: { method: "POST"; path: string };
        notification_stream_control: { method: "POST"; path: string };
        notification_stream_emit: { method: "POST"; path: string };
        vault_list_control: { method: "POST"; path: string };
        installation_control: { method: "POST"; path: string };
      };
      fixture_login: {
        username: string;
        password: string;
        login_path: string;
      };
      tasks: {
        notifications_personal: {
          recipient_scope: string;
          workspace_scope: string;
          sources: {
            ready: string[];
            non_ready: string[];
            stale_schema_version: string;
          };
          controls: {
            notification_control: { operation: string };
            notification_read_response_hold: {
              operation: string;
              response_operation: string;
              semantics: string;
            };
            notification_stream_control: { operation: string };
            notification_stream_emit: { operation: string };
            notification_add: {
              method: "POST";
              path: "/__e2e/notification-add";
              content_type: "application/json";
              body: {
                vault: "<fixture_vault>";
                source_ref: "<unique_ref>";
              };
              occurred_at: "2020-01-01T00:00:00.000Z";
              recipient: string;
            };
            vault_list_control: { operation: string };
            installation_control: {
              operation: string;
              per_workspace_failure_field: string;
            };
          };
          identities: Record<
            string,
            {
              username: string;
              password: string;
              login_path: string;
              credential_scope: string;
              role: string;
              start_path: string;
            }
          >;
        };
      };
    };
    const task = contract.tasks.notifications_personal;

    expect(contract.operations.response_hold).toEqual({
      method: "POST",
      path: "/__e2e/response-hold",
      content_type: "application/json",
      body: {
        operation:
          "asset-upload|issue-list|notification-write|notification-read|planning-catalog|issue-reorder|content-search|tool-search|llm-text|llm-tool-call|installation-execution",
        hold: "<boolean>",
      },
    });
    expect(contract.operations.notification_control.method).toBe("POST");
    expect(contract.operations.notification_stream_control).toEqual({
      method: "POST",
      path: "/__e2e/notification-stream-control",
      content_type: "application/json",
      body: {
        fail_next_connections: "<count, 0..5>",
        event_gap_next_connections: "<count, 0..5>",
        disconnect_after_next_event: "<boolean>",
        close_existing: "<boolean>",
      },
      semantics: {
        scope: "notifications_personal scenario only",
        fail_next_connections:
          "return 503 before opening the next authenticated AKB event stream",
        event_gap_next_connections:
          "return the AKB event_tail event_gap 410 response before opening the next authenticated stream",
        disconnect_after_next_event:
          "end active AKB event streams after publishing the next change",
        close_existing: "end all active AKB event streams immediately",
      },
    });
    expect(contract.operations.notification_stream_emit).toEqual({
      method: "POST",
      path: "/__e2e/notification-stream-emit",
      content_type: "application/json",
      body: {
        vault: "<fixture_vault>",
        table: "reef_activity|reef_comments|reef_notifications",
        operation: "insert|update|delete",
      },
      semantics: {
        purpose:
          "inject a representative committed table change for feed filtering checks",
        payload: "event envelope only; no notification contents",
      },
    });
    expect(contract.operations.vault_list_control.method).toBe("POST");
    expect(contract.operations.installation_control.method).toBe("POST");
    expect(task.recipient_scope).toBe("authenticated_actor");
    expect(task.workspace_scope).toBe("all_ready_accessible_workspaces");
    expect(task.sources).toEqual({
      ready: ["reef-e2e", "reef-alpha", "odd_workspace"],
      non_ready: ["raw-vault"],
      stale_schema_version: "2",
    });
    expect(task.controls).toEqual({
      notification_control: { operation: "notification_control" },
      notification_read_response_hold: {
        operation: "response_hold",
        response_operation: "notification-read",
        semantics:
          "hold an already computed personal notification read response and release that snapshot unchanged",
      },
      notification_stream_control: {
        operation: "notification_stream_control",
      },
      notification_stream_emit: { operation: "notification_stream_emit" },
      notification_add: {
        method: "POST",
        path: "/__e2e/notification-add",
        content_type: "application/json",
        body: { vault: "<fixture_vault>", source_ref: "<unique_ref>" },
        occurred_at: "2020-01-01T00:00:00.000Z",
        recipient: contract.fixture_login.username,
      },
      vault_list_control: { operation: "vault_list_control" },
      installation_control: {
        operation: "installation_control",
        per_workspace_failure_field: "detail_lookup",
      },
    });
    expect(
      Object.values(task.identities).map(({ username, role }) => ({
        username,
        role,
      })),
    ).toEqual([
      { username: "alice", role: "owner" },
      { username: "writer", role: "writer" },
      { username: "bob", role: "reader" },
    ]);

    let aliceToken: string | undefined;
    for (const actor of Object.values(task.identities)) {
      expect(actor.credential_scope).toBe("test_only");
      expect(actor.login_path).toBe(contract.fixture_login.login_path);
      expect(actor.start_path).toBe("/workspace/reef-e2e/inbox");
      const loginResponse = await request.post(
        `${E2E_MOCK_URL}/akb/api/v1/auth/login`,
        { data: { username: actor.username, password: actor.password } },
      );
      expect(loginResponse.status()).toBe(200);
      const login = (await loginResponse.json()) as {
        token: string;
        user: { username: string };
      };
      expect(login.user.username).toBe(actor.username);
      if (actor.username === contract.fixture_login.username) {
        aliceToken = login.token;
      }
    }
    if (!aliceToken) throw new Error("missing discovered Alice session");

    const notificationControlUrl = new URL(
      contract.operations.notification_control.path,
      E2E_MOCK_URL,
    ).toString();
    const scopedControl = await request.post(notificationControlUrl, {
      data: {
        schema_mode: "incompatible",
        data_mode: "forbidden",
        vault: "reef-alpha",
        role: "none",
      },
    });
    expect(scopedControl.status()).toBe(200);
    const scopedState = await readFixtureState(request);
    expect(scopedState.notification.schema_modes).toEqual({
      "reef-alpha": "incompatible",
    });
    expect(scopedState.notification.data_modes).toEqual({
      "reef-alpha": "forbidden",
    });
    expect(scopedState.notification.workspace_roles).toEqual({
      "reef-alpha:alice": "none",
    });

    const resetControl = await request.post(notificationControlUrl, {
      data: { schema_mode: "healthy", data_mode: "healthy" },
    });
    expect(resetControl.status()).toBe(200);
    const resetState = await readFixtureState(request);
    expect(resetState.notification.schema_modes).toEqual({});
    expect(resetState.notification.data_modes).toEqual({});
    expect(resetState.notification.workspace_roles).toEqual({});

    const vaultListControl = await request.post(
      new URL(
        contract.operations.vault_list_control.path,
        E2E_MOCK_URL,
      ).toString(),
      { data: { failures: 1 } },
    );
    expect(vaultListControl.status()).toBe(200);
    const vaultListUrl = `${E2E_MOCK_URL}/akb/api/v1/my/vaults`;
    const vaultListHeaders = {
      authorization: `Bearer ${aliceToken}`,
    };
    expect(
      (
        await request.get(vaultListUrl, {
          headers: vaultListHeaders,
        })
      ).status(),
    ).toBe(500);
    expect(
      (
        await request.get(vaultListUrl, {
          headers: vaultListHeaders,
        })
      ).status(),
    ).toBe(200);

    const installationControlUrl = new URL(
      contract.operations.installation_control.path,
      E2E_MOCK_URL,
    ).toString();
    const installationFailure = await request.post(installationControlUrl, {
      data: { vault: "reef-alpha", member_lookup: "unavailable" },
    });
    expect(installationFailure.status()).toBe(200);
    const failedInstallationState = await readFixtureState(request);
    expect(
      failedInstallationState.installation_drift.lookup_modes["reef-alpha"]
        ?.member_lookup,
    ).toBe("unavailable");
    const installationReset = await request.post(installationControlUrl, {
      data: { vault: "reef-alpha", member_lookup: "healthy" },
    });
    expect(installationReset.status()).toBe(200);
    await resetFixture(request, "configured");
  });

  test("keeps representative empty-state controls visibly focused in both themes", async ({
    page,
    request,
  }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await clearPersistedQueryCacheOnLoad(page);

    for (const colorScheme of ["light", "dark"] as const) {
      await resetFixture(request, "configured_empty");
      await openExistingWorkspace(page);
      await writeIndexedDbConfig(page, "theme", colorScheme);
      await page.evaluate((theme) => {
        window.localStorage.setItem("reef.theme", theme);
      }, colorScheme);
      await page.emulateMedia({ colorScheme });

      await page.goto("/workspace/reef-e2e/reports");
      await expect
        .poll(() =>
          page
            .locator("html")
            .evaluate((element) => element.classList.contains("dark")),
        )
        .toBe(colorScheme === "dark");
      await expectVisibleFocus(
        page,
        page
          .locator('[data-slot="page-header"]')
          .getByRole("button", { name: "New issue", exact: true }),
        testInfo,
        `${colorScheme}-true-empty`,
      );

      await resetFixture(request, "configured");
      await openExistingWorkspace(page);
      await page.goto("/workspace/reef-e2e/issues?view=board");
      await page.getByTestId("search-input").fill("nothing matches");
      const clearFilters = page.getByRole("button", {
        name: "Clear filters",
        exact: true,
      });
      await expect(clearFilters).toBeVisible({ timeout: 15_000 });
      await expectVisibleFocus(
        page,
        clearFilters,
        testInfo,
        `${colorScheme}-no-match-recovery`,
      );
    }
  });

  test("renders the configured empty workspace across its routed surfaces", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await resetFixture(request, "configured_empty");

    const state = await readFixtureState(request);
    const vault = state.vaults.find((item) => item.name === "reef-e2e");
    expect(vault).toMatchObject({
      issue_ids: [],
      sprints: [],
      milestones: [],
      releases: [],
      notifications: [],
    });

    await openExistingWorkspace(page);
    const frameBoxes: Array<{ width: number; height: number }> = [];
    async function recordFrame(locator: Locator) {
      const box = await locator.boundingBox();
      if (!box) {
        throw new Error(
          "Expected the empty-state frame to have a bounding box",
        );
      }
      frameBoxes.push(box);
    }

    await page.goto("/workspace/reef-e2e/my-work");
    const myWorkEmpty = page.getByTestId("my-work-empty");
    await expect(myWorkEmpty).toBeVisible();
    await expectNamedEmptyRegion(myWorkEmpty);
    await expect(myWorkEmpty.getByRole("link")).toHaveCount(0);
    await expect(
      page.locator('[data-slot="page-header"]').getByRole("link"),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Issues", exact: true }),
    ).toHaveAttribute("href", "/workspace/reef-e2e/issues");
    await recordFrame(myWorkEmpty);
    await page.getByRole("link", { name: "Issues", exact: true }).click();
    await page.waitForURL(/\/workspace\/reef-e2e\/issues\/?$/);
    await expect(page.getByTestId("view-switcher-board")).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await page.goto("/workspace/reef-e2e/inbox");
    const inboxEmpty = page.getByTestId("notification-inbox-empty");
    await expect(inboxEmpty).toBeVisible();
    await expectNamedEmptyRegion(inboxEmpty);
    await expect(
      inboxEmpty.locator('[data-slot="empty-state-icon"]'),
    ).toHaveCount(0);
    await expect(inboxEmpty.getByRole("button")).toHaveCount(0);
    await recordFrame(inboxEmpty);

    await page.goto("/workspace/reef-e2e/reports");
    const reportsEmpty = page.getByTestId("reports-empty");
    await expect(reportsEmpty).toBeVisible();
    await expectNamedEmptyRegion(reportsEmpty);
    await expect(reportsEmpty.getByRole("button")).toHaveCount(0);
    await expect(
      page
        .locator('[data-slot="page-header"]')
        .getByRole("button", { name: "New issue", exact: true }),
    ).toHaveCount(1);
    await recordFrame(reportsEmpty);

    await page.goto("/workspace/reef-e2e/planning");
    const planningOverviewEmptySections = [
      "currentSprint",
      "upcomingMilestones",
      "upcomingReleases",
    ] as const;
    for (const section of planningOverviewEmptySections) {
      const planningEmpty = page.getByTestId(
        `planning-overview-empty-${section}`,
      );
      await expect(planningEmpty).toBeVisible();
      await expectNamedEmptyRegion(planningEmpty);
      await expect(planningEmpty.getByRole("button")).toHaveCount(0);
      await recordFrame(planningEmpty);
    }
    await expect(
      page
        .locator('[data-slot="page-header"]')
        .getByRole("button", { name: "New sprint" }),
    ).toBeVisible();
    const newSprint = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "New sprint" });
    await newSprint.focus();
    await page.keyboard.press("Enter");
    const planningDialog = page.locator(
      '[data-testid="planning-editor-dialog"]',
    );
    await expect(planningDialog).toBeVisible();
    await planningDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(planningDialog).toBeHidden();
    await expect(newSprint).toBeFocused();

    const reference = frameBoxes[0];
    for (const box of frameBoxes.slice(1)) {
      expect(Math.abs(box.width - reference.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.height - reference.height)).toBeLessThanOrEqual(1);
    }

    await page.getByRole("button", { name: "List", exact: true }).click();
    await page.waitForURL(/planning\?view=list$/u);
    const sprintListEmpty = page.getByTestId("planning-empty-sprints");
    await expect(sprintListEmpty).toBeVisible();
    await expectNamedEmptyRegion(sprintListEmpty);

    const milestones = page.getByRole("button", { name: "Milestones" });
    await milestones.focus();
    await page.keyboard.press("Space");
    await page.waitForURL(/planning\?view=list&kind=milestones$/u);
    const milestoneListEmpty = page.getByTestId("planning-empty-milestones");
    await expectNamedEmptyRegion(milestoneListEmpty);

    await page.getByRole("button", { name: "Releases" }).click();
    await page.waitForURL(/planning\?view=list&kind=releases$/u);
    const releaseListEmpty = page.getByTestId("planning-empty-releases");
    await expectNamedEmptyRegion(releaseListEmpty);

    const newRelease = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "New release" });
    await newRelease.click();
    await expect(planningDialog).toBeVisible();
    await planningDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(planningDialog).toBeHidden();
    await expect(newRelease).toBeFocused();
  });

  test("keeps empty frames and caught-up state aligned in narrow dark Korean viewports", async ({
    context,
    page,
    request,
  }) => {
    const viewportWidth = 375;
    await page.setViewportSize({ width: viewportWidth, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await clearPersistedQueryCacheOnLoad(page);
    await resetFixture(request, "configured_empty");
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "ko", domain: "localhost", path: "/" },
    ]);
    await openExistingWorkspace(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");

    const frameBoxes: Array<{ width: number; height: number }> = [];
    async function recordFrame(locator: Locator) {
      const box = await locator.boundingBox();
      if (!box) {
        throw new Error(
          "Expected the narrow empty-state frame to have a bounding box",
        );
      }
      expect(box.width).toBeGreaterThan(250);
      expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth);
      frameBoxes.push({ width: box.width, height: box.height });
    }

    async function expectViewportFits() {
      const widths = await page.evaluate(() => ({
        body: document.body.scrollWidth,
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.body).toBeLessThanOrEqual(widths.viewport);
      expect(widths.document).toBeLessThanOrEqual(widths.viewport);
    }

    const sidebar = await page.locator("aside").boundingBox();
    expect(sidebar?.width).toBe(56);

    await page.goto("/workspace/reef-e2e/my-work");
    const myWorkEmpty = page.getByTestId("my-work-empty");
    await expect(myWorkEmpty).toBeVisible();
    await recordFrame(myWorkEmpty);
    const boardAction = page
      .locator('[data-slot="page-header"]')
      .getByRole("link");
    await expect(boardAction).toHaveCount(0);
    await expectViewportFits();

    await page.goto("/workspace/reef-e2e/inbox");
    const inboxEmpty = page.getByTestId("notification-inbox-empty");
    await expect(inboxEmpty).toBeVisible();
    await recordFrame(inboxEmpty);
    await expectViewportFits();

    await page.goto("/workspace/reef-e2e/reports");
    const reportsEmpty = page.getByTestId("reports-empty");
    await expect(reportsEmpty).toBeVisible();
    await recordFrame(reportsEmpty);
    const reportsAction = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "새 이슈", exact: true });
    await expect(reportsAction).toHaveCount(1);
    await expect(reportsAction).toBeVisible();
    const reportsActionBox = await reportsAction.boundingBox();
    if (!reportsActionBox)
      throw new Error("Expected the Reports New issue action to have a box");
    expect(reportsActionBox.x + reportsActionBox.width).toBeLessThanOrEqual(
      viewportWidth,
    );
    await expectViewportFits();

    await page.goto("/workspace/reef-e2e/planning");
    const planningOverviewEmptySections = [
      "currentSprint",
      "upcomingMilestones",
      "upcomingReleases",
    ] as const;
    for (const section of planningOverviewEmptySections) {
      const planningEmpty = page.getByTestId(
        `planning-overview-empty-${section}`,
      );
      await expect(planningEmpty).toBeVisible();
      await expectNamedEmptyRegion(planningEmpty);
      await expect(planningEmpty.getByRole("button")).toHaveCount(0);
      await recordFrame(planningEmpty);
    }
    const sprintAction = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "새 스프린트", exact: true });
    await expect(sprintAction).toHaveCount(1);
    await expect(sprintAction).toBeVisible();
    const sprintBox = await sprintAction.boundingBox();
    if (!sprintBox)
      throw new Error("Expected the New sprint action to have a box");
    expect(sprintBox.x + sprintBox.width).toBeLessThanOrEqual(viewportWidth);
    await expectViewportFits();

    const reference = frameBoxes[0];
    for (const box of frameBoxes.slice(1)) {
      expect(Math.abs(box.width - reference.width)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.height - reference.height)).toBeLessThanOrEqual(1);
    }

    await page.getByRole("button", { name: "목록", exact: true }).click();
    await page.waitForURL(/planning\?view=list$/u);
    await expectNamedEmptyRegion(page.getByTestId("planning-empty-sprints"));
  });

  test("keeps caught-up My Work passive in a narrow dark Korean viewport", async ({
    context,
    page,
    request,
  }) => {
    const viewportWidth = 375;
    await page.setViewportSize({ width: viewportWidth, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await clearPersistedQueryCacheOnLoad(page);
    await resetFixture(request, "configured_caught_up");
    const state = await readFixtureState(request);
    const vault = state.vaults.find((item) => item.name === "reef-e2e");
    expect(state.scenario).toBe("configured_caught_up");
    expect(vault?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ status: "done", assigned_to: "alice" }),
      ]),
    );
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "ko", domain: "localhost", path: "/" },
    ]);
    await openExistingWorkspace(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");

    await page.goto("/workspace/reef-e2e/my-work");
    const myWorkCaughtUp = page.getByTestId("my-work-caught-up");
    await expect(myWorkCaughtUp).toBeVisible();
    await expect(myWorkCaughtUp.getByRole("link")).toHaveCount(0);
    await expect(
      page.locator('[data-slot="page-header"]').getByRole("link"),
    ).toHaveCount(0);
    const caughtUpWidths = await page.evaluate(() => ({
      body: document.body.scrollWidth,
      document: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }));
    expect(caughtUpWidths.body).toBeLessThanOrEqual(caughtUpWidths.viewport);
    expect(caughtUpWidths.document).toBeLessThanOrEqual(
      caughtUpWidths.viewport,
    );
    await page.reload();
    await expect(page.getByTestId("my-work-caught-up")).toBeVisible();
    await expect(
      page.locator('[data-slot="page-header"]').getByRole("link"),
    ).toHaveCount(0);
  });

  test("keeps empty and caught-up states inside a 320px dark Korean viewport", async ({
    context,
    page,
    request,
  }) => {
    const viewportWidth = 320;
    await page.setViewportSize({ width: viewportWidth, height: 844 });
    await page.emulateMedia({ colorScheme: "dark" });
    await clearPersistedQueryCacheOnLoad(page);
    await resetFixture(request, "configured_empty");
    await context.addCookies([
      { name: "NEXT_LOCALE", value: "ko", domain: "localhost", path: "/" },
    ]);
    await openExistingWorkspace(page);
    await expect(page.locator("html")).toHaveAttribute("lang", "ko");

    async function expectViewportFits() {
      const widths = await page.evaluate(() => ({
        body: document.body.scrollWidth,
        document: document.documentElement.scrollWidth,
        viewport: window.innerWidth,
      }));
      expect(widths.body).toBeLessThanOrEqual(widths.viewport);
      expect(widths.document).toBeLessThanOrEqual(widths.viewport);
    }

    async function expectFrameFits(locator: Locator) {
      await expectNamedEmptyRegion(locator);
      const box = await locator.boundingBox();
      expect(box).not.toBeNull();
      expect(box?.x ?? 0).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
        viewportWidth,
      );
      await expectViewportFits();
    }

    await page.goto("/workspace/reef-e2e/my-work");
    await expectFrameFits(page.getByTestId("my-work-empty"));
    await expect(
      page.locator('[data-slot="page-header"]').getByRole("link"),
    ).toHaveCount(0);

    await page.goto("/workspace/reef-e2e/inbox");
    await expectFrameFits(page.getByTestId("notification-inbox-empty"));

    await page.goto("/workspace/reef-e2e/reports");
    await expectFrameFits(page.getByTestId("reports-empty"));
    const reportsAction = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "새 이슈", exact: true });
    await expect(reportsAction).toBeVisible();
    const reportsBox = await reportsAction.boundingBox();
    expect(reportsBox).not.toBeNull();
    expect((reportsBox?.x ?? 0) + (reportsBox?.width ?? 0)).toBeLessThanOrEqual(
      viewportWidth,
    );

    await page.goto("/workspace/reef-e2e/planning");
    for (const section of [
      "currentSprint",
      "upcomingMilestones",
      "upcomingReleases",
    ] as const) {
      await expectFrameFits(
        page.getByTestId(`planning-overview-empty-${section}`),
      );
    }
    const planningAction = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "새 스프린트", exact: true });
    await expect(planningAction).toBeVisible();
    const planningBox = await planningAction.boundingBox();
    expect(planningBox).not.toBeNull();
    expect(
      (planningBox?.x ?? 0) + (planningBox?.width ?? 0),
    ).toBeLessThanOrEqual(viewportWidth);

    await page.getByRole("button", { name: "목록", exact: true }).click();
    await page.waitForURL(/planning\?view=list$/u);
    await expectNamedEmptyRegion(page.getByTestId("planning-empty-sprints"));

    await resetFixture(request, "configured_caught_up");
    await openExistingWorkspace(page);
    await page.goto("/workspace/reef-e2e/my-work");
    const caughtUp = page.getByTestId("my-work-caught-up");
    await expectFrameFits(caughtUp);
    await expect(
      page.locator('[data-slot="page-header"]').getByRole("link"),
    ).toHaveCount(0);
  });

  test("keeps empty copy, primary action, and focus usable at an effective 200% zoom", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 720, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });
    await clearPersistedQueryCacheOnLoad(page);
    await resetFixture(request, "configured_empty");
    await openExistingWorkspace(page);

    await page.goto("/workspace/reef-e2e/reports");
    const reportsEmpty = page.getByTestId("reports-empty");
    await expectNamedEmptyRegion(reportsEmpty);
    const reportsAction = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "New issue", exact: true });
    await expect(reportsAction).toBeVisible();
    const actionBox = await reportsAction.boundingBox();
    expect(actionBox).not.toBeNull();
    expect((actionBox?.x ?? 0) + (actionBox?.width ?? 0)).toBeLessThanOrEqual(
      720,
    );

    await reportsAction.focus();
    await expect(reportsAction).toBeFocused();
    await page.keyboard.press("Enter");
    const dialog = page.locator('[data-testid="new-issue-dialog"]');
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(reportsAction).toBeFocused();
  });

  test("preserves the label no-match after clearing a parent report scope", async ({
    page,
    request,
  }) => {
    await resetFixture(request, "demo_board");
    await openExistingWorkspace(page);
    await page.goto("/workspace/reef-e2e/reports");
    await expect(
      page
        .locator('[data-slot="page-header"]')
        .getByRole("button", { name: "New issue", exact: true }),
    ).toHaveCount(0);

    const milestones = page.getByRole("button", {
      name: "Milestones",
      exact: true,
    });
    const parents = page.getByRole("button", { name: "Parents", exact: true });
    await expect(milestones).toHaveAttribute("aria-pressed", "true");
    await expect(parents).toHaveAttribute("aria-pressed", "false");

    // Exercise the real pointer activation and selected-state contract before
    // relying on the parent row downstream.
    await parents.click();
    await expect(parents).toHaveAttribute("aria-pressed", "true");
    await expect(milestones).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("health-rollup-row-REEF-101")).toBeVisible();

    // Native buttons retain keyboard activation when the segmented control has
    // focus; verify both the switch away and the switch back.
    await milestones.focus();
    await page.keyboard.press("Enter");
    await expect(milestones).toHaveAttribute("aria-pressed", "true");
    await expect(parents).toHaveAttribute("aria-pressed", "false");
    await parents.focus();
    await page.keyboard.press("Space");
    await expect(parents).toHaveAttribute("aria-pressed", "true");
    await expect(milestones).toHaveAttribute("aria-pressed", "false");

    await page.getByTestId("health-rollup-row-REEF-101").click();
    const labelInput = page.getByTestId("report-label-input");
    await labelInput.fill("docs");
    await labelInput.press("Enter");
    await expect(page.getByTestId("reports-empty")).toBeVisible();
    await expect(page.getByText("No matching report data")).toBeVisible();
    await expect(page.getByText("docs")).toBeVisible();

    const clearParentScope = page.getByTestId("reports-clear-parent-scope");
    await clearParentScope.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("reports-clear-parent-scope")).toHaveCount(0);
    await expect(page.getByText("No matching report data")).toBeVisible();
    await expect(page.getByText("docs")).toBeVisible();
  });

  test("opens the shared New issue dialog from an empty Reports header and restores focus", async ({
    page,
    request,
  }) => {
    await resetFixture(request, "configured_empty");
    await openExistingWorkspace(page);
    await page.goto("/workspace/reef-e2e/reports");

    const trigger = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "New issue", exact: true });
    const reportsEmpty = page.getByTestId("reports-empty");
    const dialog = page.getByTestId("new-issue-dialog");
    await expect(reportsEmpty).toBeVisible();
    await expect(trigger).toHaveCount(1);

    await trigger.click();
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("new-issue-cancel").click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(reportsEmpty).toBeVisible();

    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(reportsEmpty).toBeVisible();

    await trigger.focus();
    await page.keyboard.press("Space");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(reportsEmpty).toBeVisible();
  });

  test("creates and persists an issue from an empty Reports header", async ({
    page,
    request,
  }) => {
    await resetFixture(request, "configured_empty");
    await openExistingWorkspace(page);
    await page.goto("/workspace/reef-e2e/reports");

    const trigger = page
      .locator('[data-slot="page-header"]')
      .getByRole("button", { name: "New issue", exact: true });
    const dialog = page.getByTestId("new-issue-dialog");
    await expect(page.getByTestId("reports-empty")).toBeVisible();
    await trigger.click();
    await expect(dialog).toBeVisible();
    await dialog
      .getByTestId("new-issue-title-input")
      .fill("Created from empty Reports");
    await dialog.getByTestId("new-issue-submit").click();

    await page.waitForURL(/\/issues\/REEF-\d+/, { timeout: 10_000 });
    await expect(page.getByTestId("issue-detail")).toBeVisible();
    await expect(page.getByTestId("issue-title-input")).toHaveValue(
      "Created from empty Reports",
    );
    await expect
      .poll(async () => {
        const state = await readFixtureState(request);
        return (
          state.vaults.find((vault) => vault.name === "reef-e2e")?.issues ?? []
        );
      })
      .toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            title: "Created from empty Reports",
          }),
        ]),
      );
  });

  test.describe("records dashboard surface roles and responsive evidence across routed pages", () => {
    for (const theme of ["light", "dark"] as const) {
      for (const viewport of RUNTIME_VISUAL_VIEWPORTS) {
        test(
          `${theme}--${viewport.name}`,
          { tag: "@visual-matrix" },
          async ({ page, request }, testInfo) => {
            await resetFixture(request, "configured");
            await page.setViewportSize({ width: 1440, height: 900 });
            await openExistingWorkspace(page);

            const routes = [
              {
                name: "inbox",
                path: "/workspace/reef-e2e/inbox",
                ready: () => page.getByTestId("notification-inbox"),
                focus: () =>
                  page.getByRole("link", { name: "Inbox", exact: true }),
              },
              {
                name: "my-work",
                path: "/workspace/reef-e2e/my-work",
                ready: () => page.getByTestId("my-work-page"),
                focus: () =>
                  page.locator('[data-testid^="my-work-row-"]').first(),
              },
              {
                name: "planning",
                path: "/workspace/reef-e2e/planning",
                ready: () => page.getByRole("heading", { name: "Planning" }),
                focus: () => page.getByRole("button", { name: "New sprint" }),
              },
              {
                name: "reports",
                path: "/workspace/reef-e2e/reports",
                ready: () => page.getByTestId("reports-page"),
                focus: () => page.getByTestId("new-issue-trigger"),
              },
              {
                name: "settings-workspace",
                path: "/workspace/reef-e2e/settings/workspace",
                ready: () => page.getByTestId("settings-tabs"),
                focus: () =>
                  page.getByTestId("settings-tabs").getByRole("link").first(),
              },
              {
                name: "settings-members",
                path: "/workspace/reef-e2e/settings/workspace/members",
                ready: () => page.getByTestId("settings-tabs"),
                focus: () =>
                  page.getByTestId("settings-tabs").getByRole("link").first(),
              },
              {
                name: "settings-preferences",
                path: "/workspace/reef-e2e/settings/preferences",
                ready: () => page.getByTestId("settings-tabs"),
                focus: () =>
                  page.getByTestId("settings-tabs").getByRole("link").first(),
              },
              {
                name: "settings-deployment",
                path: "/workspace/reef-e2e/settings/deployment",
                ready: () => page.getByTestId("settings-tabs"),
                focus: () =>
                  page.getByTestId("settings-tabs").getByRole("link").first(),
              },
            ] as const;

            const observations: Array<
              RuntimeSurfaceObservation & {
                route: string;
                theme: "light" | "dark";
                viewport: string;
              }
            > = [];
            await setRuntimeTheme(page, theme);
            await page.setViewportSize(viewport);
            for (const route of routes) {
              await page.goto(route.path);
              await expect(route.ready()).toBeVisible({ timeout: 15_000 });
              await expectRuntimeFocus(route.focus());

              const observation = await observeRuntimeSurface(page);
              observations.push({
                route: route.name,
                theme,
                viewport: viewport.name,
                ...observation,
              });
              expect(observation.documentOverflow).toBe(false);
              expect(observation.bodyOverflow).toBe(false);
              expect(observation.mainOverflow).toBe(false);
              expect(observation.unresolvedSurfaceFills).toEqual([]);
              expect(
                observation.clippedText,
                `${route.name} / ${theme} / ${viewport.name}`,
              ).toEqual([]);
              expect(observation.outOfViewportControls).toEqual([]);
              const tokenColors = Object.values(observation.roleTokenColors);
              expect(
                tokenColors.every((color) => color && color !== "transparent"),
              ).toBe(true);
              expect(new Set(tokenColors).size).toBe(
                RUNTIME_SURFACE_ROLES.length,
              );

              const screenshot = await page.screenshot({
                animations: "disabled",
                path: testInfo.outputPath(
                  `${route.name}-${theme}-${viewport.name}.png`,
                ),
              });
              expect(screenshot.byteLength).toBeGreaterThan(0);
            }

            await testInfo.attach("dashboard-surface-observations.json", {
              body: JSON.stringify(observations, null, 2),
              contentType: "application/json",
            });
          },
        );
      }
    }
  });

  test("records login, onboarding, error, and 404 surface evidence", async ({
    context,
    page,
    request,
  }, testInfo) => {
    test.setTimeout(300_000);
    await resetFixture(request, "configured");

    const observations: Array<
      RuntimeSurfaceObservation & {
        route: string;
        theme: "light" | "dark";
        viewport: string;
      }
    > = [];

    for (const theme of ["light", "dark"] as const) {
      await page.goto("/login");
      await setPublicRuntimeTheme(page, theme);
      for (const viewport of RUNTIME_VISUAL_VIEWPORTS) {
        await page.setViewportSize(viewport);
        const loginRoutes = [
          {
            name: "login",
            path: "/login",
            ready: page.getByTestId("akb-login-form"),
            focus: page.getByTestId("login-username"),
          },
          {
            name: "login-error",
            path: "/login?error=expired",
            ready: page.getByTestId("akb-login-form"),
            focus: page.getByTestId("login-username"),
          },
        ] as const;

        for (const route of loginRoutes) {
          await page.goto(route.path);
          await setPublicRuntimeTheme(page, theme);
          await expect(route.ready).toBeVisible({ timeout: 15_000 });
          await expectRuntimeFocus(route.focus);
          const observation = await observeRuntimeSurface(page);
          observations.push({
            route: route.name,
            theme,
            viewport: viewport.name,
            ...observation,
          });
          expect(observation.documentOverflow).toBe(false);
          expect(observation.bodyOverflow).toBe(false);
          expect(observation.mainOverflow).toBe(false);
          expect(observation.unresolvedSurfaceFills).toEqual([]);
          expect(observation.clippedText).toEqual([]);
          expect(observation.outOfViewportControls).toEqual([]);
          const screenshot = await page.screenshot({
            animations: "disabled",
            path: testInfo.outputPath(
              `${route.name}-${theme}-${viewport.name}.png`,
            ),
          });
          expect(screenshot.byteLength).toBeGreaterThan(0);
        }

        const missingPath = `/visual-regression-missing-${theme}-${viewport.name}`;
        const response = await page.goto(missingPath);
        expect(response?.status()).toBe(404);
        await setPublicRuntimeTheme(page, theme);
        const notFoundHome = page.getByRole("link", {
          name: "Go to reef home",
        });
        await expect(
          page.getByRole("heading", { name: "Page not found" }),
        ).toBeVisible();
        await expectRuntimeFocus(notFoundHome);
        const observation = await observeRuntimeSurface(page);
        observations.push({
          route: "404",
          theme,
          viewport: viewport.name,
          ...observation,
        });
        expect(observation.documentOverflow).toBe(false);
        expect(observation.bodyOverflow).toBe(false);
        expect(observation.mainOverflow).toBe(false);
        expect(observation.unresolvedSurfaceFills).toEqual([]);
        expect(observation.clippedText).toEqual([]);
        expect(observation.outOfViewportControls).toEqual([]);
        const screenshot = await page.screenshot({
          animations: "disabled",
          path: testInfo.outputPath(`404-${theme}-${viewport.name}.png`),
        });
        expect(screenshot.byteLength).toBeGreaterThan(0);
      }
    }

    await testInfo.attach("auth-error-surface-observations.json", {
      body: JSON.stringify(observations, null, 2),
      contentType: "application/json",
    });

    await resetFixture(request, "raw_only");
    await context.clearCookies();
    await signInAsAlice(page);
    await expect(page).toHaveURL(/\/onboarding$/, { timeout: 15_000 });

    const onboardingObservations: Array<
      RuntimeSurfaceObservation & {
        route: "onboarding";
        theme: "light" | "dark";
        viewport: string;
      }
    > = [];
    for (const theme of ["light", "dark"] as const) {
      await setRuntimeTheme(page, theme);
      for (const viewport of RUNTIME_VISUAL_VIEWPORTS) {
        await page.setViewportSize(viewport);
        await page.goto("/onboarding");
        const panel = page.getByTestId("onboarding-panel");
        await expect(panel).toBeVisible({ timeout: 15_000 });
        await expectRuntimeFocus(
          page.getByTestId("greenfield-vault-name-input"),
        );
        const observation = await observeRuntimeSurface(page);
        onboardingObservations.push({
          route: "onboarding",
          theme,
          viewport: viewport.name,
          ...observation,
        });
        expect(observation.documentOverflow).toBe(false);
        expect(observation.bodyOverflow).toBe(false);
        expect(observation.mainOverflow).toBe(false);
        expect(observation.unresolvedSurfaceFills).toEqual([]);
        expect(observation.clippedText).toEqual([]);
        expect(observation.outOfViewportControls).toEqual([]);
        const screenshot = await page.screenshot({
          animations: "disabled",
          path: testInfo.outputPath(`onboarding-${theme}-${viewport.name}.png`),
        });
        expect(screenshot.byteLength).toBeGreaterThan(0);
      }
    }
    await testInfo.attach("onboarding-surface-observations.json", {
      body: JSON.stringify(onboardingObservations, null, 2),
      contentType: "application/json",
    });
  });
});
