export interface RenameReplacePattern {
  id: string;
  label: string;
  search: string;
  replace: string;
  createdAt: number;
}

export interface RenameSymbolPreset {
  symbol: string;
  nameEn: string;
  nameJa: string;
  group: "circle" | "square" | "triangle" | "mark";
}

export const DEFAULT_RENAME_SYMBOLS: RenameSymbolPreset[] = [
  // Circle (丸系)
  { symbol: "●", nameEn: "Black Circle", nameJa: "黒丸", group: "circle" },
  { symbol: "○", nameEn: "White Circle", nameJa: "白丸", group: "circle" },
  { symbol: "◎", nameEn: "Double Circle", nameJa: "二重丸", group: "circle" },
  // Square (四角系)
  { symbol: "■", nameEn: "Black Square", nameJa: "黒四角", group: "square" },
  { symbol: "□", nameEn: "White Square", nameJa: "白四角", group: "square" },
  { symbol: "▪", nameEn: "Small Black Square", nameJa: "小黒四角", group: "square" },
  // Triangle (三角系)
  { symbol: "▲", nameEn: "Black Triangle Up", nameJa: "黒三角", group: "triangle" },
  { symbol: "△", nameEn: "White Triangle Up", nameJa: "白三角", group: "triangle" },
  { symbol: "▼", nameEn: "Black Triangle Down", nameJa: "逆黒三角", group: "triangle" },
  { symbol: "▽", nameEn: "White Triangle Down", nameJa: "逆白三角", group: "triangle" },
  { symbol: "▶", nameEn: "Right Triangle", nameJa: "右三角", group: "triangle" },
  // Mark (星・菱形・中黒等)
  { symbol: "★", nameEn: "Black Star", nameJa: "黒星", group: "mark" },
  { symbol: "☆", nameEn: "White Star", nameJa: "白星", group: "mark" },
  { symbol: "◆", nameEn: "Black Diamond", nameJa: "黒菱形", group: "mark" },
  { symbol: "◇", nameEn: "White Diamond", nameJa: "白菱形", group: "mark" },
  { symbol: "・", nameEn: "Middle Dot", nameJa: "中黒", group: "mark" },
];

export const RENAME_PATTERNS_STORAGE_KEY = "app_rename_replace_patterns";
export const SYSTEM_CONFIG_UPDATED_EVENT = "solid-system-config-updated";

export const SYSTEM_CONFIG_FORMAT_ID = "solid-desktop-image-viewer-system-config";
export const RENAME_PATTERNS_FORMAT_ID = "solid-desktop-image-viewer-rename-patterns";
export const SYSTEM_CONFIG_VERSION = 1;

/**
 * Pure system/UI preference keys stored in localStorage.
 * Excludes image/dataset-specific IDs, stocks, and favorites so config works cleanly across PCs.
 */
export const PORTABLE_SYSTEM_STORAGE_KEYS = [
  "app_theme",
  "app_font",
  "app_viewMode",
  "app_openAction",
  "app_sort_field",
  "app_sort_orders",
  "app_size_filter_mode",
  "app_group_by_size",
  "auto_scroll_speed",
  "auto_scroll_px_per_sec",
  "wheel_sensitivity",
  "wheel_invert",
  "drag_invert",
  "kbd_stop_mode",
  "arrow_key_mode",
  "scatterLimit",
  "scatterAspectMode",
  "scatterRotationRange",
  "isScatterSettingsExpanded",
  "uniformRatioMode",
  "uniformAutoMethod",
  "uniformFixedAspect",
  "uniformCropPosition",
  "isUniformSettingsExpanded",
  "homeViewMode",
  "app_sidebarWidth",
  "app_sidebarFontSize",
  "sidebarOrder",
  "isFormationExpanded",
  "isNavExpanded",
  "isDataSetsExpanded",
  "app_bottom_panel_wide",
  "isTrackInfoCollapsed",
  "bottomPanelTab",
  "app_bottom_panel_height",
  "app_jog_controller_theme",
  "app_stock_display_mode",
  "app_stock_panel_expanded",
  "theme_folder_colors",
  "main_bg_color_override",
  "cover_opacity",
  "cover_blur",
  "app_custom_ui_preset",
  "promptInspectorWhiteboardMode",
  "promptInspectorModalSize",
] as const;

