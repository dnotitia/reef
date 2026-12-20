// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";
import { APP_ACTION_CATALOG } from "@/features/commands/lib/appActionCatalog";
import {
  type ShortcutBinding,
  dispatchShortcut,
  formatKey,
  isEditableShortcutTarget,
  isInteractiveShortcutTarget,
  matchesShortcutKey,
} from "./shortcuts";

describe("formatKey", () => {
  it("returns macOS symbols when mac=true", () => {
    expect(formatKey("mod", true)).toBe("⌘");
    expect(formatKey("shift", true)).toBe("⇧");
    expect(formatKey("alt", true)).toBe("⌥");
    expect(formatKey("ctrl", true)).toBe("⌃");
    expect(formatKey("enter", true)).toBe("⏎");
  });

  it("returns long-form names when mac=false", () => {
    expect(formatKey("mod", false)).toBe("Ctrl");
    expect(formatKey("shift", false)).toBe("Shift");
    expect(formatKey("alt", false)).toBe("Alt");
    expect(formatKey("ctrl", false)).toBe("Ctrl");
    expect(formatKey("enter", false)).toBe("Enter");
  });

  it("renders arrow tokens as platform-neutral glyphs", () => {
    expect(formatKey("arrowUp", true)).toBe("↑");
    expect(formatKey("arrowDown", false)).toBe("↓");
  });
});

