import { afterEach, describe, expect, it, vi } from "vitest";
import type { IssueMetadata } from "../../../schemas/issues/metadata";
import { IssueListQuerySchema } from "../../../schemas/issues/requests";
import { makeAdapter, setupFetch } from "../core/httpTestSupport";
import { makeIssueQueryResponse } from "./issueFixtures";
import { decodeCursor, encodeCursor } from "../core/shared";
import { listIssueRelations, listIssues } from "./issues";

function capturedSql(calls: { init: RequestInit | undefined }[]): string {
  const body = calls[0]?.init?.body;
  return JSON.parse(String(body)).sql as string;
}

function capturedParams(calls: { init: RequestInit | undefined }[]): unknown[] {
  const body = calls[0]?.init?.body;
  return (JSON.parse(String(body)).params as unknown[] | undefined) ?? [];
}

describe("listIssues → SQL", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("issues a bare SELECT * with no WHERE/ORDER when unfiltered", async () => {
    const { calls } = setupFetch([{ body: makeIssueQueryResponse([]) }]);
    const res = await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
    });
    expect(res.issues).toEqual([]);
    expect(capturedSql(calls)).toBe("SELECT * FROM reef_issues");
  });

  it("translates a query to a server-side WHERE + ORDER BY", async () => {
    const { calls } = setupFetch([{ body: makeIssueQueryResponse([]) }]);
    const query = IssueListQuerySchema.parse({
      status: ["todo", "in_progress"],
      sort_field: "due_date",
      sort_order: "asc",
    });
    await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query,
    });
    const sql = capturedSql(calls);
    expect(sql).toContain(`WHERE "status" IN ($1, $2)`);
    expect(sql).toContain(`AND "archived_at" IS NULL`);
    expect(sql).toContain(
      `ORDER BY CASE WHEN "due_date" IS NULL THEN 1 ELSE 0 END ASC, COALESCE("due_date", '') ASC, CAST(SUBSTRING("reef_id" FROM '[0-9]+$') AS NUMERIC) DESC`,
    );
    expect(capturedParams(calls)).toEqual(["todo", "in_progress"]);
  });

  it("emits no ORDER BY for a filtered query without an explicit sort", async () => {
    const { calls } = setupFetch([{ body: makeIssueQueryResponse([]) }]);
    const query = IssueListQuerySchema.parse({ status: ["todo"] });
    await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query,
    });
    expect(capturedSql(calls)).not.toContain("ORDER BY");
    expect(capturedParams(calls)).toEqual(["todo"]);
  });
});

function makeIssue(over: Partial<IssueMetadata>): IssueMetadata {
  return {
    id: "REEF-001",
    title: "Issue",
    status: "todo",
    created_at: "2026-05-01T00:00:00.000Z",
    created_by: "alice",
    updated_at: "2026-05-01T00:00:00.000Z",
    updated_by: "alice",
    ...over,
  };
}

