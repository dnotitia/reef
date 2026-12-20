"use client";

import { SearchProgressBar } from "@/components/ui/SearchProgressBar";
import {
  kanbanToastId,
  notifyReorderFailure,
} from "@/components/ui/toastFeedback";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { IssueListRow } from "@/features/issues/components/list/IssueListRow";
import { IssueListSkeleton } from "@/features/issues/components/list/IssueListSkeleton";
import {
  IssueReorderAnnouncement,
  type IssueReorderSurfaceState,
} from "@/features/issues/components/shared/IssueReorderFeedback";
import { IssueSelectionCheckbox } from "@/features/issues/components/shared/IssueSelectionCheckbox";
import {
  ISSUE_TABLE_COLUMN_WIDTHS,
  ISSUE_TABLE_HEADER_HEIGHT,
  ISSUE_TABLE_ROW_HEIGHT,
  ISSUE_TABLE_TITLE_MIN_WIDTH,
  type IssueListColumnKey,
  isIssueTableStickyColumn,
  issueTableColumnOffset,
  issueTableWidth,
  resolveIssueListColumns,
} from "@/features/issues/components/shared/issueTableContract";
import { useInfiniteIssueList } from "@/features/issues/hooks/queries/useInfiniteIssueList";
import { useReorderBacklog } from "@/features/issues/hooks/mutations/useReorderBacklog";
import { useIssueRelations } from "@/features/issues/hooks/queries/useIssueRelations";
import { useResolvedAutoHideWindows } from "@/features/issues/hooks/useResolvedAutoHideWindows";
import { useOpenIssue } from "@/features/issues/hooks/view/useOpenIssue";
import { useVaultRoster } from "@/features/settings/hooks/useVaultRoster";
import {
  buildIssueQuery,
  buildManualIssueQuery,
} from "@/features/issues/lib/buildIssueQuery";
import { applyDependencyFilter } from "@/features/issues/lib/dependencyUtils";
import type { IssueGroupBy } from "@/features/issues/lib/groupBy";
import {
  buildIssueHierarchyCatalog,
  createIssueGroupDescriptor,
  type IssueGroupBucket,
} from "@/features/issues/lib/grouping";
import {
  resolveIssueReorderTargetForDrop,
  type IssueReorderTarget,
} from "@/features/issues/lib/issueReorder";
import { flattenIssueListPages } from "@/features/issues/lib/issueListCache";
import { buildIssueListVirtualItems } from "@/features/issues/lib/listGrouping";
import {
  filterIssues,
  searchIssues,
  sortIssues,
  sortIssuesByRankOrder,
} from "@/features/issues/lib/issueListUtils";
import { loadedSelectionState } from "@/features/issues/lib/issueSelection";
import {
  filterForIssueScope,
  hasScopeFilters,
} from "@/features/issues/lib/scopeFilter";
import type { IssueScope } from "@/features/issues/lib/viewMode";
import { useIssueKeyboardStore } from "@/features/issues/stores/useIssueKeyboardStore";
import { useIssueSelectionStore } from "@/features/issues/stores/useIssueSelectionStore";
import {
  isManualOrdering,
  useIssueStore,
} from "@/features/issues/stores/useIssueStore";
import { usePlanningCatalog } from "@/features/planning/hooks/usePlanningCatalog";
import { useUserSearch } from "@/features/issues/hooks/queries/useUserSearch";
import { PageBody } from "@/features/ui/components/PageBody";
import {
  useFieldNameLabels,
  usePriorityLabels,
  useStatusLabels,
} from "@/i18n/fieldLabels";
import { cn } from "@/lib/utils";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  type Announcements,
  DndContext,
  type DragCancelEvent,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { ChevronRight, ExternalLink } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const VIRTUAL_OVERSCAN = 8;
const LOAD_AHEAD_COUNT = 8;
const FALLBACK_RENDER_COUNT = 12;

function issueIdFromDropTarget(id: string): string {
  return id.startsWith("issue-row:") ? id.slice("issue-row:".length) : id;
}

interface IssueListTableProps {
  vault: string;
  scope?: IssueScope;
  groupBy?: IssueGroupBy;
  fixedSprintId?: string;
  searchInputPending?: boolean;
}

