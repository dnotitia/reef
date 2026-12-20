import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Skeleton } from "./skeleton";

afterEach(cleanup);

describe("Skeleton", () => {
  it("defaults to the primary tone", () => {
    const { container } = render(<Skeleton />);
    const el = container.firstElementChild as HTMLElement;
    expect(el).toHaveAttribute("data-tone", "primary");
    // The sweep + fills live on `.reef-shimmer` in app/styles/motion.css.
    expect(el).toHaveClass("reef-shimmer");
  });
});
