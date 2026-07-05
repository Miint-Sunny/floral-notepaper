export type ViewMode = "edit" | "split" | "preview" | "live";

export type ThemeOption = "light" | "dark" | "system";

export type TileColorMode = "system" | "custom";
export type BackgroundFit = "cover" | "contain" | "repeat";

export interface AppConfig {
  locale: string;
  dataDir: string;
  globalShortcut: string;
  closeToTray: boolean;
  autostart: boolean;
  defaultViewMode: string;
  noteAutoSave: boolean;
  noteSurfaceAutoSave: boolean;
  tileColor: string;
  tileColorMode: TileColorMode;
  theme: ThemeOption;
  fontSize: number;
  surfaceFontSize: number;
  tabIndentSize: number;
  externalFileAutoSave: boolean;
  rememberSurfaceSize: boolean;
  tileCtrlClose: boolean;
  tileDoubleClickToEdit: boolean;
  tileSaveReturnsToPin: boolean;
  tileRenderMarkdown: boolean;
  renderHtmlMarkdown: boolean;
  splitScrollSync: boolean;
  codeBlockLineNumbers: boolean;
  editorLineNumbers: boolean;
  liveActiveHighlight: "off" | "line" | "block" | "block-line";
  outlineFollow: boolean;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  outlineVisible: boolean;
  outlineWidth: number;
  sidebarZoom: number;
  outlineZoom: number;
  codeWrap: boolean;
  /** 笔记排序模式：time＝updatedAt 倒序（现状）；manual＝按 sortOrder/categoryOrder，拖拽可排。 */
  noteSortMode: "time" | "manual";
  /** manual 模式下分类的显示顺序；未列出的排最后。 */
  categoryOrder: string[];
  /** 「最近外部文件」路径列表（按显示顺序），重启恢复。 */
  externalFiles: string[];
  liveFullRenderMaxLines: number;
  surfaceWidth?: number;
  surfaceHeight?: number;
  toggleVisibilityShortcut: string;
  openAtCursor: boolean;
  backgroundImagePath?: string;
  backgroundFit?: BackgroundFit;
  backgroundDim?: number;
  backgroundBlur?: number;
  backgroundScale?: number;
  backgroundPositionX?: number;
  backgroundPositionY?: number;
}
