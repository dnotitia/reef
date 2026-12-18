import { defineConfig, devices } from "@playwright/test";
import { readE2eEnvironment } from "./scripts/e2e-environment.mjs";
import { ssoFixtureConfig } from "./tests/e2e/harness/mock-sso-config.mjs";

const { webOrigin, fixtureOrigin } = readE2eEnvironment();
const ssoConfig = ssoFixtureConfig(webOrigin, fixtureOrigin);

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /.*\.hermetic\.spec\.ts/,
  timeout: 30_000,
  expect: { timeout: 15_000 },
  // Each worker drives its own server pair; see scripts/e2e-global-setup.mjs.
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // A worker keeps about 1.5 cores busy, so 3 workers fill a 4-vCPU CI runner.
  // Local runs keep Playwright's default of half the cores.
  workers: process.env.CI ? 3 : undefined,
  globalSetup: "./scripts/e2e-global-setup.mjs",
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: webOrigin,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      grepInvert: /@visual-matrix|@sso/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "visual-matrix",
      grep: /@visual-matrix/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "sso",
      grep: /@sso/,
      use: {
        ...devices["Desktop Chrome"],
        baseURL: ssoConfig.publicOrigin,
        ignoreHTTPSErrors: true,
      },
    },
  ],
});
