import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigationState = vi.hoisted(() => ({
  pathname: "/workspace/reef-test/settings/workspace",
}));
vi.mock("next/navigation", () => ({
  usePathname: () => navigationState.pathname,
  useParams: () => ({ vault: "reef-test" }),
}));

// SettingsTabs scopes its hrefs to the active vault (REEF-315) via
// useActiveVault, which calls useQuery; this test renders without a QueryClient,
// so resolve it to a fixed vault.
vi.mock("@/features/settings/hooks/useActiveVault", () => ({
  useActiveVault: () => ({
    vault: "reef-test",
    isLoading: false,
    refetch: vi.fn(),
  }),
}));

import { SettingsTabs } from "./SettingsTabs";

describe("SettingsTabs (REEF-183)", () => {
  beforeEach(() => {
    navigationState.pathname = "/workspace/reef-test/settings/workspace";
  });

  it("renders one addressable link per scope tab (AC1)", () => {
    render(<SettingsTabs />);
    expect(screen.getByRole("link", { name: "Workspace" })).toHaveAttribute(
      "href",
      "/workspace/reef-test/settings/workspace",
    );
    expect(screen.getByRole("link", { name: "Preferences" })).toHaveAttribute(
      "href",
      "/workspace/reef-test/settings/preferences",
    );
    expect(screen.getByRole("link", { name: "Deployment" })).toHaveAttribute(
      "href",
      "/workspace/reef-test/settings/deployment",
    );
  });

  it("marks the active tab with aria-current=page and a visible focus ring (AC4)", () => {
    render(<SettingsTabs />);
    const workspace = screen.getByRole("link", { name: "Workspace" });
    expect(workspace).toHaveAttribute("aria-current", "page");
    expect(workspace.className).toContain("focus-visible:ring-2");
    // Inactive tabs carry no aria-current.
    expect(
      screen.getByRole("link", { name: "Preferences" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("keeps the Workspace tab active on its nested members route", () => {
    navigationState.pathname =
      "/workspace/reef-test/settings/workspace/members";
    render(<SettingsTabs />);
    expect(screen.getByRole("link", { name: "Workspace" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(
      screen.getByRole("link", { name: "Preferences" }),
    ).not.toHaveAttribute("aria-current");
  });

  it("activates the Preferences tab on its own route", () => {
    navigationState.pathname = "/workspace/reef-test/settings/preferences";
    render(<SettingsTabs />);
    expect(screen.getByRole("link", { name: "Preferences" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.getByRole("link", { name: "Workspace" })).not.toHaveAttribute(
      "aria-current",
    );
  });
});