describe("shortcut dispatch", () => {
  function event(
    key: string,
    init: Partial<KeyboardEventInit> = {},
    target?: EventTarget,
  ): KeyboardEvent {
    const e = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    if (target) {
      Object.defineProperty(e, "target", { value: target });
    }
    return e;
  }

  it("matches keys and modifier contracts exactly", () => {
    expect(
      matchesShortcutKey(event("k", { metaKey: true }), {
        key: "k",
        modKey: true,
      }),
    ).toBe(true);
    expect(
      matchesShortcutKey(event("k", { metaKey: true, shiftKey: true }), {
        key: "k",
        modKey: true,
      }),
    ).toBe(false);
  });

  it("matches the platform-primary Period binding by code and rejects other chords", () => {
    const binding = APP_ACTION_CATALOG.find(
      (action) => action.id === "ai.toggle",
    )?.shortcut?.bindings[0];
    const period = binding?.keys[0];
    expect(period).toBeDefined();
    if (!period) throw new Error("Ask AI shortcut binding is missing");

    vi.stubGlobal("navigator", {
      platform: "MacIntel",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    expect(
      matchesShortcutKey(
        event(">", { code: "Period", metaKey: true, shiftKey: true }),
        period,
      ),
    ).toBe(true);
    expect(
      matchesShortcutKey(
        event(">", { code: "Period", ctrlKey: true, shiftKey: true }),
        period,
      ),
    ).toBe(false);
    expect(
      matchesShortcutKey(event(".", { code: "Period", metaKey: true }), period),
    ).toBe(false);
    expect(
      matchesShortcutKey(event("a", { metaKey: true, shiftKey: true }), period),
    ).toBe(false);

    vi.stubGlobal("navigator", {
      platform: "Win32",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)",
    });
    expect(
      matchesShortcutKey(
        event(">", { code: "Period", ctrlKey: true, shiftKey: true }),
        period,
      ),
    ).toBe(true);
    expect(
      matchesShortcutKey(
        event(">", { code: "Period", metaKey: true, shiftKey: true }),
        period,
      ),
    ).toBe(false);
    vi.unstubAllGlobals();
  });

  it("detects editable targets including contenteditable descendants", () => {
    const wrapper = document.createElement("div");
    wrapper.contentEditable = "true";
    const child = document.createElement("span");
    wrapper.append(child);
    expect(isEditableShortcutTarget(child)).toBe(true);
    expect(isEditableShortcutTarget(document.createElement("input"))).toBe(
      true,
    );
  });

  it("detects interactive controls but not declared shortcut surfaces", () => {
    const button = document.createElement("button");
    const link = document.createElement("a");
    link.href = "/issues";
    const menuItem = document.createElement("div");
    menuItem.setAttribute("role", "menuitem");
    const shortcutSurface = document.createElement("div");
    shortcutSurface.setAttribute("role", "button");
    shortcutSurface.setAttribute("data-shortcut-surface", "issue-card");
    const nestedButton = document.createElement("button");
    shortcutSurface.append(nestedButton);

    expect(isInteractiveShortcutTarget(button)).toBe(true);
    expect(isInteractiveShortcutTarget(link)).toBe(true);
    expect(isInteractiveShortcutTarget(menuItem)).toBe(true);
    expect(isInteractiveShortcutTarget(shortcutSurface)).toBe(false);
    expect(isInteractiveShortcutTarget(nestedButton)).toBe(true);
  });

  it("dispatches scoped handlers only for the active scope", () => {
    const global = vi.fn();
    const list = vi.fn();
    const board = vi.fn();
    const registry: ShortcutBinding[] = [
      {
        labelKey: "openGlobalSearch",
        scope: "global",
        keys: [{ key: "x" }],
        handler: global,
      },
      {
        labelKey: "focusNextIssue",
        scope: "list",
        keys: [{ key: "j" }],
        handler: list,
      },
      {
        labelKey: "focusNextIssue",
        scope: "board",
        keys: [{ key: "j" }],
        handler: board,
      },
    ];

    expect(dispatchShortcut(event("j"), registry, "board").handled).toBe(true);
    expect(global).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
    expect(board).toHaveBeenCalledTimes(1);
  });

  it("blocks unmodified shortcuts in editable targets unless a binding opts in", () => {
    const input = document.createElement("input");
    const blocked = vi.fn();
    const allowed = vi.fn();
    const registry: ShortcutBinding[] = [
      {
        labelKey: "newIssue",
        scope: "global",
        keys: [{ key: "n" }],
        handler: blocked,
      },
      {
        labelKey: "openGlobalSearch",
        scope: "global",
        keys: [{ key: "k", modKey: true }],
        allowEditableTarget: true,
        allowInteractiveTarget: true,
        handler: allowed,
      },
    ];

    expect(
      dispatchShortcut(event("n", {}, input), registry, "global").handled,
    ).toBe(false);
    expect(
      dispatchShortcut(event("k", { metaKey: true }, input), registry, "global")
        .handled,
    ).toBe(true);
    expect(blocked).not.toHaveBeenCalled();
    expect(allowed).toHaveBeenCalledTimes(1);
  });

  it("keeps the Ask AI binding out of editable targets", () => {
    const catalogBinding = APP_ACTION_CATALOG.find(
      (action) => action.id === "ai.toggle",
    )?.shortcut?.bindings[0];
    expect(catalogBinding).toBeDefined();
    const handler = vi.fn();
    const registry: ShortcutBinding[] = [
      {
        labelKey: "ai.toggle",
        scope: "global",
        keys: catalogBinding?.keys ?? [],
        allowEditableTarget: catalogBinding?.allowEditableTarget,
        allowInteractiveTarget: catalogBinding?.allowInteractiveTarget,
        handler,
      },
    ];
    const input = document.createElement("input");
    const textarea = document.createElement("textarea");
    const contentEditable = document.createElement("div");
    contentEditable.contentEditable = "true";
    const roleTextbox = document.createElement("div");
    roleTextbox.setAttribute("role", "textbox");
    const targets = [input, textarea, contentEditable, roleTextbox];

    for (const target of targets) {
      expect(
        dispatchShortcut(
          event(">", { code: "Period", ctrlKey: true, shiftKey: true }, target),
          registry,
          "global",
        ).handled,
      ).toBe(false);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it("blocks shortcuts in focused controls unless a binding opts in", () => {
    const button = document.createElement("button");
    const blocked = vi.fn();
    const allowed = vi.fn();
    const registry: ShortcutBinding[] = [
      {
        labelKey: "openFocusedIssue",
        scope: "list",
        keys: [{ key: "Enter" }],
        handler: blocked,
      },
      {
        labelKey: "openGlobalSearch",
        scope: "global",
        keys: [{ key: "k", modKey: true }],
        allowInteractiveTarget: true,
        handler: allowed,
      },
    ];

    expect(
      dispatchShortcut(event("Enter", {}, button), registry, "list").handled,
    ).toBe(false);
    expect(
      dispatchShortcut(event("k", { metaKey: true }, button), registry, "list")
        .handled,
    ).toBe(true);
    expect(blocked).not.toHaveBeenCalled();
    expect(allowed).toHaveBeenCalledTimes(1);
  });

  it("ignores IME composition events", () => {
    const handler = vi.fn();
    const e = event("j");
    Object.defineProperty(e, "isComposing", { value: true });
    expect(
      dispatchShortcut(
        e,
        [
          {
            labelKey: "focusNextIssue",
            scope: "list",
            keys: [{ key: "j" }],
            handler,
          },
        ],
        "list",
      ).handled,
    ).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });

  it("ignores key events already handled by nested controls", () => {
    const handler = vi.fn();
    const e = event("ArrowDown");
    e.preventDefault();

    expect(
      dispatchShortcut(
        e,
        [
          {
            labelKey: "focusNextIssue",
            scope: "board",
            keys: [{ key: "ArrowDown" }],
            handler,
          },
        ],
        "board",
      ).handled,
    ).toBe(false);
    expect(handler).not.toHaveBeenCalled();
  });
});
