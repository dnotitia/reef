import { IntlTestProvider } from "@/i18n/i18n.testSupport";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import NotFound from "./not-found";

describe("app/not-found", () => {
  it("renders the English catalog copy and one safe home action", () => {
    render(
      <IntlTestProvider>
        <NotFound />
      </IntlTestProvider>,
    );

    expect(
      screen.getByRole("heading", { level: 1, name: "Page not found" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "The page you’re looking for doesn’t exist or may have moved.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Go to reef home" }),
    ).toHaveAttribute("href", "/");
    expect(
      screen.queryByText("This page could not be found."),
    ).not.toBeInTheDocument();
  });
});
