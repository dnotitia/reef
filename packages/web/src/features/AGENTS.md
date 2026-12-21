# `web/src/features` — Feature And State Rules

- Feature code lives under `packages/web/src/features/{domain}/components|hooks|stores`.
- Shared UI only goes in `packages/web/src/components/`; do not hide
  cross-feature components inside one feature directory.
- Client mutations are TanStack Query `useMutation` hooks under the feature's
  `hooks/` directory; issues keep theirs in `hooks/mutations/`. A request
  function kept outside a hook, such as a `mutationFn` or an upload adapter,
  lives in a camelCase `.actions.ts` module.
- Zustand is UI state only.
- TanStack Query is server/data state only; use hierarchical query keys and its
  built-in loading/error state instead of global loading state.
- One narrow exception (REEF-098): the issue feature keeps a normalized,
  read-through entity store (`features/issues/stores/issueEntityStore.ts`, built
  on `@tanstack/react-store`) as the granular render source for issue rows. It
  is *derived* from the Query cache by a single normalizer, never a second
  source of truth, and exists only so editing one issue re-renders one cell
  instead of the whole list. Query remains the data-state owner for everything
  else.
- Dexie/IndexedDB is per-user persisted browser state only; storage-specific
  rules live in `packages/web/src/lib/storage/AGENTS.md`.
