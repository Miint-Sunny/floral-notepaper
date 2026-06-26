import type { EditorView } from "@codemirror/view";
import {
  deleteColumn,
  deleteRow,
  emptyTableSource,
  insertColumn,
  insertRow,
  parseTableModel,
  serializeTable,
  setColumnAlign,
  type TableAlign,
  type TableModel,
} from "./tableModel";
import { findTableWrap, focusCellEnd, tableRangeAt } from "./widgets";

/**
 * Bridges the React right-click menu to an editable live-mode table. The menu (eager bundle, no CM6
 * access) fires a CustomEvent on the clicked cell; LiveEditor catches it and calls these with the
 * cell + its own `view`. Each command resolves the cell context, transforms the parsed model,
 * re-serializes (byte fidelity locked by tableModel's fuzz suite) and replaces the table's source
 * range, then restores contenteditable focus to the cell the user would expect after CM6 re-renders.
 */
export interface TableCellContext {
  view: EditorView;
  /** Source range of the table, captured at right-click time. */
  from: number;
  to: number;
  /** -1 = header row, else 0-based body row. */
  bodyRow: number;
  /** 0-based column of the clicked cell. */
  col: number;
  /** Column count + body-row count, for the menu's disabled states. */
  cols: number;
  bodyRows: number;
}

const CELL_SELECTOR =
  '.cm-md-table-wrap th[contenteditable="true"], .cm-md-table-wrap td[contenteditable="true"]';

/** If `target` is inside an editable table cell, resolve its table + cell coordinates. The `view`
 *  is passed in by the caller (LiveEditor owns it). Do NOT use `EditorView.findFromDOM(wrap)` here:
 *  findFromDOM looks for `.cm-content` *inside* the node it's given, but `wrap` is a widget node
 *  *inside* cm-content → it returns null, which silently killed every right-click table command
 *  (rows were masked by the Tab fallback; columns had no fallback → "can't add columns"). */
export function getTableCellContext(
  target: HTMLElement,
  view: EditorView,
): TableCellContext | null {
  const cell = target.closest<HTMLElement>(CELL_SELECTOR);
  const wrap = cell?.closest<HTMLElement>(".cm-md-table-wrap");
  if (!cell || !wrap) return null;
  const range = tableRangeAt(view, view.posAtDOM(wrap));
  if (!range) return null;
  const model = parseTableModel(view.state.doc.sliceString(range.from, range.to));
  if (!model) return null;
  const row = cell.parentElement;
  if (!row) return null;
  const col = Array.from(row.children).indexOf(cell);
  const isHeader = cell.tagName === "TH";
  const bodyRow = isHeader ? -1 : Array.from(row.parentElement?.children ?? []).indexOf(row);
  return {
    view,
    from: range.from,
    to: range.to,
    bodyRow,
    col,
    cols: model.header.length,
    bodyRows: model.rows.length,
  };
}

function applyTransform(
  ctx: TableCellContext,
  transform: (m: TableModel) => TableModel,
  focusRow: number,
  focusCol: number,
): void {
  const { view } = ctx;
  // Recompute the range now (defensive: nothing edits between right-click and menu click, but the
  // widget may have re-rendered, shifting DOM identity).
  const range = tableRangeAt(view, ctx.from) ?? { from: ctx.from, to: ctx.to };
  const source = view.state.doc.sliceString(range.from, range.to);
  const model = parseTableModel(source);
  if (!model) return;
  const next = serializeTable(transform(model));
  const tableFrom = range.from;
  if (next !== source) {
    view.dispatch({
      changes: { from: range.from, to: range.to, insert: next },
      userEvent: "input",
    });
  }
  restoreCellFocus(view, tableFrom, focusRow, focusCol);
}

/** Focus the cell at (row, col) — row < 0 = header — after the widget (re)renders. */
function restoreCellFocus(view: EditorView, tableFrom: number, row: number, col: number): void {
  const focus = (): boolean => {
    const w = findTableWrap(view, tableFrom);
    if (!w) return false;
    const cell =
      row < 0
        ? w.querySelectorAll<HTMLElement>("thead th")[col]
        : w.querySelectorAll<HTMLElement>("tbody tr")[row]?.querySelectorAll<HTMLElement>("td")[
            col
          ];
    if (cell) {
      focusCellEnd(cell);
      return true;
    }
    return false;
  };
  if (!focus()) requestAnimationFrame(() => requestAnimationFrame(focus));
}

