import type { EditorView } from "@codemirror/view";

export const CATAPULT_PROBE_ENABLED_KEY = "floral.debug.catapultProbe";
export const CATAPULT_PROBE_SKIP_ANCHOR_KEY = "floral.debug.skipAnchorInGuard";
export const CATAPULT_PROBE_DISABLE_P4_KEY = "floral.debug.disableP4";

const MAX_EVENTS = 12;
const CLICK_SAMPLE_WINDOW_MS = 2000;

interface ProbeOracle {
  lineHeight: number;
  refresh: (...args: unknown[]) => boolean;
}

interface ProbeView extends EditorView {
  _noClickScroll?: boolean;
  _onAnchorCorrect?: (diff: number) => void;
  _debugSkipAnchor?: boolean;
  viewState: {
    heightOracle: ProbeOracle;
  };
}

interface ProbeGlobals {
  __floralDisableP4?: boolean;
}

interface ProbeEvent {
  kind: "scrollTop" | "cm-gap" | "refresh" | "anchor" | "wheel" | "click";
  t: number;
  summary: string;
  detail: Record<string, unknown>;
}

interface ClickSummary {
  maxDev: number | null;
  lost: boolean;
  frames: number;
  stBefore: number;
  stAfter: number;
  headBefore: number;
  headAfter: number;
  lineAfter: number;
  colAfter: number;
  hasFocusBefore: boolean;
  hasFocusAfter: boolean;
  targetClass: string;
  refreshes: number;
  anchors: number;
  scrollWrites: number;
}

function safeStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function readFlag(key: string): boolean {
  return safeStorage()?.getItem(key) === "1";
}

function writeFlag(key: string, on: boolean): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    if (on) storage.setItem(key, "1");
    else storage.removeItem(key);
  } catch {
    // ignore storage failures
  }
}

function hasVersionInUA(): boolean {
  return typeof navigator !== "undefined" && /Version\//.test(navigator.userAgent);
}

interface ProbeEntry {
  view: EditorView;
  isActive: () => boolean;
  activate: () => void;
  deactivate: () => void;
  lastFocusedAt: number;
}

const probeEntries = new Set<ProbeEntry>();
let activeEntry: ProbeEntry | null = null;
let moduleKeydownBound = false;
let focusSeq = 0;

function pickShortcutTarget(): ProbeEntry | null {
  const connected = [...probeEntries].filter((entry) => entry.view.dom.isConnected);
  if (connected.length === 0) return null;
  const focused = connected.find((entry) => entry.view.hasFocus);
  if (focused) return focused;
  if (activeEntry && activeEntry.view.dom.isConnected) return activeEntry;
  let fallback = connected[connected.length - 1];
  for (const entry of connected) {
    if (entry.lastFocusedAt > fallback.lastFocusedAt) fallback = entry;
  }
  return fallback;
}

function onModuleShortcut(event: KeyboardEvent): void {
  const mod = event.metaKey || event.ctrlKey;
  if (!mod || !event.altKey || !event.shiftKey) return;
  if (event.code !== "KeyD" && event.key.toLowerCase() !== "d") return;
  const target = pickShortcutTarget();
  if (!target) return;
  event.preventDefault();
  if (target.isActive()) {
    writeFlag(CATAPULT_PROBE_ENABLED_KEY, false);
    target.deactivate();
  } else {
    writeFlag(CATAPULT_PROBE_ENABLED_KEY, true);
    target.activate();
  }
}

/**
 * Attaches an opt-in, default-off real-device diagnostic overlay (`Cmd+Option+Shift+D` /
 * `Ctrl+Alt+Shift+D`, or `localStorage["floral.debug.catapultProbe"] === "1"`). When inactive it
 * adds zero DOM nodes, zero property overrides, and zero per-frame work, keeping only a single
 * module-level `keydown` shortcut listener (plus `focusin` per mounted view) that targets the
 * currently focused editor. When active it monitors `scrollTop` writes (with stack), `.cm-gap`
 * mutations, `HeightOracle.refresh()`, `_onAnchorCorrect()`, guard-window wheel behavior, and
 * exposes runtime A/B switches for anchor compensation (`_debugSkipAnchor`) and P4
 * (`__floralDisableP4`).
 */
