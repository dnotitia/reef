import { expect, test } from "@playwright/test";
import { collectPageErrors } from "../harness/browser-observations";

// Specs that assert "no hydration mismatch" rely on collectPageErrors. This
// spec rewrites one server-rendered text node so the production build must
// report a real mismatch, and fails if that report stops reaching the page.
test("reports a server and client text mismatch as an uncaught page error", async ({
  page,
}) => {
  const intro = "Sign in with your workspace account to continue.";
  await page.route("**/login", async (route) => {
    const response = await route.fetch();
    const html = await response.text();
    expect(html).toContain(`>${intro}<`);
    await route.fulfill({
      response,
      body: html.replace(`>${intro}<`, ">Rendered differently on the server.<"),
    });
  });
  const pageErrors = collectPageErrors(page);

  await page.goto("/login");

  await expect(page.getByText(intro)).toBeVisible();
  await expect
    .poll(() => pageErrors)
    .toEqual([expect.stringContaining("Minified React error #418")]);
});
