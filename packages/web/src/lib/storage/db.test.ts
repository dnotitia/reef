// @vitest-environment node

// fake-indexeddb/auto should be imported first — before any Dexie/db imports
import "fake-indexeddb/auto";

import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { db } from "./db";

describe("Dexie schema — reef IndexedDB (akb pivot)", () => {
  // reverse-move guard: removing a store from a SAME-version declaration does
  // not drop it for a browser already at that version — IndexedDB deletes object
  // stores just inside a higher-version transaction. The schema therefore bumps
  // through v10/v11 and declares removed stores as `null`.
  describe("older store removal (v9 -> v11 upgrade)", () => {
    it("drops removed draft/cache stores and the stale browser credential store", async () => {
      db.close();
      await db.delete();
      const older = new Dexie(db.name);
      try {
        // Historical fixture only; the production owner performs the upgrade.
        older.version(9).stores({
          credentials: "++id, key",
          config: "++id, key",
          auto_issue_drafts: "id, status",
          dismissed_suggestions: "++id, ref",
          cache: "id, fetchedAt",
        });
        await older.open();
        await older
          .table("credentials")
          .add({ key: "github_token", value: "ghp_stale" });
        await older.table("config").add({ key: "theme", value: "dark" });
        older.close();

        await db.open();
        expect(Array.from(db.backendDB().objectStoreNames)).toEqual(["config"]);
        expect(
          (await db.config.where("key").equals("theme").first())?.value,
        ).toBe("dark");
      } finally {
        older.close();
        db.close();
        await db.delete();
        await db.open();
      }
    });
  });
});
