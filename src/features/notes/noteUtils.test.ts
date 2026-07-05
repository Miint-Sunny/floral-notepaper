import { describe, expect, it } from "vitest";
import {
  buildPreview,
  countNoteChars,
  filterNotes,
  getDisplayTitle,
  groupNotesByCategory,
} from "./noteUtils";
import type { NoteMetadata } from "./types";

const notes: NoteMetadata[] = [
  {
    id: "1",
    title: "读书笔记",
    fileName: "1.md",
    category: "",
    createdAt: "2026-04-28T01:00:00Z",
    updatedAt: "2026-04-28T01:00:00Z",
    wordCount: 20,
    preview: "关于月亮与六便士",
    sortOrder: 0,
  },
  {
    id: "2",
    title: "",
    fileName: "2.md",
    category: "日常",
    createdAt: "2026-04-28T02:00:00Z",
    updatedAt: "2026-04-28T02:00:00Z",
    wordCount: 12,
    preview: "周末采购清单",
    sortOrder: 0,
  },
];

describe("note utilities", () => {
  it("uses title, preview, then untitled fallback for display title", () => {
    expect(getDisplayTitle(notes[0])).toBe("读书笔记");
    expect(getDisplayTitle(notes[1])).toBe("周末采购清单");
    expect(getDisplayTitle({ ...notes[1], preview: "" })).toBe("无标题笔记");
  });

  it("builds compact previews and counts non-whitespace characters", () => {
    const content = "# 标题\n\n正文 第一行\n第二行";

    expect(buildPreview(content)).toBe("# 标题 正文 第一行 第二行");
    expect(countNoteChars(content)).toBe(11);
  });

  it("filters notes by title, preview, or file name without case sensitivity", () => {
    expect(filterNotes(notes, "读书").map((note) => note.id)).toEqual(["1"]);
    expect(filterNotes(notes, "采购").map((note) => note.id)).toEqual(["2"]);
    expect(filterNotes(notes, "2.MD").map((note) => note.id)).toEqual(["2"]);
    expect(filterNotes(notes, "   ").map((note) => note.id)).toEqual(["1", "2"]);
  });

  it("includes empty categories from allCategories list", () => {
    const groups = groupNotesByCategory(notes, ["日常", "工作"]);
    const categoryNames = groups.map((g) => g.category);
    expect(categoryNames).toContain("工作");
    const workGroup = groups.find((g) => g.category === "工作");
    expect(workGroup?.notes).toEqual([]);
  });

  it("manual mode sorts notes by sortOrder and categories by categoryOrder", () => {
    const make = (id: string, category: string, sortOrder: number, updatedAt: string) => ({
      id,
      title: id,
      fileName: `${id}.md`,
      category,
      createdAt: updatedAt,
      updatedAt,
      wordCount: 1,
      preview: id,
      sortOrder,
    });
    const list = [
      make("a", "工作", 3, "2026-04-28T03:00:00Z"),
      make("b", "工作", 1, "2026-04-28T01:00:00Z"),
      make("c", "日常", 2, "2026-04-28T02:00:00Z"),
      make("d", "", 1, "2026-04-28T04:00:00Z"),
    ];
    const groups = groupNotesByCategory(list, ["日常", "工作"], {
      mode: "manual",
      categoryOrder: ["工作", "日常"],
    });
    // 分类按 categoryOrder；未分类恒最后。
    expect(groups.map((g) => g.category)).toEqual(["工作", "日常", ""]);
    // 组内按 sortOrder 升序（b=1 在 a=3 前，虽然 a 更新更晚）。
    expect(groups[0].notes.map((n) => n.id)).toEqual(["b", "a"]);
  });

  it("manual mode ties (unseeded 0) fall back to time order; unlisted categories go last", () => {
    const make = (id: string, category: string, sortOrder: number, updatedAt: string) => ({
      id,
      title: id,
      fileName: `${id}.md`,
      category,
      createdAt: updatedAt,
      updatedAt,
      wordCount: 1,
      preview: id,
      sortOrder,
    });
    const list = [
      make("old", "工作", 0, "2026-04-28T01:00:00Z"),
      make("new", "工作", 0, "2026-04-28T05:00:00Z"),
      make("x", "灵感", 1, "2026-04-28T02:00:00Z"),
    ];
    const groups = groupNotesByCategory(list, ["工作", "灵感"], {
      mode: "manual",
      categoryOrder: ["灵感"],
    });
    // 灵感在 categoryOrder 里 → 排在未列出的工作前面。
    expect(groups.map((g) => g.category)).toEqual(["灵感", "工作", ""].slice(0, 2));
    // 并列 sortOrder=0 → 退回 updatedAt 倒序。
    const work = groups.find((g) => g.category === "工作");
    expect(work?.notes.map((n) => n.id)).toEqual(["new", "old"]);
  });
});
