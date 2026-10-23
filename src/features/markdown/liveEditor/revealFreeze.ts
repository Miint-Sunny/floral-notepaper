import { StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/**
 * S1「点击期间冻结揭示」（live-editor-v2 P5）。指针按下会引起选区变化 → livePreview 按新
 * 选区重建装饰 → 光标所在行/块当场还原成源码，行高在指针下面变化：点图片行旁空白、代码块
 * /表格边缘时落点会跑偏；同一机制也让 WebKit 在焦点提交时把光标吸到行首。做法照
 * atomic-editor（MIT）：pointerdown 起冻结「揭示」，pointerup 后约 100ms 再按新选区重建。
 *
 * 冻结/解冻经 `setRevealFrozen` StateEffect 派发进 livePreview 的装饰 StateField（门控写法
 * 照 IME composition gate：冻结期间只 `value.map(tr.changes)`，文档变更照常映射不丢）。
 */
export const setRevealFrozen = StateEffect.define<boolean>();

/** How long after pointerup the reveal stays frozen before rebuilding once (atomic-editor's
 *  ~100ms: past the click's selection/measure work, before the user perceives a lag). */
export const REVEAL_UNFREEZE_DELAY_MS = 100;

/**
 * Wire the pointer-driven freeze onto an editor. Capture-phase `pointerdown` on `view.dom` (runs
 * before CM6's own mouse handling), main button only. `pointerup` / `pointercancel` (window-level,
 * so a drag released outside the editor still ends the freeze) schedule the unfreeze + one forced
 * rebuild. A second pointerdown inside the window (double-click) cancels the pending unfreeze and
 * keeps the reveal frozen until its own pointerup. Table widgets are skipped — they own their
 * events (editable cells keep their caret; the read-only swap-to-source handler sets its own
 * selection). Returns a disposer that removes the listeners and clears the pending timer.
 */
export function armRevealFreeze(view: EditorView): () => void {
  let frozen = false;
  let unfreezeTimer: ReturnType<typeof setTimeout> | null = null;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const target = event.target as Element | null;
    if (target?.closest?.(".cm-md-table-wrap")) return; // the table widget handles its own events
    if (unfreezeTimer !== null) {
      clearTimeout(unfreezeTimer); // double-click: stay frozen past the first pointerup
      unfreezeTimer = null;
    }
    if (!frozen) {
      frozen = true;
      view.dispatch({ effects: setRevealFrozen.of(true) });
    }
  };
  const onPointerEnd = () => {
    if (!frozen || unfreezeTimer !== null) return;
    unfreezeTimer = setTimeout(() => {
      unfreezeTimer = null;
      if (!frozen) return;
      frozen = false;
      // The `false` effect both clears the freeze and forces one rebuild in livePreview's field,
      // so the reveal catches up with whatever selection moved while it was frozen.
      view.dispatch({ effects: setRevealFrozen.of(false) });
    }, REVEAL_UNFREEZE_DELAY_MS);
  };

  view.dom.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("pointerup", onPointerEnd, true);
  window.addEventListener("pointercancel", onPointerEnd, true);
  return () => {
    if (unfreezeTimer !== null) clearTimeout(unfreezeTimer);
    view.dom.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("pointerup", onPointerEnd, true);
    window.removeEventListener("pointercancel", onPointerEnd, true);
  };
}