describe("listIssues pagination", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function listTwoSortedCursorPages(filters: Record<string, unknown>) {
    const rows = [
      makeIssue({ id: "REEF-001", title: "A" }),
      makeIssue({ id: "REEF-002", title: "B" }),
      makeIssue({ id: "REEF-003", title: "C" }),
    ];
    const firstFetch = setupFetch([{ body: makeIssueQueryResponse(rows) }]);
    const query = {
      ...filters,
      sort_field: "title",
      sort_order: "asc",
      limit: 2,
    };
    const first = await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query: IssueListQuerySchema.parse(query),
    });
    const secondFetch = setupFetch([
      { body: makeIssueQueryResponse(rows.slice(2)) },
    ]);
    const second = await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query: IssueListQuerySchema.parse({
        ...query,
        cursor: first.next_cursor,
      }),
    });
    expect(
      [...first.issues, ...second.issues].map((issue) => issue.id),
    ).toEqual(["REEF-001", "REEF-002", "REEF-003"]);
    return [firstFetch.calls, secondFetch.calls];
  }

  it("keeps the mixed requester predicate on both sorted cursor pages", async () => {
    const pages = await listTwoSortedCursorPages({
      requester: ["Alice"],
      requester_unset: true,
    });
    for (const calls of pages) {
      expect(capturedSql(calls)).toContain(
        `COALESCE(BTRIM("requester"), '') = ''`,
      );
      expect(capturedSql(calls)).toContain('LOWER("requester") IN (');
      expect(capturedParams(calls)).toContain("alice");
    }
  });

  it.each([{ field: "created_at" as const, order: "asc" as const }])(
    "connects timestamp cursor pages without changing the raw cursor value ($field $order)",
    async ({ field, order }) => {
      const timestampRows = [
        makeIssue({
          id: "TEAM_2-999",
          created_at: "2026-06-08T08:18:22.079455+00:00",
          updated_at: "2026-06-08T08:18:22.079455+00:00",
        }),
        makeIssue({
          id: "TEAM_2-1000",
          created_at: "2026-06-08T08:18:22.079455+00:00",
          updated_at: "2026-06-08T08:18:22.079455+00:00",
        }),
        makeIssue({
          id: "TEAM_2-1002",
          created_at: "2026-06-08T08:18:23.000000+00:00",
          updated_at: "2026-06-08T08:18:23.000000+00:00",
        }),
      ];
      const rows = [timestampRows[1], timestampRows[0], timestampRows[2]];

      const firstFetch = setupFetch([{ body: makeIssueQueryResponse(rows) }]);
      const firstPage = await listIssues({
        adapter: makeAdapter(),
        vault: "reef-acme",
        query: IssueListQuerySchema.parse({
          sort_field: field,
          sort_order: order,
          limit: 2,
        }),
      });

      expect(firstPage.issues.map(({ id }) => id)).toEqual(
        rows.slice(0, 2).map(({ id }) => id),
      );
      expect(decodeCursor(firstPage.next_cursor ?? "")).toEqual({
        k: rows[1]?.[field],
        id: rows[1]?.id,
      });
      expect(capturedParams(firstFetch.calls)).toEqual([3]);

      const secondFetch = setupFetch([
        { body: makeIssueQueryResponse(rows.slice(2)) },
      ]);
      const secondPage = await listIssues({
        adapter: makeAdapter(),
        vault: "reef-acme",
        query: IssueListQuerySchema.parse({
          sort_field: field,
          sort_order: order,
          limit: 2,
          cursor: firstPage.next_cursor,
        }),
      });

      expect(secondPage.issues.map(({ id }) => id)).toEqual(
        rows.slice(2).map(({ id }) => id),
      );
      expect(secondPage.next_cursor).toBeNull();
      expect(capturedSql(secondFetch.calls)).toContain(
        `"${field}" > (($1::text)::timestamptz)`,
      );
      expect(capturedSql(secondFetch.calls)).toContain(
        `"${field}" = (($1::text)::timestamptz)`,
      );
      expect(capturedParams(secondFetch.calls)).toEqual([
        rows[1]?.[field],
        Number(rows[1]?.id.replace(/^.*-/u, "")),
        3,
      ]);
    },
  );

  it("uses created_at descending when a paginated cursor omits the sort fields", async () => {
    const rows = [
      makeIssue({
        id: "REEF-002",
        created_at: "2026-06-08T08:18:23.000000+00:00",
      }),
      makeIssue({
        id: "REEF-001",
        created_at: "2026-06-08T08:18:22.000000+00:00",
      }),
    ];
    const firstFetch = setupFetch([{ body: makeIssueQueryResponse(rows) }]);
    const firstPage = await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query: IssueListQuerySchema.parse({ limit: 1 }),
    });
    expect(capturedSql(firstFetch.calls)).toContain(
      'ORDER BY "created_at" DESC',
    );

    const secondFetch = setupFetch([
      { body: makeIssueQueryResponse(rows.slice(1)) },
    ]);
    const secondPage = await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query: IssueListQuerySchema.parse({
        limit: 1,
        cursor: firstPage.next_cursor,
      }),
    });

    expect(secondPage.issues.map(({ id }) => id)).toEqual(["REEF-001"]);
    expect(capturedSql(secondFetch.calls)).toContain(
      '"created_at" < (($1::text)::timestamptz)',
    );
    expect(capturedParams(secondFetch.calls)).toEqual([
      rows[0]?.created_at,
      2,
      2,
    ]);
  });

  it("keeps filter and cursor placeholders ordered across timestamp conditions", async () => {
    const cursor = encodeCursor(
      {
        updated_at: "2026-06-08T08:18:22.079455+00:00",
        reef_id: "TEAM_2-1000",
      },
      "updated_at",
    );
    const { calls } = setupFetch([{ body: makeIssueQueryResponse([]) }]);
    await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query: IssueListQuerySchema.parse({
        status: ["todo"],
        date_range: {
          field: "created_at",
          from: "2026-06-01T00:00:00.000Z",
          to: "2026-06-10T00:00:00.000Z",
        },
        sort_field: "updated_at",
        sort_order: "desc",
        limit: 2,
        cursor,
      }),
    });

    expect(capturedSql(calls)).toContain(
      '"status" IN ($1) AND "created_at" >= (($2::text)::timestamptz) AND "created_at" < (($3::text)::timestamptz)',
    );
    expect(capturedSql(calls)).toContain(
      '"updated_at" < (($4::text)::timestamptz)',
    );
    expect(capturedSql(calls)).toContain(
      '"updated_at" = (($4::text)::timestamptz)',
    );
    expect(capturedParams(calls)).toEqual([
      "todo",
      "2026-06-01T00:00:00.000Z",
      "2026-06-10T00:00:00.000Z",
      "2026-06-08T08:18:22.079455+00:00",
      1000,
      3,
    ]);
  });

  it("keeps a numeric ticket-number keyset page boundary past 100 rows", async () => {
    const rows = [
      ...Array.from({ length: 98 }, (_, index) =>
        makeIssue({ id: `TEAM_2-${index + 1}` }),
      ),
      makeIssue({ id: "TEAM_2-999" }),
      makeIssue({ id: "TEAM_2-1000" }),
      makeIssue({ id: "TEAM_2-1002" }),
    ];
    const firstFetch = setupFetch([{ body: makeIssueQueryResponse(rows) }]);
    const firstPage = await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query: IssueListQuerySchema.parse({
        sort_field: "reef_id",
        sort_order: "asc",
        limit: 100,
      }),
    });

    expect(firstPage.issues.map((issue) => issue.id)).toEqual(
      rows.slice(0, 100).map((row) => row.id),
    );
    expect(decodeCursor(firstPage.next_cursor ?? "")).toEqual({
      k: "1000",
      id: "TEAM_2-1000",
    });
    expect(capturedSql(firstFetch.calls)).toContain(
      `ORDER BY CAST(SUBSTRING("reef_id" FROM '[0-9]+$') AS NUMERIC) ASC LIMIT $1`,
    );
    expect(capturedSql(firstFetch.calls)).toContain("LIMIT $1");
    expect(capturedParams(firstFetch.calls)).toEqual([101]);

    const secondFetch = setupFetch([
      { body: makeIssueQueryResponse(rows.slice(100)) },
    ]);
    const secondPage = await listIssues({
      adapter: makeAdapter(),
      vault: "reef-acme",
      query: IssueListQuerySchema.parse({
        sort_field: "reef_id",
        sort_order: "asc",
        limit: 100,
        cursor: firstPage.next_cursor,
      }),
    });

    expect([
      ...firstPage.issues.map((issue) => issue.id),
      ...secondPage.issues.map((issue) => issue.id),
    ]).toEqual(rows.map((row) => row.id));
    expect(capturedSql(secondFetch.calls)).toContain(
      `CAST(SUBSTRING("reef_id" FROM '[0-9]+$') AS NUMERIC) > $1`,
    );
    expect(capturedSql(secondFetch.calls)).not.toContain('"reef_id" <');
    expect(capturedParams(secondFetch.calls)).toEqual([1000, 101]);
  });

  it.each([{ field: "start_date" as const, order: "asc" as const }])(
    "passes a mixed date/null page boundary without losing rows ($field $order)",
    async ({ field, order }) => {
      const dated = Array.from({ length: 99 }, (_, index) => {
        const date = new Date(Date.UTC(2026, 0, index + 1))
          .toISOString()
          .slice(0, 10);
        const row: Partial<IssueMetadata> = {
          id: `REEF-${String(index + 1).padStart(3, "0")}`,
        };
        row[field] = date;
        return makeIssue(row);
      });
      const undated = [100, 101, 102].map((index) => {
        const row: Partial<IssueMetadata> = {
          id: `REEF-${index}`,
        };
        row[field] = null;
        return makeIssue(row);
      });
      const rows = [...dated, ...undated];

      const firstFetch = setupFetch([{ body: makeIssueQueryResponse(rows) }]);
      const firstPage = await listIssues({
        adapter: makeAdapter(),
        vault: "reef-acme",
        query: IssueListQuerySchema.parse({
          sort_field: field,
          sort_order: order,
          limit: 100,
        }),
      });

      expect(firstPage.issues.map((issue) => issue.id)).toEqual(
        rows.slice(0, 100).map((row) => row.id),
      );
      expect(decodeCursor(firstPage.next_cursor ?? "")).toEqual({
        k: "",
        id: rows[99]?.id,
      });

      const secondFetch = setupFetch([
        { body: makeIssueQueryResponse(rows.slice(100)) },
      ]);
      const secondPage = await listIssues({
        adapter: makeAdapter(),
        vault: "reef-acme",
        query: IssueListQuerySchema.parse({
          sort_field: field,
          sort_order: order,
          limit: 100,
          cursor: firstPage.next_cursor,
        }),
      });

      const combined = [
        ...firstPage.issues.map((issue) => issue.id),
        ...secondPage.issues.map((issue) => issue.id),
      ];
      expect(combined).toEqual(rows.map((row) => row.id));
      expect(capturedSql(secondFetch.calls)).toContain(
        `CASE WHEN "${field}" IS NULL THEN 1 ELSE 0 END > $1`,
      );
      expect(capturedSql(firstFetch.calls)).toContain(
        `ORDER BY CASE WHEN "${field}" IS NULL THEN 1 ELSE 0 END ASC, COALESCE("${field}", '') ASC, CAST(SUBSTRING("reef_id" FROM '[0-9]+$') AS NUMERIC) DESC LIMIT $1`,
      );
      expect(capturedParams(firstFetch.calls)).toEqual([101]);
      expect(capturedParams(secondFetch.calls)).toEqual([1, "", 100, 101]);
    },
  );
});

