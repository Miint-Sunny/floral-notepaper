import { describe, expect, it } from "vitest";
import type { Html, Paragraph, Root } from "mdast";
import remarkImgHtml from "./remarkImgHtml";

const run = (tree: Root): Root => {
  // Plugin<[], Root> — calling the plugin returns the tree transformer.
  (remarkImgHtml as () => (tree: Root) => void)()(tree);
  return tree;
};

const html = (value: string): Html => ({ type: "html", value });

describe("remarkImgHtml", () => {
  it("converts a block-level img-only html node into an image node", () => {
    const tree: Root = { type: "root", children: [html('<img src="images/a.png" alt="猫">')] };
    run(tree);
    expect(tree.children[0]).toMatchObject({
      type: "image",
      url: "images/a.png",
      alt: "猫",
      title: null,
    });
  });

  it("converts an inline img html node inside a paragraph", () => {
    const para: Paragraph = {
      type: "paragraph",
      children: [{ type: "text", value: "看 " }, html('<img src="a.png">')],
    };
    const tree: Root = { type: "root", children: [para] };
    run(tree);
    expect(para.children[1]).toMatchObject({ type: "image", url: "a.png" });
  });

  it("carries a px width through hProperties as a clean re-emitted style", () => {
    const tree: Root = {
      type: "root",
      children: [html('<img src="a.png" style="width: 240px; border: 1px solid red">')],
    };
    run(tree);
    expect(tree.children[0]).toMatchObject({
      type: "image",
      data: { hProperties: { style: "width: 240px; max-width: 100%;" } },
    });
  });

  it("leaves non-img html nodes untouched (still gated behind renderHtml)", () => {
    const table = html("<table><tr><td>x</td></tr></table>");
    const withText = html('<img src="a.png"> trailing');
    const tree: Root = { type: "root", children: [table, withText] };
    run(tree);
    expect(tree.children[0]).toBe(table);
    expect(tree.children[1]).toBe(withText);
  });

  it("leaves an img without src untouched", () => {
    const node = html("<img alt=lonely>");
    const tree: Root = { type: "root", children: [node] };
    run(tree);
    expect(tree.children[0]).toBe(node);
  });
});
