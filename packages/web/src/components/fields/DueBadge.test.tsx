import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DueBadge, DueIcon } from "./DueBadge";

afterEach(() => {
  cleanup();
});

describe("DueBadge", () => {
  it("renders the human label for each due state", () => {
    render(<DueBadge due="overdue" />);
    expect(screen.getByText("Overdue")).toBeInTheDocument();
    cleanup();
    render(<DueBadge due="due_soon" />);
    expect(screen.getByText("Due soon")).toBeInTheDocument();
    cleanup();
    render(<DueBadge due="no_due" />);
    expect(screen.getByText("No due date")).toBeInTheDocument();
  });

  it("renders a colored glyph hidden from the a11y tree (label is the name)", () => {
    const { container } = render(<DueBadge due="overdue" />);
    const icon = container.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(icon).not.toHaveAttribute("aria-label");
    expect(icon?.getAttribute("class") ?? "").toContain("text-due-overdue");
  });
});

describe("DueIcon", () => {
  it("exposes an accessible label when not decorative (icon-only use)", () => {
    render(<DueIcon due="overdue" />);
    const icon = screen.getByRole("img", { name: "Due: Overdue" });
    expect(icon).toBeInTheDocument();
    expect(icon).not.toHaveAttribute("aria-hidden");
  });

  it("maps each due state to a distinct glyph", () => {
    const seen = new Set<string>();
    for (const due of ["overdue", "due_soon", "no_due"] as const) {
      const { container } = render(<DueIcon due={due} />);
      const glyph = container.querySelector("svg")?.innerHTML;
      expect(glyph).toBeTruthy();
      seen.add(glyph ?? "");
      cleanup();
    }
    expect(seen.size).toBe(3);
  });
});
