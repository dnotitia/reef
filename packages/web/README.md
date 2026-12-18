# @reef/web

Next.js App Router application package for reef. `@reef/web` renders the product
UI and acts as a Backend-for-Frontend over AKB-managed workspaces. It
owns server-only GitHub/LLM adapters and agent application code, while using
`@reef/core` for domain schemas, models, errors, observability, and AKB access.

Local mode persists no user-specific server state. Its AKB session stays in the
`__reef_session` httpOnly cookie. SSO mode is the explicit exception: encrypted
OIDC token custody and one-time login state live in deployment-managed Redis;
the browser receives only an opaque `__reef_auth_v2` handle. GitHub access is deployment-managed through a
server GitHub App (with an optional server-side `REEF_GITHUB_PAT` fallback for
local and CI), and LLM configuration is deployment-managed server environment.

## Responsibilities

- Render the issues workspace, board, list, timeline, Notification Inbox,
  planning, reports, settings, onboarding, and login views.
- Expose Route Handlers under `src/app/api/*` that validate inputs, extract
  credentials, resolve server application use cases, call `@reef/core` for AKB
  and domain behavior, and translate errors into PM-facing HTTP responses.
- Own deployment-managed GitHub and LLM adapters under `src/server/adapters/`.
- Own chat, on-demand enrichment, prompts, and AI SDK tools under
  `src/server/application/agents/`.
- Manage browser-local UI state through Dexie, localStorage, and TanStack Query
  persistence where appropriate.
- Stream chat and agent runs to the client while preserving SSE-compatible
  delivery.
- Build a Next.js standalone output for Docker.

## Local setup

Prerequisites:

- Node.js 24.15+ support floor; the repository execution pin is the exact
  version declared in the root `.node-version` file.
- pnpm 12.11.2
- A reachable AKB backend

