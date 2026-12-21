# `web/src/server` — Server Boundary Rules

- Everything under this tree is server-only. Never import it from a client
  component, browser hook, or client-side utility. `pnpm run architecture:check`
  fails a `features/`, `components/`, or `providers/` module that reaches this
  tree, even transitively, through dependency-cruiser `web-server-only`.
- This tree owns deployment-managed GitHub and LLM I/O, credential resolution,
  agent application code, and provider-specific error normalization. Use the
  public `@reef/core` surface for AKB access, domain schemas, models, errors,
  and observability.
- Keep credentials in request-scoped server adapters or the mode-specific
  httpOnly session boundary. SSO access/refresh/ID tokens stay encrypted in
  Redis and never enter browser cookies, URLs, response bodies, logs, or spans.
  Do not log raw cookies, prompt text, or upstream response bodies.
- Wrap async provider boundaries in OpenTelemetry spans and use the shared web
  logger for request/server diagnostics.
