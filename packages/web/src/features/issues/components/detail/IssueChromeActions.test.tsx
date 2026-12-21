import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { IssueChromeActions } from "./IssueChromeActions";
import { IssueChromeSlotProvider } from "./IssueChromeSlot";

afterEach(cleanup);

type ActionsProps = Parameters<typeof IssueChromeActions>[0];

function makeProps(overrides: Partial<ActionsProps> = {}): ActionsProps {
  return {
    updatedAt: null,
    saveStatus: "idle",
    onRetryLastCommit: vi.fn(),
    isArchived: false,
    isArchivePending: false,
    isDeletePending: false,
    onCopyLink: vi.fn(),
    onAskAi: vi.fn(),
    onArchiveToggle: vi.fn(),
    onDeleteRequested: vi.fn(),
    ...overrides,
  };
}

describe("IssueChromeActions", () => {
  it("covers the static time with the live save status while a write is in flight", () => {
    render(
      <IssueChromeActions
        {...makeProps({
          saveStatus: "saving",
          updatedAt: "2026-04-01T00:00:00.000Z",
        })}
      />,
    );
    expect(screen.getByTestId("issue-save-status")).toHaveTextContent("Saving");
    // The static "Edited …" time is suppressed so the two do not compete.
    expect(screen.queryByTestId("issue-updated-at")).toBeNull();
  });

  it("invokes 'Ask AI about this issue' from the menu (REEF-360)", async () => {
    const user = userEvent.setup();
    const onAskAi = vi.fn();
    render(<IssueChromeActions {...makeProps({ onAskAi })} />);

    await user.click(screen.getByTestId("issue-more-trigger"));
    await user.click(await screen.findByTestId("issue-ask-ai"));
    expect(onAskAi).toHaveBeenCalledTimes(1);
  });

  it("invokes archive and delete from the menu", async () => {
    const user = userEvent.setup();
    const onArchiveToggle = vi.fn();
    const onDeleteRequested = vi.fn();
    render(
      <IssueChromeActions
        {...makeProps({ onArchiveToggle, onDeleteRequested })}
      />,
    );

    await user.click(screen.getByTestId("issue-more-trigger"));
    await user.click(await screen.findByTestId("issue-archive-toggle"));
    expect(onArchiveToggle).toHaveBeenCalledTimes(1);

    await user.click(screen.getByTestId("issue-more-trigger"));
    await user.click(await screen.findByTestId("issue-delete-trigger"));
    expect(onDeleteRequested).toHaveBeenCalledTimes(1);
  });

  it("offers Unarchive when the issue is archived", async () => {
    const user = userEvent.setup();
    render(<IssueChromeActions {...makeProps({ isArchived: true })} />);
    await user.click(screen.getByTestId("issue-more-trigger"));
    expect(await screen.findByText("Unarchive")).toBeInTheDocument();
  });

  it("portals its content into the chrome slot when one is provided (REEF-286)", () => {
    const slot = document.createElement("div");
    document.body.appendChild(slot);
    render(
      <IssueChromeSlotProvider value={slot}>
        <IssueChromeActions {...makeProps()} />
      </IssueChromeSlotProvider>,
    );
    // The cluster lands in the sheet's bar slot, not in the body's render tree.
    const trigger = screen.getByRole("button", { name: "Issue actions" });
    expect(slot.contains(trigger)).toBe(true);
    slot.remove();
  });

  it("shows the last-edited time while idle", () => {
    render(
      <IssueChromeActions
        {...makeProps({ updatedAt: "2026-04-01T00:00:00.000Z" })}
      />,
    );
    expect(screen.getByTestId("issue-updated-at")).toHaveTextContent("Edited");
  });
});
