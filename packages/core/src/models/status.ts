import type { ClosedReason, Status } from "../schemas/issues/metadata";
import {
  DEFAULT_STALE_HIDE_CANCELED_DAYS,
  DEFAULT_STALE_HIDE_COMPLETED_DAYS,
} from "../schemas/workspace/config";

export {
  DEFAULT_STALE_HIDE_CANCELED_DAYS,
  DEFAULT_STALE_HIDE_COMPLETED_DAYS,
} from "../schemas/workspace/config";

/**
 * Linear lifecycle ordering for "forward progress" checks. `closed` is final
 * and ranks highest; it is reachable just via the explicit close flow (which
 * records a reason).
 */
const STATUS_RANK: Record<Status, number> = {
  backlog: 0,
  todo: 1,
  in_progress: 2,
  in_review: 3,
  done: 4,
  closed: 5,
};

const RESOLVED_STATUSES: ReadonlySet<Status> = new Set<Status>([
  "done",
  "closed",
]);

/**
 * The active lifecycle statuses: committed, not-yet-resolved work. Excludes
 * `backlog` (a pre-commitment queue) and the resolved `done`/`closed` states.
 * The default landing view and the active report metrics floor to these
 * (REEF-109). Lives here (lifecycle semantics) rather than in the display
 * registry; the SQL default-view floor derives its `IN (...)` list from it so
 * the two does not drift.
 */
export const ACTIVE_STATUSES: readonly Status[] = [
  "todo",
  "in_progress",
  "in_review",
];

/**
 * The lifecycle stage a newly created issue lands in by default (REEF-130). New
 * issues arrive in the pre-commitment `backlog` queue — excluded from the
 * default landing view (see `ACTIVE_STATUSES`) — until they are deliberately
 * pulled forward into `todo`.
 */
export const DEFAULT_NEW_ISSUE_STATUS: Status = "backlog";

/**
 * True when an issue status represents work that is no longer active.
 * Open-work health signals such as overdue, blocked, and aging should ignore
 * these statuses unless a caller explicitly asks for completion metrics.
 */
export function isResolvedStatus(status: Status): boolean {
  return RESOLVED_STATUSES.has(status);
}

const DAY_MS = 24 * 60 * 60 * 1000;

function windowMsFromDays(days: number | undefined, fallbackDays: number) {
  if (days == null || !Number.isFinite(days) || days < 0) {
    return fallbackDays * DAY_MS;
  }
  return days * DAY_MS;
}

/**
 * True when a resolved issue has aged past its auto-hide window and should drop
 * out of the default board/list view (REEF-275). Pure and now-relative — the
 * caller injects `now` (client `Date.now()`, mirroring the `due` facet) so the
 * staleness is recomputed on every render with no stored flag and no scheduler.
 *
 * The anchor is `lastStatusChange` — the moment the issue entered its resolved
 * state, which any status write stamps (and moving it active clears, surfacing the issue
 * again). `closed_at` would miss `done`, so the unified status-change timestamp
 * is used for both buckets. An active (non-resolved) status, or a missing /
 * unparseable anchor, is treated as visible.
 */
export function isStaleResolved(params: {
  status: Status;
  closedReason?: ClosedReason | null;
  lastStatusChange?: string | null;
  now: number;
  completedWindowDays?: number;
  canceledWindowDays?: number;
}): boolean {
  const {
    status,
    closedReason,
    lastStatusChange,
    now,
    completedWindowDays,
    canceledWindowDays,
  } = params;
  if (!RESOLVED_STATUSES.has(status)) return false;
  if (!lastStatusChange) return false;
  const enteredAt = Date.parse(lastStatusChange);
  if (Number.isNaN(enteredAt)) return false;
  const isCompleted = status === "done" || closedReason === "completed";
  const window = isCompleted
    ? windowMsFromDays(completedWindowDays, DEFAULT_STALE_HIDE_COMPLETED_DAYS)
    : windowMsFromDays(canceledWindowDays, DEFAULT_STALE_HIDE_CANCELED_DAYS);
  return now - enteredAt > window;
}

/**
 * True when `to` is strictly forward of `from` in the issue lifecycle (higher
 * rank). Multi-step forward jumps count (e.g. `in_progress -> done` when a PR
 * is merged).
 *
 * Used by status-change proposals, which apply the target status directly
 * rather than stepping the board one column at a time. Reverse moves and
 * self-transitions return false.
 *
 * Pure function — no side effects, no I/O.
 */
export function isForwardStatus(from: Status, to: Status): boolean {
  return STATUS_RANK[to] > STATUS_RANK[from];
}
