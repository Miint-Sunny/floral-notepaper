// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { livePreview } from "./livePreview";
import { armRevealFreeze, setRevealFrozen } from "./revealFreeze";

/**
 * S1 reveal-freeze tests. Two layers:
 *  - StateField level: with the freeze effect dispatched, selection moves must NOT change the
 *    reveal (image widget stays / active-block highlight stays); doc edits map positions; the
 *    unfreeze effect rebuilds once.
 *  - Event level: the real `armRevealFreeze` listeners with real PointerEvents and fake timers
 *    (pointerdown → frozen, pointerup + 100ms → unfrozen; double-click cancels the pending
 *    unfreeze; non-main button and table cells never freeze).
 */

const DOC = "para one\n\n![alt](a.png)\n\npara two";

let view: EditorView;

function mount(doc: string, activeBlock = false): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage }),
        livePreview({ resolveImageSrc: (src) => src, activeBlock }),
      ],
    }),
    parent,
  });
  return view;
}

afterEach(() => {
  view?.destroy();
  view = undefined as unknown as EditorView;
});

/** Position of the `![alt]` image line's start. */
const imgPos = () => view.state.doc.toString().indexOf("![alt]") + 1;
/** Whether the image currently renders as a widget (inactive) instead of raw source. */
const imgRendered = () => view.contentDOM.querySelector(".cm-md-image-wrap") !== null;

describe("StateField: freeze holds the reveal across selection moves", () => {
  it("sanity: without the freeze, moving the selection onto the image line reveals the source", () => {
    mount(DOC);
    view.dispatch({ selection: { anchor: 0 } }); // "para one" line — image inactive
    expect(imgRendered()).toBe(true);
    view.dispatch({ selection: { anchor: imgPos() } });
    expect(imgRendered()).toBe(false);
    view.dispatch({ selection: { anchor: 0 } });
    expect(imgRendered()).toBe(true);
  });

  it("frozen: a selection move onto the image line does NOT swap it to source", () => {
    mount(DOC);
    view.dispatch({ selection: { anchor: 0 } });
    view.dispatch({ effects: setRevealFrozen.of(true) });
    view.dispatch({ selection: { anchor: imgPos() } });
    expect(imgRendered()).toBe(true); // reveal held
  });

  it("frozen: a doc edit maps decorations; unfreeze rebuilds to the CURRENT selection", () => {
    mount(DOC);
    view.dispatch({ selection: { anchor: 0 } });
    view.dispatch({ effects: setRevealFrozen.of(true) });
    view.dispatch({ changes: { from: 0, insert: "x\n" } }); // shifts every line down one
    expect(imgRendered()).toBe(true); // mapped, not dropped
    view.dispatch({ selection: { anchor: imgPos() } });
    expect(imgRendered()).toBe(true); // still held
    view.dispatch({ effects: setRevealFrozen.of(false) });
    expect(imgRendered()).toBe(false); // one forced rebuild caught up
  });

  it("frozen: the active-block highlight stays on the OLD block", () => {
    mount(DOC, true);
    view.dispatch({ selection: { anchor: 0 } });
    const activeTexts = () =>
      Array.from(view.contentDOM.querySelectorAll(".cm-md-active-block"), (el) => el.textContent);
    expect(activeTexts()).toEqual(["para one"]);
    view.dispatch({ effects: setRevealFrozen.of(true) });
    view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf("para two") } });
    expect(activeTexts()).toEqual(["para one"]); // highlight did not follow the cursor
    view.dispatch({ effects: setRevealFrozen.of(false) });
    expect(activeTexts()).toEqual(["para two"]); // caught up on unfreeze
  });
});

/** happy-dom may lack PointerEvent — a MouseEvent typed "pointerdown" fires the same listeners. */
const PointerEventCtor = (globalThis.PointerEvent ?? MouseEvent) as typeof PointerEvent;
const pointer = (target: EventTarget, type: string, init: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEventCtor(type, { bubbles: true, cancelable: true, ...init }));

describe("events: armRevealFreeze freeze/unfreeze lifecycle", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  let dispose: (() => void) | null = null;
  afterEach(() => {
    dispose?.();
    dispose = null;
  });

  it("pointerdown freezes; pointerup + 100ms unfreezes and rebuilds", () => {
    mount(DOC);
    dispose = armRevealFreeze(view);
    view.dispatch({ selection: { anchor: 0 } });
    pointer(view.dom, "pointerdown", { button: 0 });
    view.dispatch({ selection: { anchor: imgPos() } });
    expect(imgRendered()).toBe(true); // frozen
    pointer(window, "pointerup");
    vi.advanceTimersByTime(99);
    expect(imgRendered()).toBe(true); // still within the 100ms window
    vi.advanceTimersByTime(1);
    expect(imgRendered()).toBe(false); // unfrozen + rebuilt
  });

  it("pointercancel also unfreezes after the delay", () => {
    mount(DOC);
    dispose = armRevealFreeze(view);
    view.dispatch({ selection: { anchor: 0 } });
    pointer(view.dom, "pointerdown", { button: 0 });
    view.dispatch({ selection: { anchor: imgPos() } });
    pointer(window, "pointercancel");
    vi.advanceTimersByTime(100);
    expect(imgRendered()).toBe(false);
  });

  it("a second pointerdown inside the window (double-click) cancels the pending unfreeze", () => {
    mount(DOC);
    dispose = armRevealFreeze(view);
    view.dispatch({ selection: { anchor: 0 } });
    pointer(view.dom, "pointerdown", { button: 0 });
    pointer(window, "pointerup"); // schedules unfreeze at t+100
    pointer(view.dom, "pointerdown", { button: 0 }); // double-click at t+50 — cancels it
    vi.advanceTimersByTime(200);
    view.dispatch({ selection: { anchor: imgPos() } });
    expect(imgRendered()).toBe(true); // still frozen
    pointer(window, "pointerup");
    vi.advanceTimersByTime(100);
    expect(imgRendered()).toBe(false); // the SECOND pointerup's timer unfroze it
  });

  it("non-main button never freezes", () => {
    mount(DOC);
    dispose = armRevealFreeze(view);
    view.dispatch({ selection: { anchor: 0 } });
    pointer(view.dom, "pointerdown", { button: 2 }); // right-click → context menu
    view.dispatch({ selection: { anchor: imgPos() } });
    expect(imgRendered()).toBe(false); // not frozen
  });

  it("a pointerdown inside a table widget never freezes (tables own their events)", () => {
    mount("| a | b |\n| - | - |\n| c | d |\n\n![alt](a.png)");
    dispose = armRevealFreeze(view);
    const cell = view.contentDOM.querySelector<HTMLElement>('[contenteditable="true"]');
    expect(cell).toBeTruthy();
    pointer(cell!, "pointerdown", { button: 0 });
    view.dispatch({ selection: { anchor: imgPos() } });
    expect(imgRendered()).toBe(false); // not frozen — reveal followed the selection
  });
});
