import { describe, expect, it } from "vitest";
import {
  AkbApiError,
  AkbReservedSystemPathError,
  AuthError,
  ConflictError,
  ERROR_MESSAGES_EN,
  GitHubApiError,
  LlmError,
  NotFoundError,
  SchemaValidationError,
  WorkspaceReadinessError,
  describeError,
} from ".";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const GIT_VOCABULARY = [
  "merge conflict",
  "rebase",
  " sha",
  " oid",
  " git ",
  "graphql",
  "octokit",
  "api key",
];

function assertNoPmViolations(msg: string) {
  const lower = msg.toLowerCase();
  for (const term of GIT_VOCABULARY) {
    expect(lower, `toUserMessage() must not contain "${term}"`).not.toContain(
      term,
    );
  }
}

// ─── SchemaValidationError ────────────────────────────────────────────────────

describe("SchemaValidationError", () => {
  it("toUserMessage() includes field name when provided", () => {
    const msg = new SchemaValidationError({ field: "status" }).toUserMessage();
    expect(msg).toContain("status");
    assertNoPmViolations(msg);
  });

  it("resourceKind drives curated copy", () => {
    expect(
      new SchemaValidationError({ resourceKind: "template" }).toUserMessage(),
    ).toContain("template");
    expect(
      new SchemaValidationError({ resourceKind: "config" }).toUserMessage(),
    ).toContain("config");
  });
});

// ─── GitHubApiError ───────────────────────────────────────────────────────────

describe("GitHubApiError", () => {
  it.each([401, 403])(
    "toUserMessage() for %i contains PM-vocabulary auth message",
    (status) => {
      const msg = new GitHubApiError({
        status,
        message: "",
      }).toUserMessage();
      assertNoPmViolations(msg);
      expect(msg.toLowerCase()).toContain("authentication");
    },
  );
});

// ─── LlmError ────────────────────────────────────────────────────────────────

describe("LlmError", () => {
  it("toUserMessage() returns non-empty PM-vocabulary string", () => {
    const msg = new LlmError({ message: "timeout" }).toUserMessage();
    expect(msg).toBeTruthy();
    assertNoPmViolations(msg);
    expect(msg.toLowerCase()).toContain("unavailable");
  });
});

// ─── ConflictError ────────────────────────────────────────────────────────────

describe("ConflictError", () => {
  it("toUserMessage() contains save conflict PM vocabulary", () => {
    const msg = new ConflictError().toUserMessage();
    expect(msg).toBeTruthy();
    assertNoPmViolations(msg);
    expect(msg.toLowerCase()).toContain("save conflict");
  });

  it("preserves a localized planning conflict code and its sprint name", () => {
    const err = new ConflictError({
      code: "planning.sprintRollover.activeConflict",
      params: { sprintName: "Rollover Target A" },
    });
    expect(err.toUserMessage()).toContain("Rollover Target A");
    expect(describeError(err)).toEqual({
      code: "planning.sprintRollover.activeConflict",
      status: 409,
      params: { sprintName: "Rollover Target A" },
    });
  });
});

// ─── AuthError ────────────────────────────────────────────────────────────────

describe("AuthError", () => {
  it("toUserMessage() returns origin-neutral auth message (not workspace-session-specific)", () => {
    const msg = new AuthError().toUserMessage();
    expect(msg).toBeTruthy();
    assertNoPmViolations(msg);
    expect(msg.toLowerCase()).toContain("authentication");
    expect(msg.toLowerCase()).toContain("sign in");
    // should not misdirect a GitHub-origin auth failure to re-sign into the workspace.
    expect(msg.toLowerCase()).not.toContain("session");
  });

  it("uses permission copy for an AKB resource 403", () => {
    const err = new AuthError({
      origin: "akb",
      code: "permission_denied",
      status: 403,
    });
    expect(err.toUserMessage().toLowerCase()).toContain("permission");
    expect(err.toUserMessage().toLowerCase()).not.toContain("sign in");
  });
});

// ─── NotFoundError ────────────────────────────────────────────────────────────

describe("NotFoundError", () => {
  it("free-form resource WITHOUT resourceKind stays generic (id not leaked as a label key)", () => {
    const msg = new NotFoundError({
      resource: "issue REEF-999",
    }).toUserMessage();
    expect(msg).toBe("The requested issue REEF-999 could not be found.");
  });

  it("resourceKind suppresses free-form resource interpolation", () => {
    const msg = new NotFoundError({
      resource: "issue REEF-999",
      resourceKind: "issue",
    }).toUserMessage();
    expect(msg).toBe("Issue not found.");
    expect(msg).not.toContain("REEF-999");
  });
});

// ─── describeError (the AC4 web-localization seam) ──────────────────────────────

