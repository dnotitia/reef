import {
  createQueryWrapper,
  createTestQueryClient,
} from "@/test-support/query";
import type { EnrichedVaultSummary } from "@reef/core";
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  useRouter: () => ({ replace }),
}));

vi.mock("@/lib/apiClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/apiClient")>("@/lib/apiClient");
  return { ...actual, apiFetch: vi.fn() };
});

vi.mock("@/features/auth/hooks/useCurrentUser", () => ({
  CURRENT_USER_QUERY_KEY: ["auth", "me"],
  useCurrentUser: () => ({
    data: { is_admin: true, username: "alice", user_id: "user-alice" },
    isSuccess: true,
    isError: false,
  }),
}));

vi.mock("@/lib/storage/config", () => ({
  getActiveVault: vi.fn(async () => "reef-e2e"),
  setActiveVault: vi.fn(async () => undefined),
}));

import { apiFetch } from "@/lib/apiClient";
import { useWorkspaceAutoResume } from "./useWorkspaceAutoResume";

const mockApiFetch = vi.mocked(apiFetch);

function vault(
  name: string,
  installationActive: boolean,
): EnrichedVaultSummary {
  return {
    name,
    description: null,
    status: "active",
    role: "owner",
    created_at: "2026-05-01T00:00:00.000Z",
    installation_active: installationActive,
  };
}

describe("useWorkspaceAutoResume", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resumes from the server's vault list, not one cached before an uninstall", async () => {
    const uninstalled = [vault("reef-e2e", false), vault("reef-zeta", false)];
    mockApiFetch.mockImplementation(
      async () =>
        new Response(JSON.stringify({ vaults: uninstalled }), { status: 200 }),
    );
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(
      ["vaults", "admin", "user-alice"],
      [vault("reef-e2e", false), vault("reef-zeta", true)],
    );
    queryClient.setQueryData(
      ["vaults", "management", "user-alice"],
      uninstalled,
    );

    const { rerender } = renderHook(
      ({ enabled }) => useWorkspaceAutoResume({ enabled }),
      {
        initialProps: { enabled: false },
        wrapper: createQueryWrapper(queryClient),
      },
    );
    rerender({ enabled: true });

    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/workspace/reef-e2e/issues"),
    );
    expect(replace).not.toHaveBeenCalledWith("/workspace/reef-zeta/issues");
    expect(mockApiFetch).toHaveBeenCalledWith("/api/vaults?scope=admin");
  });
});