export function insertRowAbove(ctx: TableCellContext): void {
  const at = Math.max(0, ctx.bodyRow); // header click → "above" = top of body
  applyTransform(ctx, (m) => insertRow(m, at), at, ctx.col);
}
export function insertRowBelow(ctx: TableCellContext): void {
  const at = ctx.bodyRow + 1; // header (-1) → 0
  applyTransform(ctx, (m) => insertRow(m, at), at, ctx.col);
}
export function insertColLeft(ctx: TableCellContext): void {
  applyTransform(ctx, (m) => insertColumn(m, ctx.col), ctx.bodyRow, ctx.col);
}
export function insertColRight(ctx: TableCellContext): void {
  applyTransform(ctx, (m) => insertColumn(m, ctx.col + 1), ctx.bodyRow, ctx.col + 1);
}
export function removeRow(ctx: TableCellContext): void {
  if (ctx.bodyRow < 0) return; // the header row is structural, never deleted
  applyTransform(ctx, (m) => deleteRow(m, ctx.bodyRow), Math.max(-1, ctx.bodyRow - 1), ctx.col);
}
export function removeColumn(ctx: TableCellContext): void {
  if (ctx.cols <= 1) return; // keep at least one column
  applyTransform(ctx, (m) => deleteColumn(m, ctx.col), ctx.bodyRow, Math.max(0, ctx.col - 1));
}
export function alignColumn(ctx: TableCellContext, align: TableAlign): void {
  applyTransform(ctx, (m) => setColumnAlign(m, ctx.col, align), ctx.bodyRow, ctx.col);
}

/** Remove the whole table (its source range → empty, leaving a blank line). */
export function removeTable(ctx: TableCellContext): void {
  const { view } = ctx;
  const range = tableRangeAt(view, ctx.from) ?? { from: ctx.from, to: ctx.to };
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: "" },
    selection: { anchor: range.from },
    userEvent: "delete",
  });
  view.focus();
}

/** The table-op command names the right-click menu fires via CustomEvent (decoupled from CM6). */
export type TableCommand =
  | "insertRowAbove"
  | "insertRowBelow"
  | "insertColLeft"
  | "insertColRight"
  | "deleteRow"
  | "deleteColumn"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "deleteTable";

/** Run a table command against the resolved cell context. */
export function runTableCommand(ctx: TableCellContext, command: TableCommand): void {
  switch (command) {
    case "insertRowAbove":
      return insertRowAbove(ctx);
    case "insertRowBelow":
      return insertRowBelow(ctx);
    case "insertColLeft":
      return insertColLeft(ctx);
    case "insertColRight":
      return insertColRight(ctx);
    case "deleteRow":
      return removeRow(ctx);
    case "deleteColumn":
      return removeColumn(ctx);
    case "alignLeft":
      return alignColumn(ctx, "left");
    case "alignCenter":
      return alignColumn(ctx, "center");
    case "alignRight":
      return alignColumn(ctx, "right");
    case "deleteTable":
      return removeTable(ctx);
  }
}

/** Insert a fresh 2×2 editable table (on its own lines) at `pos` (or the cursor) + focus cell 1. */
export function insertTableAtCursor(view: EditorView, pos?: number): void {
  const doc = view.state.doc;
  const at = pos != null ? Math.min(Math.max(pos, 0), doc.length) : view.state.selection.main.head;
  const before = at > 0 ? doc.sliceString(at - 1, at) : "";
  const lead = at > 0 && before !== "\n" ? "\n" : "";
  const text = lead + emptyTableSource() + "\n";
  const tableFrom = at + lead.length;
  view.dispatch({ changes: { from: at, insert: text }, userEvent: "input" });
  restoreCellFocus(view, tableFrom, -1, 0);
}
