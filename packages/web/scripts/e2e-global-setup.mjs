import { spawn } from "node:child_process";
import { once } from "node:events";
import { resolve } from "node:path";
import {
  e2eEnvironmentVariables,
  readE2eEnvironment,
} from "./e2e-environment.mjs";

const PACKAGE_ROOT = resolve(import.meta.dirname, "..");
const STARTUP_TIMEOUT_MS = 120_000;

/**
 * Starts one isolated reef-web + fixture server pair per Playwright worker
 * slot, so workers never share mutable fixture state.
 * @param {import("@playwright/test").FullConfig} config
 */
export default async function globalSetup(config) {
  const pairs = Array.from({ length: config.workers }, (_, slot) =>
    readE2eEnvironment(process.env, { slot }),
  );
  await Promise.all(pairs.map(assertPortFree));
  const children = pairs.map((environment) =>
    spawn(process.execPath, ["scripts/e2e-servers.mjs"], {
      cwd: PACKAGE_ROOT,
      env: { ...process.env, ...e2eEnvironmentVariables(environment) },
      stdio: ["ignore", "ignore", "inherit"],
    }),
  );
  const stop = () => Promise.all(children.map(stopChild));
  try {
    await Promise.all(
      pairs.map((environment, slot) =>
        waitForHealth(environment.webOrigin, children[slot]),
      ),
    );
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

async function assertPortFree({ webOrigin }) {
  const response = await fetch(`${webOrigin}/api/healthz`).catch(() => null);
  if (response) {
    throw new Error(`${webOrigin} is already serving; stop the old E2E server`);
  }
}

async function waitForHealth(webOrigin, child) {
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`E2E servers for ${webOrigin} exited during startup`);
    }
    const response = await fetch(`${webOrigin}/api/healthz`).catch(() => null);
    if (response?.ok) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`E2E servers for ${webOrigin} did not become healthy`);
}

async function stopChild(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.kill("SIGTERM");
  await once(child, "exit");
}