reef-web talks to AKB through `AKB_BACKEND_URL`; it does not require AKB to run
in the same repository, process, or host. For local development, one convenient
option is the AKB Docker Compose setup. That option requires Docker Desktop and
a checkout of the [AKB repository](https://github.com/dnotitia/akb). From the
root of your AKB checkout:

```bash
cp config/app.yaml.example config/app.yaml
cp config/secret.yaml.example config/secret.yaml
docker compose up -d
curl http://localhost:8000/livez
```

Create the web environment file from the repo root:

```bash
cp packages/web/.env.example packages/web/.env.local
```

For local development, `packages/web/.env.local` should include:

```bash
AKB_BACKEND_URL=http://localhost:8000
REEF_LLM_API_KEY=
REEF_LLM_BASE_URL=
REEF_LLM_MODEL=
```

Start reef from the repo root:

```bash
pnpm dev
```

Open [http://localhost:7333](http://localhost:7333).

## Environment

All variables in `.env.local` are server-only. Do not add `NEXT_PUBLIC_*`
variables for secrets.

| Variable | Purpose |
| --- | --- |
| `AKB_BACKEND_URL` | Base URL for the AKB backend. Local dev usually uses `http://localhost:8000`. |
| `REEF_LLM_API_KEY` | Server-side key for the configured OpenAI-compatible LLM endpoint. |
| `REEF_LLM_BASE_URL` | Base URL for the configured OpenAI-compatible LLM endpoint. |
| `REEF_LLM_MODEL` | Deployment-selected model for an enabled LLM capability. |

Set all three LLM variables to enable AI, or leave all three empty to disable
it. Partial configuration fails closed. `REEF_LLM_BASE_URL` can point to
OpenRouter or an akb-platform gateway; Reef does not classify the endpoint by
provider or deployment mode. LLM state does not affect AKB or Keycloak
authentication.

GitHub features (monitored repositories and read-only code grounding) are
deployment-managed through `REEF_GITHUB_APP_ID`,
`REEF_GITHUB_APP_INSTALLATION_ID`, and `REEF_GITHUB_APP_PRIVATE_KEY`, with an
optional read-only `REEF_GITHUB_PAT` fallback for local development and CI. When
none of them is set, those GitHub features are unavailable and reef runs on AKB
alone; the hermetic E2E harness mocks GitHub instead. See
[`../../docs/deployment.md`](../../docs/deployment.md) for the full GitHub
credential model.

Keycloak SSO uses the current AKB v2 capability catalog plus Reef's deployment-
managed companion OIDC settings (`REEF_AUTH_MODE=sso`, issuer, client,
audience, Redis URL/key, and public origin). AKB remains the account and
permission authority. See `../../docs/keycloak-sso.md` for the callback,
refresh, logout, and account contract.

## Layout

| Path | Purpose |
| --- | --- |
| `src/app/` | App Router pages, layouts, modal routes, and Route Handlers. |
| `src/features/` | Product feature areas: issues, board, timeline, planning, AI, reports, settings, onboarding, auth, search, preferences, and shared UI state. |
| `src/components/` | Shared UI components and field leaves used across features. |
| `src/lib/` | Browser/API helpers, AKB/session helpers, logging, metrics, telemetry, and browser storage helpers. |
| `src/server/` | Server-only provider adapters, credential resolution, agent application code, and prompts/tools. |
| `src/providers/` | App-level providers such as TanStack Query persistence. |
| `tests/e2e/` | Playwright e2e tests. |

## State and persistence

- TanStack Query owns server/data state.
- Zustand owns ephemeral UI state.
- Dexie IndexedDB stores browser-local `config` only. The legacy `credentials`
  store was removed when the browser GitHub PAT path moved to deployment-managed
  GitHub App credentials.
- Local AKB session state is not browser JavaScript state; it lives in the
  `__reef_session` httpOnly cookie. SSO browser state is only the opaque
  `__reef_auth_v2` handle; token material stays encrypted in Redis.
- Monitored repos, project prefix, issue templates, and planning catalog data
  come from AKB through Route Handlers and `@reef/core`.

Browser storage changes require the migration policy in
`../../docs/migration-policy.md`: Dexie store changes need a version bump and
persisted query shape changes may need a TanStack Query buster bump.

## Route Handler rules

- Validate request payloads and query params with Zod.
- Resolve the active local or SSO auth carrier through the shared server
  boundary. GitHub and LLM access is deployment-managed in `src/server/`; Route
  Handlers do not read browser-supplied provider credentials.
- Call the server application for GitHub/LLM/agent behavior and `@reef/core` for
  AKB/domain behavior.
- Use the redacting logger for request and error logging.
- Keep credentials in headers or httpOnly cookies, never URL query strings.
- Preserve `/api/agents/runs` streaming behavior; deployment proxy buffering
  must stay disabled for streaming routes.

## Commands

Run from the repository root:

```bash
pnpm --filter @reef/web run typecheck
pnpm --filter @reef/web run test
pnpm --filter @reef/web run test:e2e
pnpm --filter @reef/web run dev:e2e
pnpm --filter @reef/web run build
```

Root shortcuts:

```bash
pnpm dev
pnpm build
pnpm check:turbo-contract
pnpm lint
pnpm typecheck
pnpm test
```

## E2E Harness

The full suite, focused tests, and `dev:e2e` use the production Reef standalone
build and the same fixture server. The first Playwright worker and `dev:e2e` use
`localhost:7353` for Reef and `127.0.0.1:7354` for the fixture server by default.
The fixture server provides these external dependencies.

- AKB backend: mocked under `/akb`
- OpenRouter: mocked under `/openrouter`
- GitHub: mocked under `/github`

Default specs must be named `*.hermetic.spec.ts`. They should sign in through
the real login UI and `/api/auth/akb/login`, then reset fixture data with
`/__e2e/reset` before each test. Legacy UI-only specs were removed after their
useful flows were moved onto the hermetic fixture server.

`dev:e2e` is also the repository-owned live E2E runtime. It emits a private
ready payload with the web and fixture origins plus health, reset, discovery,
and scenario contracts. The fixture discovery endpoint is available at
`/__e2e/runtime`; it lists supported scenarios, test-only `fixture_login`
metadata, and user-task starting points without exposing selectors or
assertions.

Consumers interact with the running web and fixture services through their
browser and HTTP surfaces. Reef does not package a portable execution runner or
canonical behavior artifact. Canonical behavior and assertions remain in the
hermetic Playwright specs.

To run the full suite locally, use the E2E runner.

```bash
pnpm --filter @reef/web run test:e2e
```

The runner builds Reef once and runs one Playwright process for each auth mode.
Playwright's global setup starts one Reef and fixture server pair for each
worker, so workers never share fixture state. Worker `n` offsets both ports by
`10 × n`. CI splits the suite across machines with `--shard=i/n`.
Pass Playwright filters after `--`.

```bash
pnpm --filter @reef/web run test:e2e -- --grep "settings"
```

To check a task in a browser, start `dev:e2e`.

```bash
pnpm --filter @reef/web run dev:e2e -- --task issue_drill_navigation
```

The command resets the fixture to the selected task's scenario and emits the
ready payload after a browser verifies that the task's page responds to input.
Open `http://localhost:7353` and use the test login from `/__e2e/runtime` on the
fixture server. Use `--list-tasks` to list tasks without starting services.
For overlapping runs, use separate worktrees and port pairs.

To reset the fixture while the server is running, use the reset command.

```bash
pnpm --filter @reef/web run reset:e2e -- configured
```

## Deployment

`next.config.ts` sets `output: "standalone"` for Docker. The root `Dockerfile`
prunes this workspace with the repository-pinned Turbo version, builds it from
the pruned workspace, and runs the standalone server as a non-root user on port
`3000` inside the container. Local dev still runs on port `7333`.

## Related docs

- [Root README](../../README.md)
- [Root agent contract](../../AGENTS.md)
- [Web package rules](AGENTS.md)
- [Architecture](../../docs/architecture.md)
- [UX design](../../docs/ux-design.md)
- [Migration policy](../../docs/migration-policy.md)