describe("listIssueRelations", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("projects hierarchy metadata and dependencies into relation nodes", async () => {
    const { calls } = setupFetch([
      {
        body: {
          kind: "table_query",
          columns: [
            "reef_id",
            "status",
            "depends_on",
            "issue_type",
            "parent_id",
            "title",
            "rank",
          ],
          items: [
            {
              reef_id: "REEF-001",
              status: "todo",
              depends_on: ["REEF-002"],
              issue_type: "story",
              parent_id: "REEF-100",
              title: "Child",
              rank: 2,
            },
            {
              reef_id: "REEF-002",
              status: "done",
              depends_on: [],
              issue_type: "epic",
              parent_id: null,
              title: "Epic",
              rank: 1,
            },
          ],
          total: 2,
        },
      },
    ]);
    const relations = await listIssueRelations(makeAdapter(), "reef-acme");
    expect(capturedSql(calls)).toBe(
      `SELECT "reef_id", "status", "depends_on", "issue_type", "parent_id", "title", "rank" FROM reef_issues`,
    );
    expect(relations).toEqual([
      {
        id: "REEF-001",
        status: "todo",
        depends_on: ["REEF-002"],
        issue_type: "story",
        parent_id: "REEF-100",
        title: "Child",
        rank: 2,
      },
      {
        id: "REEF-002",
        status: "done",
        depends_on: [],
        issue_type: "epic",
        parent_id: null,
        title: "Epic",
        rank: 1,
      },
    ]);
  });

  it("returns [] for a never-onboarded vault (missing table)", async () => {
    setupFetch([
      {
        body: { error: 'relation "vt_reef-acme__reef_issues" does not exist' },
      },
    ]);
    const relations = await listIssueRelations(makeAdapter(), "reef-acme");
    expect(relations).toEqual([]);
  });
});
