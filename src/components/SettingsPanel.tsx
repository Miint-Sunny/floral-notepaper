import { invoke } from "@tauri-apps/api/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { checkGlobalShortcut, chooseBackgroundImage } from "../features/settings/api";
import { UpdateSettingsSection } from "../features/update/UpdateSettingsSection";
import type {
  AppConfig,
  BackgroundFit,
  ThemeOption,
  TileColorMode,
  ViewMode,
} from "../features/settings/types";
import {
  formatHeldKeys,
  hotkeyToConfigString,
  isValidGlobalShortcut,
  shortcutPlatform,
} from "../features/settings/shortcutRecorder";
import { useShortcutRecorder } from "../features/settings/useShortcutRecorder";
import { DEFAULT_TILE_COLOR, normalizeTileColor } from "../features/settings/tileColor";
import { applyTheme, watchSystemTheme } from "../features/settings/theme";
import { LOCALE_OPTIONS } from "../locales/locale-whitelist";
import { SlidingButtonGroup } from "./SlidingButtonGroup";

const HARMONY_FONT_LICENSE_URL = new URL("../assets/fonts/LICENSE_Fonts", import.meta.url).href;

interface SettingsPanelProps {
  config: AppConfig;
  onChange: (config: AppConfig) => void;
  onMigrateDataDir: () => void;
  onClose: () => void;
}

