#!/usr/bin/env node

import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { collectTests, scheduleTests } from "./e2e-scheduling.mts";
import { prepareE2eBuild } from "./production-build.mjs";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Projects that share an auth mode share one Playwright run, so its workers
// and their server pairs stay busy across project boundaries.
const PHASES = [
  { name: "local", authMode: "local", projects: ["chromium", "visual-matrix"] },
  { name: "sso", authMode: "sso", projects: ["sso"] },
];

const { shard, passthroughArgs } = parseArgs(process.argv.slice(2));
const playwrightBin = resolve(
  PACKAGE_ROOT,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "playwright.cmd" : "playwright",
);
const resultsRoot = resolve(PACKAGE_ROOT, "test-results");
const prefix = `[e2e:${shard.index}/${shard.total}]`;

const start = performance.now();
let interrupted = false;
const children = new Map();

process.on("SIGINT", () => shutdown(130));
process.on("SIGTERM", () => shutdown(143));

try {
  await mkdir(resultsRoot, { recursive: true });
  await Promise.all(
    PHASES.map(({ name }) =>
      rm(resolve(resultsRoot, name), { force: true, recursive: true }),
    ),
  );

  await prepareE2eBuild(runOneShot);

  const collectionPath = resolve(resultsRoot, "collection.json");
  await runOneShot(
    "collect",
    playwrightBin,
    ["test", "--list", ...passthroughArgs, "--reporter=json"],
    { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: collectionPath },
  );
  const inventory = collectTests(
    JSON.parse(await readFile(collectionPath, "utf8")),
  );
  const profile = JSON.parse(
    await readFile(
      resolve(PACKAGE_ROOT, "scripts", "e2e-duration-profile.json"),
      "utf8",
    ),
  );
  const plan = scheduleTests(inventory, profile, shard.total)[shard.index - 1];
  process.stdout.write(
    `${prefix} planned ${plan.tests.length} tests / ${(plan.estimatedDurationMs / 1000).toFixed(1)}s\n`,
  );

  const buildAndPreparationMs = performance.now() - start;
  const phases = [];
  let code = 0;
  for (const phase of PHASES) {
    if (interrupted) break;
    const selectors = plan.tests
      .filter((test) => phase.projects.includes(test.project))
      .map((test) => test.selector);
    if (selectors.length === 0) continue;
    const testList = `test-results/${phase.name}-tests.txt`;
    await writeFile(
      resolve(PACKAGE_ROOT, testList),
      `${selectors.join("\n")}\n`,
    );
    const result = await runPhase(phase, testList);
    phases.push(result);
    code ||= result.code;
  }

  if (interrupted) process.exit();

  const durationMs = performance.now() - start;
  await writeFile(
    resolve(resultsRoot, "e2e-timings.json"),
    `${JSON.stringify(
      {
        version: 2,
        shard: shard.index,
        total: shard.total,
        code,
        buildAndPreparationMs,
        durationMs,
        estimatedDurationMs: plan.estimatedDurationMs,
        testCount: plan.tests.length,
        phases,
      },
      null,
      2,
    )}\n`,
  );
  process.stdout.write(
    `${prefix} finished in ${(durationMs / 1000).toFixed(1)}s\n`,
  );
  if (code !== 0) {
    process.stderr.write(`${prefix} failed with exit code ${code}\n`);
    process.exit(1);
  }
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${prefix} ${message}\n`);
  shutdown(1);
}

function parseArgs(args) {
  let shard = { index: 1, total: 1 };
  let shardSelected = false;
  const passthroughArgs = [];

  for (const arg of args) {
    if (arg === "--") continue;
    if (arg.startsWith("--shard=")) {
      if (shardSelected) {
        throw new Error("--shard may be specified only once");
      }
      shard = parseShardSelector(arg.slice("--shard=".length));
      shardSelected = true;
      continue;
    }
    if (arg === "--shard") {
      throw new Error("--shard must use the form --shard=i/n");
    }
    if (/^--ui(?:-host|-port)?(?:=|$)/u.test(arg)) {
      throw new Error("Use dev:e2e for an interactive browser session.");
    }
    passthroughArgs.push(arg);
  }

  return { shard, passthroughArgs };
}

function parseShardSelector(value) {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/u.exec(value);
  if (!match) {
    throw new Error("--shard must use positive integers in the form i/n");
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total)) {
    throw new Error("--shard values must be safe positive integers");
  }
  if (index > total) {
    throw new Error("--shard index must be less than or equal to its total");
  }
  return { index, total };
}

function runPhase(phase, testList) {
  const phaseStart = performance.now();
  const args = [
    "test",
    ...phase.projects.map((project) => `--project=${project}`),
    `--test-list=${testList}`,
    `--output=test-results/${phase.name}`,
    `--reporter=${process.env.CI ? "github" : "list"},json`,
    ...passthroughArgs,
  ];

  const child = spawn(playwrightBin, args, {
    cwd: PACKAGE_ROOT,
    env: {
      ...process.env,
      PLAYWRIGHT_JSON_OUTPUT_FILE: resolve(
        resultsRoot,
        phase.name,
        "report.json",
      ),
      REEF_E2E_AUTH_MODE: phase.authMode,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.set(child, "SIGINT");

  pipeWithPrefix(child.stdout, process.stdout);
  pipeWithPrefix(child.stderr, process.stderr);

  return new Promise((resolve) => {
    child.on("exit", (code, signal) => {
      children.delete(child);
      const durationMs = performance.now() - phaseStart;
      const exitCode = signal && interrupted ? 1 : (code ?? (signal ? 1 : 0));
      process.stdout.write(
        `${prefix} ${phase.name} finished in ${(durationMs / 1000).toFixed(1)}s (exit ${exitCode})\n`,
      );
      resolve({ phase: phase.name, code: exitCode, durationMs });
    });
  });
}

function runOneShot(name, command, args, env = process.env) {
  process.stdout.write(`${prefix} ${name}: ${command} ${args.join(" ")}\n`);
  const child = spawn(command, args, {
    cwd: PACKAGE_ROOT,
    env,
    stdio: name === "collect" ? ["ignore", "ignore", "inherit"] : "inherit",
  });
  children.set(child, "SIGTERM");

  return new Promise((resolve, reject) => {
    child.on("exit", (code, signal) => {
      children.delete(child);
      if (code === 0) {
        resolve();
        return;
      }
      reject(
        new Error(
          `${name} failed with ${signal ? `signal ${signal}` : `exit code ${code ?? 1}`}`,
        ),
      );
    });
  });
}

function pipeWithPrefix(readable, writable) {
  let pending = "";
  readable.on("data", (chunk) => {
    pending += chunk.toString();
    const lines = pending.split(/\r?\n/);
    pending = lines.pop() ?? "";
    for (const line of lines) {
      writable.write(line.length > 0 ? `${prefix} ${line}\n` : "\n");
    }
  });
  readable.on("end", () => {
    if (pending.length > 0) {
      writable.write(`${prefix} ${pending}\n`);
      pending = "";
    }
  });
}

function shutdown(code) {
  if (interrupted) return;
  interrupted = true;
  process.exitCode = code;
  for (const [child, signal] of children) child.kill(signal);
  setTimeout(() => process.exit(code), 5_000).unref();
}
