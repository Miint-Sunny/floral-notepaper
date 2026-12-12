// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  attachCatapultProbe,
  CATAPULT_PROBE_DISABLE_P4_KEY,
  CATAPULT_PROBE_ENABLED_KEY,
  CATAPULT_PROBE_SKIP_ANCHOR_KEY,
} from "./catapultProbe";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

const mounted: Array<{ view: EditorView; dispose: () => void }> = [];

beforeEach(() => {
  const memStorage = createMemoryStorage();
  vi.stubGlobal("localStorage", memStorage);
  Object.defineProperty(window, "localStorage", {
    value: memStorage,
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  while (mounted.length) {
    const item = mounted.pop()!;
    item.dispose();
    item.view.destroy();
  }
  vi.restoreAllMocks();
  delete (globalThis as { __floralDisableP4?: boolean }).__floralDisableP4;
});

function mountEditor(doc = "Line 1\nLine 2\nLine 3") {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc }),
  });
  const dispose = attachCatapultProbe(view);
  mounted.push({ view, dispose });
  return { view, dispose };
}

describe("catapultProbe opt-in debug overlay", () => {
  it("stays completely inactive by default with zero DOM or scrollTop descriptor side effects", () => {
    const { view } = mountEditor();
    expect(document.querySelector(".cm-t11-probe-panel")).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(view.scrollDOM, "scrollTop")).toBe(false);
    expect((view as { _debugSkipAnchor?: boolean })._debugSkipAnchor).toBeUndefined();
    expect((globalThis as { __floralDisableP4?: boolean }).__floralDisableP4).toBeUndefined();
  });

  it("toggles via Cmd+Opt+Shift+D, logs scrollTop writes, switches A/B flags, and cleans up completely", () => {
    const { view } = mountEditor();

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        metaKey: true,
        altKey: true,
        shiftKey: true,
        key: "D",
        code: "KeyD",
        bubbles: true,
      }),
    );

    const panel = document.querySelector(".cm-t11-probe-panel") as HTMLElement | null;
    expect(panel).not.toBeNull();
    expect(window.localStorage.getItem(CATAPULT_PROBE_ENABLED_KEY)).toBe("1");
    expect(Object.prototype.hasOwnProperty.call(view.scrollDOM, "scrollTop")).toBe(true);

    // Writing scrollTop (>1px) should record into the probe log.
    view.scrollDOM.scrollTop = 120;
    const logText = panel!.querySelector(".cm-t11-probe-log")?.textContent ?? "";
    expect(logText).toContain("scrollTop");
    expect(logText).toContain("120.0");

    // Toggle both runtime A/B switches.
    const anchorBtn = panel!.querySelector('[data-probe-toggle="anchor"]') as HTMLButtonElement;
    const p4Btn = panel!.querySelector('[data-probe-toggle="p4"]') as HTMLButtonElement;
    anchorBtn.click();
    p4Btn.click();
    expect((view as { _debugSkipAnchor?: boolean })._debugSkipAnchor).toBe(true);
    expect((globalThis as { __floralDisableP4?: boolean }).__floralDisableP4).toBe(true);
    expect(window.localStorage.getItem(CATAPULT_PROBE_SKIP_ANCHOR_KEY)).toBe("1");
    expect(window.localStorage.getItem(CATAPULT_PROBE_DISABLE_P4_KEY)).toBe("1");

    // Close via the Close button and verify full teardown & flag reset.
    const closeBtn = panel!.querySelector('[data-probe-action="close"]') as HTMLButtonElement;
    closeBtn.click();
    expect(document.querySelector(".cm-t11-probe-panel")).toBeNull();
    expect(window.localStorage.getItem(CATAPULT_PROBE_ENABLED_KEY)).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(view.scrollDOM, "scrollTop")).toBe(false);
    expect((view as { _debugSkipAnchor?: boolean })._debugSkipAnchor).toBe(false);
    expect((globalThis as { __floralDisableP4?: boolean }).__floralDisableP4).toBe(false);
  });

  it("registers only one window keydown listener across multiple editors and targets only the focused one", () => {
    const addSpy = vi.spyOn(window, "addEventListener");
    const first = mountEditor("Editor 1\nLine 2");
    const second = mountEditor("Editor 2");

    const keydownAdds = addSpy.mock.calls.filter(([type]) => type === "keydown");
    expect(keydownAdds).toHaveLength(1);

    Object.defineProperty(first.view, "hasFocus", { get: () => true, configurable: true });
    Object.defineProperty(second.view, "hasFocus", { get: () => false, configurable: true });

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        metaKey: true,
        altKey: true,
        shiftKey: true,
        key: "D",
        code: "KeyD",
        bubbles: true,
      }),
    );

    const panels = document.querySelectorAll(".cm-t11-probe-panel");
    expect(panels).toHaveLength(1);
    expect(Object.prototype.hasOwnProperty.call(second.view.scrollDOM, "scrollTop")).toBe(false);
    expect((second.view as { _debugSkipAnchor?: boolean })._debugSkipAnchor).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(first.view.scrollDOM, "scrollTop")).toBe(true);
    expect(panels[0].textContent).toContain("lines:2");

    // Second shortcut closes the focused editor's single panel and resets flags.
    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        metaKey: true,
        altKey: true,
        shiftKey: true,
        key: "D",
        code: "KeyD",
        bubbles: true,
      }),
    );
    expect(document.querySelectorAll(".cm-t11-probe-panel")).toHaveLength(0);
    expect(Object.prototype.hasOwnProperty.call(first.view.scrollDOM, "scrollTop")).toBe(false);
  });
});