export function SettingsPanel({ config, onChange, onMigrateDataDir, onClose }: SettingsPanelProps) {
  const { t } = useTranslation();
  const setConfigValue = <Key extends keyof AppConfig>(key: Key, value: AppConfig[Key]) => {
    onChange({ ...config, [key]: value });
  };
  const tileColorModes = useMemo<Array<{ value: TileColorMode; label: string }>>(
    () => [
      {
        value: "system",
        label: t("settings.tileColor.followTheme", { defaultValue: "跟随主题" }),
      },
      {
        value: "custom",
        label: t("settings.tileColor.custom", { defaultValue: "自定义" }),
      },
    ],
    [t],
  );
  const noteSortOptions = useMemo<Array<{ value: "time" | "manual"; label: string }>>(
    () => [
      { value: "time", label: t("settings.noteSort.time", { defaultValue: "按时间" }) },
      { value: "manual", label: t("settings.noteSort.manual", { defaultValue: "手动" }) },
    ],
    [t],
  );
  const themeOptions = useMemo<Array<{ value: ThemeOption; label: string }>>(
    () => [
      { value: "light", label: t("settings.theme.light", { defaultValue: "浅色" }) },
      { value: "dark", label: t("settings.theme.dark", { defaultValue: "深色" }) },
      {
        value: "system",
        label: t("settings.theme.system", { defaultValue: "跟随系统" }),
      },
    ],
    [t],
  );
  const viewModes = useMemo<Array<{ value: ViewMode; label: string }>>(
    () => [
      { value: "edit", label: t("settings.defaultView.edit", { defaultValue: "编辑" }) },
      { value: "split", label: t("settings.defaultView.split", { defaultValue: "分栏" }) },
      { value: "live", label: t("settings.defaultView.live", { defaultValue: "即时" }) },
      {
        value: "preview",
        label: t("settings.defaultView.preview", { defaultValue: "预览" }),
      },
    ],
    [t],
  );
  const highlightModes = useMemo<
    Array<{ value: "off" | "line" | "block" | "block-line"; label: string }>
  >(
    () => [
      { value: "off", label: t("settings.activeHighlight.off", { defaultValue: "关" }) },
      { value: "line", label: t("settings.activeHighlight.line", { defaultValue: "行" }) },
      { value: "block", label: t("settings.activeHighlight.block", { defaultValue: "块" }) },
      {
        value: "block-line",
        label: t("settings.activeHighlight.blockLine", { defaultValue: "块+行" }),
      },
    ],
    [t],
  );
  const backgroundFits = useMemo<Array<{ value: BackgroundFit; label: string }>>(
    () => [
      { value: "cover", label: t("settings.background.fit.cover", { defaultValue: "填充" }) },
      { value: "contain", label: t("settings.background.fit.contain", { defaultValue: "完整" }) },
      { value: "repeat", label: t("settings.background.fit.repeat", { defaultValue: "平铺" }) },
    ],
    [t],
  );
  const localeOptions = useMemo(
    () =>
      LOCALE_OPTIONS.map(({ value, labelKey, defaultLabel }) => ({
        value,
        label: t(labelKey, { defaultValue: defaultLabel }),
      })),
    [t],
  );

  return (
    <aside className="w-[360px] h-full shrink-0 border-l border-paper-deep/30 bg-cloud/92 backdrop-blur-sm flex flex-col">
      <div className="flex items-center justify-between h-11 px-4 border-b border-paper-deep/25">
        <h2 className="text-[13px] font-display font-medium text-ink-soft">
          {t("settings.title", { defaultValue: "应用设置" })}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="w-7 h-7 flex items-center justify-center rounded-lg text-ink-ghost hover:text-ink-soft hover:bg-paper-warm transition-colors cursor-pointer"
          title={t("settings.closeTitle", { defaultValue: "关闭设置" })}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <path d="M2 2l8 8M10 2l-8 8" />
          </svg>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-hidden px-4 py-4 space-y-5">
        {/* 通用：窗口/启动 + 界面语言 */}
        <section className="space-y-2">
          <GroupHeading label={t("settings.group.general", { defaultValue: "通用" })} />
          <ToggleRow
            label={t("settings.closeToTray", { defaultValue: "关闭到托盘" })}
            checked={config.closeToTray}
            onChange={(checked) => setConfigValue("closeToTray", checked)}
          />
          <ToggleRow
            label={t("settings.autostart", { defaultValue: "开机自启" })}
            checked={config.autostart}
            onChange={(checked) => setConfigValue("autostart", checked)}
          />
          <div className="space-y-1.5">
            <label className="block text-[11px] font-body text-ink-faint">
              {t("settings.locale.label", { defaultValue: "界面语言" })}
            </label>
            <SlidingButtonGroup
              options={localeOptions}
              value={config.locale}
              onChange={(value) => setConfigValue("locale", value)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[11px] font-body text-ink-faint">
              {t("settings.noteSort.label", { defaultValue: "笔记排序" })}
            </label>
            <SlidingButtonGroup
              options={noteSortOptions}
              value={config.noteSortMode ?? "time"}
              onChange={(value) => setConfigValue("noteSortMode", value)}
            />
            <FieldCaption>
              {t("settings.caption.noteSort", {
                defaultValue: "手动＝在边栏拖拽排序笔记与分类；切换时以当前顺序为起点",
              })}
            </FieldCaption>
          </div>
          <LabeledRange
            label={t("settings.sidebarZoom", { defaultValue: "边栏缩放" })}
            value={config.sidebarZoom ?? 1}
            min={0.8}
            max={1.5}
            step={0.05}
            suffix="×"
            valueWidth="w-12"
            onChange={(value) => setConfigValue("sidebarZoom", Math.round(value * 100) / 100)}
          />
        </section>

        {/* 外观：应用主题 */}
        <section className="space-y-2">
          <GroupHeading label={t("settings.group.appearance", { defaultValue: "外观" })} />
          <div className="space-y-1.5">
            <label className="block text-[11px] font-body text-ink-faint">
              {t("settings.theme.label", { defaultValue: "应用主题" })}
            </label>
            <SlidingButtonGroup
              options={themeOptions}
              value={config.theme}
              onChange={(v: ThemeOption) => {
                setConfigValue("theme", v);
                applyTheme(v);
                watchSystemTheme(v);
              }}
            />
          </div>
        </section>

        {/* 自动保存 */}
        <section className="space-y-2">
          <GroupHeading label={t("settings.group.autoSave", { defaultValue: "自动保存" })} />
          <ToggleRow
            label={t("settings.autoSave.note", { defaultValue: "自动保存笔记" })}
            checked={config.noteAutoSave}
            onChange={(checked) => setConfigValue("noteAutoSave", checked)}
          />
          <ToggleRow
            label={t("settings.autoSave.surface", { defaultValue: "小窗笔记自动保存" })}
            checked={config.noteSurfaceAutoSave}
            onChange={(checked) => setConfigValue("noteSurfaceAutoSave", checked)}
          />
          <ToggleRow
            label={t("settings.autoSave.externalFile", { defaultValue: "外部文件自动保存" })}
            caption={t("settings.caption.externalFileAutoSave", {
              defaultValue: "编辑外部 .md 文件时自动写回原路径",
            })}
            checked={config.externalFileAutoSave}
            onChange={(checked) => setConfigValue("externalFileAutoSave", checked)}
          />
        </section>

        {/* 编辑器 */}
        <section className="space-y-2">
          <GroupHeading label={t("settings.group.editor", { defaultValue: "编辑器" })} />
          <div className="space-y-1.5">
            <label className="block text-[11px] font-body text-ink-faint">
              {t("settings.defaultView.label", { defaultValue: "默认视图" })}
            </label>
            <SlidingButtonGroup
              options={viewModes}
              value={config.defaultViewMode}
              onChange={(v) => setConfigValue("defaultViewMode", v)}
            />
            <FieldCaption>
              {t("settings.caption.defaultView", {
                defaultValue: "「即时」为本分支新增的单栏所见即所得编辑",
              })}
            </FieldCaption>
          </div>
          <LabeledRange
            label={t("settings.fontSize.editor", { defaultValue: "编辑器字号" })}
            value={config.fontSize ?? 14}
            min={8}
            max={30}
            step={1}
            suffix="px"
            onChange={(value) => setConfigValue("fontSize", value)}
          />
          <LabeledRange
            label={t("settings.tabIndentSize", { defaultValue: "Tab 缩进宽度" })}
            value={config.tabIndentSize ?? 2}
            min={1}
            max={8}
            step={1}
            valueWidth="w-10"
            onChange={(value) => setConfigValue("tabIndentSize", value)}
          />
          <ToggleRow
            label={t("settings.splitScrollSync", { defaultValue: "分栏同步滚动" })}
            caption={t("settings.caption.splitScrollSync", {
              defaultValue: "分栏视图左右编辑/预览同步滚动",
            })}
            checked={config.splitScrollSync ?? true}
            onChange={(checked) => setConfigValue("splitScrollSync", checked)}
          />
          <ToggleRow
            label={t("settings.renderHtmlMarkdown", { defaultValue: "允许 HTML 标签渲染" })}
            caption={t("settings.caption.renderHtmlMarkdown", {
              defaultValue: "预览/即时中渲染 Markdown 内嵌的 HTML 标签",
            })}
            checked={config.renderHtmlMarkdown}
            onChange={(checked) => setConfigValue("renderHtmlMarkdown", checked)}
          />
          <ToggleRow
            label={t("settings.codeWrap", { defaultValue: "代码块自动换行" })}
            caption={t("settings.caption.codeWrap", {
              defaultValue: "预览/即时中长代码行自动换行；关闭则改为横向滚动",
            })}
            checked={config.codeWrap ?? true}
            onChange={(checked) => setConfigValue("codeWrap", checked)}
          />
        </section>

        {/* 即时 · 大纲（本分支新增） */}
        <section className="space-y-2">
          <GroupHeading
            label={t("settings.group.liveOutline", { defaultValue: "即时 · 大纲" })}
            badge={t("settings.badge.forkNew", { defaultValue: "分支新增" })}
          />
          <div className="space-y-1.5">
            <label className="block text-[11px] font-body text-ink-faint">
              {t("settings.activeHighlight.label", { defaultValue: "即时模式高光当前行/块" })}
            </label>
            <SlidingButtonGroup
              options={highlightModes}
              value={config.liveActiveHighlight ?? "off"}
              onChange={(v) => setConfigValue("liveActiveHighlight", v)}
            />
            <FieldCaption>
              {t("settings.caption.liveActiveHighlight", {
                defaultValue:
                  "即时模式下高亮光标所在行、整块，或块内再标出当前行。「行」指整条源码行（长段落折行时为整段）",
              })}
            </FieldCaption>
          </div>
          <ToggleRow
            label={t("settings.codeBlockLineNumbers", { defaultValue: "即时模式代码块行号" })}
            caption={t("settings.caption.codeBlockLineNumbers", {
              defaultValue: "即时模式下代码块左侧显示行号",
            })}
            checked={config.codeBlockLineNumbers ?? false}
            onChange={(checked) => setConfigValue("codeBlockLineNumbers", checked)}
          />
          <ToggleRow
            label={t("settings.editorLineNumbers", { defaultValue: "即时模式整篇行号栏" })}
            caption={t("settings.caption.editorLineNumbers", {
              defaultValue: "即时模式下整篇文档左侧的行号栏",
            })}
            checked={config.editorLineNumbers ?? false}
            onChange={(checked) => setConfigValue("editorLineNumbers", checked)}
          />
          <ToggleRow
            label={t("settings.outlineFollow", { defaultValue: "大纲跟随光标/滚动" })}
            caption={t("settings.caption.outlineFollow", {
              defaultValue: "阅读/编辑时大纲自动高亮当前所在标题",
            })}
            checked={config.outlineFollow ?? true}
            onChange={(checked) => setConfigValue("outlineFollow", checked)}
          />
          <LabeledRange
            label={t("settings.outlineZoom", { defaultValue: "大纲缩放" })}
            value={config.outlineZoom ?? 1}
            min={0.8}
            max={1.5}
            step={0.05}
            suffix="×"
            valueWidth="w-12"
            onChange={(value) => setConfigValue("outlineZoom", Math.round(value * 100) / 100)}
          />
          {/* 「整篇渲染上限」滑块已隐藏：点击弹射改由 CJK 估高补丁 + 滚动守卫根治，不再依赖
              全渲染门控（该路径会 teleport，已弃用）。AppConfig 字段 live_full_render_max_lines
              与熔断逻辑暂留作以后可能重用，UI 先不暴露给用户。 */}
        </section>

        {/* 磁贴与小窗：先磁贴，后小窗 */}
        <section className="space-y-2">
          <GroupHeading label={t("settings.group.tile", { defaultValue: "磁贴与小窗" })} />
          <ToggleRow
            label={t("settings.tileRenderMarkdown", { defaultValue: "磁贴渲染 Markdown" })}
            checked={config.tileRenderMarkdown}
            onChange={(checked) => setConfigValue("tileRenderMarkdown", checked)}
          />
          <ToggleRow
            label={t("settings.tileDoubleClickToEdit", { defaultValue: "双击磁贴进入编辑" })}
            badge={t("settings.badge.new", { defaultValue: "新增" })}
            caption={t("settings.caption.tileDoubleClickToEdit", {
              defaultValue: "在磁贴上双击直接进入编辑（默认关）",
            })}
            checked={config.tileDoubleClickToEdit ?? false}
            onChange={(checked) => setConfigValue("tileDoubleClickToEdit", checked)}
          />
          <ToggleRow
            label={t("settings.tileSaveReturnsToPin", { defaultValue: "保存后回到磁贴" })}
            badge={t("settings.badge.new", { defaultValue: "新增" })}
            caption={t("settings.caption.tileSaveReturnsToPin", {
              defaultValue: "小窗手动保存成功后自动切回磁贴（默认关）",
            })}
            checked={config.tileSaveReturnsToPin ?? false}
            onChange={(checked) => setConfigValue("tileSaveReturnsToPin", checked)}
          />
          <ToggleRow
            label={t("settings.tileCtrlClose", { defaultValue: "Ctrl+右键快速关闭磁贴" })}
            checked={config.tileCtrlClose}
            onChange={(checked) => setConfigValue("tileCtrlClose", checked)}
          />
          <div className="space-y-1.5">
            <label className="block text-[11px] font-body text-ink-faint">
              {t("settings.tileColor.label", { defaultValue: "磁贴颜色" })}
            </label>
            <SlidingButtonGroup
              options={tileColorModes}
              value={config.tileColorMode}
              onChange={(v: TileColorMode) => setConfigValue("tileColorMode", v)}
            />
            {config.tileColorMode === "custom" && (
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={normalizeTileColor(config.tileColor)}
                  onChange={(event) => setConfigValue("tileColor", event.target.value)}
                  className="w-10 h-8 rounded-lg border border-paper-deep/40 bg-paper-warm/70 cursor-pointer"
                />
                <input
                  type="text"
                  value={config.tileColor}
                  onChange={(event) => setConfigValue("tileColor", event.target.value)}
                  placeholder="#f6f3ec"
                  spellCheck={false}
                  className="min-w-0 flex-1 h-8 px-2.5 rounded-lg bg-paper-warm/70 border border-paper-deep/40 text-[12px] font-mono text-ink-soft outline-none"
                />
                <button
                  type="button"
                  onClick={() => setConfigValue("tileColor", DEFAULT_TILE_COLOR)}
                  className="h-8 px-2.5 rounded-lg border border-paper-deep/45 text-[11px] text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {t("common.default", { defaultValue: "默认" })}
                </button>
              </div>
            )}
          </div>
          <ToggleRow
            label={t("settings.rememberSurfaceSize", { defaultValue: "记住小窗尺寸" })}
            checked={config.rememberSurfaceSize}
            onChange={(checked) => setConfigValue("rememberSurfaceSize", checked)}
          />
          <LabeledRange
            label={t("settings.fontSize.surface", { defaultValue: "小窗/磁贴字号" })}
            value={config.surfaceFontSize ?? 14}
            min={8}
            max={30}
            step={1}
            suffix="px"
            onChange={(value) => setConfigValue("surfaceFontSize", value)}
          />
        </section>

        {/* 快捷键 */}
        <section className="space-y-2">
          <GroupHeading label={t("settings.group.shortcuts", { defaultValue: "快捷键" })} />
          <ToggleRow
            label={t("settings.openAtCursor", { defaultValue: "在鼠标位置打开快捷记录" })}
            caption={t("settings.caption.openAtCursor", {
              defaultValue: "使用快捷键唤出时，小窗出现在当前鼠标附近",
            })}
            checked={config.openAtCursor ?? true}
            onChange={(checked) => setConfigValue("openAtCursor", checked)}
          />
          <div className="space-y-1.5">
            <label className="block text-[11px] font-body text-ink-faint/70 px-0.5">
              {t("settings.quickNoteShortcut", { defaultValue: "快捷记录快捷键" })}
            </label>
            <ShortcutRecorder
              value={config.globalShortcut}
              onChange={(v) => setConfigValue("globalShortcut", v)}
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[11px] font-body text-ink-faint/70 px-0.5">
              {t("settings.visibilityShortcut", { defaultValue: "显示/隐藏窗口快捷键" })}
            </label>
            <ShortcutRecorder
              value={config.toggleVisibilityShortcut}
              onChange={(v) => setConfigValue("toggleVisibilityShortcut", v)}
            />
          </div>
        </section>

        {/* 背景图片 */}
        <section className="space-y-2">
          <GroupHeading label={t("settings.group.background", { defaultValue: "背景" })} />
          <label className="block text-[11px] font-body text-ink-faint">
            {t("settings.background.label", { defaultValue: "背景图片" })}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={
                (config.backgroundImagePath &&
                  (localStorage.getItem("backgroundImageName") ||
                    config.backgroundImagePath.split(/[/\\]/).pop())) ||
                t("settings.background.default", { defaultValue: "默认背景" })
              }
              readOnly
              className="min-w-0 flex-1 h-8 px-2.5 rounded-lg bg-paper-warm/70 border border-paper-deep/40 text-[11px] font-mono text-ink-faint truncate"
            />
            <button
              type="button"
              onClick={() => {
                void chooseBackgroundImage().then(async (path) => {
                  if (!path) return;
                  const originalName = path.split(/[/\\]/).pop() ?? "";
                  const saved = await invoke<string>("copy_background_image", {
                    sourcePath: path,
                  });
                  localStorage.setItem("backgroundImageName", originalName);
                  setConfigValue("backgroundImagePath", saved);
                });
              }}
              className="h-8 px-3 rounded-lg border border-paper-deep/45 text-[11px] text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/50 transition-colors cursor-pointer"
            >
              {t("settings.background.choose", { defaultValue: "选择" })}
            </button>
            {config.backgroundImagePath && (
              <button
                type="button"
                onClick={() => {
                  localStorage.removeItem("backgroundImageName");
                  setConfigValue("backgroundImagePath", "");
                }}
                className="h-8 px-3 rounded-lg border border-red-400/40 text-[11px] text-red-400 hover:bg-red-400/10 transition-colors cursor-pointer"
              >
                {t("settings.background.clear", { defaultValue: "清除" })}
              </button>
            )}
          </div>
          <SlidingButtonGroup
            options={backgroundFits}
            value={config.backgroundFit ?? "cover"}
            onChange={(value: BackgroundFit) => setConfigValue("backgroundFit", value)}
          />
          <RangeRow
            label={t("settings.background.dim", { defaultValue: "遮罩" })}
            value={config.backgroundDim ?? 0.25}
            min={0}
            max={1}
            step={0.01}
            format={(value) => `${Math.round(value * 100)}%`}
            onChange={(value) => setConfigValue("backgroundDim", value)}
          />
          <RangeRow
            label={t("settings.background.scale", { defaultValue: "缩放" })}
            value={config.backgroundScale ?? 1}
            min={0.5}
            max={2}
            step={0.05}
            format={(value) => `${Math.round(value * 100)}%`}
            onChange={(value) => setConfigValue("backgroundScale", value)}
          />
          <RangeRow
            label={t("settings.background.positionX", { defaultValue: "横向" })}
            value={config.backgroundPositionX ?? 50}
            min={0}
            max={100}
            step={1}
            format={(value) => `${value}%`}
            onChange={(value) => setConfigValue("backgroundPositionX", value)}
          />
          <RangeRow
            label={t("settings.background.positionY", { defaultValue: "纵向" })}
            value={config.backgroundPositionY ?? 50}
            min={0}
            max={100}
            step={1}
            format={(value) => `${value}%`}
            onChange={(value) => setConfigValue("backgroundPositionY", value)}
          />
          <RangeRow
            label={t("settings.background.blur", { defaultValue: "模糊" })}
            value={config.backgroundBlur ?? 0}
            min={0}
            max={20}
            step={1}
            format={(value) => `${value}px`}
            onChange={(value) => setConfigValue("backgroundBlur", value)}
          />
        </section>

        {/* 数据 */}
        <section className="space-y-2">
          <GroupHeading label={t("settings.group.data", { defaultValue: "数据" })} />
          <label className="block text-[11px] font-body text-ink-faint">
            {t("settings.dataDir", { defaultValue: "数据目录" })}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={config.dataDir}
              readOnly
              className="min-w-0 flex-1 h-8 px-2.5 rounded-lg bg-paper-warm/70 border border-paper-deep/40 text-[11px] font-mono text-ink-faint truncate"
            />
            <button
              type="button"
              onClick={onMigrateDataDir}
              className="h-8 px-3 rounded-lg border border-paper-deep/45 text-[11px] text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/50 transition-colors cursor-pointer"
            >
              {t("settings.selectFolder", { defaultValue: "选择文件夹" })}
            </button>
          </div>
        </section>

        <UpdateSettingsSection mode="settingsOnly" />

        <section className="pt-2 border-t border-paper-deep/25">
          <p className="text-[10px] leading-relaxed text-ink-ghost/75">
            <span>
              {t("settings.fontNotice", {
                defaultValue:
                  "Uses HarmonyOS Sans SC font. Copyright 2021 Huawei Device Co., Ltd. Licensed under HarmonyOS Sans Fonts License Agreement.",
              })}
            </span>{" "}
            <a
              href={HARMONY_FONT_LICENSE_URL}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 hover:text-ink-faint"
            >
              HarmonyOS Sans Fonts License Agreement
            </a>
          </p>
        </section>
      </div>
    </aside>
  );
}

/** 分组小标题；右侧可挂一个轻提示小标签（如「分支新增」）。 */
function GroupHeading({ label, badge }: { label: string; badge?: string }) {
  return (
    <div className="flex items-center gap-2 px-0.5">
      <h3 className="text-[10px] font-medium tracking-wide text-ink-ghost">{label}</h3>
      {badge ? <Badge>{badge}</Badge> : null}
    </div>
  );
}

/** 轻量标签：标注 fork 相对 upstream/main 新增的项，提示性、不抢戏。 */
function Badge({ children }: { children: string }) {
  return (
    <span className="inline-flex items-center rounded px-1.5 py-px text-[9px] font-medium leading-none text-bamboo bg-bamboo-mist/50">
      {children}
    </span>
  );
}

/** 控件下方的小字说明。 */
function FieldCaption({ children }: { children: string }) {
  return <p className="px-0.5 text-[10px] text-ink-ghost leading-snug">{children}</p>;
}

interface LabeledRangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  valueWidth?: string;
  onChange: (value: number) => void;
}