function IssueListColumnGroup({
  columns,
}: {
  columns: readonly IssueListColumnKey[];
}) {
  return (
    <colgroup>
      {columns.map((column) => (
        <col
          key={column}
          data-column-key={column}
          style={
            column === "title"
              ? { minWidth: ISSUE_TABLE_TITLE_MIN_WIDTH }
              : { width: ISSUE_TABLE_COLUMN_WIDTHS[column] }
          }
        />
      ))}
    </colgroup>
  );
}

function issueTableColumnClass(
  column: IssueListColumnKey,
  kind: "header" | "cell",
) {
  return cn(
    kind === "header" ? "h-8 px-3 py-0" : "h-10 min-w-0 px-3 py-0 align-middle",
    isIssueTableStickyColumn(column) &&
      (kind === "header"
        ? "sticky z-20 bg-surface-page"
        : "sticky z-10 bg-surface-page group-hover:bg-surface-hover"),
    column === "title" && "min-w-[15rem]",
  );
}

function issueTableColumnStyle(
  columns: readonly IssueListColumnKey[],
  column: IssueListColumnKey,
) {
  return {
    ...(column === "title"
      ? { minWidth: ISSUE_TABLE_TITLE_MIN_WIDTH }
      : { width: ISSUE_TABLE_COLUMN_WIDTHS[column] }),
    ...(isIssueTableStickyColumn(column)
      ? {
          left: issueTableColumnOffset(columns, column),
          position: "sticky" as const,
        }
      : {}),
  };
}

function SpacerRow({
  height,
  columnCount,
}: {
  height: number;
  columnCount: number;
}) {
  if (height <= 0) return null;
  return (
    <tr className="pointer-events-none">
      <td colSpan={columnCount} className="border-0 p-0" style={{ height }} />
    </tr>
  );
}

