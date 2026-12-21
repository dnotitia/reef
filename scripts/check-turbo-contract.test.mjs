import assert from "node:assert/strict";
import { test } from "node:test";

import { verifyDockerBuildContract } from "./check-turbo-contract.mjs";

const FULL_SOURCE_DOCKERFILE = `FROM node:24.22.1-alpine AS builder
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm run build
RUN pnpm deploy --filter @reef/event-processor --prod /tmp/reef-event-processor
FROM node:24.22.1-alpine AS reef-web
USER 1001
FROM node:24.22.1-alpine AS reef-event-processor
USER 1001
`;

test("accepts the full-source Docker build contract", () => {
  assert.doesNotThrow(() => verifyDockerBuildContract(FULL_SOURCE_DOCKERFILE));
});

test("rejects the retired pruned-manifest Docker build contract", () => {
  const retired = `FROM node:24.22.1-alpine AS builder
RUN turbo prune @reef/web --docker
FROM node:24.22.1-alpine AS runner
USER 1001
`;
  assert.throws(() => verifyDockerBuildContract(retired), /full source tree/u);
});

test("rejects a runtime stage that does not run as USER 1001", () => {
  const rootWeb = FULL_SOURCE_DOCKERFILE.replace(
    "AS reef-web\nUSER 1001\n",
    "AS reef-web\n",
  );
  assert.throws(
    () => verifyDockerBuildContract(rootWeb),
    /reef-web runtime stage must run as USER 1001/u,
  );
});