/** 带上方标签的滑块（编辑器字号 / 小窗字号 / Tab 缩进 共用）。 */
function LabeledRange({
  label,
  value,
  min,
  max,
  step,
  suffix = "",
  valueWidth = "w-8",
  onChange,
}: LabeledRangeProps) {
  return (
    <div className="space-y-1.5">
      <label className="block text-[11px] font-body text-ink-faint">{label}</label>
      <div className="flex items-center gap-3 h-9 rounded-lg px-2.5 bg-paper-warm/45 border border-paper-deep/25">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
          className="flex-1 h-1 accent-bamboo cursor-pointer appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-[3px] [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-paper-deep/50 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-bamboo [&::-webkit-slider-thumb]:-mt-[4.5px] [&::-webkit-slider-thumb]:shadow-[0_1px_3px_rgba(0,0,0,0.15)]"
        />
        <span
          className={`text-[12px] font-mono text-ink-soft tabular-nums text-right ${valueWidth}`}
        >
          {value}
          {suffix}
        </span>
      </div>
    </div>
  );
}

interface ToggleRowProps {
  label: string;
  caption?: string;
  badge?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function ToggleRow({ label, caption, badge, checked, onChange }: ToggleRowProps) {
  return (
    <label className="flex items-center justify-between gap-3 min-h-9 rounded-lg px-2.5 py-1.5 bg-paper-warm/45 border border-paper-deep/25 cursor-pointer">
      <span className="min-w-0 flex flex-col gap-0.5">
        <span className="flex items-center gap-1.5 text-[12px] text-ink-soft leading-tight">
          <span className="min-w-0">{label}</span>
          {badge ? <Badge>{badge}</Badge> : null}
        </span>
        {caption ? (
          <span className="text-[10px] text-ink-ghost leading-snug">{caption}</span>
        ) : null}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="sr-only"
      />
      <div
        className={`shrink-0 relative w-8 h-[18px] rounded-full transition-colors duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          checked ? "bg-bamboo" : "bg-paper-deep/50"
        }`}
      >
        <div
          className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.15)] transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            checked ? "translate-x-[14px]" : "translate-x-0"
          }`}
        />
      </div>
    </label>
  );
}

interface RangeRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}

function RangeRow({ label, value, min, max, step, format, onChange }: RangeRowProps) {
  return (
    <div className="flex items-center gap-3 h-9 rounded-lg px-2.5 bg-paper-warm/45 border border-paper-deep/25">
      <span className="w-9 text-[11px] text-ink-faint">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="flex-1 h-1 accent-bamboo cursor-pointer appearance-none bg-transparent [&::-webkit-slider-runnable-track]:h-[3px] [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-paper-deep/50 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-bamboo [&::-webkit-slider-thumb]:-mt-[4.5px] [&::-webkit-slider-thumb]:shadow-[0_1px_3px_rgba(0,0,0,0.15)]"
      />
      <span className="w-10 text-right text-[11px] font-mono text-ink-soft tabular-nums">
        {format(value)}
      </span>
    </div>
  );
}

interface ShortcutRecorderProps {
  value: string;
  onChange: (value: string) => void;
}

type ShortcutMsg = { key: string; params?: Record<string, string> } | { raw: string };

function ShortcutRecorder({ value, onChange }: ShortcutRecorderProps) {
  const { t } = useTranslation();
  const [checkState, setCheckState] = useState<"idle" | "checking" | "ok" | "warning" | "error">(
    "idle",
  );
  const [checkMsg, setCheckMsg] = useState<ShortcutMsg>({
    key: "settings.shortcut.forQuickNote",
  });
  const shortcutCheckRequestId = useRef(0);
  const isMounted = useRef(true);
  const platform = shortcutPlatform();

  const resolveMsg = (msg: ShortcutMsg): string =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    "raw" in msg ? msg.raw : (t as any)(msg.key, msg.params);

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      shortcutCheckRequestId.current += 1;
    };
  }, []);

  const isCurrentShortcutCheck = (requestId: number) =>
    isMounted.current && requestId === shortcutCheckRequestId.current;

  const invalidateShortcutChecks = () => {
    shortcutCheckRequestId.current += 1;
  };

  const markShortcutCleared = () => {
    invalidateShortcutChecks();
    setCheckState("idle");
    setCheckMsg({ key: "settings.shortcut.cleared" });
  };

  const runShortcutCheck = async (shortcut: string, saveWhenAvailable: boolean) => {
    // 未设置是合法状态，不需要调用后端做冲突检测。
    if (!shortcut) {
      markShortcutCleared();
      return;
    }

    const requestId = shortcutCheckRequestId.current + 1;
    shortcutCheckRequestId.current = requestId;
    setCheckState("checking");
    setCheckMsg({ key: "settings.shortcut.checking" });
    try {
      const result = await checkGlobalShortcut(shortcut);
      if (!isCurrentShortcutCheck(requestId)) return;
      const conflictMsg: ShortcutMsg = {
        key: `settings.shortcut.conflict.${result.conflictType}`,
        params: { shortcut },
      };
      if (result.available) {
        setCheckState("ok");
        setCheckMsg(conflictMsg);
        if (saveWhenAvailable) {
          onChange(shortcut);
        }
      } else {
        setCheckState("warning");
        setCheckMsg(conflictMsg);
      }
    } catch (error) {
      if (!isCurrentShortcutCheck(requestId)) return;
      setCheckState("error");
      setCheckMsg(
        error instanceof Error ? { raw: error.message } : { key: "settings.shortcut.checkFailed" },
      );
    }
  };

  const recorder = useShortcutRecorder({
    onRecord: (shortcut) => {
      if (shortcut === "") {
        onChange("");
        markShortcutCleared();
      } else if (isValidGlobalShortcut(shortcut)) {
        const configString = hotkeyToConfigString(shortcut, platform);
        void runShortcutCheck(configString, true);
      } else {
        invalidateShortcutChecks();
        setCheckState("warning");
        setCheckMsg({ key: "settings.shortcut.needsModifier" });
      }
    },
  });
  const containerRef = useRef<HTMLDivElement>(null);

  const clearShortcut = () => {
    // 显式清除会保存为空值，后端据此注销旧的全局快捷键绑定。
    recorder.cancelRecording();
    onChange("");
    markShortcutCleared();
  };

  useEffect(() => {
    if (!recorder.isRecording) return;
    const handleClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        recorder.cancelRecording();
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [recorder.isRecording, recorder.cancelRecording]);

  const liveDisplay =
    recorder.isRecording && recorder.heldKeys.length > 0
      ? formatHeldKeys(recorder.heldKeys, platform)
      : null;
  const statusClass =
    checkState === "ok"
      ? "text-bamboo"
      : checkState === "warning" || checkState === "error"
        ? "text-red-400"
        : "text-ink-ghost";
  const isChecking = checkState === "checking";

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => recorder.startRecording()}
          className={`min-w-0 flex-1 h-8 px-2.5 rounded-lg border text-[12px] flex items-center gap-2 cursor-pointer transition-colors ${
            recorder.isRecording
              ? "bg-bamboo-mist/40 border-bamboo"
              : "bg-paper-warm/70 border-paper-deep/40 hover:border-paper-deep/60"
          }`}
        >
          {recorder.isRecording ? (
            <>
              <span className="flex-1 min-w-0 text-left text-bamboo truncate">
                {liveDisplay ||
                  t("settings.shortcut.pressHint", {
                    defaultValue: "按下快捷键；按 Delete 清空。",
                  })}
              </span>
              <span className="text-[10px] text-ink-faint shrink-0">
                {t("settings.shortcut.cancelHint", { defaultValue: "Esc 取消" })}
              </span>
            </>
          ) : (
            <>
              <span
                className={`flex-1 min-w-0 text-left truncate ${
                  value ? "text-ink-soft" : "text-ink-ghost"
                }`}
              >
                {value || t("settings.shortcut.notSet", { defaultValue: "未设置" })}
              </span>
              <span className="text-[10px] text-ink-ghost shrink-0">
                {t("settings.shortcut.clickToRecord", { defaultValue: "点击录制" })}
              </span>
            </>
          )}
        </button>
        <button
          type="button"
          disabled={!value || recorder.isRecording}
          onClick={clearShortcut}
          aria-label={t("settings.shortcut.clear", { defaultValue: "清除" })}
          title={t("settings.shortcut.clear", { defaultValue: "清除" })}
          className="w-8 h-8 rounded-lg border border-paper-deep/45 text-[15px] leading-none text-ink-faint hover:text-red-400 hover:bg-paper-warm/70 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          ×
        </button>
        <button
          type="button"
          disabled={!value || isChecking || recorder.isRecording}
          onClick={() => void runShortcutCheck(value, false)}
          className="h-8 px-3 rounded-lg border border-paper-deep/45 text-[11px] text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {isChecking
            ? t("settings.shortcut.checkingShort", { defaultValue: "检测中" })
            : t("settings.shortcut.check", { defaultValue: "检测" })}
        </button>
      </div>
      <p className={`min-h-4 text-[11px] ${statusClass}`}>{resolveMsg(checkMsg)}</p>
    </div>
  );
}