function IssueListGroupHeader({
  bucket,
  count,
  collapsed,
  columnCount,
  onToggle,
  onOpenEpic,
}: {
  bucket: IssueGroupBucket;
  count: number;
  collapsed: boolean;
  columnCount: number;
  onToggle: () => void;
  onOpenEpic?: (id: string) => void;
}) {
  const t = useTranslations("issues.list");
  const statusLabels = useStatusLabels();
  const label = bucket.label;
  const epic = bucket.epic;
  const groupLabel = epic ? `${epic.id}: ${epic.title}` : label;
  const actionLabel = collapsed
    ? t("expandGroup", { label: groupLabel })
    : t("collapseGroup", { label: groupLabel });
  const groupSummary = t("groupHeader", { label: groupLabel, count });
  const epicSummary = epic
    ? t("epicSummary", {
        id: epic.id,
        title: epic.title,
        status: statusLabels[epic.status],
        count,
        done: bucket.progress?.done ?? 0,
        total: bucket.progress?.total ?? count,
      })
    : null;

  return (
    <TableRow
      className="sticky top-8 z-20 h-8 bg-surface-page"
      data-testid="issue-group-header"
      data-group-id={bucket.id}
      data-group-collapsed={collapsed ? "true" : "false"}
      aria-label={epicSummary ?? undefined}
    >
      <TableCell
        colSpan={columnCount}
        className="h-8 border-y border-border-subtle p-0"
      >
        <div className="reef-issue-list-group-header flex h-8 min-w-0 w-full items-center gap-2 px-3 text-left type-list-group text-foreground">
          <button
            type="button"
            className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-sm text-left transition-colors duration-150 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-focus"
            aria-expanded={!collapsed}
            aria-label={`${actionLabel} · ${groupSummary}`}
            onClick={onToggle}
          >
            <ChevronRight
              aria-hidden="true"
              className={cn(
                "size-3.5 shrink-0 transition-transform duration-150",
                !collapsed && "rotate-90",
              )}
            />
            {epic ? (
              <span
                className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap"
                data-testid="issue-group-label"
              >
                <span className="shrink-0 type-compact-mono text-muted-foreground">
                  {epic.id}
                </span>
                <span
                  className="min-w-0 truncate"
                  data-testid="issue-group-title"
                  title={epic.title}
                >
                  {epic.title}
                </span>
              </span>
            ) : (
              <span
                className="min-w-0 flex-1 truncate"
                data-testid="issue-group-label"
              >
                {label}
              </span>
            )}
            <span
              className="shrink-0 type-list-group-count text-muted-foreground"
              data-testid="issue-group-count"
            >
              {count}
            </span>
          </button>
          {epic ? (
            <button
              type="button"
              className="flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-150 hover:bg-surface-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-focus"
              aria-label={t("openEpic", { id: epic.id, title: epic.title })}
              data-testid={`open-epic-${epic.id}`}
              title={epic.title}
              onClick={() => onOpenEpic?.(epic.id)}
            >
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
        </div>
      </TableCell>
    </TableRow>
  );
}

/**
 * Table view body for the issues workspace. The list is the one user-facing
 * infinite surface; board/backlog/timeline/report consumers keep their finite
 * `useIssueList` query and data shape.
 */
export function IssueListTable({
  vault,
  scope = "active",
  groupBy = "none",
  fixedSprintId,
  searchInputPending = false,
}: IssueListTableProps) {
  const filter = useIssueStore((state) => state.filter);
  const searchQuery = useIssueStore((state) => state.searchQuery);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const searchTransitionPending = deferredSearchQuery !== searchQuery;
  const settledSearchQueryRef = useRef(searchQuery);
  const scopedFilter = useMemo(() => {
    const scoped = filterForIssueScope(filter, scope);
    return fixedSprintId
      ? { ...scoped, sprint_id: [fixedSprintId], sprintUnset: undefined }
      : scoped;
  }, [filter, fixedSprintId, scope]);
  const manualOrder = isManualOrdering(filter);
  const openIssue = useOpenIssue();
  const columnLabels = useFieldNameLabels();
  const statusLabels = useStatusLabels();
  const priorityLabels = usePriorityLabels();
  const t = useTranslations("issues.list");
  const reorderT = useTranslations("issues.reorder");
  const groupT = useTranslations("issues.filters");
  const locale = useLocale();
  const common = useTranslations("common");
  const toasts = useTranslations("toasts");
  const bulk = useTranslations("issues.bulk");
  const selectedIds = useIssueSelectionStore((state) => state.selectedIds);
  const selectionRunning = useIssueSelectionStore((state) => state.running);
  const optionalColumns = useIssueStore((state) => state.listOptionalColumns);
  const scrollElementRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<{
    id: string;
    offset: number;
    scrollOffset: number;
  } | null>(null);
  const showReorderColumn = manualOrder && groupBy === "none";
  const columns = useMemo(
    () => resolveIssueListColumns(optionalColumns, showReorderColumn),
    [optionalColumns, showReorderColumn],
  );
  const tableWidth = useMemo(() => issueTableWidth(columns), [columns]);
  const tableClassName = cn(
    "reef-issue-list-table table-fixed",
    optionalColumns.length > 0 && "reef-issue-list-table-expanded",
  );
  const query = useMemo(
    () =>
      manualOrder
        ? buildManualIssueQuery(filter, scope, fixedSprintId)
        : buildIssueQuery(filter, searchQuery, scope, fixedSprintId),
    [filter, fixedSprintId, manualOrder, scope, searchQuery],
  );
  const {
    data,
    isPending,
    isFetching,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isPlaceholderData,
  } = useInfiniteIssueList(vault, query);
  // Placeholder data belongs to the previous query. Keep its filter and row
  // set visible until the replacement arrives, while the updating signal tells
  // the user that the latest intent is still converging.
  const displaySearchQuery = isPlaceholderData
    ? settledSearchQueryRef.current
    : searchQuery;
  useEffect(() => {
    if (!isPending && !isFetching && !isPlaceholderData) {
      settledSearchQueryRef.current = searchQuery;
    }
  }, [isFetching, isPending, isPlaceholderData, searchQuery]);
  const reorder = useReorderBacklog();
  const staleWindowDays = useResolvedAutoHideWindows(vault);
  const { data: relations } = useIssueRelations(vault);
  const { data: planningCatalog } = usePlanningCatalog(vault);
  const { data: assignees } = useUserSearch("", vault);
  const { data: vaultMembers } = useVaultRoster(vault);

  const allIssues = useMemo(() => flattenIssueListPages(data), [data]);
  const graph = relations ?? allIssues;
  const hierarchyCatalog = useMemo(
    () => buildIssueHierarchyCatalog(relations, allIssues),
    [allIssues, relations],
  );
  const sorted = useMemo(() => {
    const filtered = filterIssues(allIssues, scopedFilter, {
      searchActive: displaySearchQuery.trim().length > 0,
      staleWindowDays,
    });
    const searched = searchIssues(filtered, displaySearchQuery);
    const depFiltered = applyDependencyFilter(
      searched,
      scopedFilter.dependencyFilter ?? null,
      graph,
    );
    return manualOrder
      ? sortIssuesByRankOrder(depFiltered)
      : sortIssues(depFiltered, scopedFilter.sortField, scopedFilter.sortOrder);
  }, [
    allIssues,
    graph,
    manualOrder,
    scopedFilter,
    displaySearchQuery,
    staleWindowDays,
  ]);
  const sprintNames = useMemo(
    () =>
      Object.fromEntries(
        (planningCatalog?.sprints ?? []).map((sprint) => [
          sprint.id,
          sprint.name,
        ]),
      ),
    [planningCatalog],
  );
  const assigneeNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const member of vaultMembers ?? []) {
      const username = member.username;
      if (!username.trim()) continue;
      names[username] = member.display_name?.trim() || username;
    }
    return names;
  }, [vaultMembers]);
  const descriptor = useMemo(
    () =>
      createIssueGroupDescriptor(groupBy, {
        labels: {
          none: groupT("group.none"),
          status: statusLabels,
          priority: priorityLabels,
          epic: {
            none: groupT("group.noEpic"),
            unavailableParent: groupT("group.unavailableParent"),
          },
        },
        assigneeNames,
        sprintNames,
        hierarchyCatalog,
        locale,
      }),
    [
      assigneeNames,
      groupBy,
      groupT,
      hierarchyCatalog,
      locale,
      priorityLabels,
      sprintNames,
      statusLabels,
    ],
  );
  const [collapsedGroupIds, setCollapsedGroupIds] = useState<Set<string>>(
    () => new Set(),
  );
  // Group collapse is intentionally reset when the view scope changes; it is
  // UI-local state and does not follow a vault or group into persistence.
  // biome-ignore lint/correctness/useExhaustiveDependencies: groupBy and vault are the reset boundaries for this local state.
  useEffect(() => {
    setCollapsedGroupIds(new Set());
  }, [groupBy, vault]);
  const groups = useMemo(
    () => descriptor.bucketsForIssues(sorted),
    [descriptor, sorted],
  );
  const projectionItems = useMemo(
    () => buildIssueListVirtualItems(groups, collapsedGroupIds),
    [collapsedGroupIds, groups],
  );
  const toggleGroup = useCallback((bucketId: string) => {
    setCollapsedGroupIds((current) => {
      const next = new Set(current);
      if (next.has(bucketId)) next.delete(bucketId);
      else next.add(bucketId);
      return next;
    });
  }, []);
  const visibleIssueIds = useMemo(() => {
    if (groupBy !== "epic") return sorted.map((issue) => issue.id);
    const rootEpicIds = new Set(groups.map(({ bucket }) => bucket.epic?.id));
    return sorted
      .filter((issue) => !rootEpicIds.has(issue.id))
      .map((issue) => issue.id);
  }, [groupBy, groups, sorted]);
  const selectedIssueId = useIssueKeyboardStore(
    (state) => state.focusedIssueId.list,
  );
  const focusedOccurrenceKey = useIssueKeyboardStore(
    (state) => state.focusedOccurrenceKey.list,
  );
  const focusRequest = useIssueKeyboardStore((state) => state.focusRequest);
  const selectAllState = loadedSelectionState(selectedIds, visibleIssueIds);
  const hasActiveFilters = hasScopeFilters(filter, searchQuery, scope);
  const resultsUpdating =
    searchInputPending ||
    searchTransitionPending ||
    isPlaceholderData ||
    (isFetching && !isPending && !isFetchingNextPage);
  const canReorder =
    showReorderColumn &&
    !filter.showArchived &&
    !isPlaceholderData &&
    !isFetching &&
    !isFetchingNextPage &&
    !reorder.isPending;
  const reorderIssueId =
    reorder.variables?.vault === vault && reorder.variables.scope === scope
      ? reorder.variables.issueId
      : null;
  const reorderState: IssueReorderSurfaceState | null = reorder.isPending
    ? "pending"
    : reorder.isError
      ? "error"
      : null;
  const [reorderAnnouncement, setReorderAnnouncement] = useState<string>("");
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const reorderableIds = canReorder ? visibleIssueIds : [];
  const announcements = useMemo<Announcements>(
    () => ({
      onDragStart: ({ active }) => t("dragStart", { id: String(active.id) }),
      onDragOver: ({ active, over }) => {
        const position = over
          ? visibleIssueIds.indexOf(issueIdFromDropTarget(String(over.id))) + 1
          : 0;
        return position > 0
          ? t("dragOver", { id: String(active.id), position })
          : undefined;
      },
      onDragEnd: ({ active, over }) => {
        const position = over
          ? visibleIssueIds.indexOf(issueIdFromDropTarget(String(over.id))) + 1
          : 0;
        return position > 0
          ? t("dragEnd", { id: String(active.id), position })
          : undefined;
      },
      onDragCancel: ({ active }) => t("dragCancel", { id: String(active.id) }),
    }),
    [t, visibleIssueIds],
  );

  function runReorder(target: IssueReorderTarget | null) {
    if (!target) return;
    setReorderAnnouncement(reorderT("reorderSaving", { id: target.issueId }));
    reorder.mutateAsync({ vault, scope, ...target }).then(
      () => {
        toast.dismiss(kanbanToastId(target.issueId));
        setReorderAnnouncement(
          reorderT("reorderSaved", { id: target.issueId }),
        );
      },
      (error: unknown) => {
        setReorderAnnouncement(
          reorderT("reorderFailed", { id: target.issueId }),
        );
        notifyReorderFailure(
          error,
          {
            id: kanbanToastId(target.issueId),
            title: t("reorderErrorTitle"),
            description: t("reorderErrorDescription"),
            labels: {
              retry: common("retry"),
              retrying: toasts("retrying"),
            },
            onRetry: () => runReorder(target),
          },
          {
            title: t("reorderConflictTitle"),
            description: t("reorderConflictDescription"),
          },
        );
      },
    );
  }

  function handleReorderDragEnd(event: DragEndEvent) {
    if (!canReorder || !event.over) return;
    const { target, needsMoreCanonicalItems } =
      resolveIssueReorderTargetForDrop(
        sorted,
        sortIssuesByRankOrder(allIssues),
        String(event.active.id),
        issueIdFromDropTarget(String(event.over.id)),
        hasNextPage === true,
      );
    if (needsMoreCanonicalItems) {
      toast.info(t("reorderLoadMore"));
      void fetchNextPage();
      return;
    }
    if (!target) return;
    useIssueKeyboardStore.getState().focusIssue("list", target.issueId, {
      requestDomFocus: true,
      target: "reorder-handle",
    });
    runReorder(target);
  }

  function handleReorderDragCancel(event: DragCancelEvent) {
    const issueId = issueIdFromDropTarget(String(event.active.id));
    useIssueKeyboardStore.getState().focusIssue("list", issueId, {
      requestDomFocus: true,
      target: "reorder-handle",
    });
  }

  // TanStack Virtual exposes imperative methods outside React Compiler's
  // safe memoization model; keep the compiler skip local to this integration point.
  // eslint-disable-next-line react-hooks/incompatible-library -- the virtualizer API is the established list implementation.
  const virtualizer = useVirtualizer({
    count: projectionItems.length,
    getScrollElement: () => scrollElementRef.current,
    estimateSize: (index) =>
      projectionItems[index]?.kind === "header"
        ? ISSUE_TABLE_HEADER_HEIGHT
        : ISSUE_TABLE_ROW_HEIGHT,
    getItemKey: (index) => projectionItems[index]?.key ?? index,
    overscan: VIRTUAL_OVERSCAN,
    scrollMargin: ISSUE_TABLE_HEADER_HEIGHT,
  });
  const virtualItems = virtualizer.getVirtualItems();
  const lastVirtualIndex = virtualItems.at(-1)?.index ?? -1;
  const focusedIssueIndex = focusedOccurrenceKey
    ? projectionItems.findIndex(
        (item) =>
          item.kind === "issue" && item.occurrenceKey === focusedOccurrenceKey,
      )
    : selectedIssueId
      ? projectionItems.findIndex(
          (item) => item.kind === "issue" && item.issue.id === selectedIssueId,
        )
      : -1;

  const captureAnchor = useCallback(() => {
    const firstItem = virtualizer.getVirtualItems()[0];
    const firstProjectionItem = firstItem
      ? projectionItems[firstItem.index]
      : undefined;
    const scrollOffset = virtualizer.scrollOffset ?? 0;
    anchorRef.current = firstProjectionItem
      ? {
          id: firstProjectionItem.key,
          offset: scrollOffset - firstItem.start,
          scrollOffset,
        }
      : null;
  }, [projectionItems, virtualizer]);

  useEffect(() => {
    useIssueKeyboardStore.getState().setVisibleOccurrences(
      "list",
      projectionItems.flatMap((item) =>
        item.kind === "issue"
          ? [{ key: item.occurrenceKey, issueId: item.issue.id }]
          : [],
      ),
    );
  }, [projectionItems]);

  useEffect(() => {
    return () => {
      useIssueKeyboardStore.getState().setVisibleOccurrences("list", []);
    };
  }, []);

  useEffect(() => {
    if (
      !hasNextPage ||
      isFetchingNextPage ||
      isFetchNextPageError ||
      isPending ||
      isError
    ) {
      return;
    }
    const nearProjectionEnd =
      projectionItems.length === 0 ||
      lastVirtualIndex >=
        Math.max(0, projectionItems.length - LOAD_AHEAD_COUNT);
    const focusedAtProjectionEnd =
      focusedIssueIndex >= 0 && focusedIssueIndex >= projectionItems.length - 1;
    if (nearProjectionEnd || focusedAtProjectionEnd) {
      void fetchNextPage();
    }
  }, [
    fetchNextPage,
    focusedIssueIndex,
    hasNextPage,
    isError,
    isFetchNextPageError,
    isFetchingNextPage,
    isPending,
    lastVirtualIndex,
    projectionItems.length,
  ]);

  useEffect(() => {
    if (focusRequest?.scope !== "list") return;
    const requestedKey = focusRequest.occurrenceKey ?? focusRequest.issueId;
    const index = projectionItems.findIndex(
      (item) =>
        item.kind === "issue" &&
        (item.occurrenceKey === requestedKey ||
          (!focusRequest.occurrenceKey &&
            item.issue.id === focusRequest.issueId)),
    );
    if (index >= 0) {
      virtualizer.scrollToIndex(index, { align: "auto" });
    }
  }, [focusRequest, projectionItems, virtualizer]);

  useEffect(() => {
    const scrollElement = scrollElementRef.current;
    if (!scrollElement) return;
    captureAnchor();
    scrollElement.addEventListener("scroll", captureAnchor, { passive: true });
    return () => scrollElement.removeEventListener("scroll", captureAnchor);
  }, [captureAnchor]);

  // Capture the top logical row before a membership/order update and restore its
  // offset after the virtual range is recalculated. This keeps a quick edit from
  // returning a deep list to the top while the focused row is kept addressable.
  // The virtualizer sees a scroll one event late, so an anchor taken before a
  // jump that has not reported yet is skipped instead of undoing the jump.
  useLayoutEffect(() => {
    const previousAnchor = anchorRef.current;
    if (
      previousAnchor &&
      previousAnchor.scrollOffset === scrollElementRef.current?.scrollTop
    ) {
      const nextIndex = projectionItems.findIndex(
        (item) => item.key === previousAnchor.id,
      );
      if (nextIndex >= 0) {
        const nextOffset = virtualizer.getOffsetForIndex(nextIndex, "start");
        if (nextOffset) {
          virtualizer.scrollToOffset(nextOffset[0] + previousAnchor.offset);
        }
      }
    }

    captureAnchor();
  }, [
    captureAnchor,
    projectionItems,
    virtualizer,
    virtualizer.getOffsetForIndex,
    virtualizer.scrollToOffset,
  ]);

  const fallbackCount = Math.min(projectionItems.length, FALLBACK_RENDER_COUNT);
  const renderedIndexes =
    virtualItems.length > 0
      ? virtualItems.map((item) => item.index)
      : Array.from({ length: fallbackCount }, (_, index) => index);
  const firstVirtualItem = virtualItems[0];
  const lastVirtualItem = virtualItems.at(-1);
  const totalSize =
    virtualizer.getTotalSize() ||
    ISSUE_TABLE_HEADER_HEIGHT + projectionItems.length * ISSUE_TABLE_ROW_HEIGHT;
  const topSpacerHeight = firstVirtualItem
    ? Math.max(0, firstVirtualItem.start - ISSUE_TABLE_HEADER_HEIGHT)
    : 0;
  const fallbackLastEnd =
    ISSUE_TABLE_HEADER_HEIGHT + fallbackCount * ISSUE_TABLE_ROW_HEIGHT;
  const bottomSpacerHeight = Math.max(
    0,
    totalSize - (lastVirtualItem?.end ?? fallbackLastEnd),
  );
  // A refetch error is still a failed issue-list read when React Query keeps a
  // prior empty page as stale data. Preserve populated rows during a transient
  // Preserve visible stale rows during a background failure, but do not treat
  // a raw manual-order spine hidden by residual filters as visible results.
  const hasLoadedIssueRows = !isPlaceholderData && sorted.length > 0;
  const initialLoadError =
    isError && !isFetchNextPageError && !hasLoadedIssueRows;
  const showTable =
    projectionItems.length > 0 ||
    hasNextPage === true ||
    isFetchingNextPage ||
    isFetchNextPageError;

  const tableHeader = (
    <TableHeader>
      <TableRow>
        {columns.map((column) => (
          <TableHead
            key={column}
            className={issueTableColumnClass(column, "header")}
            style={issueTableColumnStyle(columns, column)}
            data-column-key={column}
          >
            {column === "select" ? (
              <IssueSelectionCheckbox
                checked={selectAllState === "checked"}
                indeterminate={selectAllState === "mixed"}
                disabled={selectionRunning}
                label={bulk("selectAllLoaded")}
                testId="issue-select-all"
                onChange={() =>
                  useIssueSelectionStore
                    .getState()
                    .toggleAllLoaded(visibleIssueIds)
                }
              />
            ) : column === "rank" ? (
              t("rank")
            ) : (
              columnLabels[column]
            )}
          </TableHead>
        ))}
      </TableRow>
    </TableHeader>
  );

  return (
    <PageBody
      pad="compact"
      className="flex h-full min-h-0 flex-col overflow-hidden"
    >
      <IssueReorderAnnouncement message={reorderAnnouncement} />
      <div className="pointer-events-none sticky top-0 z-10 h-0 overflow-visible">
        <SearchProgressBar
          active={resultsUpdating}
          className="top-0 bottom-auto"
        />
      </div>
      {resultsUpdating && (
        <span role="status" aria-live="polite" className="sr-only">
          {common("updatingResults")}
        </span>
      )}
      {groupBy !== "none" ? (
        <div className="flex shrink-0 items-center pb-2">
          <p
            className="text-xs text-muted-foreground"
            role="note"
            data-testid="issue-ordering-hint"
          >
            {t("reorderHintUngrouped")}
          </p>
        </div>
      ) : null}
      {isPending ? (
        <div
          className="min-h-0 min-w-0 flex-1 overflow-hidden"
          role="status"
          aria-live="polite"
        >
          <span className="sr-only">{t("loading")}</span>
          <div
            className="min-h-0 h-full min-w-0 overflow-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-focus"
            role="region"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: The labeled overflow region is the keyboard scrollport.
            tabIndex={0}
            aria-label={t("scrollRegion")}
            data-testid="issue-list-scroll-container"
          >
            <Table
              className={tableClassName}
              style={{ minWidth: tableWidth }}
              containerClassName="overflow-visible"
            >
              <IssueListColumnGroup columns={columns} />
              <TableHeader>
                <TableRow>
                  {columns.map((column) => (
                    <TableHead
                      key={column}
                      className={issueTableColumnClass(column, "header")}
                      style={issueTableColumnStyle(columns, column)}
                      data-column-key={column}
                    >
                      {column === "select" ? (
                        <IssueSelectionCheckbox
                          checked={false}
                          indeterminate={false}
                          disabled
                          label={bulk("selectAllLoaded")}
                          onChange={() => {}}
                        />
                      ) : column === "rank" ? (
                        t("rank")
                      ) : (
                        columnLabels[column]
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                <IssueListSkeleton columns={columns} />
              </TableBody>
            </Table>
          </div>
        </div>
      ) : initialLoadError ? (
        <div
          className="flex flex-col items-center justify-center gap-3 py-12"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-sm text-muted-foreground">{t("loadError")}</p>
          <button
            type="button"
            className="rounded-md border border-border bg-surface-elevated px-3 py-1.5 type-control font-medium text-foreground transition-colors duration-150 hover:bg-surface-hover"
            onClick={() => refetch()}
          >
            {common("retry")}
          </button>
        </div>
      ) : !showTable ? (
        <div className="flex flex-col items-center justify-center gap-3 py-12">
          {hasActiveFilters ? (
            <>
              <p className="text-sm text-muted-foreground">{t("noMatches")}</p>
              <button
                type="button"
                className="rounded-md border border-border bg-surface-elevated px-3 py-1.5 type-control font-medium text-foreground transition-colors duration-150 hover:bg-surface-hover"
                onClick={() => {
                  useIssueStore.getState().clearFilter();
                }}
              >
                {common("clearFilters")}
              </button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("emptyWorkspace")}
            </p>
          )}
        </div>
      ) : (
        <div
          ref={scrollElementRef}
          className="min-h-0 h-full min-w-0 flex-1 overflow-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-focus"
          role="region"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: The labeled overflow region is the keyboard scrollport.
          tabIndex={0}
          aria-label={t("scrollRegion")}
          data-testid="issue-list-scroll-container"
        >
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            accessibility={canReorder ? { announcements } : undefined}
            onDragEnd={handleReorderDragEnd}
            onDragCancel={handleReorderDragCancel}
          >
            <SortableContext
              items={reorderableIds}
              strategy={verticalListSortingStrategy}
            >
              <Table
                className={tableClassName}
                style={{ minWidth: tableWidth }}
                containerClassName="overflow-visible"
              >
                <IssueListColumnGroup columns={columns} />
                {tableHeader}
                <TableBody>
                  <SpacerRow
                    height={topSpacerHeight}
                    columnCount={columns.length}
                  />
                  {renderedIndexes.map((index) => {
                    const item = projectionItems[index];
                    if (!item) return null;
                    if (item.kind === "header") {
                      return (
                        <IssueListGroupHeader
                          key={item.key}
                          bucket={item.bucket}
                          count={item.count}
                          collapsed={item.collapsed}
                          columnCount={columns.length}
                          onToggle={() => toggleGroup(item.bucket.id)}
                          onOpenEpic={openIssue}
                        />
                      );
                    }
                    return (
                      <IssueListRow
                        key={item.key}
                        issue={item.issue}
                        vault={vault}
                        allIssues={graph}
                        planningCatalog={planningCatalog}
                        assignees={assignees}
                        assigneeNames={assigneeNames}
                        highlightQuery={displaySearchQuery}
                        logicalIds={visibleIssueIds}
                        occurrenceKey={item.occurrenceKey}
                        columns={columns}
                        sortable={canReorder && groupBy === "none"}
                        reorderHint={t("reorderGrip", { id: item.issue.id })}
                        reorderState={
                          reorderIssueId === item.issue.id ? reorderState : null
                        }
                        onClick={openIssue}
                      />
                    );
                  })}
                  <SpacerRow
                    height={bottomSpacerHeight}
                    columnCount={columns.length}
                  />
                  {sorted.length === 0 && isFetchingNextPage && (
                    <tr>
                      <td colSpan={columns.length} className="px-3 py-4">
                        <output className="type-body text-muted-foreground">
                          {t("loadingMore")}
                        </output>
                      </td>
                    </tr>
                  )}
                  {isFetchNextPageError && (
                    <tr>
                      <td colSpan={columns.length} className="px-3 py-4">
                        <div className="flex items-center gap-3" role="alert">
                          <span className="type-body text-muted-foreground">
                            {t("loadMoreError")}
                          </span>
                          <button
                            type="button"
                            className="rounded-md border border-border bg-surface-elevated px-3 py-1.5 type-control font-medium text-foreground transition-colors duration-150 hover:bg-surface-hover"
                            onClick={() => fetchNextPage()}
                          >
                            {common("retry")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                </TableBody>
              </Table>
            </SortableContext>
          </DndContext>
        </div>
      )}
    </PageBody>
  );
}
