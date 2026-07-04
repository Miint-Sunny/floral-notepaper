import type { Html, Image, Root } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { imgWidthStyle, isImageOnlyHtml, parseImgTag } from "./imageSizing";

/**
 * Narrow-allow for raw `<img>` HTML in the preview, mirroring the live editor: an html node that is
 * nothing but a single `<img …>` tag becomes a proper mdast `image` node — so it renders through the
 * normal image pipeline (react-markdown's URL sanitizing + our resolving img component) even when
 * `renderHtml` is OFF, while every other raw HTML node stays gated.
 *
 * This must happen at the REMARK (mdast) stage: it's the only place raw HTML still has provenance.
 * After rehype-raw merges the tree there is no way to tell user-authored HTML from markdown-generated
 * elements — a narrow rehype-sanitize schema strips the whole document (tried and reverted).
 *
 * A `style="width:Npx"` written by the resize handle is carried through `data.hProperties` as a
 * clean re-emitted width style (never the raw attribute value), so resized images keep their size in
 * the preview. Attributes beyond src/alt/title/width are dropped — this is a whitelist, not a parser.
 */
const remarkImgHtml: Plugin<[], Root> = () => (tree) => {
  visit(tree, "html", (node: Html, index, parent) => {
    if (!parent || index === undefined) return;
    if (!isImageOnlyHtml(node.value)) return;
    const info = parseImgTag(node.value);
    if (!info) return;
    const image: Image = {
      type: "image",
      url: info.src,
      alt: info.alt,
      title: info.title,
      position: node.position,
    };
    if (info.widthPx != null) {
      image.data = { hProperties: { style: imgWidthStyle(info.widthPx) } };
    }
    parent.children[index] = image;
  });
};

export default remarkImgHtml;
