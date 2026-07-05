export interface NoteMetadata {
  id: string;
  title: string;
  fileName: string;
  category: string;
  createdAt: string;
  updatedAt: string;
  wordCount: number;
  preview: string;
  /** manual 排序模式的序号（越小越靠前）；time 模式忽略。旧数据默认 0。 */
  sortOrder: number;
}

// Note（带 content 的读取结果）后端不含 sortOrder/preview。
export interface Note extends Omit<NoteMetadata, "preview" | "sortOrder"> {
  content: string;
}

export interface SaveNoteRequest {
  title: string;
  content: string;
  category: string;
}

export interface ExternalFile {
  id: string;
  title: string;
  filePath: string;
}
