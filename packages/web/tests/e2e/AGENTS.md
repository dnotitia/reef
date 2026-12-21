# `web/tests/e2e` — Hermetic E2E Rules

- Playwright E2E is hermetic by default: reef-web and its Route Handlers run for
  real, while external services are replaced by the local fixture server under
  `harness/`. Playwright and `dev:e2e` start the production standalone server
  and fixture server through `scripts/e2e-servers.mjs`.
- Assert what the production build emits. React reports a hydration mismatch
  only as an uncaught page error such as `Minified React error #418`, never as
  console text, so collect it with `collectPageErrors` from
  `harness/browser-observations.ts`. Do not match development-only messages or
  dev-overlay DOM.
- Await every Playwright action and assertion. `pnpm run lint` fails an
  unawaited promise in this tree through typescript-eslint
  `no-floating-promises`.
- Playwright's global setup starts one server pair for each worker slot, so
  tests run in parallel without sharing fixture state. Reach the servers only
  through `baseURL` and `E2E_MOCK_URL`; never hardcode an E2E port.
  `pnpm run lint` fails a `localhost`, `127.0.0.1`, or `0.0.0.0` string with a
  port in this tree through the Biome plugin
  `biome-plugins/no-hardcoded-e2e-port.grit`.
- Do not mock reef's own `/api/*` routes with `page.route` in default E2E unless
  the spec explicitly documents itself as UI-only.
- When adding or changing a routed page, parallel/intercepting route, modal,
  subpage, or contextual dialog, add or update hermetic Playwright coverage for
  the user-visible workflow.
- Exercise reef-web Route Handlers for real; mock only external dependencies in
  `harness/`. If E2E coverage is deliberately deferred, document the reason and
  follow-up issue in the PR.
- Logged-in E2E state should be created through the real login route against the
  fixture AKB backend, not by hand-writing `__reef_session` cookies or Dexie
  `config` rows. Reset fixture data through `/__e2e/reset` before each test.
- `dev:e2e` is the repository-owned live E2E runtime. Its
  `--task` selects one declared task and derives its fixture and start path before
  build; `--list-tasks` lists runnable entries without starting services. Its
  ready payload and `/__e2e/runtime` discovery endpoint describe health, reset,
  scenario, test-only `fixture_login` metadata, and task starting points without
  selectors, assertions, source paths, or external credential environment
  contracts.
- Keep canonical user behavior and assertions in hermetic specs. Do not add a
  portable execution runner, packaged behavior artifact, scenario action DSL,
  or another fixture framework. Consumers use the runtime's exposed browser and
  HTTP surfaces directly.
- Runtime discovery may describe fixture setup and user/operator starting
  points, but it must not decide pass/fail or prescribe private implementation
  details or embed an evidence/reporting protocol.
