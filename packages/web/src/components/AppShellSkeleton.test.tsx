import { IntlTestProvider } from "@/i18n/i18n.testSupport";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppShellSkeleton } from "./AppShellSkeleton";

describe("AppShellSkeleton", () => {
  it("preserves a collapsed desktop sidebar while auth is pending", () => {
    render(
      <IntlTestProvider>
        <AppShellSkeleton content={null} sidebarCollapsed />
      </IntlTestProvider>,
    );

    expect(screen.getByTestId("app-shell-skeleton-sidebar")).toHaveClass(
      "w-14",
    );
    expect(screen.getByTestId("app-shell-skeleton-sidebar")).not.toHaveClass(
      "md:w-60",
    );
    expect(screen.queryByTestId("sidebar-brand-name")).toBeNull();
    expect(screen.queryByText("New issue")).toBeNull();
    expect(
      screen
        .getByTestId("sidebar-workspace-placeholder")
        .querySelector(".size-9"),
    ).not.toBeNull();
  });
});
