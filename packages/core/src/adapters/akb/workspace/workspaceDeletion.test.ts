import { describe, expect, it } from "vitest";
import { deleteVault } from "./workspaceDeletion";
import { makeAdapter, setupFetch } from "../core/httpTestSupport";

function pathname(url: string | undefined): string {
  return new URL(url ?? "").pathname;
}

describe("deleteVault", () => {
  it("issues a single DELETE to the vault endpoint", async () => {
    const { calls } = setupFetch([{ status: 204 }]);

    await deleteVault({
      adapter: makeAdapter(),
      vault: "reef-sample",
      actor: "alice",
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.init?.method).toBe("DELETE");
    expect(pathname(calls[0]?.url)).toBe("/api/v1/vaults/reef-sample");
  });
});