export function attachCatapultProbe(view: EditorView): () => void {
  const pView = view as ProbeView;
  const globals = globalThis as unknown as ProbeGlobals;

  let active = false;
  let teardownActive: (() => void) | null = null;
  let entry: ProbeEntry;

  const activate = () => {
    if (active) return;
    if (activeEntry && activeEntry !== entry) {
      activeEntry.deactivate();
    }
    active = true;
    activeEntry = entry;

    let skipAnchor = readFlag(CATAPULT_PROBE_SKIP_ANCHOR_KEY);
    let disableP4 = readFlag(CATAPULT_PROBE_DISABLE_P4_KEY);
    pView._debugSkipAnchor = skipAnchor;
    globals.__floralDisableP4 = disableP4;

    const events: ProbeEvent[] = [];
    let lastClick: ClickSummary | null = null;
    let clickT0 = 0;
    let clickActiveAt = 0;
    let rafId = 0;
    let clickRefreshes = 0;
    let clickAnchors = 0;
    let clickScrollWrites = 0;
    const wheelTimers = new Set<number>();

    const panel = document.createElement("div");
    panel.className = "cm-t11-probe-panel";
    panel.style.cssText = [
      "position:fixed",
      "right:10px",
      "bottom:10px",
      "z-index:99999",
      "width:430px",
      "max-width:calc(100vw - 20px)",
      "background:rgba(15,20,17,0.92)",
      "color:#d1fae5",
      "border:1px solid rgba(110,231,183,0.45)",
      "border-radius:8px",
      "padding:8px 10px",
      "font:11px/1.4 ui-monospace,SFMono-Regular,Menlo,monospace",
      "box-shadow:0 8px 24px rgba(0,0,0,0.35)",
      "user-select:text",
    ].join(";");

    const header = document.createElement("div");
    header.style.cssText =
      "display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;";
    const title = document.createElement("strong");
    title.textContent = "T11 弹射探针 (Cmd+Opt+Shift+D)";
    title.style.color = "#6ee7b7";
    const btnGroup = document.createElement("div");
    btnGroup.style.cssText = "display:flex;gap:4px;";

    const makeBtn = (label: string, attr?: Record<string, string>) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = label;
      btn.style.cssText =
        "background:rgba(255,255,255,0.08);color:#ecfdf5;border:1px solid rgba(255,255,255,0.2);border-radius:4px;padding:2px 6px;font:inherit;cursor:pointer;";
      if (attr) {
        for (const [k, v] of Object.entries(attr)) btn.setAttribute(k, v);
      }
      // Keep editor focus intact when pressing probe controls.
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });
      return btn;
    };

    const copyBtn = makeBtn("复制 JSON", { "data-probe-action": "copy" });
    const clearBtn = makeBtn("清空", { "data-probe-action": "clear" });
    const closeBtn = makeBtn("关闭", { "data-probe-action": "close" });
    btnGroup.append(copyBtn, clearBtn, closeBtn);
    header.append(title, btnGroup);

    const abRow = document.createElement("div");
    abRow.style.cssText = "display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap;";
    const anchorBtn = makeBtn("", { "data-probe-toggle": "anchor" });
    const p4Btn = makeBtn("", { "data-probe-toggle": "p4" });
    abRow.append(anchorBtn, p4Btn);

    const statusEl = document.createElement("div");
    statusEl.className = "cm-t11-probe-status";
    statusEl.style.cssText =
      "white-space:pre-wrap;color:#a7f3d0;margin-bottom:6px;border-top:1px solid rgba(255,255,255,0.12);padding-top:5px;";

    const logEl = document.createElement("div");
    logEl.className = "cm-t11-probe-log";
    logEl.style.cssText =
      "max-height:170px;overflow:auto;white-space:pre-wrap;color:#e5e7eb;border-top:1px solid rgba(255,255,255,0.12);padding-top:5px;font-size:10.5px;";

    panel.append(header, abRow, statusEl, logEl);
    document.body.appendChild(panel);

    const render = () => {
      anchorBtn.textContent = `锚点补偿: ${skipAnchor ? "关(旧)" : "开"}`;
      anchorBtn.style.borderColor = skipAnchor ? "#f87171" : "#34d399";
      p4Btn.textContent = `P4 兜底: ${disableP4 ? "关(noP4)" : "开"}`;
      p4Btn.style.borderColor = disableP4 ? "#f87171" : "#34d399";

      const lh = pView.viewState?.heightOracle?.lineHeight ?? 0;
      const st = Math.round(view.scrollDOM.scrollTop);
      const head = view.state.selection.main.head;
      const line = view.state.doc.lineAt(head);
      const clickInfo = lastClick
        ? `dev:${lastClick.maxDev ?? "-"}px lost:${lastClick.lost} f:${lastClick.frames} ` +
          `st:${lastClick.stBefore}->${lastClick.stAfter} L${lastClick.lineAfter}:C${lastClick.colAfter} ` +
          `foc:${lastClick.hasFocusBefore}->${lastClick.hasFocusAfter} ref:${lastClick.refreshes} anc:${lastClick.anchors} wr:${lastClick.scrollWrites}`
        : "尚未点击（点击正文/代码块/表格/图片后约2秒更新）";
      statusEl.textContent =
        `UA Version/:${hasVersionInUA() ? "有" : "无(WKWebView)"} | lh:${lh.toFixed(2)} | lines:${view.state.doc.lines} | st:${st} | L${line.number}:C${head - line.from} | foc:${view.hasFocus}\n` +
        clickInfo;
      logEl.textContent = events
        .slice(-MAX_EVENTS)
        .map((ev) => `[+${ev.t}ms ${ev.kind}] ${ev.summary}`)
        .join("\n");
    };

    const pushEvent = (
      kind: ProbeEvent["kind"],
      summary: string,
      detail: Record<string, unknown>,
    ) => {
      const t = clickT0 ? Math.round(performance.now() - clickT0) : 0;
      events.push({ kind, t, summary, detail });
      if (events.length > 60) events.splice(0, events.length - 60);
      render();
    };

    anchorBtn.addEventListener("click", () => {
      skipAnchor = !skipAnchor;
      writeFlag(CATAPULT_PROBE_SKIP_ANCHOR_KEY, skipAnchor);
      pView._debugSkipAnchor = skipAnchor;
      render();
    });

    p4Btn.addEventListener("click", () => {
      disableP4 = !disableP4;
      writeFlag(CATAPULT_PROBE_DISABLE_P4_KEY, disableP4);
      globals.__floralDisableP4 = disableP4;
      render();
    });

    clearBtn.addEventListener("click", () => {
      events.length = 0;
      lastClick = null;
      render();
    });

    copyBtn.addEventListener("click", () => {
      const dump = JSON.stringify(
        {
          ua: typeof navigator !== "undefined" ? navigator.userAgent : "",
          hasVersionInUA: hasVersionInUA(),
          lineHeight: +(pView.viewState?.heightOracle?.lineHeight ?? 0).toFixed(2),
          docLines: view.state.doc.lines,
          flags: { skipAnchorInGuard: skipAnchor, disableP4 },
          lastClick,
          events,
        },
        null,
        2,
      );
      const prevLabel = copyBtn.textContent;
      const done = (ok: boolean) => {
        copyBtn.textContent = ok ? "已复制" : "已输出日志";
        window.setTimeout(() => {
          if (active) copyBtn.textContent = prevLabel;
        }, 1200);
      };
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(dump).then(
          () => done(true),
          () => {
            console.info("[T11-PROBE-JSON]", dump);
            done(false);
          },
        );
      } else {
        console.info("[T11-PROBE-JSON]", dump);
        done(false);
      }
    });

    closeBtn.addEventListener("click", () => {
      writeFlag(CATAPULT_PROBE_ENABLED_KEY, false);
      deactivate();
    });

    // 1) Wrap HeightOracle.refresh
    const oracle = pView.viewState?.heightOracle;
    const origRefresh = oracle?.refresh;
    if (oracle && origRefresh) {
      oracle.refresh = (...args: unknown[]) => {
        const before = oracle.lineHeight;
        const changed = origRefresh.apply(oracle, args);
        if (changed) {
          clickRefreshes++;
          pushEvent(
            "refresh",
            `${before.toFixed(2)} -> ${oracle.lineHeight.toFixed(2)} guard=${!!pView._noClickScroll}`,
            {
              before: +before.toFixed(2),
              after: +oracle.lineHeight.toFixed(2),
              guard: !!pView._noClickScroll,
            },
          );
        }
        return changed;
      };
    }

    // 2) Wrap _onAnchorCorrect
    const origAnchor = pView._onAnchorCorrect;
    pView._onAnchorCorrect = (diff: number) => {
      clickAnchors++;
      pushEvent("anchor", `diff=${diff.toFixed(1)}px`, { diff: +diff.toFixed(2) });
      origAnchor?.(diff);
    };

    // 3) Intercept scrollTop writes (>1px)
    const proto = typeof HTMLElement !== "undefined" ? HTMLElement.prototype : Element.prototype;
    const stDesc =
      Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop") ??
      Object.getOwnPropertyDescriptor(proto, "scrollTop");
    const hasOwnSt = Object.prototype.hasOwnProperty.call(view.scrollDOM, "scrollTop");
    if (stDesc?.get && stDesc?.set && !hasOwnSt) {
      Object.defineProperty(view.scrollDOM, "scrollTop", {
        configurable: true,
        get() {
          return stDesc.get!.call(this);
        },
        set(val: number) {
          const prev = stDesc.get!.call(this);
          if (Math.abs(val - prev) > 1) {
            clickScrollWrites++;
            const stack = (new Error().stack || "")
              .split("\n")
              .slice(1, 4)
              .map((s) => s.trim());
            pushEvent(
              "scrollTop",
              `${prev.toFixed(1)} -> ${val.toFixed(1)} (Δ${(val - prev).toFixed(1)})`,
              {
                prev: +prev.toFixed(1),
                next: +val.toFixed(1),
                delta: +(val - prev).toFixed(1),
                stack,
              },
            );
          }
          stDesc.set!.call(this, val);
        },
      });
    }

    // 4) Observe .cm-gap height mutations
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        if (m.target instanceof HTMLElement && m.target.classList.contains("cm-gap")) {
          pushEvent("cm-gap", `height=${m.target.style.height}`, { height: m.target.style.height });
        }
      }
    });
    mo.observe(view.contentDOM, {
      attributes: true,
      subtree: true,
      attributeFilter: ["style"],
    });

    // 5) Track clicks over 2000ms via rAF
    const lineTopAt = (pos: number): number | null => {
      try {
        const { node } = view.domAtPos(pos);
        const el = ((node.nodeType === 1 ? node : node.parentElement) as Element | null)?.closest(
          ".cm-line",
        );
        return el && el.isConnected ? Math.round(el.getBoundingClientRect().top) : null;
      } catch {
        return null;
      }
    };

    const onMouseDown = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.(".cm-t11-probe-panel")) return;
      if (rafId) cancelAnimationFrame(rafId);
      clickT0 = performance.now();
      clickActiveAt = clickT0;
      clickRefreshes = 0;
      clickAnchors = 0;
      clickScrollWrites = 0;

      const hasFocusBefore = view.hasFocus;
      const headBefore = view.state.selection.main.head;
      const stBefore = Math.round(view.scrollDOM.scrollTop);
      const targetClass =
        (event.target as HTMLElement | null)?.className?.toString().slice(0, 60) || "";

      const scRect = view.scrollDOM.getBoundingClientRect();
      const lines = [...view.contentDOM.children]
        .filter(
          (l): l is HTMLElement =>
            l.classList.contains("cm-line") && (l.textContent?.length ?? 0) > 20,
        )
        .map((l) => ({ l, top: l.getBoundingClientRect().top }))
        .filter(
          (x) =>
            x.top > scRect.top + scRect.height * 0.25 && x.top < scRect.top + scRect.height * 0.85,
        );
      const refItem = lines[lines.length - 1];
      let refPos: number | null = null;
      let refTop: number | null = null;
      if (refItem) {
        try {
          refPos = Math.min(view.state.doc.length, view.posAtDOM(refItem.l) + 5);
          refTop = Math.round(refItem.top);
        } catch {
          refPos = null;
        }
      }

      const frames: Array<{ top: number | null }> = [];
      const tick = () => {
        if (!active) return;
        const dt = Math.round(performance.now() - clickT0);
        frames.push({ top: refPos != null ? lineTopAt(refPos) : null });
        if (dt < CLICK_SAMPLE_WINDOW_MS) {
          rafId = requestAnimationFrame(tick);
          return;
        }
        rafId = 0;
        const tops = frames.map((f) => f.top).filter((t): t is number => t !== null);
        const maxDev =
          tops.length && refTop != null ? Math.max(...tops.map((t) => Math.abs(t - refTop))) : null;
        const lost = refPos != null && frames.some((f) => f.top === null);
        const headAfter = view.state.selection.main.head;
        const lineAfter = view.state.doc.lineAt(headAfter);
        lastClick = {
          maxDev,
          lost,
          frames: frames.length,
          stBefore,
          stAfter: Math.round(view.scrollDOM.scrollTop),
          headBefore,
          headAfter,
          lineAfter: lineAfter.number,
          colAfter: headAfter - lineAfter.from,
          hasFocusBefore,
          hasFocusAfter: view.hasFocus,
          targetClass,
          refreshes: clickRefreshes,
          anchors: clickAnchors,
          scrollWrites: clickScrollWrites,
        };
        pushEvent(
          "click",
          `dev=${maxDev ?? "-"} lost=${lost} L${lineAfter.number}:C${lastClick.colAfter} foc=${hasFocusBefore}->${view.hasFocus}`,
          { ...lastClick },
        );
      };
      rafId = requestAnimationFrame(tick);
    };

    // 6) Monitor wheel events inside the 1500ms guard window
    const onWheel = (event: WheelEvent) => {
      if (!clickActiveAt) return;
      const tSinceClick = Math.round(performance.now() - clickActiveAt);
      if (tSinceClick > 1600) return;
      const stBefore = Math.round(view.scrollDOM.scrollTop);
      const guard = !!pView._noClickScroll;
      const timer = window.setTimeout(() => {
        wheelTimers.delete(timer);
        if (!active) return;
        const stAfter = Math.round(view.scrollDOM.scrollTop);
        pushEvent(
          "wheel",
          `@${tSinceClick}ms dy=${Math.round(event.deltaY)} guard=${guard} st:${stBefore}->${stAfter}`,
          { tSinceClick, deltaY: Math.round(event.deltaY), guard, stBefore, stAfter },
        );
      }, 200);
      wheelTimers.add(timer);
    };

    view.scrollDOM.addEventListener("mousedown", onMouseDown, true);
    view.scrollDOM.addEventListener("wheel", onWheel, { passive: true, capture: true });
    render();

    teardownActive = () => {
      active = false;
      if (activeEntry === entry) activeEntry = null;
      if (rafId) cancelAnimationFrame(rafId);
      for (const timer of wheelTimers) window.clearTimeout(timer);
      wheelTimers.clear();
      view.scrollDOM.removeEventListener("mousedown", onMouseDown, true);
      view.scrollDOM.removeEventListener("wheel", onWheel, true);
      mo.disconnect();
      if (oracle && origRefresh) oracle.refresh = origRefresh;
      pView._onAnchorCorrect = origAnchor;
      if (!hasOwnSt && Object.prototype.hasOwnProperty.call(view.scrollDOM, "scrollTop")) {
        delete (view.scrollDOM as unknown as { scrollTop?: number }).scrollTop;
      }
      pView._debugSkipAnchor = false;
      globals.__floralDisableP4 = false;
      panel.remove();
      teardownActive = null;
    };
  };

  const deactivate = () => {
    teardownActive?.();
  };

  entry = {
    view,
    isActive: () => active,
    activate,
    deactivate,
    lastFocusedAt: view.hasFocus ? ++focusSeq : 0,
  };

  const onFocusIn = () => {
    entry.lastFocusedAt = ++focusSeq;
  };
  view.dom.addEventListener("focusin", onFocusIn, true);
  probeEntries.add(entry);
  if (!moduleKeydownBound) {
    window.addEventListener("keydown", onModuleShortcut, true);
    moduleKeydownBound = true;
  }

  if (readFlag(CATAPULT_PROBE_ENABLED_KEY) && !activeEntry) {
    activate();
  }

  return () => {
    view.dom.removeEventListener("focusin", onFocusIn, true);
    deactivate();
    probeEntries.delete(entry);
    if (probeEntries.size === 0 && moduleKeydownBound) {
      window.removeEventListener("keydown", onModuleShortcut, true);
      moduleKeydownBound = false;
    }
  };
}