export type PortableSystemStorageKey = (typeof PORTABLE_SYSTEM_STORAGE_KEYS)[number];

export interface ExportedSystemConfigFile {
  format: typeof SYSTEM_CONFIG_FORMAT_ID;
  version: number;
  exportedAt: string;
  renameReplacePatterns: RenameReplacePattern[];
  settings: Partial<Record<PortableSystemStorageKey, string>>;
}

export interface ExportedRenamePatternsFile {
  format: typeof RENAME_PATTERNS_FORMAT_ID;
  version: number;
  exportedAt: string;
  renameReplacePatterns: RenameReplacePattern[];
}

export function loadRenameReplacePatterns(): RenameReplacePattern[] {
  try {
    const raw = localStorage.getItem(RENAME_PATTERNS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sanitizeRenamePatterns(parsed);
  } catch {
    return [];
  }
}

export function saveRenameReplacePatterns(patterns: RenameReplacePattern[]): void {
  try {
    localStorage.setItem(RENAME_PATTERNS_STORAGE_KEY, JSON.stringify(patterns));
  } catch (err) {
    console.error("Failed to save rename replace patterns", err);
  }
}

export function sanitizeRenamePatterns(rawList: unknown[]): RenameReplacePattern[] {
  const result: RenameReplacePattern[] = [];
  const seenIds = new Set<string>();
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const search = typeof obj.search === "string" ? obj.search : "";
    const replace = typeof obj.replace === "string" ? obj.replace : "";
    if (!search) continue;
    let id =
      typeof obj.id === "string" && obj.id.trim()
        ? obj.id.trim()
        : `pat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    if (seenIds.has(id)) {
      id = `${id}_${Math.random().toString(36).slice(2, 6)}`;
    }
    seenIds.add(id);
    const label =
      typeof obj.label === "string" && obj.label.trim()
        ? obj.label.trim()
        : `${search} → ${replace === "" ? "(削除)" : replace}`;
    const createdAt =
      typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now();
    result.push({ id, label, search, replace, createdAt });
  }
  return result;
}

export function buildSystemConfigExportPayload(): ExportedSystemConfigFile {
  const settings: Partial<Record<PortableSystemStorageKey, string>> = {};
  for (const key of PORTABLE_SYSTEM_STORAGE_KEYS) {
    try {
      const val = localStorage.getItem(key);
      if (val !== null) {
        settings[key] = val;
      }
    } catch {
      // ignore storage errors
    }
  }
  return {
    format: SYSTEM_CONFIG_FORMAT_ID,
    version: SYSTEM_CONFIG_VERSION,
    exportedAt: new Date().toISOString(),
    renameReplacePatterns: loadRenameReplacePatterns(),
    settings,
  };
}

export function buildRenamePatternsExportPayload(
  patterns?: RenameReplacePattern[]
): ExportedRenamePatternsFile {
  return {
    format: RENAME_PATTERNS_FORMAT_ID,
    version: SYSTEM_CONFIG_VERSION,
    exportedAt: new Date().toISOString(),
    renameReplacePatterns: patterns ?? loadRenameReplacePatterns(),
  };
}

export function formatLocalFileTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${y}-${m}-${d}_${hh}${mm}${ss}`;
}

export async function downloadJsonFile(data: unknown, filename: string): Promise<boolean> {
  const safeName = filename.trim() || `ImageViewer_Export_${formatLocalFileTimestamp()}.json`;
  const jsonStr = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });

  // Prefer File System Access API in standalone PWA / Chromium so suggestedName is always populated in Save dialog
  if (typeof window !== "undefined" && "showSaveFilePicker" in window) {
    try {
      const handle = await (window as any).showSaveFilePicker({
        suggestedName: safeName,
        types: [
          {
            description: "JSON File",
            accept: { "application/json": [".json"] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return true;
    } catch (err: any) {
      if (err?.name === "AbortError") {
        return false;
      }
      // Fallback to <a download> when running inside restricted iframe or unsupported context
    }
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeName;
  link.setAttribute("download", safeName);
  link.type = "application/json";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 5000);
  return true;
}

export interface ImportSystemConfigResult {
  kind: "system-config" | "rename-patterns";
  appliedSettings: Partial<Record<PortableSystemStorageKey, string>>;
  appliedSettingsCount: number;
  importedPatternsCount: number;
  mergedPatterns: RenameReplacePattern[];
}

export function parseAndApplySystemConfigJson(
  rawText: string,
  options: {
    applySettings: boolean;
    patternImportMode: "merge" | "replace";
  }
): ImportSystemConfigResult {
  const parsed = JSON.parse(rawText);
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid JSON structure.");
  }

  const obj = parsed as Record<string, unknown>;
  const format = obj.format;

  const isSystemConfig = format === SYSTEM_CONFIG_FORMAT_ID || (typeof obj.settings === "object" && obj.settings !== null);
  const isPatternsOnly =
    format === RENAME_PATTERNS_FORMAT_ID ||
    Array.isArray(obj.renameReplacePatterns) ||
    Array.isArray(parsed);

  if (!isSystemConfig && !isPatternsOnly) {
    throw new Error("Unrecognized configuration JSON format.");
  }

  // 1. Extract & apply rename replace patterns
  let rawPatterns: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawPatterns = parsed;
  } else if (Array.isArray(obj.renameReplacePatterns)) {
    rawPatterns = obj.renameReplacePatterns;
  }
  const incomingPatterns = sanitizeRenamePatterns(rawPatterns);

  let mergedPatterns = loadRenameReplacePatterns();
  if (incomingPatterns.length > 0 || options.patternImportMode === "replace") {
    if (options.patternImportMode === "replace") {
      mergedPatterns = incomingPatterns;
    } else {
      const existingPairs = new Set(mergedPatterns.map((p) => `${p.search}\u0000${p.replace}`));
      const additions: RenameReplacePattern[] = [];
      for (const p of incomingPatterns) {
        const key = `${p.search}\u0000${p.replace}`;
        if (!existingPairs.has(key)) {
          existingPairs.add(key);
          additions.push(p);
        }
      }
      mergedPatterns = [...mergedPatterns, ...additions];
    }
    saveRenameReplacePatterns(mergedPatterns);
  }

  // 2. Extract & apply portable settings if allowed & present
  const appliedSettings: Partial<Record<PortableSystemStorageKey, string>> = {};
  let appliedSettingsCount = 0;

  if (options.applySettings && isSystemConfig && obj.settings && typeof obj.settings === "object") {
    const rawSettings = obj.settings as Record<string, unknown>;
    const allowedSet = new Set<string>(PORTABLE_SYSTEM_STORAGE_KEYS);
    for (const [k, v] of Object.entries(rawSettings)) {
      if (!allowedSet.has(k)) continue;
      if (typeof v !== "string") continue;
      try {
        localStorage.setItem(k, v);
        appliedSettings[k as PortableSystemStorageKey] = v;
        appliedSettingsCount++;
      } catch {
        // ignore storage errors
      }
    }
  }

  window.dispatchEvent(
    new CustomEvent(SYSTEM_CONFIG_UPDATED_EVENT, {
      detail: {
        appliedSettings,
        mergedPatterns,
      },
    })
  );

  return {
    kind: isSystemConfig ? "system-config" : "rename-patterns",
    appliedSettings,
    appliedSettingsCount,
    importedPatternsCount: incomingPatterns.length,
    mergedPatterns,
  };
}

/**
 * Extracts a leading symbol + optional trailing space (e.g. "● ", "■ ", "★") from a name if present.
 */
export function extractLeadingSymbolPrefix(name: string): string {
  if (!name) return "";
  const match = name.match(/^([^\p{L}\p{N}\s_]+ ?)/u);
  return match ? match[1] : "";
}
