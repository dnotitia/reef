import { test as workspaceTest } from "../harness/workspace-fixture";
import { signInAsAlice } from "../harness/fixture";

const test = workspaceTest.extend({ scenario: "empty" });

test.describe("Hermetic auth flow", () => {
  test("finishes SSO completion when an akb session cookie already exists", async ({
    page,
  }) => {
    await signInAsAlice(page);
    await page.waitForURL(/\/onboarding$/, { timeout: 10_000 });

    await page.goto("/login/sso-complete?next=/workspace/reef-e2e/reports");

    await page.waitForURL(/\/workspace\/reef-e2e\/reports$/, {
      timeout: 10_000,
    });
  });
});
