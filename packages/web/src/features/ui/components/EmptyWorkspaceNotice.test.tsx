import { IntlTestProvider } from "@/i18n/i18n.testSupport";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

// The notice now resolves the active vault (REEF-315) via useActiveVault, which
// calls useQuery. This is the "no workspace selected" surface, so resolve it to
// the empty vault — links without a selected workspace go to onboarding.
vi.mock("@/features/settings/hooks/useActiveVault", () => ({
  useActiveVault: () => ({ vault: "", isLoading: false, refetch: vi.fn() }),
}));

import { EmptyWorkspaceNotice } from "./EmptyWorkspaceNotice";

describe("EmptyWorkspaceNotice", () => {
  it("renders the Korean copy and a translated Onboarding link under ko", () => {
    render(
      <IntlTestProvider locale="ko">
        <EmptyWorkspaceNotice />
      </IntlTestProvider>,
    );

    expect(screen.getByTestId("empty-workspace-notice")).toHaveTextContent(
      "온보딩에서 워크스페이스를 선택해 시작하세요.",
    );
    const link = screen.getByRole("link", { name: "온보딩" });
    expect(link).toHaveAttribute("href", "/onboarding");
  });
});
