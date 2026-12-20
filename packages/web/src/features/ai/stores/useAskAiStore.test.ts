// @vitest-environment node

import { beforeEach, describe, expect, it } from "vitest";
import { useAskAiStore } from "./useAskAiStore";

describe("useAskAiStore", () => {
  beforeEach(() => {
    useAskAiStore.setState({
      isOpen: false,
      seenMessageCount: 0,
      issueContext: null,
    });
  });

  it("openWithIssue() opens the panel grounded on the issue", () => {
    useAskAiStore.getState().openWithIssue("REEF-360");
    const state = useAskAiStore.getState();
    expect(state.isOpen).toBe(true);
    expect(state.issueContext).toEqual({ reefId: "REEF-360" });
  });
});
