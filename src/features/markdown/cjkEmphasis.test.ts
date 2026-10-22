// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EditorState, type Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cjkFriendlyEmphasis } from "./liveEditor/cjkEmphasis";
import { MarkdownPreview } from "./MarkdownPreview";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("./Mermaid", () => ({
  Mermaid: (props: { chart: string }) =>
    createElement("div", { "data-testid": "mermaid" }, props.chart),
}));

/** Shared corpus expectations (P3): lezer (live) and react-markdown (preview) must BOTH produce
 *  exactly these strong/em texts — locks consistency AND the fix itself (a regression that made
 *  both sides drop bold would still be consistent, so the expected arrays matter). */
interface EmphasisResult {
  strong: string[];
  em: string[];
}

/** Node text with descendant `EmphasisMark` delimiter ranges punched out — lezer spans include
 *  the `**` marks as children while the content is the node's own span, and mdast positions
 *  cover only the content, so strip before comparing. */
function strippedText(node: SyntaxNode, doc: Text): string {
  const marks: Array<[number, number]> = [];
  const walk = (n: SyntaxNode) => {
    if (n.name === "EmphasisMark") marks.push([n.from, n.to]);
    else {
      let ch = n.firstChild;
      while (ch) {
        walk(ch);
        ch = ch.nextSibling;
      }
    }
  };
  let ch = node.firstChild;
  while (ch) {
    walk(ch);
    ch = ch.nextSibling;
  }
  marks.sort((a, b) => a[0] - b[0]);
  let out = "";
  let pos = node.from;
  for (const [from, to] of marks) {
    if (from > pos) out += doc.sliceString(pos, from);
    pos = Math.max(pos, to);
  }
  if (pos < node.to) out += doc.sliceString(pos, node.to);
  return out;
}

/** Parse via the SAME wiring LiveEditor uses (markdownLanguage + the CJK extension). */
function lezerEmph(text: string, cjk: boolean): EmphasisResult {
  const view = new EditorView({
    state: EditorState.create({
      doc: text,
      extensions: [
        markdown(
          cjk
            ? { base: markdownLanguage, extensions: cjkFriendlyEmphasis }
            : { base: markdownLanguage },
        ),
      ],
    }),
  });
  const strong: string[] = [];
  const em: string[] = [];
  syntaxTree(view.state).iterate({
    enter(ref) {
      const node = ref.node;
      if (node.name === "StrongEmphasis") strong.push(strippedText(node, view.state.doc));
      else if (node.name === "Emphasis") em.push(strippedText(node, view.state.doc));
    },
  });
  view.destroy();
  return { strong, em };
}

/** Render through the REAL MarkdownPreview pipeline (remarkGfm + remarkCjkFriendly). */
function previewEmph(text: string): EmphasisResult {
  return emphFromMarkup(renderToStaticMarkup(createElement(MarkdownPreview, { content: text })));
}

/** Pre-change preview behavior: bare react-markdown + remarkGfm, no CJK plugin. */
function previewBareEmph(text: string): EmphasisResult {
  return emphFromMarkup(
    renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm] }, text)),
  );
}

function emphFromMarkup(markup: string): EmphasisResult {
  document.body.innerHTML = markup;
  const texts = (tag: string) =>
    Array.from(document.querySelectorAll(tag), (el) => el.textContent ?? "");
  return { strong: texts("strong"), em: texts("em") };
}

const cjkCorpus: Array<Required<{ line: string } & EmphasisResult>> = [
  { line: "**限制：**硬链接", strong: ["限制："], em: [] }, // THE reported case (upstream #376)
  { line: "**限制**硬链接", strong: ["限制"], em: [] },
  { line: "**限制：** 硬链接", strong: ["限制："], em: [] }, // already worked before
  { line: "中文**：限制**", strong: ["：限制"], em: [] }, // opening-side mirror (stock fails)
  { line: "*斜体，*中文", strong: [], em: ["斜体，"] },
  { line: "**「引号」**后文", strong: ["「引号」"], em: [] },
  { line: "**English:**中文", strong: ["English:"], em: [] }, // ASCII punct + CJK follower
  { line: "中文**粗体**中文", strong: ["粗体"], em: [] },
  { line: "中国*china*中国", strong: [], em: ["china"] },
  { line: "**：限制**", strong: ["：限制"], em: [] }, // CJK punct right after opening
  { line: "***粗斜***体", strong: ["粗斜"], em: ["粗斜"] },
  { line: "`a **not** b`", strong: [], em: [] }, // code span wins
  { line: "[**bold** link](https://example.com)", strong: ["bold"], em: [] },
  { line: "\\*\\*转义\\*\\*", strong: [], em: [] },
  { line: "_中文_下划线", strong: [], em: [] }, // `_` stays intraword-blocked
];

describe("CJK 友好强调：即时(lezer) 与 预览(react-markdown) 一致", () => {
  for (const { line, strong, em } of cjkCorpus) {
    it(`「${line}」→ strong=${JSON.stringify(strong)} em=${JSON.stringify(em)}`, () => {
      expect(lezerEmph(line, true)).toEqual({ strong, em });
      expect(previewEmph(line)).toEqual({ strong, em });
    });
  }
});

const englishCorpus = [
  "**bold** text",
  "*emphasis* text",
  "a *b* c",
  "a**b**c",
  "**(paren)** x",
  "snake_case_word",
  "foo _bar_ baz",
  "**a** b",
  "**a**b**c**",
  "*nested **deep*** and back",
];

describe("纯英文解析与改动前完全一致（两侧各自对比）", () => {
  for (const line of englishCorpus) {
    it(`「${line}」`, () => {
      // lezer: with vs without the CJK extension must agree on pure-ASCII input.
      expect(lezerEmph(line, true)).toEqual(lezerEmph(line, false));
      // preview: MarkdownPreview (with plugin) vs bare react-markdown+gfm (pre-change behavior).
      expect(previewEmph(line)).toEqual(previewBareEmph(line));
    });
  }
});
