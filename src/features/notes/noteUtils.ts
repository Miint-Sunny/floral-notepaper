import { t, type TFunction } from "i18next";
import type { Note, NoteMetadata } from "./types";

export function getDisplayTitle(
  note: Pick<NoteMetadata, "title" | "preview">,
  translate: TFunction = t,
): string {
  const title = note.title.trim();
  if (title) return title;

  const preview = note.preview.trim();
  if (preview) return preview.slice(0, 20);

  return translate("common.untitledNote", { defaultValue: "无标题笔记" });
}

export function buildPreview(content: string): string {
  return content.split(/\s+/).filter(Boolean).join(" ").slice(0, 80);
}

// 预编译，避免逐字符循环里反复构造同一个正则字面量。
const WHITESPACE_RE = /\s/;

export function countNoteChars(content: string): number {
  let count = 0;
  // 逐码点遍历（for...of）：emoji/astral 字符按 1 个字符计。勿改成 replace(/\s/g,"").length（会退化成 UTF-16 码元计数）。
  for (const ch of content) {
    if (!WHITESPACE_RE.test(ch)) count++;
  }
  return count;
}

// Note（读取/保存结果）不携带 sortOrder —— 刷新列表项时从旧列表项透传，保住 manual 序号。
export function metadataFromNote(note: Note, sortOrder = 0): NoteMetadata {
  return {
    id: note.id,
    title: note.title,
    fileName: note.fileName,
    category: note.category,
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    wordCount: note.wordCount,
    preview: buildPreview(note.content),
    sortOrder,
  };
}

export interface CategoryGroup {
  category: string;
  notes: NoteMetadata[];
  latestUpdatedAt: string;
}

/** 全局排序模式（AppConfig.noteSortMode）：time＝updatedAt 倒序（现状）；manual＝
 *  笔记按 sortOrder 升序、分类按 categoryOrder 给定顺序（未列出的排最后）。 */
export interface NoteSortOptions {
  mode: "time" | "manual";
  categoryOrder?: string[];
}

const TIME_SORT: NoteSortOptions = { mode: "time" };

export function groupNotesByCategory(
  notes: NoteMetadata[],
  allCategories: string[] = [],
  sort: NoteSortOptions = TIME_SORT,
): CategoryGroup[] {
  const groups = new Map<string, NoteMetadata[]>();

  for (const cat of allCategories) {
    groups.set(cat, []);
  }

  for (const note of notes) {
    const key = note.category || "";
    const list = groups.get(key);
    if (list) {
      list.push(note);
    } else {
      groups.set(key, [note]);
    }
  }

  const manual = sort.mode === "manual";
  const result: CategoryGroup[] = [];
  for (const [category, categoryNotes] of groups) {
    if (manual) {
      // sortOrder 升序；同序（未 seed 的 0）退回时间倒序，行为与 time 模式连续。
      categoryNotes.sort(
        (a, b) => a.sortOrder - b.sortOrder || b.updatedAt.localeCompare(a.updatedAt),
      );
    } else {
      categoryNotes.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    result.push({
      category,
      notes: categoryNotes,
      latestUpdatedAt: categoryNotes[0]?.updatedAt ?? "",
    });
  }

  const timeCompare = (a: CategoryGroup, b: CategoryGroup): number => {
    const aEmpty = a.notes.length === 0;
    const bEmpty = b.notes.length === 0;
    if (aEmpty && !bEmpty) return -1;
    if (!aEmpty && bEmpty) return 1;
    return a.category.localeCompare(b.category);
  };
  const orderIndex = (category: string): number => {
    const idx = (sort.categoryOrder ?? []).indexOf(category);
    return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
  };
  result.sort((a, b) => {
    // 未分类恒排最后（两种模式一致）。
    if (!a.category) return 1;
    if (!b.category) return -1;
    if (manual) {
      const ai = orderIndex(a.category);
      const bi = orderIndex(b.category);
      if (ai !== bi) return ai - bi;
      // 都未列出（或并列）：退回 time 模式的比较，保持行为连续。
    }
    return timeCompare(a, b);
  });
  return result;
}

export function filterNotes(notes: NoteMetadata[], query: string): NoteMetadata[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return notes;

  return notes.filter((note) => {
    const haystack = [note.title, note.preview, note.fileName, getDisplayTitle(note)]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalized);
  });
}

export function formatShortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function formatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "--:--";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