describe("describeError", () => {
  it("ConflictError → conflict / 409", () => {
    expect(describeError(new ConflictError())).toEqual({
      code: "conflict",
      status: 409,
    });
  });

  it("keeps canonical installation status machine codes separate from error copy", () => {
    expect(
      describeError(
        new WorkspaceReadinessError({
          reason: "upgrade_in_progress",
          status: 409,
        }),
      ),
    ).toEqual({
      code: "workspaceReadiness.upgradeInProgress",
      status: 409,
      machineCode: "upgrade_required",
    });
  });

  it("AuthError → auth / 401", () => {
    expect(describeError(new AuthError())).toEqual({
      code: "auth",
      status: 401,
    });
  });

  it("preserves an AKB resource permission denial as akb.auth / 403", () => {
    expect(
      describeError(
        new AuthError({
          origin: "akb",
          code: "permission_denied",
          status: 403,
        }),
      ),
    ).toEqual({
      code: "akb.auth",
      status: 403,
    });
  });

  it("maps an AKB reserved-system-path denial separately from ACL / 403", () => {
    const error = new AkbReservedSystemPathError({ status: 403 });
    expect(describeError(error)).toEqual({
      code: "akb.reservedSystemPath",
      status: 403,
    });
    expect(error.toUserMessage()).not.toContain("reserved_system_path");
  });

  it.each([
    ["membership_required", "akb.membershipRequired", 403],
    ["account_suspended", "akb.accountSuspended", 403],
    ["identity_conflict", "akb.identityConflict", 409],
  ] as const)(
    "AKB account AuthError %s → %s / %s",
    (accountCode, code, status) => {
      expect(
        describeError(
          new AuthError({ origin: "akb", code: accountCode, status }),
        ),
      ).toEqual({ code, status });
    },
  );

  it("NotFoundError → notFound.item / 404 with default resource param", () => {
    expect(describeError(new NotFoundError())).toEqual({
      code: "notFound.item",
      status: 404,
      params: { resource: "item" },
    });
  });

  it("NotFoundError resourceKind → curated code, no params", () => {
    expect(describeError(new NotFoundError({ resourceKind: "issue" }))).toEqual(
      {
        code: "notFound.issue",
        status: 404,
      },
    );
  });

  it("SchemaValidationError → schema.invalid / 422 with default field param", () => {
    expect(describeError(new SchemaValidationError())).toEqual({
      code: "schema.invalid",
      status: 422,
      params: { field: "one or more fields" },
    });
  });

  it("LlmError → llm.unavailable / 503", () => {
    expect(describeError(new LlmError({ message: "timeout" }))).toEqual({
      code: "llm.unavailable",
      status: 503,
    });
  });

  it.each([
    [401, "github.auth", 401],
    [403, "github.auth", 403],
    [404, "github.notFound", 404],
    [409, "github.conflict", 409],
    [500, "github.unknown", 502],
  ])("GitHubApiError %i → %s / %i", (upstream, code, status) => {
    expect(
      describeError(new GitHubApiError({ status: upstream, message: "" })),
    ).toEqual({ code, status });
  });

  // AkbApiError pass-through is a POLICY-PRIMITIVE guard: the akb HTTP adapter
  // pre-translates 401/403/404/409/422 into typed ReefErrors before any
  // AkbApiError is constructed, so the 4xx cases below do not exercise a
  // reachable adapter path — they pin the policy contract for any future
  // direct AkbApiError(4xx). 422 is in the AKB pass-through set (unlike GitHub).
  it.each([401, 403, 404, 409, 422])(
    "AkbApiError %i → pass-through status",
    (status) => {
      expect(
        describeError(new AkbApiError({ status, message: "" })).status,
      ).toBe(status);
    },
  );

  it("AkbApiError carries a code only — no raw upstream message (AC4)", () => {
    const descriptor = describeError(
      new AkbApiError({ status: 500, message: "raw postgres: relation x" }),
    );
    expect(descriptor).toEqual({ code: "akb.unknown", status: 502 });
    expect(JSON.stringify(descriptor)).not.toContain("postgres");
  });

  it("SchemaValidationError omits details by default (akb-origin issues stay log-only)", () => {
    const descriptor = describeError(
      new SchemaValidationError({ issues: ["raw fastapi text"] }),
    );
    expect(descriptor.details).toBeUndefined();
  });

  it("SchemaValidationError surfaces details only when clientValidated", () => {
    const descriptor = describeError(
      new SchemaValidationError({
        issues: ["title is required"],
        clientValidated: true,
      }),
    );
    expect(descriptor.details).toEqual(["title is required"]);
  });

  it("unknown error → unknown / 500", () => {
    expect(describeError(new Error("unexpected"))).toEqual({
      code: "unknown",
      status: 500,
    });
  });

  it("every described code resolves to a non-empty en base string", () => {
    const errors: unknown[] = [
      new ConflictError(),
      new ConflictError({
        code: "planning.sprintRollover.activeConflict",
        params: { sprintName: "Rollover Target A" },
      }),
      new AuthError(),
      new NotFoundError(),
      new NotFoundError({ resourceKind: "template" }),
      new SchemaValidationError(),
      new SchemaValidationError({ resourceKind: "config" }),
      new LlmError({ message: "" }),
      new GitHubApiError({ status: 500, message: "" }),
      new AkbApiError({ status: 404, message: "" }),
      new AkbReservedSystemPathError({ status: 403 }),
      new Error("boom"),
    ];
    for (const err of errors) {
      const { code } = describeError(err);
      const resolved = code
        .split(".")
        .reduce<unknown>(
          (node, segment) => (node as Record<string, unknown>)?.[segment],
          ERROR_MESSAGES_EN,
        );
      expect(typeof resolved, code).toBe("string");
      expect((resolved as string).length, code).toBeGreaterThan(0);
    }
  });
});
