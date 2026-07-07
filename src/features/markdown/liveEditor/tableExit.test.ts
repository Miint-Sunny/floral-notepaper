// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EditorState, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { TableWidget } from "./widgets";

// Integration test: mount a REAL EditorView with an editable TableWidget and fire a real Enter
// keydown, to verify the fix for "typing on the text line below a table gets absorbed as a new
// table row". The exit path (moveCellByRow → exitTableBelow → posAtDOM + syntaxTree + dispatch)
// touches NO layout API (coordsAtPos / getBoundingClientRect), so it runs faithfully under
// happy-dom. What this canNOT cover: the WKWebView caret / IME composition layer (real machine).

const TABLE = "| a | b |\n| - | - |\n| c | d |"; // header + 1 body row, the whole doc

// Minimal decoration field mirroring livePreview's editable-table branch: replace the Table node
// with a `block:true` editable TableWidget so its keydown handler is wired to a real view.
const editableTableField = StateField.define<DecorationSet>({
  create: build,
  update: (value, tr) => (tr.docChanged || tr.selection ? build(tr.state) : value),
  provide: (f) => EditorView.decorations.from(f),
});

function build(state: EditorState): DecorationSet {
  let deco = Decoration.none;
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== "Table") return;
      const from = state.doc.lineAt(node.from).from;
      const to = state.doc.lineAt(Math.min(node.to, state.doc.length)).to;
      deco = Decoration.set([
        Decoration.replace({
          widget: new TableWidget(state.doc.sliceString(from, to), from, 20, true),
          block: true,
        }).range(from, to),
      ]);
    },
  });
  return deco;
}

let view: EditorView;

beforeEach(() => {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  view = new EditorView({
    state: EditorState.create({
      doc: TABLE,
      extensions: [markdown({ base: markdownLanguage }), editableTableField],
    }),
    parent,
  });
});

afterEach(() => view.destroy());

/** Fire a real Enter keydown on the table's last editable cell (bubbles to the wrap listener). */
function pressEnterInLastCell(): void {
  const wrap = view.contentDOM.querySelector<HTMLElement>(".cm-md-table-wrap");
  if (!wrap) throw new Error("editable table widget did not render");
  const cells = wrap.querySelectorAll<HTMLElement>('td[contenteditable="true"]');
  const lastCell = cells[cells.length - 1];
  lastCell.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
  );
}

describe("table exit-below (Enter) leaves a blank separator", () => {
  it("renders an editable table widget in the mounted view", () => {
    expect(view.contentDOM.querySelector(".cm-md-table-wrap")).toBeTruthy();
  });

  it("Enter at the last row inserts TWO newlines (blank separator), caret past both", () => {
    pressEnterInLastCell();
    // A single "\n" would land the caret adjacent to the table (the bug); the fix inserts "\n\n".
    expect(view.state.doc.toString()).toBe(TABLE + "\n\n");
    expect(view.state.selection.main.head).toBe(TABLE.length + 2);
  });

  it("typing on the exited line parses as a Paragraph, not a new table row", () => {
    pressEnterInLastCell();
    const head = view.state.selection.main.head;
    // Simulate the keystroke that used to be absorbed.
    view.dispatch({ changes: { from: head, insert: "你" }, selection: { anchor: head + 1 } });

    const tree = syntaxTree(view.state);
    let node = tree.resolveInner(view.state.doc.length, -1);
    let insideTable = false;
    for (let n: typeof node | null = node; n; n = n.parent) {
      if (n.name === "Table") insideTable = true;
    }
    expect(insideTable).toBe(false);
    // Positive: the typed char is a Paragraph sitting after the table.
    node = tree.resolveInner(view.state.doc.length, -1);
    let paragraph: typeof node | null = node;
    while (paragraph && paragraph.name !== "Paragraph") paragraph = paragraph.parent;
    expect(paragraph?.name).toBe("Paragraph");
  });

  it("REGRESSION GUARD: a single trailing newline WOULD be absorbed (proves the test is real)", () => {
    // Not the code path — a direct construction showing why "\n" is wrong and "\n\n" is required.
    const single = EditorState.create({
      doc: TABLE + "\n你",
      extensions: [markdown({ base: markdownLanguage })],
    });
    const doubled = EditorState.create({
      doc: TABLE + "\n\n你",
      extensions: [markdown({ base: markdownLanguage })],
    });
    const inTable = (state: EditorState): boolean => {
      let n: ReturnType<typeof syntaxTree>["topNode"] | null = syntaxTree(state).resolveInner(
        state.doc.length,
        -1,
      );
      for (; n; n = n.parent) if (n.name === "Table") return true;
      return false;
    };
    expect(inTable(single)).toBe(true); // single \n → "你" absorbed as a table row (the bug)
    expect(inTable(doubled)).toBe(false); // double \n\n → "你" is a separate paragraph (the fix)
  });
});
