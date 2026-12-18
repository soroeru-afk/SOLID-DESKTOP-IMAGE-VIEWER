import React, { useEffect, useState, useMemo, useRef, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import {
  motion,
  AnimatePresence,
  useAnimation,
  useMotionValue,
  Reorder,
} from "motion/react";
import JSZip from "jszip";
import {
  Download,
  ZoomIn,
  ZoomOut,
  Folder,
  FolderOpen,
  LayoutGrid,
  List,
  ScatterChart,
  Trash2,
  Maximize,
  Minimize,
  GripVertical,
  X,
  Image as ImageIcon,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  ChevronsUp,
  ChevronsDown,
  Check,
  PanelLeft,
  PanelRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  Minus,
  RotateCw,
  RotateCcw,
  RefreshCw,
  MonitorSmartphone,
  Edit2,
  Search,
  FlipHorizontal,
  Palette,
  Star,
  Smartphone,
  RectangleHorizontal,
  ExternalLink,
  Eye,
  EyeOff,
  Play,
  Pause,
  Square,
  AlertTriangle,
  Bookmark,
  Zap,
  Pin,
  FolderPlus,
  FilePlus,
  Layers,
  Terminal,
  Settings,
  Sliders,
  Folders,
  Mouse,
  MoveVertical,
  Keyboard,
  Wifi,
  WifiOff,
  Undo,
  Crop,
  FileText,
  Upload,
} from "lucide-react";
import {
  ImageRecord,
  DatasetRecord,
  CategoryRecord,
  getAllDatasets,
  createDataset,
  deleteDataset,
  getImagesByDataset,
  getFirstImageOfDataset,
  getCoverImageOfDataset,
  updateDatasetCoverImage,
  updateDatasetCoverPosition,
  updateDatasetPinned,
  getAllImages,
  storeImages,
  clearAll,
  deleteImage,
  updateImagesVisibility,
  renameImage,
  updateImagesDataset,
  copyImagesToDataset,
  renameDataset,
  getTotalImageCount,
  getImageCountByDataset,
  updateDatasetDate,
  updateImagesOrder,
  getAllCategories,
  createCategory,
  renameCategory,
  updateCategoryParent,
  deleteCategory,
  updateCategoryColor,
  updateCategoryIcon,
  updateCategoryCoverPosition,
  updateCategoryCoverImage,
  getImageById,
  updateCategoriesOrder,
  updateDatasetsOrder,
  updateDatasetCategory,
  updateImageDimensionsBatch,
  scanImageSizesInScope,
  getImagesByIds,
  ScannedImageMeta,
} from "./lib/db";
import {
  SizeFilterMode,
  getSizeBucketKey,
  buildSizeBuckets,
} from "./lib/sizeUtils";
import { FolderIconComponent, FOLDER_ICON_OPTIONS } from "./components/FolderIcon";
import { Panel, SolidButton } from "./components/ui";
import { CategoryTree } from "./components/CategoryTree";
import { CategoryExplorer } from "./components/CategoryExplorer";
import { PromptInspectorModal } from "./components/modals";
import { cn } from "./lib/utils";
import { ReactSortable } from "react-sortablejs";
import {
  buildSystemConfigExportPayload,
  downloadJsonFile,
  formatLocalFileTimestamp,
  parseAndApplySystemConfigJson,
} from "./lib/systemConfig";

type ViewMode = "grid-sq" | "grid-ma" | "grid-un" | "list" | "free";
type UniformCropPosition = "top" | "upper" | "center" | "bottom" | "left" | "right";

export interface QuickStockRecord {
  id: string;
  name: string;
  createdAt: number;
  datasetId: string | null;
  categoryId: string | null;
  isCategoryImagesView?: boolean;
  datasetName?: string;
  categoryName?: string;
  viewMode: ViewMode;
  scale: number;
  gap: number;
  orientationFilter: "all" | "portrait" | "landscape";
  sortField: "name" | "size" | "type" | "date" | "custom" | "random";
  sortOrders: Record<string, "asc" | "desc">;
  showHiddenImages: boolean;
  searchQuery: string;
  scrollTop: number;
  scrollRatio: number;
  anchorImageId?: string;
  uniformRatioMode?: "auto" | "fixed";
  uniformAutoMethod?: "geometric" | "median";
  uniformFixedAspect?: number;
  uniformCropPosition?: UniformCropPosition;
}

interface ImageMetadata {
  bg: "black" | "white" | "checkerboard";
  width: number;
  height: number;
}

const analyzeImageBlob = async (blob: Blob): Promise<ImageMetadata> => {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const originalWidth = img.width || 1;
      const originalHeight = img.height || 1;
      const fallback = { bg: "checkerboard" as const, width: originalWidth, height: originalHeight };
      const resolveBg = (bg: "black" | "white" | "checkerboard") => resolve({ bg, width: originalWidth, height: originalHeight });

      // Fast-path for JPEGs: JPEGs never have alpha transparency
      const isJpeg = blob.type.includes("jpeg") || blob.type.includes("jpg");

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return resolve(fallback);

      const MAX_SIZE = 32;
      let width = img.width;
      let height = img.height;
      if (width > MAX_SIZE || height > MAX_SIZE) {
        const ratio = Math.min(MAX_SIZE / width, MAX_SIZE / height);
        width = Math.floor(width * ratio);
        height = Math.floor(height * ratio);
      }
      if (width === 0 || height === 0) return resolve(fallback);
      
      canvas.width = width;
      canvas.height = height;
      ctx.drawImage(img, 0, 0, width, height);

      try {
        const imageData = ctx.getImageData(0, 0, width, height).data;

        if (isJpeg) {
          let totalLum = 0;
          for (let i = 0; i < imageData.length; i += 4) {
            totalLum += 0.299 * imageData[i] + 0.587 * imageData[i + 1] + 0.114 * imageData[i + 2];
          }
          const avgBrightness = totalLum / (width * height);
          return resolveBg(avgBrightness > 128 ? "white" : "black");
        }

        let transparentCount = 0;
        let totalBrightness = 0;
        let nonTransparentCount = 0;

        for (let i = 0; i < imageData.length; i += 4) {
          const a = imageData[i + 3];
          if (a < 250) {
            transparentCount++;
          }
          if (a > 10) {
            const r = imageData[i];
            const g = imageData[i + 1];
            const b = imageData[i + 2];
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            totalBrightness += lum;
            nonTransparentCount++;
          }
        }

        const totalPixels = width * height;
        const hasAlpha = (transparentCount / totalPixels) > 0.001 || transparentCount > 2;

        // Check 4 corners for white background logo detection
        const checkCornerWhite = (x: number, y: number) => {
          const idx = (y * width + x) * 4;
          const r = imageData[idx];
          const g = imageData[idx + 1];
          const b = imageData[idx + 2];
          const a = imageData[idx + 3];
          return a > 240 && r >= 240 && g >= 240 && b >= 240;
        };
        const c1 = checkCornerWhite(0, 0);
        const c2 = checkCornerWhite(width - 1, 0);
        const c3 = checkCornerWhite(0, height - 1);
        const c4 = checkCornerWhite(width - 1, height - 1);
        const isWhiteBgLogo = c1 && c2 && c3 && c4 && (blob.type.includes("png") || blob.type.includes("svg") || blob.type.includes("webp") || blob.type.includes("gif"));

        if (hasAlpha || isWhiteBgLogo) {
          return resolveBg("checkerboard");
        } else {
          const avgBrightness = nonTransparentCount > 0 ? totalBrightness / nonTransparentCount : 128;
          return resolveBg(avgBrightness > 128 ? "white" : "black");
        }
      } catch (e) {
        resolve(fallback);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ bg: "checkerboard", width: 1, height: 1 });
    };
    img.src = url;
  });
};

interface LoadedImage extends ImageRecord {
  url: string;
  randomX: number;
  randomY: number;
  randomRotation: number;
  hasDimensions?: boolean;
}

const measureBlobDimensions = (blob: Blob): Promise<{ width: number; height: number } | null> => {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      const w = img.naturalWidth || img.width || 0;
      const h = img.naturalHeight || img.height || 0;
      URL.revokeObjectURL(url);
      resolve(w > 0 && h > 0 ? { width: w, height: h } : null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
};

const formatBytes = (bytes: number) => {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
};


const getFilesFromDataTransferItems = async (items: DataTransferItemList) => {
  const files: File[] = [];
  const queue: any[] = [];
  const folderNames = new Set<string>();
  
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file') {
      const entry = item.webkitGetAsEntry?.();
      if (entry) {
        queue.push(entry);
        if (entry.isDirectory) {
          folderNames.add(entry.name);
        }
      } else {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }
  
  while (queue.length > 0) {
    const entry = queue.shift();
    if (entry.isFile) {
      const file = await new Promise<File>((resolve) => entry.file(resolve));
      files.push(file);
    } else if (entry.isDirectory) {
      const dirReader = entry.createReader();
      let allEntries: any[] = [];
      
      const readAll = async () => {
        return new Promise<any[]>((resolve) => {
          dirReader.readEntries(async (entries: any[]) => {
            if (entries.length > 0) {
              allEntries.push(...entries);
              await readAll();
            }
            resolve(allEntries);
          });
        });
      };
      
      await readAll();
      queue.push(...allEntries);
    }
  }
  
  return { files, folderNames: Array.from(folderNames) };
};

export default function App() {
  const [datasets, setDatasets] = useState<DatasetRecord[]>([]);
  const [datasetCounts, setDatasetCounts] = useState<Record<string, number>>(
    {},
  );
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [expandedCategoryIds, setExpandedCategoryIds] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem("app_expandedCategoryIds");
      return saved ? new Set(JSON.parse(saved)) : new Set();
    } catch {
      return new Set();
    }
  });
  const [activeCategoryId, setActiveCategoryId] = useState<string | null>(() => {
    const saved = localStorage.getItem("app_activeCategoryId");
    return saved || null;
  });
  const [isCategoryImagesView, setIsCategoryImagesView] = useState(false);

  // Category Modals and DnD
  const [showNewCategoryModal, setShowNewCategoryModal] = useState(false);
  const [categoryNameInput, setCategoryNameInput] = useState("");
  const [newCategoryParentId, setNewCategoryParentId] = useState<string | null>(null);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [showDeleteCategoryModal, setShowDeleteCategoryModal] = useState(false);
  const [categoryToDelete, setCategoryToDelete] = useState<CategoryRecord | null>(null);
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null);
  const [draggedDatasetId, setDraggedDatasetId] = useState<string | null>(null);
  const [targetCategoryIdForNewDataset, setTargetCategoryIdForNewDataset] = useState<string | null>(null);

  // Move Modal State (For Category and Dataset move selection)
  const [showMoveItemModal, setShowMoveItemModal] = useState(false);
  const [itemToMove, setItemToMove] = useState<{
    type: "category" | "dataset";
    item: CategoryRecord | DatasetRecord;
  } | null>(null);

  useEffect(() => {
    localStorage.setItem("app_expandedCategoryIds", JSON.stringify(Array.from(expandedCategoryIds)));
  }, [expandedCategoryIds]);

  useEffect(() => {
    if (activeCategoryId) {
      localStorage.setItem("app_activeCategoryId", activeCategoryId);
    } else {
      localStorage.removeItem("app_activeCategoryId");
    }
  }, [activeCategoryId]);

  const [activeDatasetId, setActiveDatasetId] = useState<string | null>(() => {
    const saved = localStorage.getItem("app_activeDatasetId");
    if (saved === "all") return null;
    return saved || null;
  });

  useEffect(() => {
    if (activeDatasetId && activeDatasetId !== "all") {
      localStorage.setItem("app_activeDatasetId", activeDatasetId);
    } else {
      localStorage.removeItem("app_activeDatasetId");
    }
  }, [activeDatasetId]);


  const [datasetViewMode, setDatasetViewMode] = useState<"list" | "dropdown">(
    "list",
  );

  const [images, setImages] = useState<LoadedImage[]>([]);
  const [showHiddenImages, setShowHiddenImages] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchScope, setSearchScope] = useState<"all" | "sub" | "direct">("all");
  const [searchResultGrouping, setSearchResultGrouping] = useState<"folder" | "flat">("folder");
  const [searchViewType, setSearchViewType] = useState<"card" | "list">("card");
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<LoadedImage[]>([]);

  // Hybrid Size & Ratio Filter + Sectioned Grouping + Scope Size Extraction
  const [sizeFilterMode, setSizeFilterMode] = useState<SizeFilterMode>(() => {
    const saved = localStorage.getItem("app_size_filter_mode");
    return saved === "pixel" ? "pixel" : "ratio";
  });
  const [sizeFilterValue, setSizeFilterValue] = useState<string>("all");
  const [groupBySize, setGroupBySize] = useState<boolean>(() => {
    return localStorage.getItem("app_group_by_size") === "true";
  });
  const [collapsedSizeGroups, setCollapsedSizeGroups] = useState<Set<string>>(new Set());
  const [scopeScanResults, setScopeScanResults] = useState<ScannedImageMeta[] | null>(null);
  const [scopeScanLabel, setScopeScanLabel] = useState<string>("");
  const [isScanningScope, setIsScanningScope] = useState<boolean>(false);
  const [isScopeExtractView, setIsScopeExtractView] = useState<boolean>(false);
  const [isMeasuringUnknown, setIsMeasuringUnknown] = useState<boolean>(false);

  useEffect(() => {
    localStorage.setItem("app_size_filter_mode", sizeFilterMode);
    setSizeFilterValue("all");
  }, [sizeFilterMode]);

  useEffect(() => {
    localStorage.setItem("app_group_by_size", String(groupBySize));
  }, [groupBySize]);

  const pendingDimUpdatesRef = useRef<Map<string, { id: string; width: number; height: number }>>(new Map());
  const dimFlushTimerRef = useRef<number | null>(null);
  const dimScanSessionRef = useRef<number>(0);

  const queueDimensionPersist = (id: string, width: number, height: number) => {
    if (width <= 0 || height <= 0) return;
    pendingDimUpdatesRef.current.set(id, { id, width, height });
    if (dimFlushTimerRef.current !== null) {
      window.clearTimeout(dimFlushTimerRef.current);
    }
    dimFlushTimerRef.current = window.setTimeout(() => {
      const batch: { id: string; width: number; height: number }[] = [];
      pendingDimUpdatesRef.current.forEach((v) => batch.push(v));
      pendingDimUpdatesRef.current.clear();
      dimFlushTimerRef.current = null;
      if (batch.length > 0) {
        updateImageDimensionsBatch(batch).catch(() => {});
      }
    }, 800);
  };

  useEffect(() => {
    const total = datasets
      .reduce((acc, ds) => acc + (datasetCounts[ds.id] || 0), 0);
    setTotalImagesCount(total);
  }, [datasets, datasetCounts]);

  const [searchInput, setSearchInput] = useState("");
  const [totalImagesCount, setTotalImagesCount] = useState<number>(0);
  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    const saved = localStorage.getItem("app_viewMode");

  return (saved as ViewMode) || "grid-sq";
  });
  const [openAction, setOpenAction] = useState<"click" | "dblclick">(() => {
    const saved = localStorage.getItem("app_openAction");

  return (saved as "click" | "dblclick") || "click";
  });
  const [appFont, setAppFont] = useState<"GOTHIC" | "MARU" | "MEIRYO" | "MONO">(() => {
    const saved = localStorage.getItem("app_font");

  return (saved as "GOTHIC" | "MARU" | "MEIRYO" | "MONO") || "GOTHIC";
  });

  useEffect(() => {
    localStorage.setItem("app_font", appFont);
    document.documentElement.setAttribute("data-font", appFont);
  }, [appFont]);

  const [theme, setTheme] = useState<
    "NAVY" | "BLACK" | "TRUE_BLACK" | "PAPER" | "PINK" | "WHITE" | "LIGHT" | "LIGHT_GRAY" | "GRAY" | "BROWN" | "MOCHA" | "OLIVE" | "RED"
  >(() => {
    const saved = localStorage.getItem("app_theme");
    if (saved === "WARM_GRAY" || saved === "COOL_GRAY") return "LIGHT_GRAY";
    return (saved as any) || "BLACK";
  });
  const [canvasBg, setCanvasBg] = useState<
    "theme" | "auto" | "black" | "white" | "checker"
  >("theme");
  const isWhiteTheme = theme === "WHITE";
  const isLightTheme = theme === "LIGHT";
  const isPaperTheme = theme === "PAPER";
  const isLightGrayTheme = theme === "LIGHT_GRAY";
  const isGrayTheme = theme === "GRAY";
  const [isThemeMenuOpen, setIsThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const [isCustomMenuOpen, setIsCustomMenuOpen] = useState(false);
  const customMenuRef = useRef<HTMLDivElement>(null);
  const [isUiMenuOpen, setIsUiMenuOpen] = useState(false);
  const uiMenuRef = useRef<HTMLDivElement>(null);
  const [isCustomOrderingPending, setIsCustomOrderingPending] = useState(false);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setIsThemeMenuOpen(false);
      }
      if (customMenuRef.current && !customMenuRef.current.contains(e.target as Node)) {
        setIsCustomMenuOpen(false);
      }
      if (uiMenuRef.current && !uiMenuRef.current.contains(e.target as Node)) {
        setIsUiMenuOpen(false);
      }
    };
    if (isThemeMenuOpen || isCustomMenuOpen || isUiMenuOpen) {
      document.addEventListener("mousedown", handleOutsideClick);
    }
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [isThemeMenuOpen, isCustomMenuOpen, isUiMenuOpen]);

  const cycleTheme = () => {
    const themes: Array<
      "NAVY" | "BLACK" | "TRUE_BLACK" | "PAPER" | "PINK" | "WHITE" | "LIGHT" | "LIGHT_GRAY" | "GRAY" | "BROWN" | "MOCHA" | "OLIVE" | "RED"
    > = ["WHITE", "LIGHT", "LIGHT_GRAY", "GRAY", "NAVY", "BLACK", "TRUE_BLACK", "PINK", "BROWN", "MOCHA", "PAPER", "OLIVE", "RED"];
    setTheme((prev) => themes[(themes.indexOf(prev as any) + 1) % themes.length]);
  };

  const [sortField, setSortField] = useState<"name" | "size" | "type" | "date" | "custom" | "random">(() => {
    const saved = localStorage.getItem("app_sort_field");
    return (saved as any) || "name";
  });
  const [orientationFilter, setOrientationFilter] = useState<"all" | "portrait" | "landscape">("all");
  const [randomSeed, setRandomSeed] = useState(0);
  const [sortOrders, setSortOrders] = useState<Record<string, "asc" | "desc">>(() => {
    try {
      const saved = localStorage.getItem("app_sort_orders");
      if (saved) return JSON.parse(saved);
    } catch {}
    return {
      name: "asc",
      size: "desc",
      type: "asc",
      date: "desc",
      custom: "asc",
    };
  });

  useEffect(() => {
    localStorage.setItem("app_sort_field", sortField);
  }, [sortField]);

  useEffect(() => {
    localStorage.setItem("app_sort_orders", JSON.stringify(sortOrders));
  }, [sortOrders]);
  const [scales, setScales] = useState<Record<string, number>>({
    "grid-sq": 375,
    "grid-ma": 375,
    "grid-un": 375,
    list: 375,
    free: 350,
  });
  const [gaps, setGaps] = useState<Record<string, number>>({
    "grid-sq": 0,
    "grid-ma": 0,
    "grid-un": 0,
    list: 0,
    free: 0,
  });

  // Navigation History (BACK / NEXT 閲覧ナビゲーション履歴 - フォーメーション・スクロール位置保持)
  const [navHistory, setNavHistory] = useState<Array<{
    activeDatasetId: string | null;
    activeCategoryId: string | null;
    isCategoryImagesView: boolean;
    viewMode: ViewMode;
    orientationFilter: "all" | "portrait" | "landscape";
    scales: Record<string, number>;
    gaps: Record<string, number>;
    sortField: "name" | "size" | "type" | "date" | "custom" | "random";
    searchQuery: string;
    scrollTop: number;
  }>>(() => [
    {
      activeDatasetId: (() => {
        const saved = localStorage.getItem("app_activeDatasetId");
        return saved === "all" ? null : saved || null;
      })(),
      activeCategoryId: localStorage.getItem("app_activeCategoryId") || null,
      isCategoryImagesView: false,
      viewMode: (localStorage.getItem("app_viewMode") as ViewMode) || "grid-sq",
      orientationFilter: "all",
      scales: { "grid-sq": 375, "grid-ma": 375, "grid-un": 375, list: 375, free: 350 },
      gaps: { "grid-sq": 0, "grid-ma": 0, "grid-un": 0, list: 0, free: 0 },
      sortField: "name",
      searchQuery: "",
      scrollTop: 0,
    },
  ]);
  const [navIndex, setNavIndex] = useState<number>(0);
  const isNavigatingRef = useRef<boolean>(false);
  const pendingScrollRestoreRef = useRef<{
    scrollTop: number;
    scrollRatio: number;
    anchorImageId?: string;
    maxAttempts: number;
    count: number;
  } | null>(null);
  const suppressScrollTrackingUntilRef = useRef<number>(0);
  const pendingResetToTopRef = useRef<boolean>(false);
  const skipAutoResetToTopRef = useRef<boolean>(false);

  useEffect(() => {
    if (isNavigatingRef.current) {
      isNavigatingRef.current = false;
      return;
    }
    const currentScrollTop = scrollContainerRef.current?.scrollTop || 0;
    const current = navHistory[navIndex];

    if (
      current &&
      current.activeDatasetId === activeDatasetId &&
      current.activeCategoryId === activeCategoryId &&
      current.isCategoryImagesView === isCategoryImagesView &&
      current.viewMode === viewMode &&
      current.orientationFilter === orientationFilter &&
      current.searchQuery === searchQuery
    ) {
      return;
    }

    const newState = {
      activeDatasetId,
      activeCategoryId,
      isCategoryImagesView,
      viewMode,
      orientationFilter,
      scales: { ...scales },
      gaps: { ...gaps },
      sortField,
      searchQuery,
      scrollTop: 0,
    };

    setNavHistory((prev) => {
      const updatedPrev = [...prev];
      if (updatedPrev[navIndex]) {
        updatedPrev[navIndex] = {
          ...updatedPrev[navIndex],
          scrollTop: currentScrollTop,
        };
      }
      const sliced = updatedPrev.slice(0, navIndex + 1);
      return [...sliced, newState];
    });
    setNavIndex((prev) => prev + 1);
  }, [
    activeDatasetId,
    activeCategoryId,
    isCategoryImagesView,
    viewMode,
    orientationFilter,
    searchQuery,
  ]);

  const canNavBack = navIndex > 0;
  const canNavNext = navIndex < navHistory.length - 1;

  const applyNavState = (targetIndex: number) => {
    const targetState = navHistory[targetIndex];
    if (!targetState) return;

    const currentScrollTop = scrollContainerRef.current?.scrollTop || 0;
    setNavHistory((prev) => {
      const updated = [...prev];
      if (updated[navIndex]) {
        updated[navIndex] = {
          ...updated[navIndex],
          scrollTop: currentScrollTop,
        };
      }
      return updated;
    });

    isNavigatingRef.current = true;
    setNavIndex(targetIndex);
    setActiveDatasetId(targetState.activeDatasetId);
    setActiveCategoryId(targetState.activeCategoryId);
    setIsCategoryImagesView(targetState.isCategoryImagesView);
    if (targetState.viewMode) setViewMode(targetState.viewMode);
    if (targetState.orientationFilter) setOrientationFilter(targetState.orientationFilter);
    if (targetState.scales) setScales(targetState.scales);
    if (targetState.gaps) setGaps(targetState.gaps);
    if (targetState.sortField) setSortField(targetState.sortField);
    if (targetState.searchQuery !== undefined) {
      setSearchQuery(targetState.searchQuery);
      setSearchInput(targetState.searchQuery);
    }

    const targetScrollTop = targetState.scrollTop || 0;
    pendingScrollRestoreRef.current = {
      scrollTop: targetScrollTop,
      scrollRatio: 0,
      maxAttempts: 12,
      count: 0,
    };
    const doRestore = () => {
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = targetScrollTop;
      }
    };
    doRestore();
    setTimeout(doRestore, 30);
    setTimeout(doRestore, 100);
    setTimeout(doRestore, 250);
    setTimeout(doRestore, 450);
  };

  const handleNavBack = () => {
    if (!canNavBack) return;
    applyNavState(navIndex - 1);
  };

  const handleNavNext = () => {
    if (!canNavNext) return;
    applyNavState(navIndex + 1);
  };

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<any>(null);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, []);

  const handleInstallPWA = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredInstallPrompt(null);
    }
  };

  useEffect(() => {
    if (activeDatasetId) {
      const savedScales = localStorage.getItem(`app_scales_${activeDatasetId}`);
      if (savedScales) {
        try {
          const parsed = JSON.parse(savedScales);
          if (!parsed.free || parsed.free < 250) {
            parsed.free = 350;
          }
          if (!parsed["grid-un"]) {
            parsed["grid-un"] = parsed["grid-sq"] || 375;
          }
          setScales(parsed);
        } catch {
          setScales({
            "grid-sq": 375,
            "grid-ma": 375,
            "grid-un": 375,
            list: 375,
            free: 350,
          });
        }
      } else {
        setScales({
          "grid-sq": 375,
          "grid-ma": 375,
          "grid-un": 375,
          list: 375,
          free: 350,
        });
      }

      const savedGaps = localStorage.getItem(`app_gaps_${activeDatasetId}`);
      if (savedGaps) {
        const parsedGaps = JSON.parse(savedGaps);
        if (parsedGaps["grid-un"] === undefined) {
          parsedGaps["grid-un"] = parsedGaps["grid-sq"] ?? 0;
        }
        setGaps(parsedGaps);
      } else {
        setGaps({
          "grid-sq": 0,
          "grid-ma": 0,
          "grid-un": 0,
          list: 0,
          free: 0,
        });
      }

      const savedCanvasBg = localStorage.getItem(`app_canvasBg_${activeDatasetId}`);
      if (savedCanvasBg) {
        setCanvasBg(savedCanvasBg as any);
      } else {
        setCanvasBg("theme");
      }

      const savedSortField = localStorage.getItem(`app_sortField_${activeDatasetId}`);
      if (savedSortField) {
        setSortField(savedSortField as any);
      } else {
        setSortField("name");
      }

      const savedSortOrders = localStorage.getItem(`app_sortOrders_${activeDatasetId}`);
      if (savedSortOrders) {
        try {
          setSortOrders({
            name: "asc",
            size: "desc",
            type: "asc",
            date: "desc",
            custom: "asc",
            ...JSON.parse(savedSortOrders)
          });
        } catch(e) {
          // ignore
        }
      } else {
        setSortOrders({
          name: "asc",
          size: "desc",
          type: "asc",
          date: "desc",
          custom: "asc",
        });
      }

      const savedRandomSeed = localStorage.getItem(`app_randomSeed_${activeDatasetId}`);
      if (savedRandomSeed) {
        setRandomSeed(parseInt(savedRandomSeed, 10));
      } else {
        setRandomSeed(0);
      }
    }
  }, [activeDatasetId]);

  useEffect(() => {
    localStorage.setItem("app_viewMode", viewMode);
  }, [viewMode]);

  useEffect(() => {
    localStorage.setItem("app_openAction", openAction);
  }, [openAction]);

  useEffect(() => {
    if (activeDatasetId) {
      localStorage.setItem(`app_scales_${activeDatasetId}`, JSON.stringify(scales));
    }
  }, [scales, activeDatasetId]);

  useEffect(() => {
    if (activeDatasetId) {
      localStorage.setItem(`app_gaps_${activeDatasetId}`, JSON.stringify(gaps));
    }
  }, [gaps, activeDatasetId]);

  useEffect(() => {
    localStorage.setItem("app_theme", theme);
    document.documentElement.setAttribute("data-theme", theme);
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    let color = "#0B0C0D"; // default for BLACK
    if (theme === "TRUE_BLACK") color = "#000000";
    else if (theme === "WHITE") color = "#ffffff";
    else if (theme === "LIGHT") color = "#e2e8f0";
    else if (theme === "LIGHT_GRAY") color = "#e3e3e3";
    else if (theme === "COOL_GRAY") color = "#bfc9d6";
    else if (theme === "GRAY") color = "#c7c7c7";
    else if (theme === "PAPER") color = "#F2EFE6";
    else if (theme === "RED") color = "#0d0404";
    else if (theme === "NAVY") color = "#06090e";
    else if (theme === "BROWN") color = "#1a1614";
    else if (theme === "PINK") color = "#1a1215";
    else if (theme === "MOCHA") color = "#59483a";
    else if (theme === "OLIVE") color = "#12160d";

    if (metaThemeColor) {
      metaThemeColor.setAttribute("content", color);
    } else {
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.content = color;
      document.head.appendChild(meta);
    }
  }, [theme]);

  useEffect(() => {
    if (activeDatasetId) {
      localStorage.setItem(`app_canvasBg_${activeDatasetId}`, canvasBg);
    }
  }, [canvasBg, activeDatasetId]);

  useEffect(() => {
    if (activeDatasetId) {
      localStorage.setItem(`app_sortField_${activeDatasetId}`, sortField);
    }
  }, [sortField, activeDatasetId]);

  useEffect(() => {
    if (activeDatasetId) {
      localStorage.setItem(`app_sortOrders_${activeDatasetId}`, JSON.stringify(sortOrders));
    }
  }, [sortOrders, activeDatasetId]);

  useEffect(() => {
    if (activeDatasetId) {
      localStorage.setItem(`app_randomSeed_${activeDatasetId}`, randomSeed.toString());
    }
  }, [randomSeed, activeDatasetId]);

  const scaleKey = orientationFilter === "all" ? viewMode : `${viewMode}-${orientationFilter}`;
  const itemScale = scales[scaleKey] ?? scales[viewMode] ?? (viewMode === "free" ? 350 : 375);
  const gridGap = gaps[scaleKey] ?? gaps[viewMode] ?? 0;

  const [selectedImage, setSelectedImage] = useState<LoadedImage | null>(null);
  const selectedImageRef = useRef<LoadedImage | null>(null);
  const isScrollTrackingUpdateRef = useRef(false);
  const scrollTimerRef = useRef<number | null>(null);
  const isScrollingRef = useRef(false);
  const lastScaleOrGapChangeTimeRef = useRef<number>(0);

  useEffect(() => {
    selectedImageRef.current = selectedImage;
  }, [selectedImage]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState<string>("");
  const [isReadingDirectory, setIsReadingDirectory] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFullscreenUI, setShowFullscreenUI] = useState(true);
  const [isPromptModalOpen, setIsPromptModalOpen] = useState(false);
  const [fullscreenScale, setFullscreenScale] = useState(1);
  const [fullscreenRotation, setFullscreenRotation] = useState(0);
  const [fullscreenFlipX, setFullscreenFlipX] = useState(false);
  const imgControls = useAnimation();
  const imgX = useMotionValue(0);
  const imgY = useMotionValue(0);
  const [imgDims, setImgDims] = useState({ w: 0, h: 0 });

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const systemConfigImportInputRef = useRef<HTMLInputElement>(null);

  interface ScrollAnchorState {
    id: string;
    targetOffsetY: number;
    isTop: boolean;
    isBottom: boolean;
  }

  const scaleAnchorRef = useRef<ScrollAnchorState | null>(null);
  const isSliderInteractingRef = useRef<boolean>(false);

  // 画像サイズ(SIZE)・隙間(GAP)変更時に、現在見ている画像の位置を維持するアンカー検出関数
  const captureScrollAnchor = React.useCallback((): ScrollAnchorState | null => {
    const container = scrollContainerRef.current;
    if (!container || viewMode === "free") return null;

    const containerRect = container.getBoundingClientRect();
    const viewportCenterY = containerRect.height / 2;

    // 1. カオルさまが選択した対象画像（selectedImage）があれば、画面内外問わず最優先でアンカーとする！
    let anchorEl: HTMLElement | null = null;
    let isExplicitSelection = false;
    if (selectedImageRef.current) {
      const selEl = document.getElementById(`image-card-${selectedImageRef.current.id}`);
      if (selEl) {
        anchorEl = selEl;
        isExplicitSelection = true;
      }
    }

    // 2. なければ画面中央に最も近い画像カード要素を取得
    const cardElements = container.querySelectorAll<HTMLElement>("[id^='image-card-']");
    if (!anchorEl && cardElements.length > 0) {
      let closestDist = Infinity;
      const absoluteCenterY = containerRect.top + viewportCenterY;
      for (let i = 0; i < cardElements.length; i++) {
        const el = cardElements[i];
        const r = el.getBoundingClientRect();
        if (r.bottom > containerRect.top && r.top < containerRect.bottom) {
          const itemCenterY = r.top + r.height / 2;
          const dist = Math.abs(absoluteCenterY - itemCenterY);
          if (dist < closestDist) {
            closestDist = dist;
            anchorEl = el;
          }
        }
      }

      // 画面内に完全に入るものが無かった場合のフォールバック（最も近い要素）
      if (!anchorEl) {
        for (let i = 0; i < cardElements.length; i++) {
          const el = cardElements[i];
          const r = el.getBoundingClientRect();
          const itemCenterY = r.top + r.height / 2;
          const dist = Math.abs(absoluteCenterY - itemCenterY);
          if (dist < closestDist) {
            closestDist = dist;
            anchorEl = el;
          }
        }
      }
    }

    // 画像カードが全く存在しない場合のみスクロール位置で判定
    if (!anchorEl) {
      if (container.scrollTop <= 5) {
        return { id: "__TOP__", targetOffsetY: 0, isTop: true, isBottom: false };
      }
      return null;
    }

    const id = anchorEl.id.replace("image-card-", "");
    const rect = anchorEl.getBoundingClientRect();
    const currentOffsetY = (rect.top + rect.height / 2) - containerRect.top;
    // 選択画像がある場合は、何度最小・最大にしても常に画面中央（Focus位置）に保たれるよう viewportCenterY を設定！
    // 未選択時のみ、視線オフセットまたは中央を維持
    const isNearCenter = Math.abs(currentOffsetY - viewportCenterY) < containerRect.height * 0.25;
    const targetOffsetY = isExplicitSelection ? viewportCenterY : (isNearCenter ? viewportCenterY : currentOffsetY);

    return { id, targetOffsetY, isTop: false, isBottom: false };
  }, [viewMode]);

  const adjustAnchorScroll = React.useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || viewMode === "free") {
      scaleAnchorRef.current = null;
      return;
    }

    // scaleAnchorRef が存在するか、あるいは選択中画像があればフェイルセーフとしてアンカーとする
    let anchor = scaleAnchorRef.current;
    if (!anchor && selectedImageRef.current) {
      const selEl = document.getElementById(`image-card-${selectedImageRef.current.id}`);
      if (selEl) {
        anchor = {
          id: selectedImageRef.current.id,
          targetOffsetY: container.getBoundingClientRect().height / 2,
          isTop: false,
          isBottom: false,
        };
      }
    }
    if (!anchor) return;

    if (anchor.isTop) {
      container.scrollTop = 0;
    } else if (anchor.isBottom) {
      container.scrollTop = container.scrollHeight - container.clientHeight;
    } else {
      const el = document.getElementById(`image-card-${anchor.id}`);
      if (el) {
        const containerRect = container.getBoundingClientRect();
        const newRect = el.getBoundingClientRect();
        // コンテナのスクロール位置を加味した要素中心の絶対ContentY座標
        const elCenterContentY = container.scrollTop + (newRect.top - containerRect.top) + (newRect.height / 2);
        // 目標とするscrollTop = 要素中心の絶対ContentY座標 - ビューポート内オフセット
        const desiredScrollTop = elCenterContentY - anchor.targetOffsetY;
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        const clampedScrollTop = Math.max(0, Math.min(maxScroll, desiredScrollTop));

        if (Math.abs(container.scrollTop - clampedScrollTop) >= 0.5) {
          container.scrollTop = clampedScrollTop;
        }
      }
    }
  }, [viewMode]);

  // 画像サイズ(itemScale)・隙間(gridGap)の変更時に、今見ている画像の位置を維持
  // SquareのCSS Grid再計算やMasonryの列数再構築に対応するため、複数フレームに渡って確実に追従
  // ※ データセット/カテゴリー切替直後の localStorage からの scale/gap 読込では発火させない
  useLayoutEffect(() => {
    const isActivelyAdjustingScaleOrGap =
      scaleAnchorRef.current !== null ||
      performance.now() - lastScaleOrGapChangeTimeRef.current < 500;
    if (!isActivelyAdjustingScaleOrGap || pendingResetToTopRef.current) {
      return;
    }

    adjustAnchorScroll();
    const rafId1 = requestAnimationFrame(() => {
      adjustAnchorScroll();
      const rafId2 = requestAnimationFrame(() => {
        adjustAnchorScroll();
      });
      return () => cancelAnimationFrame(rafId2);
    });
    const tId1 = setTimeout(() => {
      adjustAnchorScroll();
    }, 40);
    const tId2 = setTimeout(() => {
      adjustAnchorScroll();
      if (!isSliderInteractingRef.current) {
        scaleAnchorRef.current = null;
      }
    }, 120);

    return () => {
      cancelAnimationFrame(rafId1);
      clearTimeout(tId1);
      clearTimeout(tId2);
    };
  }, [itemScale, gridGap, adjustAnchorScroll]);

  const setItemScale = (val: number) => {
    if (val === itemScale) return;
    lastScaleOrGapChangeTimeRef.current = performance.now();
    if (!scaleAnchorRef.current) {
      scaleAnchorRef.current = captureScrollAnchor();
    }
    setScales((prev) => ({ ...prev, [scaleKey]: val }));
  };

  const setGridGap = (val: number) => {
    if (val === gridGap) return;
    lastScaleOrGapChangeTimeRef.current = performance.now();
    if (!scaleAnchorRef.current) {
      scaleAnchorRef.current = captureScrollAnchor();
    }
    setGaps((prev) => ({ ...prev, [scaleKey]: val }));
  };
  const pendingFullscreenNav = useRef<{ direction: "next" | "prev"; datasetId: string } | null>(null);

  // Auto Scroll States & Loop
  const [autoScrollDir, setAutoScrollDir] = useState<"up" | "down" | null>(null);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState<number>(() => {
    const saved = localStorage.getItem("auto_scroll_speed");
    return saved ? parseInt(saved, 10) : 2;
  });
  const [autoScrollPxPerSec, setAutoScrollPxPerSec] = useState<number>(() => {
    const saved = localStorage.getItem("auto_scroll_px_per_sec");
    return saved ? parseInt(saved, 10) : 250;
  });
  const autoScrollDirRef = useRef<"up" | "down" | null>(null);
  const lastAutoScrollDirRef = useRef<"up" | "down">("down");
  const autoScrollPxPerSecRef = useRef<number>(autoScrollPxPerSec);

  useEffect(() => {
    localStorage.setItem("auto_scroll_speed", String(autoScrollSpeed));
  }, [autoScrollSpeed]);

  useEffect(() => {
    localStorage.setItem("auto_scroll_px_per_sec", String(autoScrollPxPerSec));
  }, [autoScrollPxPerSec]);

  // Wheel Scroll Settings (Sensitivity & Direction Invert)
  const [wheelSensitivity, setWheelSensitivity] = useState<number>(() => {
    const saved = localStorage.getItem("wheel_sensitivity");
    return saved ? parseFloat(saved) : 1.0;
  });
  const [wheelInvert, setWheelInvert] = useState<boolean>(() => {
    return localStorage.getItem("wheel_invert") === "true";
  });
  const wheelSensitivityRef = useRef<number>(wheelSensitivity);
  const wheelInvertRef = useRef<boolean>(wheelInvert);

  useEffect(() => {
    wheelSensitivityRef.current = wheelSensitivity;
    localStorage.setItem("wheel_sensitivity", String(wheelSensitivity));
  }, [wheelSensitivity]);

  useEffect(() => {
    wheelInvertRef.current = wheelInvert;
    localStorage.setItem("wheel_invert", String(wheelInvert));
  }, [wheelInvert]);

  // Drag Scroll Direction Setting (Invert)
  const [dragInvert, setDragInvert] = useState<boolean>(() => {
    return localStorage.getItem("drag_invert") === "true";
  });
  const dragInvertRef = useRef<boolean>(dragInvert);

  useEffect(() => {
    dragInvertRef.current = dragInvert;
    localStorage.setItem("drag_invert", String(dragInvert));
  }, [dragInvert]);

  // Keyboard Scroll Stop Mode ("REVERSE" | "SAME")
  const [kbdStopMode, setKbdStopMode] = useState<"REVERSE" | "SAME">(() => {
    const saved = localStorage.getItem("kbd_stop_mode");
    return (saved as "REVERSE" | "SAME") || "SAME"; // ユーザー（カオルさま）ご指定により移動中に同じキーで停止 (SAME KEY) をデフォルト化
  });
  const kbdStopModeRef = useRef<"REVERSE" | "SAME">(kbdStopMode);

  useEffect(() => {
    kbdStopModeRef.current = kbdStopMode;
    localStorage.setItem("kbd_stop_mode", kbdStopMode);
  }, [kbdStopMode]);

  // Arrow Key Function in List View ("SPEED" | "NAVIGATE")
  const [arrowKeyMode, setArrowKeyMode] = useState<"SPEED" | "NAVIGATE">(() => {
    const saved = localStorage.getItem("arrow_key_mode");
    return (saved as "SPEED" | "NAVIGATE") || "SPEED";
  });
  const arrowKeyModeRef = useRef<"SPEED" | "NAVIGATE">(arrowKeyMode);

  useEffect(() => {
    arrowKeyModeRef.current = arrowKeyMode;
    localStorage.setItem("arrow_key_mode", arrowKeyMode);
  }, [arrowKeyMode]);

  // Track mouse hovered image ID & scatter drag states for priority zIndex control
  const [hoveredImageId, setHoveredImageId] = useState<string | null>(null);
  const hoveredImageIdRef = useRef<string | null>(null);
  const [activeScatterDragId, setActiveScatterDragId] = useState<string | null>(null);
  const [lastDraggedImageId, setLastDraggedImageId] = useState<string | null>(null);

  useEffect(() => {
    hoveredImageIdRef.current = hoveredImageId;
  }, [hoveredImageId]);

  // Track last navigation source ("mouse" vs "keyboard") so Enter key prioritizes the intended target
  const lastNavSourceRef = useRef<"mouse" | "keyboard">("mouse");

  // Jog Drag States & Refs
  const [jogDragState, setJogDragState] = useState<{
    active: boolean;
    deltaY: number;
    currentSpeed: number;
    dir: "up" | "down" | null;
  }>({
    active: false,
    deltaY: 0,
    currentSpeed: 0,
    dir: null,
  });
  const isJogPointerDownRef = useRef(false);
  const jogStartYRef = useRef(0);
  const jogHasDraggedRef = useRef(false);

  // Image List Drag-to-Scroll Refs
  const isListPointerDownRef = useRef(false);
  const listDragStartYRef = useRef(0);
  const listDragStartXRef = useRef(0);
  const listHasDraggedRef = useRef(false);
  const wasAutoScrollingOnDownRef = useRef(false);
  const suppressNextClickRef = useRef(false);
  const listPointerIdRef = useRef<number | null>(null);
  const lastDragEndTimeRef = useRef(0);
  const [isListDragging, setIsListDragging] = useState(false);

  useEffect(() => {
    autoScrollPxPerSecRef.current = autoScrollPxPerSec;
  }, [autoScrollPxPerSec]);

  useEffect(() => {
    autoScrollDirRef.current = autoScrollDir;
    if (autoScrollDir) {
      lastAutoScrollDirRef.current = autoScrollDir;
    }
  }, [autoScrollDir]);

  useEffect(() => {
    if (!autoScrollDir) return;
    let animId: number;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const delta = (now - lastTime) / 1000;
      lastTime = now;
      if (scrollContainerRef.current) {
        const el = scrollContainerRef.current;
        const maxScroll = el.scrollHeight - el.clientHeight;
        const currentSpeed = autoScrollPxPerSecRef.current;
        const dirFactor = autoScrollDir === "down" ? 1 : -1;
        el.scrollBy({ top: dirFactor * currentSpeed * delta, behavior: "auto" });

        // 端に到達したら停止 (ただしユーザーが現在ドラッグ操作中の時は一時停止のみで状態クリアしない)
        if (
          (autoScrollDir === "down" && el.scrollTop >= maxScroll - 1) ||
          (autoScrollDir === "up" && el.scrollTop <= 1)
        ) {
          if (!isListPointerDownRef.current && !isJogPointerDownRef.current) {
            setAutoScrollDir(null);
            return;
          }
        }
      }
      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [autoScrollDir]);

  const setPresetSpeed = (level: number) => {
    const clamped = Math.max(1, Math.min(4, level));
    setAutoScrollSpeed(clamped);
    const px = clamped === 1 ? 100 : clamped === 2 ? 250 : clamped === 3 ? 500 : 1000;
    setAutoScrollPxPerSec(px);
  };

  const handleJogPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    isJogPointerDownRef.current = true;
    jogStartYRef.current = e.clientY;
    jogHasDraggedRef.current = false;

    setJogDragState({
      active: true,
      deltaY: 0,
      currentSpeed: autoScrollPxPerSecRef.current,
      dir: autoScrollDirRef.current,
    });
  };

  const handleJogPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isJogPointerDownRef.current) return;
    const dy = e.clientY - jogStartYRef.current;

    // 4px以上の移動でドラッグ（方向転換・速度調整）と判定
    if (Math.abs(dy) >= 4) {
      jogHasDraggedRef.current = true;
      const rawDir: "up" | "down" = dy < 0 ? "up" : "down";
      const newDir: "up" | "down" = dragInvertRef.current ? (rawDir === "up" ? "down" : "up") : rawDir;
      const dist = Math.abs(dy) - 4;

      // 微速 (75px/s) から大きくドラッグ時の超高速 (最大3600px/s) まで滑らかに加速
      const speed = Math.min(3600, Math.round(75 + Math.pow(dist, 1.45) * 3.4));

      setAutoScrollDir(newDir);
      setAutoScrollPxPerSec(speed);

      // 近似プリセット倍率も更新
      const approx = speed < 175 ? 1 : speed < 375 ? 2 : speed < 750 ? 3 : 4;
      setAutoScrollSpeed(approx);

      setJogDragState({
        active: true,
        deltaY: dy,
        currentSpeed: speed,
        dir: newDir,
      });
    } else {
      setJogDragState((prev) => ({
        ...prev,
        deltaY: dy,
      }));
    }
  };

  const handleJogPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isJogPointerDownRef.current) return;
    isJogPointerDownRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    const hadDragged = jogHasDraggedRef.current;
    setJogDragState({
      active: false,
      deltaY: 0,
      currentSpeed: 0,
      dir: null,
    });

    // 動かさずにクリックしただけの場合は「停止」（または停止中なら再開）
    if (!hadDragged) {
      if (autoScrollDirRef.current !== null) {
        setAutoScrollDir(null);
      } else {
        setAutoScrollDir(lastAutoScrollDirRef.current || "down");
      }
    }
  };

  const handleJogPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isJogPointerDownRef.current) return;
    isJogPointerDownRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setJogDragState({
      active: false,
      deltaY: 0,
      currentSpeed: 0,
      dir: null,
    });
  };

  // Image List Drag-to-Scroll Handlers (掴んで上下に滑らすジョグドラッグスクロール)
  const handleListPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (viewMode === "free" || sortedImages.length === 0) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const target = e.target as HTMLElement;
    // ボタンや入力欄、カスタムUIのクリック、並び替えハンドルのドラッグは除外
    if (target.closest("button, input, select, textarea, label, [data-interactive='true'], [data-scroll-controls='true'], .image-sort-handle")) {
      return;
    }

    listPointerIdRef.current = e.pointerId;
    isListPointerDownRef.current = true;
    listDragStartYRef.current = e.clientY;
    listDragStartXRef.current = e.clientX;
    listHasDraggedRef.current = false;
    wasAutoScrollingOnDownRef.current = autoScrollDirRef.current !== null;
  };

  const processListDragMove = (clientY: number) => {
    if (!isListPointerDownRef.current) return;
    const dy = clientY - listDragStartYRef.current;

    // 4px以上の移動でドラッグ判定
    if (!listHasDraggedRef.current) {
      if (Math.abs(dy) >= 4) {
        listHasDraggedRef.current = true;
        setIsListDragging(true);
        if (listPointerIdRef.current !== null && scrollContainerRef.current) {
          try {
            scrollContainerRef.current.setPointerCapture(listPointerIdRef.current);
          } catch {
            // ignore
          }
        }
      }
    }

    if (listHasDraggedRef.current) {
      if (Math.abs(dy) < 4) {
        // デッドゾーン (開始位置付近に戻った場合は一時停止)
        setAutoScrollDir(null);
        setJogDragState({
          active: true,
          deltaY: dy,
          currentSpeed: 0,
          dir: null,
        });
        return;
      }

      const rawDir: "up" | "down" = dy < 0 ? "up" : "down";
      const newDir: "up" | "down" = dragInvertRef.current ? (rawDir === "up" ? "down" : "up") : rawDir;
      const dist = Math.max(0, Math.abs(dy) - 4);
      const sens = Math.max(0.1, wheelSensitivityRef.current || 1.0);
      // ジョグパッドと同じ無段階カーブで加速 (75px/s から最大3600px/s)
      const speed = Math.min(3600, Math.round(75 + Math.pow(dist, 1.45) * 3.2 * sens));

      setAutoScrollDir(newDir);
      setAutoScrollPxPerSec(speed);

      const approx = speed < 175 ? 1 : speed < 375 ? 2 : speed < 750 ? 3 : 4;
      setAutoScrollSpeed(approx);

      setJogDragState({
        active: true,
        deltaY: dy,
        currentSpeed: speed,
        dir: newDir,
      });
    }
  };

  const finishListDrag = () => {
    if (!isListPointerDownRef.current) return;
    isListPointerDownRef.current = false;
    setIsListDragging(false);

    if (listPointerIdRef.current !== null && scrollContainerRef.current) {
      try {
        scrollContainerRef.current.releasePointerCapture(listPointerIdRef.current);
      } catch {
        // ignore
      }
      listPointerIdRef.current = null;
    }

    if (listHasDraggedRef.current) {
      lastDragEndTimeRef.current = performance.now();
      suppressNextClickRef.current = true;
      setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 400);

      // ドラッグ終了: 現在の速度で自動スクロールを維持し、画像クリック発火を完全阻止
      setJogDragState({
        active: false,
        deltaY: 0,
        currentSpeed: 0,
        dir: null,
      });
      if (autoScrollDirRef.current) {
        triggerWheelHud(autoScrollDirRef.current, autoScrollPxPerSecRef.current);
      }
    } else {
      // ドラッグせずクリックのみの場合
      if (wasAutoScrollingOnDownRef.current) {
        // スクロール動作中だった場合はピタッと停止させ、画像オープンを防止
        setAutoScrollDir(null);
        suppressNextClickRef.current = true;
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 400);
      } else {
        suppressNextClickRef.current = false;
      }
    }
  };

  const handleListPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    processListDragMove(e.clientY);
  };

  const handleListPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    finishListDrag();
  };

  const handleListPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    finishListDrag();
  };

  useEffect(() => {
    const handleGlobalPointerMove = (e: PointerEvent) => {
      if (isListPointerDownRef.current) {
        processListDragMove(e.clientY);
      }
    };
    const handleGlobalPointerUp = () => {
      if (isListPointerDownRef.current) {
        finishListDrag();
      }
    };
    window.addEventListener("pointermove", handleGlobalPointerMove, { passive: true });
    window.addEventListener("pointerup", handleGlobalPointerUp);
    window.addEventListener("pointercancel", handleGlobalPointerUp);
    return () => {
      window.removeEventListener("pointermove", handleGlobalPointerMove);
      window.removeEventListener("pointerup", handleGlobalPointerUp);
      window.removeEventListener("pointercancel", handleGlobalPointerUp);
    };
  }, []);

  // Jog Wheel (Mouse Wheel Speed & Direction Control)
  const [wheelHudVisible, setWheelHudVisible] = useState(false);
  const wheelHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wheelBrakeTimestampRef = useRef<number>(0);
  const wheelBrakeDirRef = useRef<"up" | "down" | null>(null);

  const triggerWheelHud = (dir: "up" | "down" | null, speed: number) => {
    setWheelHudVisible(true);
    if (wheelHudTimerRef.current) clearTimeout(wheelHudTimerRef.current);
    wheelHudTimerRef.current = setTimeout(() => {
      setWheelHudVisible(false);
    }, 1200);
  };

  const handleJogWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();

    let delta = e.deltaY;
    if (wheelInvertRef.current) {
      delta = -delta;
    }
    if (Math.abs(delta) < 1) return;

    const sens = Math.max(0.1, wheelSensitivityRef.current || 1.0);
    const inputDir: "up" | "down" = delta > 0 ? "down" : "up";

    // 1. 自動スクロール中に逆方向へホイールが回された場合：即座にブレーキ（停止）
    if (autoScrollDirRef.current !== null && autoScrollDirRef.current !== inputDir) {
      setAutoScrollDir(null);
      wheelBrakeTimestampRef.current = performance.now();
      wheelBrakeDirRef.current = inputDir;
      setJogDragState({
        active: false,
        deltaY: 0,
        currentSpeed: 0,
        dir: null,
      });
      triggerWheelHud(null, 0);
      return;
    }

    // 2. ブレーキ直後（250ms以内）の余韻・連続イベントを吸収（「ちょこっと止まる」タメ時間）
    const timeSinceBrake = performance.now() - wheelBrakeTimestampRef.current;
    if (timeSinceBrake < 250 && wheelBrakeDirRef.current === inputDir && autoScrollDirRef.current === null) {
      return;
    }

    // 3. 停止状態からの始動、または同方向への加速
    let currentVelocity = 0;
    if (autoScrollDirRef.current === "down") {
      currentVelocity = autoScrollPxPerSecRef.current;
    } else if (autoScrollDirRef.current === "up") {
      currentVelocity = -autoScrollPxPerSecRef.current;
    }

    // ホイール下回転 (delta > 0) -> 下方向への加速 (+方向)
    // ホイール上回転 (delta < 0) -> 上方向への加速 (-方向)
    // 1ノッチで 120〜180px/s * sens、シュッと勢いよく回した時は一気に 600〜1600px/s * sens 加速
    const absDelta = Math.abs(delta);
    const impulseMag = absDelta > 80
      ? Math.min(1600 * Math.max(1, sens), Math.round(Math.pow(absDelta, 1.28) * 1.8 * sens))
      : Math.round(absDelta * 1.5 * sens);
    const minImpulse = Math.max(20, Math.round(120 * sens));
    const impulse = Math.sign(delta) * Math.max(minImpulse, impulseMag);

    let nextVelocity = currentVelocity + impulse;

    // 停止中から回し始めた場合は初速 (240px/s * sens) で瞬時に快適スタート
    const baseStartSpeed = Math.max(40, Math.round(240 * sens));
    if (currentVelocity === 0) {
      nextVelocity = impulse > 0 ? Math.max(baseStartSpeed, impulse) : Math.min(-baseStartSpeed, impulse);
    }

    const stopThreshold = Math.max(15, Math.round(40 * Math.min(1, sens)));
    if (Math.abs(nextVelocity) < stopThreshold) {
      // 速度が相殺されて0付近になったら停止
      setAutoScrollDir(null);
      setWheelHudVisible(false);
    } else {
      const newDir: "up" | "down" = nextVelocity > 0 ? "down" : "up";
      const maxSpeed = Math.round(3600 * Math.max(1, sens));
      const minSpeed = Math.max(20, Math.round(60 * Math.min(1, sens)));
      const newSpeed = Math.min(maxSpeed, Math.max(minSpeed, Math.round(Math.abs(nextVelocity))));
      setAutoScrollDir(newDir);
      setAutoScrollPxPerSec(newSpeed);

      const approx = newSpeed < 175 ? 1 : newSpeed < 375 ? 2 : newSpeed < 750 ? 3 : 4;
      setAutoScrollSpeed(approx);

      triggerWheelHud(newDir, newSpeed);
    }
  };

  // Fullscreen Slideshow States
  const [isSlideshowPlaying, setIsSlideshowPlaying] = useState(false);
  const [slideshowDirection, setSlideshowDirection] = useState<"fwd" | "rev">("fwd");
  const [slideshowIntervalSec, setSlideshowIntervalSec] = useState<number>(3);

  const zoomIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const zoomTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startZoomIn = React.useCallback(() => {
    if (zoomIntervalRef.current || zoomTimeoutRef.current) return;
    setFullscreenScale((s) => {
      const newScale = Math.min(s + 0.025, 10);
      imgControls.start({ scale: newScale, transition: { duration: 0.05, ease: "linear" } });
      return newScale;
    });
    zoomTimeoutRef.current = setTimeout(() => {
      zoomIntervalRef.current = setInterval(() => {
        setFullscreenScale((s) => {
          const newScale = Math.min(s + 0.025, 10);
          imgControls.start({ scale: newScale, transition: { duration: 0.05, ease: "linear" } });
          return newScale;
        });
      }, 20);
    }, 300);
  }, [imgControls]);

  const startZoomOut = React.useCallback(() => {
    if (zoomIntervalRef.current || zoomTimeoutRef.current) return;
    setFullscreenScale((s) => {
      const newScale = Math.max(0.1, s - 0.025);
      if (newScale <= 1) imgControls.start({ x: 0, y: 0, scale: newScale, transition: { duration: 0.05, ease: "linear" } });
      else imgControls.start({ scale: newScale, transition: { duration: 0.05, ease: "linear" } });
      return newScale;
    });
    zoomTimeoutRef.current = setTimeout(() => {
      zoomIntervalRef.current = setInterval(() => {
        setFullscreenScale((s) => {
          const newScale = Math.max(0.1, s - 0.025);
          if (newScale <= 1) imgControls.start({ x: 0, y: 0, scale: newScale, transition: { duration: 0.05, ease: "linear" } });
          else imgControls.start({ scale: newScale, transition: { duration: 0.05, ease: "linear" } });
          return newScale;
        });
      }, 20);
    }, 300);
  }, [imgControls]);

  const stopZooming = React.useCallback(() => {
    if (zoomTimeoutRef.current) {
      clearTimeout(zoomTimeoutRef.current);
      zoomTimeoutRef.current = null;
    }
    if (zoomIntervalRef.current) {
      clearInterval(zoomIntervalRef.current);
      zoomIntervalRef.current = null;
    }
  }, []);

  // Continuous Hold Rotation States & Callbacks
  const isRotatePressingRef = useRef(false);
  const rotatePressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const rotateAnimFrameRef = useRef<number | null>(null);
  const rotateLastTimeRef = useRef<number>(0);
  const isContinuousRotatingRef = useRef(false);
  const wasContinuouslyRotatedRef = useRef(false);

  const startHoldRotate = React.useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (isRotatePressingRef.current) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    isRotatePressingRef.current = true;
    isContinuousRotatingRef.current = false;
    rotateLastTimeRef.current = performance.now();

    // 200ms長押しで連続回転モード発動
    rotatePressTimerRef.current = setTimeout(() => {
      isContinuousRotatingRef.current = true;
      wasContinuouslyRotatedRef.current = true;
      rotateLastTimeRef.current = performance.now();

      const loop = (now: number) => {
        if (!isRotatePressingRef.current) return;
        const deltaSec = (now - rotateLastTimeRef.current) / 1000;
        rotateLastTimeRef.current = now;

        // 1秒間に90度回転 (滑らかにどこでも止められる)
        setFullscreenRotation((prev) => {
          const next = (prev + deltaSec * 90) % 360;
          imgControls.start({ rotate: next, transition: { duration: 0 } });
          return next;
        });

        rotateAnimFrameRef.current = requestAnimationFrame(loop);
      };

      rotateAnimFrameRef.current = requestAnimationFrame(loop);
    }, 200);
  }, [imgControls]);

  const stopHoldRotate = React.useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (!isRotatePressingRef.current) return;

    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    isRotatePressingRef.current = false;

    if (rotatePressTimerRef.current) {
      clearTimeout(rotatePressTimerRef.current);
      rotatePressTimerRef.current = null;
    }

    if (rotateAnimFrameRef.current) {
      cancelAnimationFrame(rotateAnimFrameRef.current);
      rotateAnimFrameRef.current = null;
    }

    // 長押しせず短時間クリックの場合
    if (!isContinuousRotatingRef.current) {
      setFullscreenRotation((prev) => {
        const deg = ((prev % 360) + 360) % 360;
        const isCustomAngle = wasContinuouslyRotatedRef.current || Math.abs(deg % 45) > 0.01;
        let next = prev;

        if (isCustomAngle) {
          if (deg > 180) {
            // 半分(180度)を超えて回転している場合は、そのまま時計回りに前進して正位置(360度)へ
            next = prev + (360 - deg);
          } else {
            // 180度以下の場合は、そのまま反時計回りに戻って正位置(0度)へ
            next = prev - deg;
          }
        } else {
          // 通常の45度ステップ回転: 常に時計回りに+45度前進 (315度 -> 360度で逆回転せずスムーズ前進)
          next = prev + 45;
        }

        wasContinuouslyRotatedRef.current = false;
        imgControls.start({ rotate: next, transition: { duration: 0.15 } });
        return next;
      });
    } else {
      isContinuousRotatingRef.current = false;
    }
  }, [imgControls]);

  // Keyboard R Key Hold Rotation States & Callbacks
  const isKeyRPressingRef = useRef(false);
  const keyRTimerRef = useRef<NodeJS.Timeout | null>(null);
  const keyRAnimFrameRef = useRef<number | null>(null);
  const keyRLastTimeRef = useRef<number>(0);
  const isKeyRContinuousRef = useRef(false);

  const handleKeyRDown = React.useCallback(() => {
    if (isKeyRPressingRef.current) return;
    isKeyRPressingRef.current = true;
    isKeyRContinuousRef.current = false;
    keyRLastTimeRef.current = performance.now();

    // 200ms長押しでキーボード連続回転モード発動
    keyRTimerRef.current = setTimeout(() => {
      isKeyRContinuousRef.current = true;
      wasContinuouslyRotatedRef.current = true;
      keyRLastTimeRef.current = performance.now();

      const loop = (now: number) => {
        if (!isKeyRPressingRef.current) return;
        const deltaSec = (now - keyRLastTimeRef.current) / 1000;
        keyRLastTimeRef.current = now;

        setFullscreenRotation((prev) => {
          const next = (prev + deltaSec * 90) % 360;
          imgControls.start({ rotate: next, transition: { duration: 0 } });
          return next;
        });

        keyRAnimFrameRef.current = requestAnimationFrame(loop);
      };

      keyRAnimFrameRef.current = requestAnimationFrame(loop);
    }, 200);
  }, [imgControls]);

  const handleKeyRUp = React.useCallback(() => {
    if (!isKeyRPressingRef.current) return;
    isKeyRPressingRef.current = false;

    if (keyRTimerRef.current) {
      clearTimeout(keyRTimerRef.current);
      keyRTimerRef.current = null;
    }

    if (keyRAnimFrameRef.current) {
      cancelAnimationFrame(keyRAnimFrameRef.current);
      keyRAnimFrameRef.current = null;
    }

    // 長押しせず短時間タップの場合はステップ回転／正位置復元
    if (!isKeyRContinuousRef.current) {
      setFullscreenRotation((prev) => {
        const deg = ((prev % 360) + 360) % 360;
        const isCustomAngle = wasContinuouslyRotatedRef.current || Math.abs(deg % 45) > 0.01;
        let next = prev;

        if (isCustomAngle) {
          if (deg > 180) {
            next = prev + (360 - deg);
          } else {
            next = prev - deg;
          }
        } else {
          next = prev + 45;
        }

        wasContinuouslyRotatedRef.current = false;
        imgControls.start({ rotate: next, transition: { duration: 0.15 } });
        return next;
      });
    } else {
      isKeyRContinuousRef.current = false;
    }
  }, [imgControls]);


  useEffect(() => {
    setFullscreenScale(1);
    setFullscreenRotation(0);
    setFullscreenFlipX(false);
    wasContinuouslyRotatedRef.current = false;
    isKeyRPressingRef.current = false;
    if (keyRTimerRef.current) clearTimeout(keyRTimerRef.current);
    if (keyRAnimFrameRef.current) cancelAnimationFrame(keyRAnimFrameRef.current);
    imgX.set(0);
    imgY.set(0);
    imgControls.start({ x: 0, y: 0, scale: 1, rotate: 0, rotateY: 0 });
    setImgDims({ w: 0, h: 0 });
  }, [isFullscreen, imgControls, imgX, imgY]);

  // When selectedImage changes (next/prev image), reset only image dimensions and wait for the onLoad trigger
  useEffect(() => {
    setImgDims({ w: 0, h: 0 });
  }, [selectedImage]);



  const [sidebarPosition, setSidebarPosition] = useState<"left" | "right">(() => {
    const saved = localStorage.getItem("app_sidebar_position");
    return saved === "right" || saved === "left" ? saved : "left";
  });

  useEffect(() => {
    localStorage.setItem("app_sidebar_position", sidebarPosition);
  }, [sidebarPosition]);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [isHeaderVisible, setIsHeaderVisible] = useState(true);
  const [isDataBankBarVisible, setIsDataBankBarVisible] = useState(true);
  const [isSearchBarVisible, setIsSearchBarVisible] = useState(true);
  const [isFloatingUiExpanded, setIsFloatingUiExpanded] = useState(true);
  const [isFramelessMode, setIsFramelessMode] = useState(false);
  const [language, setLanguage] = useState<"EN" | "JP">("EN");

  type UiVisibilityPreset = {
    header: boolean;
    bank: boolean;
    search: boolean;
    sidebar: boolean;
    frameless: boolean;
  };

  const [savedUiPreset, setSavedUiPreset] = useState<UiVisibilityPreset>(() => {
    try {
      const raw = localStorage.getItem("app_custom_ui_preset");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          return {
            header: typeof parsed.header === "boolean" ? parsed.header : false,
            bank: typeof parsed.bank === "boolean" ? parsed.bank : false,
            search: typeof parsed.search === "boolean" ? parsed.search : false,
            sidebar: typeof parsed.sidebar === "boolean" ? parsed.sidebar : false,
            frameless: typeof parsed.frameless === "boolean" ? parsed.frameless : true,
          };
        }
      }
    } catch {}
    return {
      header: false,
      bank: false,
      search: false,
      sidebar: false,
      frameless: true,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem("app_custom_ui_preset", JSON.stringify(savedUiPreset));
    } catch {}
  }, [savedUiPreset]);

  const isHeaderVisibleRef = useRef(isHeaderVisible);
  isHeaderVisibleRef.current = isHeaderVisible;

  const sidebarVisibleRef = useRef(sidebarVisible);
  sidebarVisibleRef.current = sidebarVisible;

  const isDataBankBarVisibleRef = useRef(isDataBankBarVisible);
  isDataBankBarVisibleRef.current = isDataBankBarVisible;

  const isSearchBarVisibleRef = useRef(isSearchBarVisible);
  isSearchBarVisibleRef.current = isSearchBarVisible;

  const isFramelessModeRef = useRef(isFramelessMode);
  isFramelessModeRef.current = isFramelessMode;

  const savedUiPresetRef = useRef(savedUiPreset);
  savedUiPresetRef.current = savedUiPreset;

  const t = React.useCallback((en: string, jp: string) => (language === "JP" ? jp : en), [language]);

  const setUiVisibilityLayer = React.useCallback((patch: Partial<UiVisibilityPreset>) => {
    const next: UiVisibilityPreset = {
      header: patch.header !== undefined ? patch.header : isHeaderVisibleRef.current,
      bank: patch.bank !== undefined ? patch.bank : isDataBankBarVisibleRef.current,
      search: patch.search !== undefined ? patch.search : isSearchBarVisibleRef.current,
      sidebar: patch.sidebar !== undefined ? patch.sidebar : sidebarVisibleRef.current,
      frameless: patch.frameless !== undefined ? patch.frameless : isFramelessModeRef.current,
    };
    setIsHeaderVisible(next.header);
    setIsDataBankBarVisible(next.bank);
    setIsSearchBarVisible(next.search);
    setSidebarVisible(next.sidebar);
    setIsFramelessMode(next.frameless);

    const isAllStandardOn =
      next.header && next.bank && next.search && next.sidebar && !next.frameless;
    if (!isAllStandardOn) {
      setSavedUiPreset({
        header: patch.header !== undefined ? patch.header : savedUiPresetRef.current.header,
        bank: next.bank,
        search: next.search,
        sidebar: next.sidebar,
        frameless: next.frameless,
      });
    }
  }, []);

  const updatePresetFromDropdown = React.useCallback((patch: Partial<UiVisibilityPreset>) => {
    const next: UiVisibilityPreset = {
      ...savedUiPresetRef.current,
      ...patch,
    };
    setSavedUiPreset(next);
    // 設定中にヘッダーが消えてバーへ飛ばないようヘッダー表示は維持しつつ、他項目の増減はその場で即時プレビューする
    setIsDataBankBarVisible(next.bank);
    setIsSearchBarVisible(next.search);
    setSidebarVisible(next.sidebar);
    setIsFramelessMode(next.frameless);
  }, []);

  const restoreAllUi = React.useCallback(() => {
    setIsHeaderVisible(true);
    setSidebarVisible(true);
    setIsDataBankBarVisible(true);
    setIsSearchBarVisible(true);
    setIsFramelessMode(false);
    showNotification(t("STANDARD VIEW: ALL UI RESTORED", "標準表示: すべてのUIを復元"));
  }, [t]);

  const hideAllUi = React.useCallback(() => {
    const cleanPreset: UiVisibilityPreset = {
      header: false,
      bank: false,
      search: false,
      sidebar: false,
      frameless: true,
    };
    setIsHeaderVisible(false);
    setSidebarVisible(false);
    setIsDataBankBarVisible(false);
    setIsSearchBarVisible(false);
    setIsFramelessMode(true);
    setSavedUiPreset(cleanPreset);
    showNotification(t("CLEAN VIEW: ALL UI & FRAMES HIDDEN", "クリーン表示: 全UI・外枠を一括非表示"));
  }, [t]);

  const applySavedUiPreset = React.useCallback(() => {
    const preset = savedUiPresetRef.current;
    const isPresetAllStandard =
      preset.header && preset.bank && preset.search && preset.sidebar && !preset.frameless;
    const target: UiVisibilityPreset = isPresetAllStandard
      ? { header: false, bank: false, search: false, sidebar: false, frameless: true }
      : preset;

    setIsHeaderVisible(target.header);
    setIsDataBankBarVisible(target.bank);
    setIsSearchBarVisible(target.search);
    setSidebarVisible(target.sidebar);
    setIsFramelessMode(target.frameless);

    const isDefaultClean =
      !target.header && !target.bank && !target.search && !target.sidebar && target.frameless;
    showNotification(
      isDefaultClean
        ? t("CLEAN VIEW: ALL UI & FRAMES HIDDEN", "クリーン表示: 全UI・外枠を一括非表示")
        : t("CUSTOM UI PRESET APPLIED", "保存済みのUI表示設定を適用")
    );
  }, [t]);

  const handleUiButtonClick = React.useCallback(() => {
    const preset = savedUiPresetRef.current;
    const isPresetAllStandard =
      preset.header && preset.bank && preset.search && preset.sidebar && !preset.frameless;
    const target: UiVisibilityPreset = isPresetAllStandard
      ? { header: false, bank: false, search: false, sidebar: false, frameless: true }
      : preset;

    const isAlreadyMatchingTarget =
      isHeaderVisibleRef.current === target.header &&
      isDataBankBarVisibleRef.current === target.bank &&
      isSearchBarVisibleRef.current === target.search &&
      sidebarVisibleRef.current === target.sidebar &&
      isFramelessModeRef.current === target.frameless;

    if (isAlreadyMatchingTarget) {
      restoreAllUi();
    } else {
      applySavedUiPreset();
    }
  }, [restoreAllUi, applySavedUiPreset]);

  const toggleCleanView = React.useCallback(() => {
    const isAnyHidden =
      !isHeaderVisibleRef.current ||
      !sidebarVisibleRef.current ||
      !isDataBankBarVisibleRef.current ||
      !isSearchBarVisibleRef.current ||
      isFramelessModeRef.current;
    if (isAnyHidden) {
      restoreAllUi();
    } else {
      applySavedUiPreset();
    }
  }, [restoreAllUi, applySavedUiPreset]);

  const toggleCleanViewRef = useRef(toggleCleanView);
  toggleCleanViewRef.current = toggleCleanView;
  const [dragTarget, setDragTarget] = useState<"add" | "new" | null>(null);
  const [isMainDragging, setIsMainDragging] = useState(false);
  const [mainDragTarget, setMainDragTarget] = useState<"add" | "new" | null>(null);
  const mainDragCounterRef = useRef<number>(0);

  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedImageIds, setSelectedImageIds] = useState<Set<string>>(
    new Set(),
  );
  const [isAppFullscreen, setIsAppFullscreen] = useState(false);
  const [portraitMode, setPortraitMode] = useState<"off" | "left" | "right">("off");

  // SCATTER (スケーター) 表示上限枚数 (10枚〜100枚可変設定・既定30枚)
  const [scatterLimit, setScatterLimit] = useState<number>(() => {
    const saved = localStorage.getItem("scatterLimit");
    if (saved) {
      const num = parseInt(saved, 10);
      if (!isNaN(num) && num >= 10 && num <= 100) return num;
    }
    return 30; // 重なりや埋もれを防ぐ最適なデフォルト30枚
  });

  // SCATTER (スケーター) 画像枠形状モード ("natural" : アスペクト比混在長方形 | "square" : 正方形統一)
  const [scatterAspectMode, setScatterAspectMode] = useState<"natural" | "square">(
    () => {
      const saved = localStorage.getItem("scatterAspectMode");
      return (saved as "natural" | "square") || "natural"; // カオルさまのご要望に応え混在表示をデフォルトに設定
    }
  );

  // SCATTER (スケーター) 画像ランダム回転角度レンジ (既定 ±30度)
  const [scatterRotationRange, setScatterRotationRange] = useState<number>(() => {
    const saved = localStorage.getItem("scatterRotationRange");
    if (saved) {
      const num = parseInt(saved, 10);
      if (!isNaN(num) && num >= 0 && num <= 80) return num;
    }
    return 30; // 既定 ±30度（程よい動きと面白さ）
  });

  // SCATTER (スケーター) 個別画像のホイール拡大倍率 (初期1.0x、画像ごとの個別倍率保持)
  const [individualScales, setIndividualScales] = useState<Record<string, number>>({});

  // SCATTER (スケーター) 個別画像の回転操作中ID＆Ref保持
  const [activeRotatingScatterId, setActiveRotatingScatterId] = useState<string | null>(null);
  const isRotatingScatterRef = useRef<boolean>(false);

  const handleIndividualWheelScale = React.useCallback((imageId: string, change: number) => {
    setIndividualScales((prev) => {
      const current = prev[imageId] ?? 1.0;
      const next = Math.max(0.3, Math.min(4.0, current + change));
      return { ...prev, [imageId]: Math.round(next * 100) / 100 };
    });
  }, []);

  // SCATTER (スケーター) 個別画像の中心軸ドラッグ回転処理
  const handleStartRotateScatterImage = React.useCallback((
    e: React.PointerEvent<HTMLElement>,
    targetImg: LoadedImage
  ) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.nativeEvent) {
      try {
        e.nativeEvent.stopImmediatePropagation();
      } catch {
        // ignore
      }
    }
    suppressNextClickRef.current = true;
    isRotatingScatterRef.current = true;
    setActiveRotatingScatterId(targetImg.id);

    const handleEl = e.currentTarget;
    try {
      handleEl.setPointerCapture(e.pointerId);
    } catch {
      // fallback
    }

    const cardEl = document.getElementById(`image-card-${targetImg.id}`);
    if (!cardEl) {
      isRotatingScatterRef.current = false;
      setActiveRotatingScatterId(null);
      return;
    }

    const rect = cardEl.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;

    const initialPointerAngle = Math.atan2(e.clientY - centerY, e.clientX - centerX) * (180 / Math.PI);
    const initialRotation = targetImg.randomRotation || 0;

    const onPointerMove = (ev: PointerEvent) => {
      ev.stopPropagation();
      ev.preventDefault();
      const currentPointerAngle = Math.atan2(ev.clientY - centerY, ev.clientX - centerX) * (180 / Math.PI);
      const angleDelta = currentPointerAngle - initialPointerAngle;
      const newRotation = Math.round((initialRotation + angleDelta) * 10) / 10;

      setImages((prev) =>
        prev.map((item) =>
          item.id === targetImg.id ? { ...item, randomRotation: newRotation } : item
        )
      );
    };

    const onPointerUp = (ev: PointerEvent) => {
      try {
        handleEl.releasePointerCapture(ev.pointerId);
      } catch {
        // ignore
      }
      window.removeEventListener("pointermove", onPointerMove, { capture: true });
      window.removeEventListener("pointerup", onPointerUp, { capture: true });
      window.removeEventListener("pointercancel", onPointerUp, { capture: true });
      
      setActiveRotatingScatterId(null);
      setTimeout(() => {
        isRotatingScatterRef.current = false;
        suppressNextClickRef.current = false;
      }, 150);
    };

    window.addEventListener("pointermove", onPointerMove, { capture: true });
    window.addEventListener("pointerup", onPointerUp, { capture: true });
    window.addEventListener("pointercancel", onPointerUp, { capture: true });
  }, []);

  const handleUpdateScatterLimit = (limit: number) => {
    const clamped = Math.min(100, Math.max(10, limit));
    setScatterLimit(clamped);
    localStorage.setItem("scatterLimit", clamped.toString());
  };

  const handleUpdateScatterAspectMode = (mode: "natural" | "square") => {
    setScatterAspectMode(mode);
    localStorage.setItem("scatterAspectMode", mode);
  };

  const handleUpdateScatterRotationRange = (range: number) => {
    setScatterRotationRange(range);
    localStorage.setItem("scatterRotationRange", range.toString());
    // 現在の画像に新しい角度を即時反映
    setImages((prev) =>
      prev.map((img) => ({
        ...img,
        randomRotation: (Math.random() * range * 2) - range,
      }))
    );
  };

  // SCATTER (スケーター) 設定パネルの折りたたみ状態 (既定は折りたたんで下部エリアの圧迫を防止)
  const [isScatterSettingsExpanded, setIsScatterSettingsExpanded] = useState<boolean>(() => {
    const saved = localStorage.getItem("isScatterSettingsExpanded");
    return saved ? saved === "true" : false; // 折りたたみをデフォルトにして下のパネルを圧迫しないように！
  });

  const toggleScatterSettingsExpanded = () => {
    setIsScatterSettingsExpanded((prev) => {
      const next = !prev;
      localStorage.setItem("isScatterSettingsExpanded", String(next));
      return next;
    });
  };

  // UNIFORM (中間値/指定比率 均等トリミング表示) 設定
  const [uniformRatioMode, setUniformRatioMode] = useState<"auto" | "fixed">(() => {
    const saved = localStorage.getItem("uniformRatioMode");
    return saved === "fixed" ? "fixed" : "auto";
  });
  const [uniformAutoMethod, setUniformAutoMethod] = useState<"geometric" | "median">(() => {
    const saved = localStorage.getItem("uniformAutoMethod");
    return saved === "median" ? "median" : "geometric";
  });
  const [uniformFixedAspect, setUniformFixedAspect] = useState<number>(() => {
    const saved = parseFloat(localStorage.getItem("uniformFixedAspect") || "1");
    return Number.isFinite(saved) && saved >= 0.35 && saved <= 2.8 ? saved : 1;
  });
  const [uniformCropPosition, setUniformCropPosition] = useState<UniformCropPosition>(() => {
    const saved = localStorage.getItem("uniformCropPosition") as UniformCropPosition | null;
    if (saved && ["top", "upper", "center", "bottom", "left", "right"].includes(saved)) {
      return saved;
    }
    return "center";
  });
  const [isUniformSettingsExpanded, setIsUniformSettingsExpanded] = useState<boolean>(() => {
    const saved = localStorage.getItem("isUniformSettingsExpanded");
    return saved ? saved === "true" : true;
  });

  const handleUpdateUniformRatioMode = (mode: "auto" | "fixed") => {
    setUniformRatioMode(mode);
    localStorage.setItem("uniformRatioMode", mode);
  };

  const handleUpdateUniformAutoMethod = (method: "geometric" | "median") => {
    setUniformAutoMethod(method);
    localStorage.setItem("uniformAutoMethod", method);
  };

  const handleUpdateUniformFixedAspect = (aspect: number) => {
    const clamped = Math.min(2.4, Math.max(0.4, Math.round(aspect * 1000) / 1000));
    setUniformFixedAspect(clamped);
    localStorage.setItem("uniformFixedAspect", clamped.toString());
  };

  const handleUpdateUniformCropPosition = (pos: UniformCropPosition) => {
    setUniformCropPosition(pos);
    localStorage.setItem("uniformCropPosition", pos);
  };

  const toggleUniformSettingsExpanded = () => {
    setIsUniformSettingsExpanded((prev) => {
      const next = !prev;
      localStorage.setItem("isUniformSettingsExpanded", String(next));
      return next;
    });
  };

  const handleReshuffleScatter = () => {
    setRandomSeed((prev) => prev + 1);
    setIndividualScales({}); // 再シャッフル時に個別倍率も一括リセット
    setImages((prev) =>
      prev.map((img) => ({
        ...img,
        randomX: Math.random() * 80 - 40,
        randomY: Math.random() * 80 - 40,
        randomRotation: (Math.random() * scatterRotationRange * 2) - scatterRotationRange,
      }))
    );
  };

  const handleToggleZoomFill = React.useCallback((e?: React.MouseEvent | KeyboardEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (!imgDims.w || !imgDims.h) return;
    
    const cW = (portraitMode !== "off" ? window.innerHeight : window.innerWidth);
    const cH = (portraitMode !== "off" ? window.innerWidth : window.innerHeight);
    
    const aspectImg = imgDims.w / imgDims.h;
    const aspectScreen = cW / cH;
    let renderedW = cW;
    let renderedH = cH;
    if (aspectImg > aspectScreen) {
      renderedH = cW / aspectImg;
    } else {
      renderedW = cH * aspectImg;
    }
    
    let targetScaleX = cW / renderedW;
    let targetScaleY = cH / renderedH;

    const isRotated = Math.abs(fullscreenRotation % 180) === 90;
    if (isRotated) {
      // visually the width is renderedH, and height is renderedW
      targetScaleX = cW / renderedH;
      targetScaleY = cH / renderedW;
    }
    
    const targetScale = Math.max(targetScaleX, targetScaleY);

    if (fullscreenScale > 1.01) {
       // currently zoomed to fill, return to 1 (object-contain)
       setFullscreenScale(1);
       imgControls.start({ x: 0, y: 0, scale: 1, transition: { duration: 0.2, ease: "easeOut" } });
    } else {
       // zoom to fill
       setFullscreenScale(targetScale);
       imgControls.start({ x: 0, y: 0, scale: targetScale, transition: { duration: 0.2, ease: "easeOut" } });
    }
  }, [imgDims, portraitMode, isAppFullscreen, fullscreenScale, imgControls, fullscreenRotation]);
  const isPortraitMode = portraitMode !== "off";
  const [notification, setNotification] = useState<string | null>(null);
  const notificationTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Preserve scale and rotation across image switch, and clamp x/y position to the new image bounds once loaded
  useEffect(() => {
    if (isFullscreen && imgDims.w > 0 && imgDims.h > 0) {
      const currentCW = typeof window !== "undefined" ? (isPortraitMode ? window.innerHeight : window.innerWidth) : 1000;
      const currentCH = typeof window !== "undefined" ? (isPortraitMode ? window.innerWidth : window.innerHeight) : 1000;

      const aspectImg = imgDims.w / imgDims.h;
      const aspectScreen = currentCW / currentCH;
      let renderedW, renderedH;
      if (aspectImg > aspectScreen) {
        renderedW = currentCW;
        renderedH = currentCW / aspectImg;
      } else {
        renderedH = currentCH;
        renderedW = currentCH * aspectImg;
      }
      const scaledW = renderedW * fullscreenScale;
      const scaledH = renderedH * fullscreenScale;
      const rotW = Math.abs(fullscreenRotation % 180) === 90 ? scaledH : scaledW;
      const rotH = Math.abs(fullscreenRotation % 180) === 90 ? scaledW : scaledH;
      const mX = Math.max(0, (rotW - currentCW) / 2);
      const mY = Math.max(0, (rotH - currentCH) / 2);

      let currentX = imgX.get();
      let currentY = imgY.get();

      if (fullscreenScale <= 1.0) {
        currentX = 0;
        currentY = 0;
      } else {
        if (currentX > mX) currentX = mX;
        if (currentX < -mX) currentX = -mX;
        if (currentY > mY) currentY = mY;
        if (currentY < -mY) currentY = -mY;
      }

      imgX.set(currentX);
      imgY.set(currentY);
      imgControls.start({
        scale: fullscreenScale,
        rotate: fullscreenRotation,
        x: currentX,
        y: currentY,
        transition: { duration: 0 }
      });
    }
  }, [imgDims, isFullscreen, imgControls, portraitMode, isAppFullscreen]);

  const showNotification = (msg: string) => {
    if (notificationTimerRef.current) {
      clearTimeout(notificationTimerRef.current);
    }
    setNotification(msg);
    notificationTimerRef.current = setTimeout(() => {
      setNotification(null);
      notificationTimerRef.current = null;
    }, 2500);
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as any).webkitFullscreenElement ||
        (document as any).mozFullScreenElement ||
        (document as any).msFullscreenElement;
      setIsAppFullscreen(!!fsEl);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    document.addEventListener("mozfullscreenchange", handleFullscreenChange);
    document.addEventListener("MSFullscreenChange", handleFullscreenChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange);
      document.removeEventListener("mozfullscreenchange", handleFullscreenChange);
      document.removeEventListener("MSFullscreenChange", handleFullscreenChange);
    };
  }, []);

  const toggleAppFullscreen = React.useCallback(async () => {
    const fsEl =
      document.fullscreenElement ||
      (document as any).webkitFullscreenElement ||
      (document as any).mozFullScreenElement ||
      (document as any).msFullscreenElement;

    if (!fsEl && !isAppFullscreen) {
      try {
        const docEl = document.documentElement as any;
        if (docEl.requestFullscreen) {
          await docEl.requestFullscreen();
        } else if (docEl.webkitRequestFullscreen) {
          await docEl.webkitRequestFullscreen();
        } else if (docEl.mozRequestFullScreen) {
          await docEl.mozRequestFullScreen();
        } else if (docEl.msRequestFullscreen) {
          await docEl.msRequestFullscreen();
        }
        setIsAppFullscreen(true);
      } catch (err) {
        console.warn("Fullscreen request fallback:", err);
        setIsAppFullscreen(true);
      }
    } else {
      try {
        const doc = document as any;
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        } else if (doc.mozCancelFullScreen) {
          await doc.mozCancelFullScreen();
        } else if (doc.msExitFullscreen) {
          await doc.msExitFullscreen();
        }
        setIsAppFullscreen(false);
      } catch (err) {
        console.warn("Fullscreen exit fallback:", err);
        setIsAppFullscreen(false);
      }
    }
  }, [isAppFullscreen]);

  const [moveTargetId, setMoveTargetId] = useState<string>("");
  const orderedDatasetGroups = useMemo(() => {
    const groups: { key: string; label: string; items: DatasetRecord[] }[] = [];
    const visitedCatIds = new Set<string>();
    const visitedDsIds = new Set<string>();

    const traverseCategory = (cat: CategoryRecord, pathNames: string[]) => {
      if (visitedCatIds.has(cat.id)) return;
      visitedCatIds.add(cat.id);
      const currentPath = [...pathNames, cat.name];

      const subCats = categories.filter((c) => c.parentId === cat.id);
      for (const subCat of subCats) {
        traverseCategory(subCat, currentPath);
      }

      const directDs = datasets.filter((d) => d.categoryId === cat.id);
      if (directDs.length > 0) {
        groups.push({
          key: `cat-${cat.id}`,
          label: `📁 ${currentPath.join(" > ")}`,
          items: directDs,
        });
      }
      for (const d of directDs) {
        visitedDsIds.add(d.id);
      }
    };

    const rootCats = categories.filter((c) => !c.parentId);
    for (const cat of rootCats) {
      traverseCategory(cat, []);
    }

    const rootDs = datasets.filter(
      (d) => !d.categoryId || !visitedDsIds.has(d.id)
    );
    if (rootDs.length > 0) {
      groups.push({
        key: "root-unclassified",
        label: t("── ALL IMAGE DATA (ROOT) ──", "── ALL IMAGE DATA (ルート / 未分類) ──"),
        items: rootDs,
      });
    }

    return groups;
  }, [categories, datasets, t]);

  const sendToGroups = useMemo(() => {
    return orderedDatasetGroups
      .map((g) => ({
        ...g,
        items: g.items.filter((d) => d.id !== activeDatasetId),
      }))
      .filter((g) => g.items.length > 0);
  }, [orderedDatasetGroups, activeDatasetId]);

  const [lastSelectedIdx, setLastSelectedIdx] = useState<number | null>(null);
  const [showDeleteDatasetModal, setShowDeleteDatasetModal] = useState(false);
  const [showDeleteImageModal, setShowDeleteImageModal] = useState(false);
  const [imageToDeleteContext, setImageToDeleteContext] = useState<'selected' | 'fullscreen' | null>(null);
  const [datasetToDelete, setDatasetToDelete] = useState<string | null>(null);
  const [overwriteFiles, setOverwriteFiles] = useState<{ files: File[], datasetId: string, forceLoad: boolean, existingMap: Map<string, ImageRecord> } | null>(null);
  const MAX_FAVORITE_SLOTS = 15;
  const [favoriteFolderId, setFavoriteFolderId] = useState<string | null>(() => {
    return localStorage.getItem("favoriteFolderId") || null;
  });
  const ensuringFavFolderPromiseRef = useRef<Promise<string> | null>(null);
  const [favoriteDatasetIds, setFavoriteDatasetIds] = useState<string[]>(() => {
    try {
      const savedList = localStorage.getItem("favoriteDatasetIds");
      if (savedList !== null) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) {
          return Array.from(new Set(parsed.filter((x): x is string => typeof x === "string"))).slice(0, 15);
        }
      }
    } catch {
      // ignore malformed JSON
    }
    const legacySingle = localStorage.getItem("favoriteDatasetId");
    return legacySingle ? [legacySingle] : [];
  });
  const [favoriteDatasetId, setFavoriteDatasetId] = useState<string | null>(() => {
    const legacy = localStorage.getItem("favoriteDatasetId");
    if (legacy) return legacy;
    try {
      const savedList = localStorage.getItem("favoriteDatasetIds");
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed) && typeof parsed[0] === "string") return parsed[0];
      }
    } catch {
      // ignore
    }
    return null;
  });
  const [fullscreenFavorited, setFullscreenFavorited] = useState<Set<string>>(new Set());
  const [isCurrentFavorited, setIsCurrentFavorited] = useState(false);
  const [favoritedMap, setFavoritedMap] = useState<Map<string, Set<string>>>(new Map());
  const [swapFavoriteTargetId, setSwapFavoriteTargetId] = useState<string | null>(null);
  const [swapAsMainChecked, setSwapAsMainChecked] = useState(false);
  const [favPickerTarget, setFavPickerTarget] = useState<{
    image: ImageRecord;
    rect: { top: number; right: number; bottom: number; left: number };
    preferAbove?: boolean;
  } | null>(null);
  const [showBulkFavPicker, setShowBulkFavPicker] = useState<{
    rect: { top: number; right: number; bottom: number; left: number };
  } | null>(null);
  const [bulkFavSelectedSlots, setBulkFavSelectedSlots] = useState<Set<string>>(new Set());
  const [busyFavSlots, setBusyFavSlots] = useState<Set<string>>(new Set());
  const [isEditingFavSlots, setIsEditingFavSlots] = useState(false);
  const [isCreatingFavSlot, setIsCreatingFavSlot] = useState(false);
  const [newFavSlotName, setNewFavSlotName] = useState("");
  const [editingFavSlotId, setEditingFavSlotId] = useState<string | null>(null);
  const [editingFavSlotName, setEditingFavSlotName] = useState("");
  const hasAutoDetectedFavoriteRef = useRef(false);

  const favoriteFolderObj = useMemo(
    () => (favoriteFolderId ? categories.find((c) => c.id === favoriteFolderId) || null : null),
    [categories, favoriteFolderId]
  );

  const unslottedFavFolderDatasets = useMemo(() => {
    if (!favoriteFolderId) return [];
    const favSet = new Set(favoriteDatasetIds);
    return datasets.filter((d) => d.categoryId === favoriteFolderId && !favSet.has(d.id));
  }, [datasets, favoriteFolderId, favoriteDatasetIds]);

  const resetFavPickerEditState = React.useCallback(() => {
    setIsEditingFavSlots(false);
    setIsCreatingFavSlot(false);
    setNewFavSlotName("");
    setEditingFavSlotId(null);
    setEditingFavSlotName("");
  }, []);

  const refreshFavoritedMap = React.useCallback(async (targetFavIds: string[]) => {
    if (!targetFavIds || targetFavIds.length === 0) {
      setFavoritedMap(new Map());
      return;
    }
    const nextMap = new Map<string, Set<string>>();
    await Promise.all(
      targetFavIds.map(async (fid) => {
        const favImages = await getImagesByDataset(fid);
        favImages.forEach((fi) => {
          const k = `${fi.name}-${fi.size}-${fi.lastModified}`;
          let s1 = nextMap.get(k);
          if (!s1) {
            s1 = new Set<string>();
            nextMap.set(k, s1);
          }
          s1.add(fid);

          let s2 = nextMap.get(fi.id);
          if (!s2) {
            s2 = new Set<string>();
            nextMap.set(fi.id, s2);
          }
          s2.add(fid);
        });
      })
    );
    setFavoritedMap(nextMap);
  }, []);

  const getImageFavoriteSlots = React.useCallback(
    (img: ImageRecord): Set<string> => {
      const k = `${img.name}-${img.size}-${img.lastModified}`;
      const result = new Set<string>();
      const s1 = favoritedMap.get(k);
      if (s1) s1.forEach((fid) => result.add(fid));
      const s2 = favoritedMap.get(img.id);
      if (s2) s2.forEach((fid) => result.add(fid));
      return result;
    },
    [favoritedMap]
  );

  useEffect(() => {
    let isMounted = true;
    if (favoriteDatasetIds.length === 0) {
      setFavoritedMap(new Map());
      return;
    }
    (async () => {
      const nextMap = new Map<string, Set<string>>();
      await Promise.all(
        favoriteDatasetIds.map(async (fid) => {
          const favImages = await getImagesByDataset(fid);
          if (!isMounted) return;
          favImages.forEach((fi) => {
            const k = `${fi.name}-${fi.size}-${fi.lastModified}`;
            let s1 = nextMap.get(k);
            if (!s1) {
              s1 = new Set<string>();
              nextMap.set(k, s1);
            }
            s1.add(fid);

            let s2 = nextMap.get(fi.id);
            if (!s2) {
              s2 = new Set<string>();
              nextMap.set(fi.id, s2);
            }
            s2.add(fid);
          });
        })
      );
      if (isMounted) setFavoritedMap(nextMap);
    })();
    return () => {
      isMounted = false;
    };
  }, [favoriteDatasetIds, images, datasets, activeDatasetId]);

  const [homeViewMode, setHomeViewMode] = useState<"text" | "popup" | "card" | "cover" | "list">(
    () => {
      const saved = localStorage.getItem("homeViewMode");
      return saved === "text" ||
        saved === "popup" ||
        saved === "card" ||
        saved === "cover" ||
        saved === "list"
        ? saved
        : "cover";
    }
  );
  const [datasetPreviewUrls, setDatasetPreviewUrls] = useState<Record<string, string>>({});
  const [categoryPreviewUrls, setCategoryPreviewUrls] = useState<Record<string, string>>({});
  const [hoveredDatasetId, setHoveredDatasetId] = useState<string | null>(null);
  const [popupMousePos, setPopupMousePos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  useEffect(() => {
    localStorage.setItem("homeViewMode", homeViewMode);
  }, [homeViewMode]);

  useEffect(() => {
    localStorage.setItem("favoriteDatasetIds", JSON.stringify(favoriteDatasetIds));
    if (favoriteDatasetIds.length === 0) {
      if (favoriteDatasetId !== null) setFavoriteDatasetId(null);
    } else if (!favoriteDatasetId || !favoriteDatasetIds.includes(favoriteDatasetId)) {
      setFavoriteDatasetId(favoriteDatasetIds[0]);
    }
  }, [favoriteDatasetIds, favoriteDatasetId]);

  useEffect(() => {
    if (favoriteFolderId) {
      localStorage.setItem("favoriteFolderId", favoriteFolderId);
    } else {
      localStorage.removeItem("favoriteFolderId");
    }
  }, [favoriteFolderId]);

  useEffect(() => {
    if (favoriteDatasetId) {
      localStorage.setItem("favoriteDatasetId", favoriteDatasetId);
    } else {
      localStorage.removeItem("favoriteDatasetId");
    }
  }, [favoriteDatasetId]);

  useEffect(() => {
    let isMounted = true;
    if (!selectedImage || !favoriteDatasetId) {
      setIsCurrentFavorited(false);
      return;
    }
    if (activeDatasetId === favoriteDatasetId) {
      setIsCurrentFavorited(true);
      return;
    }
    getImagesByDataset(favoriteDatasetId).then((favImages) => {
      if (!isMounted) return;
      const exists = favImages.some(
        (fi) =>
          fi.id === `${favoriteDatasetId}-${selectedImage.name}-${selectedImage.lastModified}-${selectedImage.size}` ||
          (fi.name === selectedImage.name &&
            fi.size === selectedImage.size &&
            fi.lastModified === selectedImage.lastModified)
      );
      setIsCurrentFavorited(exists);
    });
    return () => {
      isMounted = false;
    };
  }, [selectedImage, favoriteDatasetId, activeDatasetId]);

  useEffect(() => {
    if (!favPickerTarget && !showBulkFavPicker) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest(".fav-picker-popover") || target?.closest(".fav-picker-trigger")) return;
      setFavPickerTarget(null);
      setShowBulkFavPicker(null);
      resetFavPickerEditState();
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (editingFavSlotId) {
          setEditingFavSlotId(null);
          setEditingFavSlotName("");
          return;
        }
        if (isCreatingFavSlot) {
          setIsCreatingFavSlot(false);
          setNewFavSlotName("");
          return;
        }
        setFavPickerTarget(null);
        setShowBulkFavPicker(null);
        resetFavPickerEditState();
      }
    };
    const handleScroll = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target && typeof target.closest === "function" && target.closest(".fav-picker-popover")) {
        return;
      }
      setFavPickerTarget(null);
      setShowBulkFavPicker(null);
      resetFavPickerEditState();
    };
    window.addEventListener("mousedown", handleOutside);
    window.addEventListener("keydown", handleKey, true);
    window.addEventListener("scroll", handleScroll, true);
    return () => {
      window.removeEventListener("mousedown", handleOutside);
      window.removeEventListener("keydown", handleKey, true);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [favPickerTarget, showBulkFavPicker, editingFavSlotId, isCreatingFavSlot, resetFavPickerEditState]);

  // Custom Prompts/Modals because alert/prompt/confirm are unreliable in iframe
  const [showNewDatasetModal, setShowNewDatasetModal] = useState(false);
  const [datasetNameInput, setDatasetNameInput] = useState("");
  const [editingDatasetId, setEditingDatasetId] = useState<string | null>(null);
  const [showRenameFileModal, setShowRenameFileModal] = useState(false);
  const [fileNameInput, setFileNameInput] = useState("");
  const [editingFileId, setEditingFileId] = useState<string | null>(null);
  const [showClearAllModal, setShowClearAllModal] = useState(false);
  const [showAllImageWarningModal, setShowAllImageWarningModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [selectedExportDatasetIds, setSelectedExportDatasetIds] = useState<string[]>([]);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const fullscreenContainerRef = React.useRef<HTMLDivElement>(null);

  const scatterContainerRef = React.useRef<HTMLDivElement>(null);

  const [containerWidth, setContainerWidth] = useState(1000);
  const [containerHeight, setContainerHeight] = useState(800);
  
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const saved = localStorage.getItem("app_sidebarWidth");
    return saved ? Math.max(300, parseInt(saved, 10)) : 300;
  });
  const [sidebarFontSize, setSidebarFontSize] = useState<"xs" | "sm" | "base" | "lg" | "xl">(() => {
    const saved = localStorage.getItem("app_sidebarFontSize");
    return (saved as "xs" | "sm" | "base" | "lg" | "xl") || "sm";
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  
  useEffect(() => {
    localStorage.setItem("app_sidebarWidth", sidebarWidth.toString());
  }, [sidebarWidth]);

  useEffect(() => {
    localStorage.setItem("app_sidebarFontSize", sidebarFontSize);
  }, [sidebarFontSize]);

  const [sidebarOrder, setSidebarOrder] = useState<Array<{ id: string }>>(() => {
    try {
      const saved = localStorage.getItem("sidebarOrder");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (!parsed.some((s: any) => s.id === "navigation")) {
          const formationIdx = parsed.findIndex((s: any) => s.id === "formation");
          if (formationIdx !== -1) parsed.splice(formationIdx + 1, 0, { id: "navigation" });
          else parsed.unshift({ id: "navigation" });
        }
        return parsed;
      }
    } catch (e) {}
    return [{ id: "formation" }, { id: "navigation" }, { id: "datasets" }, { id: "trackInfo" }];
  });
  const [isFormationExpanded, setIsFormationExpanded] = useState(() => {
    const saved = localStorage.getItem("isFormationExpanded");
    return saved ? saved === "true" : true;
  });
  const [isNavExpanded, setIsNavExpanded] = useState(() => {
    const saved = localStorage.getItem("isNavExpanded");
    return saved ? saved === "true" : true;
  });
  const [isDataSetsExpanded, setIsDataSetsExpanded] = useState(() => {
    const saved = localStorage.getItem("isDataSetsExpanded");
    return saved ? saved === "true" : true;
  });
  const [isBottomPanelWide, setIsBottomPanelWide] = useState(() => {
    return localStorage.getItem("app_bottom_panel_wide") === "true";
  });

  const [isTrackInfoCollapsed, setIsTrackInfoCollapsed] = useState(() => {
    const saved = localStorage.getItem("isTrackInfoCollapsed");
    return saved ? saved === "true" : true;
  });
  const [bottomPanelTab, setBottomPanelTab] = useState<"command" | "general" | "appearance" | "stock">(() => {
    const saved = localStorage.getItem("bottomPanelTab");
    if (saved === "general" || saved === "appearance" || saved === "command" || saved === "stock") return saved;
    if (saved === "settings") return "appearance";
    return "command";
  });

  // クイックストック（閲覧状態・スクロール位置スナップショット）状態
  const [quickStocks, setQuickStocks] = useState<QuickStockRecord[]>(() => {
    try {
      const saved = localStorage.getItem("app_quick_stocks");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [activeStockId, setActiveStockId] = useState<string | null>(() => {
    return localStorage.getItem("app_active_stock_id") || null;
  });
  const [stockDisplayMode, setStockDisplayMode] = useState<"list" | "tile">(() => {
    const saved = localStorage.getItem("app_stock_display_mode");
    return saved === "tile" ? "tile" : "list";
  });
  const [bottomPanelHeight, setBottomPanelHeight] = useState<number>(() => {
    try {
      const saved = localStorage.getItem("app_bottom_panel_height");
      if (saved) {
        const val = parseInt(saved, 10);
        if (!isNaN(val)) return Math.min(850, Math.max(160, val));
      }
    } catch (e) {}
    return 330;
  });
  const [isResizingBottomPanel, setIsResizingBottomPanel] = useState(false);
  const [jogControllerTheme, setJogControllerTheme] = useState<"white" | "dark" | "glass">(() => {
    try {
      const saved = localStorage.getItem("app_jog_controller_theme");
      if (saved === "white" || saved === "dark" || saved === "glass") return saved;
    } catch (e) {}
    return "white";
  });
  const [isStockPanelExpanded, setIsStockPanelExpanded] = useState<boolean>(() => {
    return localStorage.getItem("app_stock_panel_expanded") === "true";
  });
  const [isQuickStockDrawerOpen, setIsQuickStockDrawerOpen] = useState(false);
  const [editingStockId, setEditingStockId] = useState<string | null>(null);
  const [editingStockName, setEditingStockName] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem("app_quick_stocks", JSON.stringify(quickStocks));
    } catch (e) {
      console.error("Failed to save quick stocks", e);
    }
  }, [quickStocks]);

  useEffect(() => {
    if (activeStockId) {
      localStorage.setItem("app_active_stock_id", activeStockId);
    } else {
      localStorage.removeItem("app_active_stock_id");
    }
  }, [activeStockId]);

  useEffect(() => {
    localStorage.setItem("app_stock_display_mode", stockDisplayMode);
  }, [stockDisplayMode]);

  useEffect(() => {
    localStorage.setItem("app_bottom_panel_height", bottomPanelHeight.toString());
  }, [bottomPanelHeight]);

  useEffect(() => {
    localStorage.setItem("app_stock_panel_expanded", String(isStockPanelExpanded));
  }, [isStockPanelExpanded]);

  useEffect(() => {
    localStorage.setItem("app_jog_controller_theme", jogControllerTheme);
  }, [jogControllerTheme]);

  // pendingScrollRestoreRef declared near navigation history state
  type AppTheme = "NAVY" | "BLACK" | "TRUE_BLACK" | "PAPER" | "PINK" | "WHITE" | "LIGHT" | "LIGHT_GRAY" | "GRAY" | "BROWN" | "MOCHA" | "OLIVE" | "RED";
  const DEFAULT_THEME_FOLDER_COLORS: Record<AppTheme, string> = {
    NAVY: "#fbbf24",
    WHITE: "#d97706",
    LIGHT: "#d97706",
    LIGHT_GRAY: "#666666",
    GRAY: "#595959",
    PAPER: "#d9532f",
    BLACK: "#fbbf24",
    TRUE_BLACK: "#fbbf24",
    RED: "#f87171",
    BROWN: "#b45309",
    PINK: "#e06b8b",
    MOCHA: "#8c6853",
    OLIVE: "#658348",
  };
  const [themeFolderColors, setThemeFolderColors] = useState<Record<AppTheme, string>>(() => {
    const saved = localStorage.getItem("theme_folder_colors");
    if (saved) {
      try {
        return {
          NAVY: "#fbbf24",
          WHITE: "#d97706",
          LIGHT: "#d97706",
          LIGHT_GRAY: "#666666",
          GRAY: "#595959",
          PAPER: "#d9532f",
          BLACK: "#fbbf24",
          TRUE_BLACK: "#fbbf24",
          RED: "#f87171",
          BROWN: "#b45309",
          PINK: "#e06b8b",
          MOCHA: "#8c6853",
          OLIVE: "#658348",
          ...JSON.parse(saved),
        };
      } catch (e) {}
    }
    return {
      NAVY: "#fbbf24",
      WHITE: "#d97706",
      LIGHT: "#d97706",
      LIGHT_GRAY: "#666666",
      GRAY: "#595959",
      PAPER: "#d9532f",
      BLACK: "#fbbf24",
      TRUE_BLACK: "#fbbf24",
      RED: "#f87171",
      BROWN: "#b45309",
      PINK: "#e06b8b",
      MOCHA: "#8c6853",
      OLIVE: "#658348",
    };
  });
  const [colorCategoryModalTarget, setColorCategoryModalTarget] = useState<CategoryRecord | null>(null);
  const [colorCategoryInput, setColorCategoryInput] = useState<string>("#fbbf24");
  const [categoryIconInput, setCategoryIconInput] = useState<string>("folder");
  const [mainBgColorOverride, setMainBgColorOverride] = useState<string>(() => {
    return localStorage.getItem("main_bg_color_override") || "default";
  });
  const [coverOpacity, setCoverOpacity] = useState<number>(() => {
    const saved = localStorage.getItem("cover_opacity");
    return saved ? parseInt(saved, 10) : 30;
  });
  const [coverBlur, setCoverBlur] = useState<boolean>(() => {
    return localStorage.getItem("cover_blur") === "true"; // Default is false (clear)
  });

  useEffect(() => {
    localStorage.setItem("sidebarOrder", JSON.stringify(sidebarOrder));
  }, [sidebarOrder]);
  useEffect(() => {
    localStorage.setItem("isFormationExpanded", String(isFormationExpanded));
  }, [isFormationExpanded]);
  useEffect(() => {
    localStorage.setItem("isNavExpanded", String(isNavExpanded));
  }, [isNavExpanded]);
  useEffect(() => {
    localStorage.setItem("isDataSetsExpanded", String(isDataSetsExpanded));
  }, [isDataSetsExpanded]);
  useEffect(() => {
    localStorage.setItem("app_bottom_panel_wide", String(isBottomPanelWide));
  }, [isBottomPanelWide]);
  useEffect(() => {
    localStorage.setItem("isTrackInfoCollapsed", String(isTrackInfoCollapsed));
  }, [isTrackInfoCollapsed]);
  useEffect(() => {
    localStorage.setItem("bottomPanelTab", bottomPanelTab);
  }, [bottomPanelTab]);

  useEffect(() => {
    const curColor = themeFolderColors[theme] || DEFAULT_THEME_FOLDER_COLORS[theme] || "#fbbf24";
    document.documentElement.style.setProperty("--folder-icon-color", curColor);
    localStorage.setItem("theme_folder_colors", JSON.stringify(themeFolderColors));
  }, [theme, themeFolderColors]);

  useEffect(() => {
    if (mainBgColorOverride && mainBgColorOverride !== "default") {
      document.documentElement.style.setProperty("--color-root-bg", mainBgColorOverride);
    } else {
      document.documentElement.style.removeProperty("--color-root-bg");
    }
    localStorage.setItem("main_bg_color_override", mainBgColorOverride);
  }, [mainBgColorOverride]);

  useEffect(() => {
    const baseOp = coverOpacity / 100;
    const hoverOp = Math.min(1, baseOp + 0.15);
    document.documentElement.style.setProperty("--cover-base-op", String(baseOp));
    document.documentElement.style.setProperty("--cover-hover-op", String(hoverOp));
    localStorage.setItem("cover_opacity", String(coverOpacity));
  }, [coverOpacity]);

  useEffect(() => {
    if (coverBlur) {
      document.documentElement.style.setProperty("--cover-blur-filter", "blur(1.5px)");
    } else {
      document.documentElement.style.setProperty("--cover-blur-filter", "none");
    }
    localStorage.setItem("cover_blur", String(coverBlur));
  }, [coverBlur]);

  useEffect(() => {
    if (!scatterContainerRef.current) return;
    const observer = new ResizeObserver((entries) => {
      if (entries[0]) {
        setContainerWidth(entries[0].contentRect.width);
        setContainerHeight(entries[0].contentRect.height);
      }
    });
    observer.observe(scatterContainerRef.current);

  return () => observer.disconnect();
  }, []);

  // Apply Theme
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  // Clean up dragged/grabbed/hover states when entering or exiting full screen
  useEffect(() => {
    if (isFullscreen) {
      setActiveScatterDragId(null);
      setActiveRotatingScatterId(null);
      setHoveredImageId(null);
      setLastDraggedImageId(null);
      suppressNextClickRef.current = false;
      if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
    } else {
      setIsPromptModalOpen(false);
    }
  }, [isFullscreen]);

  // Load from DB on mount
  useEffect(() => {
    loadDatasets();
  }, []);

  useEffect(() => {
    setIsScopeExtractView(false);
    setScopeScanResults(null);
    setScopeScanLabel("");
    setSizeFilterValue("all");
    setCollapsedSizeGroups(new Set());
    if (activeDatasetId) {
      setIsCategoryImagesView(false);
      loadImages(activeDatasetId);
    } else if (activeCategoryId && isCategoryImagesView) {
      loadImagesForCategory(activeCategoryId);
    } else {
      setImages([]);
    }
  }, [activeDatasetId, activeCategoryId, isCategoryImagesView]);

  // Load preview thumbnails for datasets when activeDatasetId === null (HOME screen)
  useEffect(() => {
    if (activeDatasetId !== null || datasets.length === 0) return;

    let isMounted = true;
    const fetchPreviews = async () => {
      const newUrls: Record<string, string> = {};
      for (const ds of datasets) {
        try {
          const coverImg = await getCoverImageOfDataset(ds.id, ds.coverImageId);
          if (coverImg && coverImg.data) {
            newUrls[ds.id] = URL.createObjectURL(coverImg.data);
          }
        } catch (err) {
          console.error(`Failed to load preview for dataset ${ds.id}`, err);
        }
      }
      if (isMounted) {
        setDatasetPreviewUrls((prev) => ({ ...prev, ...newUrls }));
      }
    };

    fetchPreviews();

    return () => {
      isMounted = false;
    };
  }, [activeDatasetId, datasets]);

  useEffect(() => {
    let isMounted = true;
    const fetchCategoryPreviews = async () => {
      const newUrls: Record<string, string> = {};
      for (const cat of categories) {
        if (cat.coverImageId) {
          try {
            const coverImg = await getImageById(cat.coverImageId);
            if (coverImg && coverImg.data) {
              newUrls[cat.id] = URL.createObjectURL(coverImg.data);
            }
          } catch (err) {
            console.error(`Failed to load preview for category ${cat.id}`, err);
          }
        }
      }
      if (isMounted) {
        setCategoryPreviewUrls((prev) => ({ ...prev, ...newUrls }));
      }
    };

    fetchCategoryPreviews();

    return () => {
      isMounted = false;
    };
  }, [categories]);

  const handleSetCategoryAsCover = async (categoryId: string, imageId: string | null) => {
    try {
      await updateCategoryCoverImage(categoryId, imageId);
      setCategories((prev) =>
        prev.map((c) => (c.id === categoryId ? { ...c, coverImageId: imageId || undefined } : c))
      );
      if (imageId) {
        const img = await getImageById(imageId);
        if (img && img.data) {
          setCategoryPreviewUrls((prev) => ({
            ...prev,
            [categoryId]: URL.createObjectURL(img.data),
          }));
        }
        showNotification(t("SET AS FOLDER COVER IMAGE", "フォルダーのカバー画像に設定しました"));
      } else {
        setCategoryPreviewUrls((prev) => {
          const next = { ...prev };
          delete next[categoryId];
          return next;
        });
        showNotification(t("RESET FOLDER COVER IMAGE TO AUTO", "フォルダーカバー画像を自動設定に戻しました"));
      }
    } catch (err) {
      console.error("Failed to update category cover image", err);
      showNotification(t("FAILED TO UPDATE COVER IMAGE", "カバー画像の設定に失敗しました"));
    }
  };

  const handleBatchReorderCategories = async (updates: { id: string; orderIndex: number }[]) => {
    try {
      await updateCategoriesOrder(updates);
      setCategories((prev) => {
        const map = new Map(updates.map((u) => [u.id, u.orderIndex]));
        return [...prev]
          .map((c) => (map.has(c.id) ? { ...c, orderIndex: map.get(c.id)! } : c))
          .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
      });
    } catch (err) {
      console.error("Failed to batch reorder categories", err);
    }
  };

  const handleBatchReorderDatasets = async (updates: { id: string; orderIndex: number }[]) => {
    try {
      await updateDatasetsOrder(updates);
      setDatasets((prev) => {
        const map = new Map(updates.map((u) => [u.id, u.orderIndex]));
        return [...prev]
          .map((d) => (map.has(d.id) ? { ...d, orderIndex: map.get(d.id)! } : d))
          .sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
      });
    } catch (err) {
      console.error("Failed to batch reorder datasets", err);
    }
  };

  const handleSetDatasetCoverImageById = async (datasetId: string, imageId: string | null) => {
    try {
      await updateDatasetCoverImage(datasetId, imageId);
      setDatasets((prev) =>
        prev.map((d) => (d.id === datasetId ? { ...d, coverImageId: imageId || undefined } : d))
      );
      if (imageId) {
        const img = await getImageById(imageId);
        if (img && img.data) {
          setDatasetPreviewUrls((prev) => ({
            ...prev,
            [datasetId]: URL.createObjectURL(img.data),
          }));
        }
        showNotification(t("SET AS DATASET COVER IMAGE", "リストのカバー画像に設定しました"));
      } else {
        const firstImg = await getFirstImageOfDataset(datasetId);
        if (firstImg && firstImg.data) {
          setDatasetPreviewUrls((prev) => ({
            ...prev,
            [datasetId]: URL.createObjectURL(firstImg.data),
          }));
        }
        showNotification(t("RESET COVER IMAGE TO DEFAULT", "カバー画像を初期状態（先頭画像）に戻しました"));
      }
    } catch (err) {
      console.error("Failed to set cover image", err);
      showNotification(t("FAILED TO SET COVER IMAGE", "カバー画像の設定に失敗しました"));
    }
  };

  const handleSetAsCover = async (datasetId: string, targetImage: LoadedImage | ImageRecord) => {
    try {
      const currentDs = datasets.find((d) => d.id === datasetId);
      const isAlreadyCover = currentDs?.coverImageId === targetImage.id;
      const newCoverId = isAlreadyCover ? null : targetImage.id;

      await updateDatasetCoverImage(datasetId, newCoverId);

      setDatasets((prev) =>
        prev.map((d) => (d.id === datasetId ? { ...d, coverImageId: newCoverId || undefined } : d))
      );

      if (newCoverId) {
        const urlToUse = (targetImage as LoadedImage).url || (targetImage.data ? URL.createObjectURL(targetImage.data) : "");
        if (urlToUse) {
          setDatasetPreviewUrls((prev) => ({
            ...prev,
            [datasetId]: urlToUse,
          }));
        }
        showNotification(t("SET AS DATASET COVER IMAGE", "リストのカバー画像に設定しました"));
      } else {
        const firstImg = await getFirstImageOfDataset(datasetId);
        if (firstImg && firstImg.data) {
          setDatasetPreviewUrls((prev) => ({
            ...prev,
            [datasetId]: URL.createObjectURL(firstImg.data),
          }));
        }
        showNotification(t("RESET COVER IMAGE TO DEFAULT", "カバー画像を初期状態（先頭画像）に戻しました"));
      }
    } catch (err) {
      console.error("Failed to set cover image", err);
      showNotification(t("FAILED TO SET COVER IMAGE", "カバー画像の設定に失敗しました"));
    }
  };

  const getCoverPositionStyle = (pos?: "top" | "center" | "bottom"): string => {
    if (pos === "center") return "50% 50%";
    if (pos === "bottom") return "50% 85%";
    return "50% 15%"; // default: TOP (15% from top)
  };

  const handleCycleCoverPosition = async (datasetId: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    try {
      const currentDs = datasets.find((d) => d.id === datasetId);
      const currentPos = currentDs?.coverImagePosition || "top";
      const nextPos: "top" | "center" | "bottom" =
        currentPos === "top" ? "center" : currentPos === "center" ? "bottom" : "top";

      await updateDatasetCoverPosition(datasetId, nextPos);
      setDatasets((prev) =>
        prev.map((d) => (d.id === datasetId ? { ...d, coverImagePosition: nextPos } : d))
      );

      const posLabel =
        nextPos === "top"
          ? t("TOP (HEAD)", "上部寄り")
          : nextPos === "center"
          ? t("CENTER", "中央")
          : t("BOTTOM", "下部寄り");
      showNotification(t(`COVER POSITION: ${posLabel}`, `カバー表示位置: ${posLabel}`));
    } catch (err) {
      console.error("Failed to cycle cover position", err);
    }
  };

  const handleCycleCategoryCoverPosition = async (categoryId: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    try {
      const currentCat = categories.find((c) => c.id === categoryId);
      const currentPos = currentCat?.coverImagePosition || "top";
      const nextPos: "top" | "center" | "bottom" =
        currentPos === "top" ? "center" : currentPos === "center" ? "bottom" : "top";

      await updateCategoryCoverPosition(categoryId, nextPos);
      setCategories((prev) =>
        prev.map((c) => (c.id === categoryId ? { ...c, coverImagePosition: nextPos } : c))
      );

      const posLabel =
        nextPos === "top"
          ? t("TOP (HEAD)", "上部寄り")
          : nextPos === "center"
          ? t("CENTER", "中央")
          : t("BOTTOM", "下部寄り");
      showNotification(t(`FOLDER COVER POSITION: ${posLabel}`, `フォルダーカバー表示位置: ${posLabel}`));
    } catch (err) {
      console.error("Failed to cycle category cover position", err);
    }
  };

  const handleTogglePinDataset = async (datasetId: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    try {
      const currentDs = datasets.find((d) => d.id === datasetId);
      const newPinned = !currentDs?.isPinned;
      await updateDatasetPinned(datasetId, newPinned);

      await loadDatasets();

      if (newPinned) {
        showNotification(t("PINNED DATASET TO TOP", "リストを最上部にピン留め固定しました"));
      } else {
        showNotification(t("UNPINNED DATASET", "リストのピン留めを解除しました"));
      }
    } catch (err) {
      console.error("Failed to toggle pin dataset", err);
    }
  };

// シード依存の決定論的疑似乱数生成器 (Mulberry32)
function createPRNG(seed: number) {
  let s = (seed || 1) >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

  const imagesBeforeSizeFilter = useMemo(() => {
    let filteredImages = images;
    if (showHiddenImages) {
      filteredImages = filteredImages.filter(img => img.isHidden);
    } else {
      filteredImages = filteredImages.filter(img => !img.isHidden);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filteredImages = images.filter(img => img.name.toLowerCase().includes(q));
    }

    if (orientationFilter !== "all") {
      filteredImages = filteredImages.filter(img => {
        const w = img.width || 1;
        const h = img.height || 1;
        // 横幅が縦幅の1.1倍（10%増し）までは「縦・正方形」の範疇に含め、明らかな横長のみLandscapeとする
        if (orientationFilter === "portrait") {
          return w <= h * 1.1;
        } else {
          return w > h * 1.1;
        }
      });
    }
    return filteredImages;
  }, [images, searchQuery, orientationFilter, showHiddenImages]);

  const sortedImages = useMemo(() => {
    let filteredImages = imagesBeforeSizeFilter;

    if (!isScopeExtractView && sizeFilterValue !== "all") {
      filteredImages = filteredImages.filter(
        (img) => getSizeBucketKey(img, sizeFilterMode) === sizeFilterValue
      );
    }

    if (sortField === "random") {
      const rng = createPRNG((randomSeed || 1) * 31);
      const shuffled = [...filteredImages];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      return shuffled;
    }

    return [...filteredImages].sort((a, b) => {
      let comparison = 0;
      switch (sortField) {
        case "name":
          comparison = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
          break;
        case "size":
          comparison = a.size - b.size;
          break;
        case "type":
          comparison = a.type.localeCompare(b.type);
          break;
        case "date":
          comparison = (a.addedAt || a.lastModified) - (b.addedAt || b.lastModified);
          break;
        case "custom": {
          const orderA = a.orderIndex !== undefined ? a.orderIndex : Infinity;
          const orderB = b.orderIndex !== undefined ? b.orderIndex : Infinity;
          comparison = orderA - orderB;
          if (comparison === 0) {
            comparison = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
          }
          return comparison; // カスタム順は常に0..Nの絶対配置（反転させない）
        }
      }
      return sortOrders[sortField] === "asc" ? comparison : -comparison;
    });
  }, [imagesBeforeSizeFilter, isScopeExtractView, sizeFilterValue, sizeFilterMode, sortField, sortOrders, randomSeed]);

  const filteredSearchResults = useMemo(() => {
    let list = searchResults;
    if (orientationFilter !== "all") {
      list = list.filter((img) => {
        const w = img.width || 1;
        const h = img.height || 1;
        return orientationFilter === "portrait" ? w <= h * 1.1 : w > h * 1.1;
      });
    }
    if (sizeFilterValue !== "all") {
      list = list.filter((img) => getSizeBucketKey(img, sizeFilterMode) === sizeFilterValue);
    }
    return list;
  }, [searchResults, orientationFilter, sizeFilterValue, sizeFilterMode]);

  const availableSizeBuckets = useMemo(() => {
    if (scopeScanResults !== null) {
      let metaList = scopeScanResults.filter((m) => (showHiddenImages ? m.isHidden : !m.isHidden));
      if (orientationFilter !== "all") {
        metaList = metaList.filter((m) => {
          if (!m.hasDimensions || !m.width || !m.height) return false;
          return orientationFilter === "portrait" ? m.width <= m.height * 1.1 : m.width > m.height * 1.1;
        });
      }
      return buildSizeBuckets(metaList, sizeFilterMode);
    }
    if (searchQuery.trim()) {
      let list = searchResults;
      if (orientationFilter !== "all") {
        list = list.filter((img) => {
          const w = img.width || 1;
          const h = img.height || 1;
          return orientationFilter === "portrait" ? w <= h * 1.1 : w > h * 1.1;
        });
      }
      return buildSizeBuckets(list, sizeFilterMode);
    }
    return buildSizeBuckets(imagesBeforeSizeFilter, sizeFilterMode);
  }, [scopeScanResults, showHiddenImages, orientationFilter, sizeFilterMode, searchQuery, searchResults, imagesBeforeSizeFilter]);

  const isSizeGroupedActive =
    groupBySize &&
    sizeFilterValue === "all" &&
    !searchQuery.trim() &&
    viewMode !== "free" &&
    (activeDatasetId !== null || isCategoryImagesView || isScopeExtractView);

  // 一覧表示（SQUARE / UNIFORM / MASONRY）で最大サイズ時も「最低2列」を維持するための上限計算
  // （枠あり: p-4(32px) + スクロールバー余裕(22px) = 54px、枠なし: p-0(0px) + スクロールバー余裕(22px) = 22px）
  const availableGridWidth = Math.max(300, containerWidth - (isFramelessMode ? 22 : 54));
  const twoColMaxScale =
    containerWidth >= 520
      ? Math.max(60, Math.floor((availableGridWidth - gridGap) / 2))
      : availableGridWidth;
  const effectiveGridScale =
    containerWidth >= 520 ? Math.min(itemScale, twoColMaxScale) : itemScale;
  const sliderMaxScale =
    viewMode === "free" ? 1200 : Math.max(750, twoColMaxScale);
  const displayedScalePx =
    viewMode === "free"
      ? itemScale
      : viewMode === "list"
        ? Math.max(60, Math.min(itemScale, containerWidth > 320 ? containerWidth - 200 : itemScale))
        : effectiveGridScale;

  const sizeGroupedSections = useMemo(() => {
    if (!isSizeGroupedActive || sortedImages.length === 0) return [];
    const grouped = new Map<string, LoadedImage[]>();
    for (const img of sortedImages) {
      const k = getSizeBucketKey(img, sizeFilterMode);
      const arr = grouped.get(k);
      if (arr) arr.push(img);
      else grouped.set(k, [img]);
    }
    const orderedBuckets = buildSizeBuckets(sortedImages, sizeFilterMode);
    const colsCount = Math.max(
      1,
      Math.floor((availableGridWidth + gridGap) / (effectiveGridScale + gridGap)),
    );

    return orderedBuckets
      .map((bucket) => {
        const items = grouped.get(bucket.key) || [];
        const columns: LoadedImage[][] =
          viewMode === "grid-ma"
            ? (() => {
                const cols: LoadedImage[][] = Array.from({ length: colsCount }, () => []);
                items.forEach((img, idx) => cols[idx % colsCount].push(img));
                return cols;
              })()
            : [];
        return { bucket, items, columns };
      })
      .filter((sec) => sec.items.length > 0);
  }, [isSizeGroupedActive, sortedImages, sizeFilterMode, availableGridWidth, gridGap, effectiveGridScale, viewMode]);

  // SCATTER (スケーター) モード時の軽量化サンプリング (10枚〜100枚の上限可変設定 & シード固定シャッフル)
  const scatterImages = useMemo(() => {
    if (viewMode !== "free") return sortedImages;
    if (sortedImages.length <= scatterLimit) return sortedImages;

    const total = sortedImages.length;
    const step = total / scatterLimit;
    const sampled: LoadedImage[] = [];
    for (let i = 0; i < scatterLimit; i++) {
      const idx = Math.min(total - 1, Math.floor(i * step));
      sampled.push(sortedImages[idx]);
    }

    const rng = createPRNG((randomSeed || 1) * 9973);
    const shuffled = [...sampled];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }, [sortedImages, viewMode, scatterLimit, randomSeed]);

  const masonryColumns = useMemo(() => {
    if (viewMode !== "grid-ma") return [];
    const colsCount = Math.max(
      1,
      Math.floor((availableGridWidth + gridGap) / (effectiveGridScale + gridGap)),
    );

    const columns: ImageRecord[][] = Array.from(
      { length: colsCount },
      () => [],
    );
    sortedImages.forEach((img, i) => {
      columns[i % colsCount].push(img);
    });
    return columns;
  }, [sortedImages, viewMode, availableGridWidth, effectiveGridScale, gridGap]);

  const uniformAutoStats = useMemo(() => {
    const ratios: number[] = [];
    for (const img of sortedImages) {
      if (img.width && img.height && img.width > 0 && img.height > 0) {
        const r = img.width / img.height;
        if (Number.isFinite(r) && r > 0) {
          ratios.push(r);
        }
      }
    }
    if (ratios.length === 0) {
      return {
        geometric: 1,
        median: 1,
        measuredCount: 0,
        totalCount: sortedImages.length,
      };
    }

    let logSum = 0;
    for (const r of ratios) {
      logSum += Math.log(r);
    }
    const rawGeo = Math.exp(logSum / ratios.length);
    const geometric = Math.min(2.8, Math.max(0.35, Math.round(rawGeo * 1000) / 1000));

    const sorted = [...ratios].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const rawMedian =
      sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    const median = Math.min(2.8, Math.max(0.35, Math.round(rawMedian * 1000) / 1000));

    return {
      geometric,
      median,
      measuredCount: ratios.length,
      totalCount: sortedImages.length,
    };
  }, [sortedImages]);

  const uniformActiveAspect = useMemo(() => {
    if (uniformRatioMode === "auto") {
      return uniformAutoMethod === "median" ? uniformAutoStats.median : uniformAutoStats.geometric;
    }
    return Math.min(2.8, Math.max(0.35, uniformFixedAspect));
  }, [uniformRatioMode, uniformAutoMethod, uniformAutoStats, uniformFixedAspect]);

  const uniformCropObjectPosition = useMemo(() => {
    switch (uniformCropPosition) {
      case "top":
        return "50% 0%";
      case "upper":
        return "50% 25%";
      case "bottom":
        return "50% 100%";
      case "left":
        return "0% 50%";
      case "right":
        return "100% 50%";
      case "center":
      default:
        return "50% 50%";
    }
  }, [uniformCropPosition]);

  const formatUniformAspectLabel = (aspect: number): string => {
    const known: Array<{ label: string; val: number }> = [
      { label: "1:1", val: 1 },
      { label: "4:3", val: 4 / 3 },
      { label: "3:2", val: 3 / 2 },
      { label: "16:9", val: 16 / 9 },
      { label: "5:4", val: 5 / 4 },
      { label: "3:4", val: 3 / 4 },
      { label: "2:3", val: 2 / 3 },
      { label: "9:16", val: 9 / 16 },
      { label: "4:5", val: 4 / 5 },
    ];
    let best: { label: string; diff: number } | null = null;
    for (const k of known) {
      const diff = Math.abs(aspect - k.val) / k.val;
      if (diff <= 0.025 && (!best || diff < best.diff)) {
        best = { label: k.label, diff };
      }
    }
    if (best) {
      return `${best.label} (${aspect.toFixed(2)})`;
    }
    return `${aspect.toFixed(2)}:1`;
  };

  const getCategoryDepth = (catId: string): number => {
    const cat = categories.find((c) => c.id === catId);
    if (!cat || !cat.parentId) return 0;
    const parent = categories.find((c) => c.id === cat.parentId);
    if (!parent || !parent.parentId) return 1;
    return 2;
  };

  const getAllDatasetIdsInCategory = (catId: string): string[] => {
    const childCatIds = categories.filter((c) => c.parentId === catId).map((c) => c.id);
    const grandChildCatIds = categories
      .filter((c) => c.parentId && childCatIds.includes(c.parentId))
      .map((c) => c.id);
    const allCatIds = [catId, ...childCatIds, ...grandChildCatIds];
    return datasets
      .filter((ds) => ds.categoryId && allCatIds.includes(ds.categoryId))
      .map((ds) => ds.id);
  };

  const getCategoryTotalImagesCount = (catId: string): number => {
    const dsIds = getAllDatasetIdsInCategory(catId);
    return dsIds.reduce((sum, id) => sum + (datasetCounts[id] || 0), 0);
  };

  const getCategoryDirectDatasets = (catId: string | null): DatasetRecord[] => {
    if (!catId) {
      return datasets.filter((ds) => !ds.categoryId);
    }
    return datasets.filter((ds) => ds.categoryId === catId);
  };

  const getCategoryDirectSubcategories = (catId: string | null): CategoryRecord[] => {
    if (!catId) {
      return categories.filter((c) => !c.parentId);
    }
    return categories.filter((c) => c.parentId === catId);
  };

  const getCategoryBreadcrumbs = (catId: string | null): CategoryRecord[] => {
    if (!catId) return [];
    const crumbs: CategoryRecord[] = [];
    let currentId: string | null | undefined = catId;
    while (currentId) {
      const cat = categories.find((c) => c.id === currentId);
      if (!cat) break;
      crumbs.unshift(cat);
      currentId = cat.parentId;
    }
    return crumbs;
  };

  const getCategoryCoverPreviewUrl = (catId: string): string | null => {
    const dsIds = getAllDatasetIdsInCategory(catId);
    for (const id of dsIds) {
      if (datasetPreviewUrls[id]) return datasetPreviewUrls[id];
    }
    return null;
  };

  const runBackgroundDimensionScan = (dbImages: ImageRecord[]) => {
    const session = ++dimScanSessionRef.current;
    const unanalyzed = dbImages.filter((img) => !img.width || !img.height);
    if (unanalyzed.length === 0) return;

    const BATCH_SIZE = 15;
    let cursor = 0;

    const processNextBatch = () => {
      if (dimScanSessionRef.current !== session) return;
      const chunk = unanalyzed.slice(cursor, cursor + BATCH_SIZE);
      if (chunk.length === 0) return;
      cursor += BATCH_SIZE;

      setTimeout(async () => {
        if (dimScanSessionRef.current !== session) return;
        const resolvedUpdates: { id: string; width: number; height: number }[] = [];
        await Promise.all(
          chunk.map(async (img) => {
            try {
              const dims = await measureBlobDimensions(img.data);
              if (dims) {
                resolvedUpdates.push({ id: img.id, width: dims.width, height: dims.height });
              }
            } catch {}
          })
        );

        if (dimScanSessionRef.current !== session) return;
        if (resolvedUpdates.length > 0) {
          const updateMap = new Map(resolvedUpdates.map((u) => [u.id, u]));
          setImages((prev) =>
            prev.map((item) => {
              const u = updateMap.get(item.id);
              return u ? { ...item, width: u.width, height: u.height, hasDimensions: true } : item;
            })
          );
          updateImageDimensionsBatch(resolvedUpdates).catch(() => {});
        }

        if (cursor < unanalyzed.length && dimScanSessionRef.current === session) {
          processNextBatch();
        }
      }, 120);
    };

    processNextBatch();
  };

  const mapDbRecordToLoadedImage = (img: ImageRecord, zeroRandom = false): LoadedImage => {
    const isAlphaFormat =
      img.type?.includes("png") ||
      img.type?.includes("gif") ||
      img.type?.includes("webp") ||
      img.type?.includes("svg") ||
      img.name?.toLowerCase().endsWith(".png") ||
      img.name?.toLowerCase().endsWith(".gif") ||
      img.name?.toLowerCase().endsWith(".webp") ||
      img.name?.toLowerCase().endsWith(".svg");
    const autoBg = img.autoBg ?? (isAlphaFormat ? "checkerboard" : "white");
    const hasDimensions = Boolean(img.width && img.height && img.width > 0 && img.height > 0);
    return {
      ...img,
      url: URL.createObjectURL(img.data),
      randomX: zeroRandom ? 0 : Math.random() * 80 - 40,
      randomY: zeroRandom ? 0 : Math.random() * 80 - 40,
      randomRotation: zeroRandom ? 0 : Math.random() * scatterRotationRange * 2 - scatterRotationRange,
      autoBg,
      width: img.width || 300,
      height: img.height || 300,
      hasDimensions,
    };
  };

  const loadImagesForCategory = async (catId: string) => {
    setActiveCategoryId(catId);
    setActiveDatasetId(null);
    setIsCategoryImagesView(true);
    setIsScopeExtractView(false);
    setIsLoading(true);
    try {
      const dsIds = getAllDatasetIdsInCategory(catId);
      const allDbImages: ImageRecord[] = [];
      for (const id of dsIds) {
        const imgs = await getImagesByDataset(id);
        allDbImages.push(...imgs);
      }

      images.forEach((img) => URL.revokeObjectURL(img.url));

      const loaded = allDbImages.map((img) => mapDbRecordToLoadedImage(img));
      setImages(loaded);
      runBackgroundDimensionScan(allDbImages);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const ensureFavoriteFolder = React.useCallback(
    async (
      existingCats?: CategoryRecord[],
      existingDatasets?: DatasetRecord[],
      favIdsOverride?: string[]
    ): Promise<string> => {
      if (ensuringFavFolderPromiseRef.current) {
        return ensuringFavFolderPromiseRef.current;
      }
      const task = (async () => {
        const catList = existingCats ?? (await getAllCategories());
        const dsList = existingDatasets ?? (await getAllDatasets());
        const favIds = favIdsOverride ?? favoriteDatasetIds;

        const savedId = favoriteFolderId || localStorage.getItem("favoriteFolderId");
        if (savedId) {
          const byId = catList.find((c) => c.id === savedId);
          if (byId) {
            if (favoriteFolderId !== byId.id) setFavoriteFolderId(byId.id);
            return byId.id;
          }
        }

        const orderedFavIds = favoriteDatasetId
          ? [favoriteDatasetId, ...favIds.filter((id) => id !== favoriteDatasetId)]
          : favIds;
        for (const fid of orderedFavIds) {
          const ds = dsList.find((d) => d.id === fid);
          if (ds?.categoryId) {
            const byDsCat = catList.find((c) => c.id === ds.categoryId);
            if (byDsCat) {
              setFavoriteFolderId(byDsCat.id);
              localStorage.setItem("favoriteFolderId", byDsCat.id);
              return byDsCat.id;
            }
          }
        }

        const byName = catList.find(
          (c) =>
            c.name === "お気に入りフォルダー" ||
            c.name === "FAVORITE FOLDER" ||
            c.name === "★ FAVORITES" ||
            c.name.toUpperCase() === "FAVORITES" ||
            c.name === "お気に入り"
        );
        if (byName) {
          setFavoriteFolderId(byName.id);
          localStorage.setItem("favoriteFolderId", byName.id);
          return byName.id;
        }

        const newCat = await createCategory(
          language === "JP" ? "お気に入りフォルダー" : "FAVORITE FOLDER",
          null
        );
        setFavoriteFolderId(newCat.id);
        localStorage.setItem("favoriteFolderId", newCat.id);
        const refreshedCats = await getAllCategories();
        setCategories(refreshedCats);
        return newCat.id;
      })();
      ensuringFavFolderPromiseRef.current = task;
      try {
        return await task;
      } finally {
        ensuringFavFolderPromiseRef.current = null;
      }
    },
    [favoriteFolderId, favoriteDatasetId, favoriteDatasetIds, language]
  );

  const loadDatasets = async () => {
    setIsLoading(true);
    try {
      let dsList = await getAllDatasets();
      const catList = await getAllCategories();
      setCategories(catList);

      if (dsList.length === 0) {
        // Create initial default dataset
        const ds = await createDataset("DEFAULT DATASET");
        dsList = [ds];
      }
      setDatasets(dsList);

      const counts: Record<string, number> = {};
      for (const ds of dsList) {
        counts[ds.id] = await getImageCountByDataset(ds.id);
      }
      setDatasetCounts(counts);

      if (
        activeDatasetId &&
        activeDatasetId !== "all" &&
        !dsList.find((d) => d.id === activeDatasetId)
      ) {
        setActiveDatasetId(null);
      }

      const validDsIdSet = new Set(dsList.map((d) => d.id));
      const validFavIds = favoriteDatasetIds.filter((id) => validDsIdSet.has(id));
      if (validFavIds.length !== favoriteDatasetIds.length) {
        setFavoriteDatasetIds(validFavIds);
      }

      if (
        validFavIds.length === 0 &&
        localStorage.getItem("favoriteDatasetIds") === null &&
        !hasAutoDetectedFavoriteRef.current
      ) {
        hasAutoDetectedFavoriteRef.current = true;
        const existingFav = dsList.find(
          (d) =>
            d.name.includes("★") ||
            d.name.toUpperCase().includes("FAVORITE") ||
            d.name.toUpperCase().includes("FAV") ||
            d.name.includes("お気に入り") ||
            d.name.includes("推し")
        );
        if (existingFav) {
          setFavoriteDatasetIds([existingFav.id]);
          setFavoriteDatasetId(existingFav.id);
        }
      }

      await ensureFavoriteFolder(catList, dsList, validFavIds);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const loadImages = async (datasetId: string) => {
    setIsLoading(true);
    try {
      let dbImages = datasetId === "all" ? await getAllImages() : await getImagesByDataset(datasetId);

      // Revoke old URLs
      images.forEach((img) => URL.revokeObjectURL(img.url));

      const loaded = dbImages.map((img) => mapDbRecordToLoadedImage(img));

      setImages(loaded);
      setIsLoading(false);
      runBackgroundDimensionScan(dbImages);
    } catch (e) {
      console.error(e);
      setIsLoading(false);
    }
  };

  const getTargetDatasetIdsForScope = (scope: "all" | "sub" | "direct"): Set<string> | null => {
    if (scope === "sub") {
      if (activeCategoryId) {
        return new Set(getAllDatasetIdsInCategory(activeCategoryId));
      }
      if (activeDatasetId) {
        return new Set([activeDatasetId]);
      }
      return null;
    }
    if (scope === "direct") {
      if (activeDatasetId) {
        return new Set([activeDatasetId]);
      }
      if (activeCategoryId) {
        return new Set(datasets.filter((d) => d.categoryId === activeCategoryId).map((d) => d.id));
      }
      return new Set(datasets.filter((d) => !d.categoryId).map((d) => d.id));
    }
    return null;
  };

  const getScopeDisplayLabel = (scope: "all" | "sub" | "direct"): string => {
    if (scope === "all") return t("ALL DATA", "ALL DATA (全階層)");
    if (scope === "sub") {
      const catName = activeCategoryId ? categories.find((c) => c.id === activeCategoryId)?.name : null;
      const dsName = activeDatasetId ? datasets.find((d) => d.id === activeDatasetId)?.name : null;
      return catName
        ? `${t("SUBTREE", "配下全体")}: ${catName}`
        : dsName
        ? `${t("DATASET", "セット")}: ${dsName}`
        : t("ALL DATA", "ALL DATA");
    }
    if (activeDatasetId) {
      return `${t("DIRECT", "直下")}: ${datasets.find((d) => d.id === activeDatasetId)?.name || ""}`;
    }
    if (activeCategoryId) {
      return `${t("DIRECT", "直下")}: ${categories.find((c) => c.id === activeCategoryId)?.name || ""}`;
    }
    return `${t("DIRECT", "直下")}: ALL DATA`;
  };

  const executeSizeScopeScan = async (scope: "all" | "sub" | "direct" = searchScope) => {
    setIsScanningScope(true);
    try {
      const targetDatasetIds = getTargetDatasetIdsForScope(scope);
      const scanned = await scanImageSizesInScope(targetDatasetIds);
      setScopeScanResults(scanned);
      setScopeScanLabel(getScopeDisplayLabel(scope));
      setSizeFilterValue("all");
    } catch (err) {
      console.error("Size scope scan failed", err);
    } finally {
      setIsScanningScope(false);
    }
  };

  const extractSizeFromScope = async (bucketKey: string) => {
    if (!scopeScanResults) return;
    setSizeFilterValue(bucketKey);

    let metaList = scopeScanResults.filter((m) => (showHiddenImages ? m.isHidden : !m.isHidden));
    if (orientationFilter !== "all") {
      metaList = metaList.filter((m) => {
        if (!m.hasDimensions || !m.width || !m.height) return false;
        return orientationFilter === "portrait" ? m.width <= m.height * 1.1 : m.width > m.height * 1.1;
      });
    }

    const matchingMeta =
      bucketKey === "all"
        ? metaList
        : metaList.filter((m) => getSizeBucketKey(m, sizeFilterMode) === bucketKey);

    setIsLoading(true);
    try {
      const ids = matchingMeta.map((m) => m.id);
      const records = await getImagesByIds(ids);

      images.forEach((img) => URL.revokeObjectURL(img.url));
      const loaded = records.map((img) => mapDbRecordToLoadedImage(img));

      if (searchQuery.trim()) {
        clearSearch();
      }
      setIsScopeExtractView(true);
      setImages(loaded);
      pendingResetToTopRef.current = true;
      resetViewScrollToTop();
    } catch (err) {
      console.error("Extract size from scope failed", err);
    } finally {
      setIsLoading(false);
    }
  };

  const measureUnknownDimensionsInScope = async () => {
    if (!scopeScanResults || isMeasuringUnknown) return;
    const unknownIds = scopeScanResults.filter((m) => !m.hasDimensions).map((m) => m.id);
    if (unknownIds.length === 0) return;

    setIsMeasuringUnknown(true);
    try {
      const BATCH_SIZE = 20;
      for (let i = 0; i < unknownIds.length; i += BATCH_SIZE) {
        const batchIds = unknownIds.slice(i, i + BATCH_SIZE);
        const records = await getImagesByIds(batchIds);
        const updates: { id: string; width: number; height: number }[] = [];

        await Promise.all(
          records.map(async (rec) => {
            const dims = await measureBlobDimensions(rec.data);
            if (dims) {
              updates.push({ id: rec.id, width: dims.width, height: dims.height });
            }
          })
        );

        if (updates.length > 0) {
          await updateImageDimensionsBatch(updates);
          const updateMap = new Map(updates.map((u) => [u.id, u]));
          setScopeScanResults((prev) =>
            prev
              ? prev.map((m) => {
                  const u = updateMap.get(m.id);
                  return u ? { ...m, width: u.width, height: u.height, hasDimensions: true } : m;
                })
              : null
          );
        }
      }
    } catch (err) {
      console.error("Measure unknown dimensions failed", err);
    } finally {
      setIsMeasuringUnknown(false);
    }
  };

  const exitScopeExtract = () => {
    setScopeScanResults(null);
    setScopeScanLabel("");
    setSizeFilterValue("all");
    if (isScopeExtractView) {
      setIsScopeExtractView(false);
      if (activeDatasetId) {
        loadImages(activeDatasetId);
      } else if (activeCategoryId && isCategoryImagesView) {
        loadImagesForCategory(activeCategoryId);
      } else {
        images.forEach((img) => URL.revokeObjectURL(img.url));
        setImages([]);
      }
    }
  };

  // 強化画像検索処理 (Log Viewerスタイル)
  const executeSearch = async (queryText: string, scope: "all" | "sub" | "direct" = searchScope) => {
    const trimmed = queryText.trim();
    if (!trimmed) {
      clearSearch();
      return;
    }
    setIsSearching(true);
    try {
      const keywords = trimmed.toLowerCase().split(/[\s　]+/).filter(Boolean);

      // 検索対象データセットID
      const targetDatasetIds = getTargetDatasetIdsForScope(scope);

      const allDbImages = await getAllImages();
      const dsMap = new Map<string, DatasetRecord>(datasets.map((d) => [d.id, d]));
      const catMap = new Map<string, CategoryRecord>(categories.map((c) => [c.id, c]));

      const matched = allDbImages.filter((img) => {
        if (targetDatasetIds && !targetDatasetIds.has(img.datasetId)) {
          return false;
        }
        const ds = dsMap.get(img.datasetId);
        const cat = ds?.categoryId ? catMap.get(ds.categoryId) : null;
        const searchableText = `${img.name} ${ds?.name || ""} ${cat?.name || ""}`.toLowerCase();
        return keywords.every((kw) => searchableText.includes(kw));
      });

      // 古い検索URLの解放
      searchResults.forEach((img) => URL.revokeObjectURL(img.url));

      const loadedList: LoadedImage[] = matched.map((img) => mapDbRecordToLoadedImage(img, true));

      setSearchResults(loadedList);
      setSearchQuery(trimmed);
    } catch (err) {
      console.error("Search failed", err);
    } finally {
      setIsSearching(false);
    }
  };

  const clearSearch = () => {
    setSearchInput("");
    setSearchQuery("");
    searchResults.forEach((img) => URL.revokeObjectURL(img.url));
    setSearchResults([]);
  };

  const highlightMatch = (text: string, query: string) => {
    if (!query.trim()) return text;
    const keywords = query.trim().split(/[\s　]+/).filter(Boolean);
    if (keywords.length === 0) return text;
    const regex = new RegExp(`(${keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
    const parts = text.split(regex);
    return (
      <>
        {parts.map((part, i) =>
          regex.test(part) ? (
            <mark key={i} className="bg-amber-400/35 text-amber-300 dark:text-amber-200 px-0.5 rounded-2xs font-bold">
              {part}
            </mark>
          ) : (
            part
          )
        )}
      </>
    );
  };

  // クイックストック（閲覧状態・スクロール位置スナップショット）復元処理
  const applyScrollRestore = React.useCallback(() => {
    if (!pendingScrollRestoreRef.current) return;
    const { scrollTop, scrollRatio, anchorImageId } = pendingScrollRestoreRef.current;
    const container = scrollContainerRef.current;
    if (!container) return;

    let restored = false;

    // 1. アンカー画像があればその要素を画面中央へ
    if (anchorImageId) {
      const anchorEl = document.getElementById(`image-card-${anchorImageId}`);
      if (anchorEl) {
        anchorEl.scrollIntoView({ block: "center", behavior: "instant" });
        restored = true;
      }
    }

    // 2. アンカー画像が見つからない、または微調整として scrollTop / scrollRatio で復元
    if (!restored) {
      const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
      if (maxScroll > 0) {
        const targetTop = scrollTop <= maxScroll ? scrollTop : Math.round(scrollRatio * maxScroll);
        container.scrollTo({ top: targetTop, behavior: "instant" });
        if (Math.abs(container.scrollTop - targetTop) < 10) {
          restored = true;
        }
      } else if (scrollTop > 0) {
        container.scrollTop = scrollTop;
      }
    }

    pendingScrollRestoreRef.current.count++;
    if (pendingScrollRestoreRef.current.count < pendingScrollRestoreRef.current.maxAttempts) {
      setTimeout(applyScrollRestore, 50);
    } else {
      pendingScrollRestoreRef.current = null;
    }
  }, []);

  // 画面中央に最も近い画像を検出するヘルパー関数（同一列の縦方向まっすぐの追従を実現・超高速DOM検索）
  const getCenterImage = React.useCallback((): LoadedImage | null => {
    if (!scrollContainerRef.current || sortedImages.length === 0) return null;
    const container = scrollContainerRef.current;
    const containerRect = container.getBoundingClientRect();
    const centerY = containerRect.top + containerRect.height / 2;

    // 現在画面内にレンダリングされている画像カード要素のみを高速取得
    const cardElements = container.querySelectorAll<HTMLElement>("[id^='image-card-']");
    if (cardElements.length === 0) return sortedImages[0] || null;

    // 現在選択されている画像のX座標（センターX）を取得。なければコンテナの水平中央X
    let targetX = containerRect.left + containerRect.width / 2;
    if (selectedImageRef.current) {
      const selectedEl = document.getElementById(`image-card-${selectedImageRef.current.id}`);
      if (selectedEl) {
        const sRect = selectedEl.getBoundingClientRect();
        targetX = sRect.left + sRect.width / 2;
      }
    }

    // 画像ID -> LoadedImage オブジェクトの高速O(1)ルックアップマップ
    const imgMap = new Map<string, LoadedImage>();
    for (let i = 0; i < sortedImages.length; i++) {
      imgMap.set(sortedImages[i].id, sortedImages[i]);
    }

    interface Metric {
      img: LoadedImage;
      centerX: number;
      centerY: number;
      height: number;
      yDist: number;
    }

    const metrics: Metric[] = [];
    let bestYItem: Metric | null = null;
    let minYDist = Infinity;

    for (let i = 0; i < cardElements.length; i++) {
      const el = cardElements[i];
      const id = el.id.substring(11);
      const img = imgMap.get(id);
      if (img) {
        const rect = el.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const itemCenterY = rect.top + rect.height / 2;
        const yDist = Math.abs(centerY - itemCenterY);
        const m: Metric = {
          img,
          centerX,
          centerY: itemCenterY,
          height: rect.height,
          yDist,
        };
        metrics.push(m);
        if (yDist < minYDist) {
          minYDist = yDist;
          bestYItem = m;
        }
      }
    }

    if (!bestYItem || metrics.length === 0) return sortedImages[0] || null;

    // Y座標が画面中央の行（bestYItemと同じ行に属するアイテム群）を特定
    const rowTolerance = Math.max(35, bestYItem.height * 0.45);
    const rowItems = metrics.filter(
      (m) => Math.abs(m.centerY - bestYItem!.centerY) <= rowTolerance
    );

    // その行内で、元の画像と同じ列（X座標）に最も近い画像を直下・直上として選択
    let closestImg: LoadedImage | null = null;
    let minXDist = Infinity;

    for (let i = 0; i < rowItems.length; i++) {
      const m = rowItems[i];
      const xDist = Math.abs(m.centerX - targetX);
      if (xDist < minXDist) {
        minXDist = xDist;
        closestImg = m.img;
      }
    }

    return closestImg || bestYItem.img || sortedImages[0] || null;
  }, [sortedImages]);

  const resetViewScrollToTop = React.useCallback(() => {
    suppressScrollTrackingUntilRef.current = performance.now() + 450;
    scaleAnchorRef.current = null;
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, []);

  // スクロール時に画面中央の画像へ選択枠（selectedImage）をリアルタイム追従させるイベントハンドラー
  const handleContainerScroll = React.useCallback(() => {
    if (isFullscreen || viewMode === "free" || sortedImages.length === 0) return;
    // ストック復元中・通常切替による最上部リセット直後はスクロール追従による上書きを防ぐ
    if (
      pendingScrollRestoreRef.current ||
      performance.now() < suppressScrollTrackingUntilRef.current
    ) {
      return;
    }
    // スライダードラッグ中やスケール変更直後は、選択画像が中央の別画像に上書きされるのを完全に防ぐ！
    if (isSliderInteractingRef.current || performance.now() - lastScaleOrGapChangeTimeRef.current < 500) {
      return;
    }
    isScrollingRef.current = true;
    if (scrollTimerRef.current) cancelAnimationFrame(scrollTimerRef.current);

    scrollTimerRef.current = requestAnimationFrame(() => {
      if (
        pendingScrollRestoreRef.current ||
        performance.now() < suppressScrollTrackingUntilRef.current ||
        isSliderInteractingRef.current ||
        performance.now() - lastScaleOrGapChangeTimeRef.current < 500
      ) {
        isScrollingRef.current = false;
        return;
      }
      const container = scrollContainerRef.current;
      // スクロール位置が最上部付近まで戻された場合は先頭画像を選択する
      const targetImg =
        container && container.scrollTop <= 2
          ? sortedImages[0] || null
          : getCenterImage();
      if (targetImg && targetImg.id !== selectedImageRef.current?.id) {
        isScrollTrackingUpdateRef.current = true;
        setSelectedImage(targetImg);
        if (!hoveredImageIdRef.current) {
          lastNavSourceRef.current = "keyboard";
        }
      }
      setTimeout(() => {
        isScrollingRef.current = false;
      }, 50);
    });
  }, [isFullscreen, viewMode, sortedImages, getCenterImage]);

  // 通常遷移（フォルダ・データセット・検索切替）時は必ず一覧の先頭（scrollTop = 0）を表示する
  useEffect(() => {
    if (pendingScrollRestoreRef.current || skipAutoResetToTopRef.current) {
      return;
    }
    setAutoScrollDir(null);
    pendingResetToTopRef.current = true;
    resetViewScrollToTop();
    if (!pendingFullscreenNav.current) {
      setSelectedImage(null);
    }
    const rafId = requestAnimationFrame(() => {
      resetViewScrollToTop();
    });
    const tId = setTimeout(() => {
      resetViewScrollToTop();
    }, 50);
    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(tId);
    };
  }, [activeDatasetId, activeCategoryId, isCategoryImagesView, searchQuery, resetViewScrollToTop]);

  // リスト（データセット/フォルダ）切り替え時の初期画像選択
  // 通常オープン時は必ず一番上の先頭画像を選択し、スクロール位置も0に固定する
  useEffect(() => {
    if (isFullscreen && pendingFullscreenNav.current) return;

    if (sortedImages.length > 0) {
      const exists = selectedImage && sortedImages.some((img) => img.id === selectedImage.id);
      if (!exists) {
        if (!pendingScrollRestoreRef.current && !skipAutoResetToTopRef.current) {
          resetViewScrollToTop();
          isScrollTrackingUpdateRef.current = true;
          setSelectedImage(sortedImages[0]);
          return;
        }
        const t1 = setTimeout(() => {
          const centerImg = getCenterImage();
          if (centerImg) {
            isScrollTrackingUpdateRef.current = true;
            setSelectedImage(centerImg);
          }
        }, 60);
        const t2 = setTimeout(() => {
          const centerImg = getCenterImage();
          if (centerImg) {
            isScrollTrackingUpdateRef.current = true;
            setSelectedImage(centerImg);
          }
        }, 200);
        return () => {
          clearTimeout(t1);
          clearTimeout(t2);
        };
      }
    } else {
      setSelectedImage(null);
    }
  }, [sortedImages, activeDatasetId, activeCategoryId, isCategoryImagesView, isFullscreen, getCenterImage, resetViewScrollToTop]);

  // 画像セット時や描画完了時にスクロール位置を適用（ストック復元時は指定位置、通常切替時は必ず最上部）
  useEffect(() => {
    if (pendingScrollRestoreRef.current) {
      applyScrollRestore();
      const t1 = setTimeout(applyScrollRestore, 40);
      const t2 = setTimeout(applyScrollRestore, 120);
      const t3 = setTimeout(applyScrollRestore, 250);
      const t4 = setTimeout(applyScrollRestore, 450);
      const t5 = setTimeout(applyScrollRestore, 700);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        clearTimeout(t3);
        clearTimeout(t4);
        clearTimeout(t5);
      };
    }

    if (pendingResetToTopRef.current && !skipAutoResetToTopRef.current) {
      resetViewScrollToTop();
      const rafId = requestAnimationFrame(() => {
        resetViewScrollToTop();
      });
      const t1 = setTimeout(() => {
        resetViewScrollToTop();
        if (!isLoading) {
          pendingResetToTopRef.current = false;
        }
      }, 45);
      return () => {
        cancelAnimationFrame(rafId);
        clearTimeout(t1);
      };
    }
  }, [images, sortedImages, isLoading, applyScrollRestore, resetViewScrollToTop]);

  // 現在の表示状態・スクロール位置をストック保存
  const handleCreateQuickStock = () => {
    const container = scrollContainerRef.current;
    const currentScrollTop = container ? container.scrollTop : 0;
    const scrollHeight = container ? container.scrollHeight : 0;
    const clientHeight = container ? container.clientHeight : 0;
    const maxScroll = Math.max(1, scrollHeight - clientHeight);
    const scrollRatio = Math.min(1, Math.max(0, currentScrollTop / maxScroll));

    // 画面中央付近のアンカー画像を検出
    let anchorImageId: string | undefined = undefined;
    if (container && sortedImages.length > 0) {
      const containerRect = container.getBoundingClientRect();
      const centerY = containerRect.top + containerRect.height / 2;
      let closestDist = Infinity;
      for (const img of sortedImages) {
        const el = document.getElementById(`image-card-${img.id}`);
        if (el) {
          const rect = el.getBoundingClientRect();
          const itemCenterY = rect.top + rect.height / 2;
          const dist = Math.abs(centerY - itemCenterY);
          if (dist < closestDist) {
            closestDist = dist;
            anchorImageId = img.id;
          }
        }
      }
    }

    const currentDs = datasets.find((d) => d.id === activeDatasetId);
    const currentCat = categories.find((c) => c.id === activeCategoryId);

    // スクロール位置の目安テキスト（例：最上部、中段 45%、最下部）
    const pct = Math.round(scrollRatio * 100);
    let posText = `${pct}%`;
    if (pct <= 5) posText = language === "JP" ? "最上部" : "TOP";
    else if (pct >= 95) posText = language === "JP" ? "最下部" : "BTM";
    else posText = language === "JP" ? `中段 ${pct}%` : `MID ${pct}%`;

    const baseName = currentDs?.name || (isCategoryImagesView ? `${currentCat?.name || "FOLDER"} (ALL)` : "EXPLORER");
    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, "0")}:${now.getMinutes().toString().padStart(2, "0")}:${now.getSeconds().toString().padStart(2, "0")}`;
    const defaultName = `${baseName} [${posText}] ${timeStr}`;

    const newStock: QuickStockRecord = {
      id: "stock-" + Date.now() + "-" + Math.random().toString(36).substring(2, 7),
      name: defaultName,
      createdAt: Date.now(),
      datasetId: activeDatasetId,
      categoryId: activeCategoryId,
      isCategoryImagesView,
      datasetName: currentDs?.name,
      categoryName: currentCat?.name,
      viewMode,
      scale: scales[viewMode] || 375,
      gap: gaps[viewMode] || 0,
      orientationFilter,
      sortField,
      sortOrders: { ...sortOrders },
      showHiddenImages,
      searchQuery,
      scrollTop: currentScrollTop,
      scrollRatio,
      anchorImageId,
      uniformRatioMode,
      uniformAutoMethod,
      uniformFixedAspect,
      uniformCropPosition,
    };

    setQuickStocks((prev) => [newStock, ...prev]);
    setActiveStockId(newStock.id);
    showNotification(language === "JP" ? `クイックストックに保存しました (${posText})` : `Quick stock saved (${posText})`);
  };

  // ストックを復元（データセット・フォルダー・設定・スクロール位置へピタッと復元）
  const handleRestoreQuickStock = async (stock: QuickStockRecord) => {
    setActiveStockId(stock.id);
    setIsLoading(true);
    try {
      // 復元用スクロール情報をキューにセット
      pendingScrollRestoreRef.current = {
        scrollTop: stock.scrollTop,
        scrollRatio: stock.scrollRatio,
        anchorImageId: stock.anchorImageId,
        maxAttempts: 12,
        count: 0,
      };

      // 表示設定を復元
      setViewMode(stock.viewMode);
      setScales((prev) => ({ ...prev, [stock.viewMode]: stock.scale }));
      setGaps((prev) => ({ ...prev, [stock.viewMode]: stock.gap }));
      setOrientationFilter(stock.orientationFilter);
      setSortField(stock.sortField);
      setSortOrders((prev) => ({ ...prev, ...stock.sortOrders }));
      setShowHiddenImages(stock.showHiddenImages);
      setSearchQuery(stock.searchQuery);
      setSearchInput(stock.searchQuery);
      if (stock.uniformRatioMode) handleUpdateUniformRatioMode(stock.uniformRatioMode);
      if (stock.uniformAutoMethod) handleUpdateUniformAutoMethod(stock.uniformAutoMethod);
      if (typeof stock.uniformFixedAspect === "number") handleUpdateUniformFixedAspect(stock.uniformFixedAspect);
      if (stock.uniformCropPosition) handleUpdateUniformCropPosition(stock.uniformCropPosition);

      // データセット／フォルダーの移動と画像ロード
      if (stock.isCategoryImagesView && stock.categoryId) {
        await loadImagesForCategory(stock.categoryId);
      } else if (stock.datasetId) {
        setActiveDatasetId(stock.datasetId);
        if (stock.categoryId) setActiveCategoryId(stock.categoryId);
        setIsCategoryImagesView(false);
        await loadImages(stock.datasetId);
      } else {
        // エクスプローラー等
        setActiveDatasetId(null);
        setIsCategoryImagesView(false);
        if (stock.categoryId) setActiveCategoryId(stock.categoryId);
      }

      // 直後と遅延でスクロール適用を確実にキープ
      setTimeout(applyScrollRestore, 30);
      setTimeout(applyScrollRestore, 100);
      setTimeout(applyScrollRestore, 250);
      setTimeout(applyScrollRestore, 450);

      showNotification(language === "JP" ? `「${stock.name}」の位置へジャンプしました` : `Restored: ${stock.name}`);
    } catch (e) {
      console.error("Failed to restore quick stock", e);
    } finally {
      setIsLoading(false);
    }
  };

  // ストックを現在の最新位置・設定で上書き保存
  const handleUpdateQuickStock = (stockId?: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const targetId = stockId || activeStockId;
    if (!targetId) {
      showNotification(language === "JP" ? "更新対象のストックが選択されていません" : "No active stock selected");
      return;
    }

    const container = scrollContainerRef.current;
    const currentScrollTop = container ? container.scrollTop : 0;
    const scrollHeight = container ? container.scrollHeight : 0;
    const clientHeight = container ? container.clientHeight : 0;
    const maxScroll = Math.max(1, scrollHeight - clientHeight);
    const scrollRatio = Math.min(1, Math.max(0, currentScrollTop / maxScroll));

    let anchorImageId: string | undefined = undefined;
    if (container && sortedImages.length > 0) {
      const containerRect = container.getBoundingClientRect();
      const centerY = containerRect.top + containerRect.height / 2;
      let closestDist = Infinity;
      for (const img of sortedImages) {
        const el = document.getElementById(`image-card-${img.id}`);
        if (el) {
          const rect = el.getBoundingClientRect();
          const dist = Math.abs(centerY - (rect.top + rect.height / 2));
          if (dist < closestDist) {
            closestDist = dist;
            anchorImageId = img.id;
          }
        }
      }
    }

    const currentDs = datasets.find((d) => d.id === activeDatasetId);
    const currentCat = categories.find((c) => c.id === activeCategoryId);

    const pct = Math.round(scrollRatio * 100);
    let posText = `${pct}%`;
    if (pct <= 5) posText = language === "JP" ? "最上部" : "TOP";
    else if (pct >= 95) posText = language === "JP" ? "最下部" : "BTM";
    else posText = language === "JP" ? `中段 ${pct}%` : `MID ${pct}%`;

    const targetStock = quickStocks.find((s) => s.id === targetId);

    setQuickStocks((prev) =>
      prev.map((s) => {
        if (s.id !== targetId) return s;
        return {
          ...s,
          datasetId: activeDatasetId,
          categoryId: activeCategoryId,
          isCategoryImagesView,
          datasetName: currentDs?.name,
          categoryName: currentCat?.name,
          viewMode,
          scale: scales[viewMode] || 375,
          gap: gaps[viewMode] || 0,
          orientationFilter,
          sortField,
          sortOrders: { ...sortOrders },
          showHiddenImages,
          searchQuery,
          scrollTop: currentScrollTop,
          scrollRatio,
          anchorImageId,
          uniformRatioMode,
          uniformAutoMethod,
          uniformFixedAspect,
          uniformCropPosition,
        };
      })
    );
    setActiveStockId(targetId);
    showNotification(
      language === "JP"
        ? `ストック「${targetStock?.name || ""}」を現在の位置 (${posText}) で更新しました`
        : `Quick stock updated (${posText})`
    );
  };

  // ストックの個別削除（ワンクリックで即座にサッと削除）
  const handleDeleteQuickStock = (stockId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setQuickStocks((prev) => prev.filter((s) => s.id !== stockId));
    if (activeStockId === stockId) {
      setActiveStockId(null);
    }
    showNotification(language === "JP" ? "ストックを削除しました" : "Stock removed");
  };

  // ストックの順序移動（入れ替え）
  const handleMoveQuickStock = (stockId: string, direction: "up" | "down", e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setQuickStocks((prev) => {
      const idx = prev.findIndex((s) => s.id === stockId);
      if (idx === -1) return prev;
      if (direction === "up" && idx === 0) return prev;
      if (direction === "down" && idx === prev.length - 1) return prev;
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      const next = [...prev];
      const item = next[idx];
      next[idx] = next[targetIdx];
      next[targetIdx] = item;
      return next;
    });
  };

  // ストックの名前変更
  const handleRenameQuickStock = (stockId: string, newName: string) => {
    if (!newName.trim()) return;
    setQuickStocks((prev) =>
      prev.map((s) => (s.id === stockId ? { ...s, name: newName.trim() } : s))
    );
  };

  // ストック全削除
  const handleClearAllQuickStocks = () => {
    if (quickStocks.length === 0) return;
    setQuickStocks([]);
    showNotification(language === "JP" ? "全クイックストックをクリアしました" : "All quick stocks cleared");
  };

  const processFiles = async (
    fileList: FileList | File[],
    datasetId: string,
    forceLoad: boolean = false
  ) => {
    const files: File[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const file =
        fileList instanceof FileList ? fileList.item(i) : fileList[i];
      if (file && file.type.startsWith("image/")) {
        files.push(file);
      }
    }

    if (files.length === 0) return;
    setIsReadingDirectory(true);

    try {
      const existingImages = await getImagesByDataset(datasetId);
      const existingMap = new Map<string, ImageRecord>(existingImages.map((img) => [img.name, img]));

      const newFiles: File[] = [];
      const duplicateFiles: File[] = [];

      for (const f of files) {
        if (existingMap.has(f.name)) {
          duplicateFiles.push(f);
        } else {
          newFiles.push(f);
        }
      }

      if (newFiles.length > 0) {
        // ファイル名自然順（01, 02... 10...）でソート
        newFiles.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));

        const baseOrderIndex = existingImages.length > 0
          ? Math.max(0, ...existingImages.map(img => img.orderIndex ?? 0)) + 1
          : 0;

        // Compute autoBg asynchronously for each file
        const records = await Promise.all(
          newFiles.map(async (f, idx) => {
            const meta = await analyzeImageBlob(f);
            return {
              id: `${datasetId}-${f.name}-${f.lastModified}-${f.size}`,
              datasetId,
              name: f.name,
              type: f.type,
              size: f.size,
              lastModified: f.lastModified,
              addedAt: Date.now(),
              orderIndex: baseOrderIndex + idx,
              data: f,
              autoBg: meta.bg,
              width: meta.width,
              height: meta.height,
            };
          })
        );

        await storeImages(records);
        await loadDatasets();
        if (datasetId === activeDatasetId || forceLoad) {
          await loadImages(datasetId);
        }
      }

      if (duplicateFiles.length > 0) {
        setOverwriteFiles({ files: duplicateFiles, datasetId, forceLoad, existingMap });
      }
    } catch (e) {
      console.error(e);
    } finally {
      setIsReadingDirectory(false);
    }
  };

  const handleReadDirectoryClick = () => {
    fileInputRef.current?.click();
  };


  // ==========================================
  // EXPORT / IMPORT USING FILE SYSTEM ACCESS API
  // ==========================================

  const handleExportDatasets = async (targetIds: string[]) => {
    try {
      if (!('showDirectoryPicker' in window)) {
        setLoadingMessage("Your browser does not support the File System Access API.\nPlease use Chrome, Edge, or Opera.");
        setIsLoading(true);
        return;
      }
      
      const targetDatasets = datasets.filter(ds => targetIds.includes(ds.id));
      if (targetDatasets.length === 0) return;
      
      const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
      
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safeSingleName = targetDatasets[0].name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'Dataset';
      const backupDirName = targetDatasets.length === 1
        ? `ImageViewer_Backup_${safeSingleName}_${timestamp}`
        : `ImageViewer_Backup_${timestamp}`;
      const backupDirHandle = await dirHandle.getDirectoryHandle(backupDirName, { create: true });

      const metaFileHandle = await backupDirHandle.getFileHandle('datasets.json', { create: true });
      const metaWritable = await metaFileHandle.createWritable();
      await metaWritable.write(JSON.stringify(targetDatasets, null, 2));
      await metaWritable.close();

      let totalImages = 0;
      let exportedImages = 0;
      for (const ds of targetDatasets) {
        const count = await getImageCountByDataset(ds.id);
        totalImages += count;
      }

      setIsLoading(true);
      
      for (const ds of targetDatasets) {
        const dsImages = await getImagesByDataset(ds.id);
        if (dsImages.length === 0) continue;

        const safeDsName = (ds.name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'Dataset') + "_" + ds.id.substring(0, 4);
        const dsDirHandle = await backupDirHandle.getDirectoryHandle(safeDsName, { create: true });

        const dsMetaHandle = await dsDirHandle.getFileHandle('metadata.json', { create: true });
        const dsMetaWritable = await dsMetaHandle.createWritable();
        const metaOnly = dsImages.map(img => ({
          id: img.id,
          name: img.name,
          type: img.type,
          size: img.size,
          lastModified: img.lastModified,
          addedAt: img.addedAt,
          orderIndex: img.orderIndex,
          isHidden: Boolean(img.isHidden),
          autoBg: img.autoBg,
          width: img.width,
          height: img.height,
        }));
        await dsMetaWritable.write(JSON.stringify(metaOnly, null, 2));
        await dsMetaWritable.close();

        for (const img of dsImages) {
          try {
            const safeImgName = img.name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '-').trim() || `image_${img.id.substring(0,6)}`;
            const uniqueName = `${img.id.substring(0,6)}_${safeImgName}`;
            const fileHandle = await dsDirHandle.getFileHandle(uniqueName, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(img.data);
            await writable.close();
          } catch (e) {
            console.error("Failed to write image:", img.name, e);
          }
          exportedImages++;
          setLoadingMessage(`EXPORTING... ${exportedImages}/${totalImages}`);
        }
      }
      
      setLoadingMessage(`Export completed!\nFolder: ${backupDirName}\nDatasets: ${targetDatasets.length}\nImages: ${exportedImages}`);
    } catch (error: any) {
      if (error.name !== 'AbortError') {
        console.error("Export failed:", error);
        if (error.message && error.message.includes("Cross origin")) {
          setLoadingMessage("【⚠️ 新しいタブで開いてください】\nプレビュー画面（iFrame）のセキュリティ制限により、フォルダ選択ダイアログを開けません。\n画面右上の「↗️ Open in New Tab（新しいタブで開く）」ボタンからアプリを別タブで開いて実行してください。");
        } else {
          setLoadingMessage("Export failed:\n" + error.message);
        }
        setIsLoading(true);
      }
    }
  };

  const handleExportAll = () => {
    if (datasets.length === 0) {
      setLoadingMessage("エクスポートできるデータセットがありません。");
      setIsLoading(true);
      return;
    }
    const initialIds = (activeDatasetId && activeDatasetId !== "all") ? [activeDatasetId] : datasets.map(d => d.id);
    setSelectedExportDatasetIds(initialIds);
    setShowExportModal(true);
  };

  const handleExportSystemConfig = async () => {
    try {
      const payload = buildSystemConfigExportPayload();
      const ts = formatLocalFileTimestamp();
      const saved = await downloadJsonFile(payload, `ImageViewer_SystemConfig_${ts}.json`);
      if (!saved) return;
      const patternCount = payload.renameReplacePatterns.length;
      const settingCount = Object.keys(payload.settings).length;
      showNotification(
        language === "JP"
          ? `システム設定JSONを保存しました（設定${settingCount}項目 / 置換パターン${patternCount}件）`
          : `System config exported (${settingCount} settings, ${patternCount} patterns)`
      );
    } catch (err) {
      console.error("System config export failed:", err);
      showNotification(
        language === "JP"
          ? "システム設定のエクスポートに失敗しました"
          : "Failed to export system config"
      );
    }
  };

  const handleImportSystemConfigChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const res = parseAndApplySystemConfigJson(text, {
        applySettings: true,
        patternImportMode: "merge",
      });

      const s = res.appliedSettings;
      if (s.app_theme) {
        const tVal = s.app_theme === "WARM_GRAY" || s.app_theme === "COOL_GRAY" ? "LIGHT_GRAY" : s.app_theme;
        setTheme(tVal as any);
      }
      if (s.app_font) setAppFont(s.app_font as any);
      if (s.app_viewMode) setViewMode(s.app_viewMode as ViewMode);
      if (s.app_openAction) setOpenAction(s.app_openAction as any);
      if (s.app_sort_field) setSortField(s.app_sort_field as any);
      if (s.app_sort_orders) {
        try { setSortOrders(JSON.parse(s.app_sort_orders)); } catch {}
      }
      if (s.app_size_filter_mode) setSizeFilterMode(s.app_size_filter_mode as any);
      if (s.app_group_by_size !== undefined) setGroupBySize(s.app_group_by_size === "true");
      if (s.auto_scroll_speed) {
        const v = parseInt(s.auto_scroll_speed, 10);
        if (Number.isFinite(v)) setAutoScrollSpeed(v);
      }
      if (s.auto_scroll_px_per_sec) {
        const v = parseInt(s.auto_scroll_px_per_sec, 10);
        if (Number.isFinite(v)) setAutoScrollPxPerSec(v);
      }
      if (s.wheel_sensitivity) {
        const v = parseFloat(s.wheel_sensitivity);
        if (Number.isFinite(v)) setWheelSensitivity(v);
      }
      if (s.wheel_invert !== undefined) setWheelInvert(s.wheel_invert === "true");
      if (s.drag_invert !== undefined) setDragInvert(s.drag_invert === "true");
      if (s.kbd_stop_mode === "REVERSE" || s.kbd_stop_mode === "SAME") setKbdStopMode(s.kbd_stop_mode);
      if (s.arrow_key_mode === "SPEED" || s.arrow_key_mode === "NAVIGATE") setArrowKeyMode(s.arrow_key_mode);
      if (s.scatterLimit) {
        const v = parseInt(s.scatterLimit, 10);
        if (Number.isFinite(v) && v >= 10 && v <= 100) setScatterLimit(v);
      }
      if (s.scatterAspectMode === "natural" || s.scatterAspectMode === "square") setScatterAspectMode(s.scatterAspectMode);
      if (s.scatterRotationRange) {
        const v = parseInt(s.scatterRotationRange, 10);
        if (Number.isFinite(v) && v >= 0 && v <= 80) setScatterRotationRange(v);
      }
      if (s.isScatterSettingsExpanded !== undefined) setIsScatterSettingsExpanded(s.isScatterSettingsExpanded === "true");
      if (s.uniformRatioMode === "auto" || s.uniformRatioMode === "fixed") setUniformRatioMode(s.uniformRatioMode);
      if (s.uniformAutoMethod === "geometric" || s.uniformAutoMethod === "median") setUniformAutoMethod(s.uniformAutoMethod);
      if (s.uniformFixedAspect) {
        const v = parseFloat(s.uniformFixedAspect);
        if (Number.isFinite(v) && v >= 0.35 && v <= 2.8) setUniformFixedAspect(v);
      }
      if (s.uniformCropPosition && ["top", "upper", "center", "bottom", "left", "right"].includes(s.uniformCropPosition)) {
        setUniformCropPosition(s.uniformCropPosition as UniformCropPosition);
      }
      if (s.isUniformSettingsExpanded !== undefined) setIsUniformSettingsExpanded(s.isUniformSettingsExpanded === "true");
      if (s.homeViewMode && ["text", "popup", "card", "cover", "list"].includes(s.homeViewMode)) {
        setHomeViewMode(s.homeViewMode as any);
      }
      if (s.app_sidebarWidth) {
        const v = parseInt(s.app_sidebarWidth, 10);
        if (Number.isFinite(v)) setSidebarWidth(Math.max(300, v));
      }
      if (s.app_sidebarFontSize) setSidebarFontSize(s.app_sidebarFontSize as any);
      if (s.sidebarOrder) {
        try { setSidebarOrder(JSON.parse(s.sidebarOrder)); } catch {}
      }
      if (s.isFormationExpanded !== undefined) setIsFormationExpanded(s.isFormationExpanded === "true");
      if (s.isNavExpanded !== undefined) setIsNavExpanded(s.isNavExpanded === "true");
      if (s.isDataSetsExpanded !== undefined) setIsDataSetsExpanded(s.isDataSetsExpanded === "true");
      if (s.app_bottom_panel_wide !== undefined) setIsBottomPanelWide(s.app_bottom_panel_wide === "true");
      if (s.isTrackInfoCollapsed !== undefined) setIsTrackInfoCollapsed(s.isTrackInfoCollapsed === "true");
      if (s.app_bottom_panel_height) {
        const v = parseInt(s.app_bottom_panel_height, 10);
        if (Number.isFinite(v)) setBottomPanelHeight(Math.min(850, Math.max(160, v)));
      }
      if (s.app_jog_controller_theme === "white" || s.app_jog_controller_theme === "dark" || s.app_jog_controller_theme === "glass") {
        setJogControllerTheme(s.app_jog_controller_theme);
      }
      if (s.app_stock_display_mode === "list" || s.app_stock_display_mode === "tile") {
        setStockDisplayMode(s.app_stock_display_mode);
      }
      if (s.app_stock_panel_expanded !== undefined) setIsStockPanelExpanded(s.app_stock_panel_expanded === "true");
      if (s.theme_folder_colors) {
        try { setThemeFolderColors((prev) => ({ ...prev, ...JSON.parse(s.theme_folder_colors!) })); } catch {}
      }
      if (s.main_bg_color_override) setMainBgColorOverride(s.main_bg_color_override);
      if (s.cover_opacity) {
        const v = parseInt(s.cover_opacity, 10);
        if (Number.isFinite(v)) setCoverOpacity(v);
      }
      if (s.cover_blur !== undefined) setCoverBlur(s.cover_blur === "true");
      if (s.app_custom_ui_preset) {
        try {
          const p = JSON.parse(s.app_custom_ui_preset);
          if (p && typeof p === "object") {
            setSavedUiPreset((prev) => ({ ...prev, ...p }));
          }
        } catch {}
      }

      showNotification(
        language === "JP"
          ? `システム設定を取り込みました（設定${res.appliedSettingsCount}項目 / 置換パターン${res.importedPatternsCount}件）`
          : `Imported config (${res.appliedSettingsCount} settings, ${res.importedPatternsCount} patterns)`
      );
    } catch (err) {
      console.error("System config import failed:", err);
      showNotification(
        language === "JP"
          ? "無効なシステム設定JSONファイルです"
          : "Invalid system config JSON file"
      );
    }
  };

  const handleImportAll = async () => {
    try {
      if (!('showDirectoryPicker' in window)) {
        setLoadingMessage("Your browser does not support the File System Access API.\nPlease use Chrome, Edge, or Opera.");
        setIsLoading(true);
        return;
      }
      
      const backupDirHandle = await (window as any).showDirectoryPicker({ mode: 'read' });
      
      setIsLoading(true);
      setLoadingMessage("READING BACKUP...");

      let datasetsJson = null;
      try {
        const fileHandle = await backupDirHandle.getFileHandle('datasets.json');
        const file = await fileHandle.getFile();
        const text = await file.text();
        datasetsJson = JSON.parse(text);
      } catch (e) {
        setLoadingMessage("Invalid backup folder. 'datasets.json' not found.\nPlease select a valid backup folder created by EXPORT DATA.");
        setIsLoading(true);
        return;
      }

      if (!Array.isArray(datasetsJson)) {
         setLoadingMessage("Invalid datasets.json format.");
         setIsLoading(true);
         return;
      }

      let importedImages = 0;
      
      for (const dsMeta of datasetsJson) {
        const newDs = await createDataset(dsMeta.name);
        
        const safeDsName = (dsMeta.name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').trim() || 'Dataset') + "_" + dsMeta.id.substring(0, 4);
        const legacySafeDsName = dsMeta.name.replace(/[^a-zA-Z0-9]/g, '_') + "_" + dsMeta.id.substring(0, 4);
        
        let dsDirHandle;
        try {
          dsDirHandle = await backupDirHandle.getDirectoryHandle(safeDsName);
        } catch(e) {
          try {
            dsDirHandle = await backupDirHandle.getDirectoryHandle(legacySafeDsName);
          } catch (e2) {
            continue;
          }
        }

        let imgMetaList: any[] = [];
        try {
          const mHandle = await dsDirHandle.getFileHandle('metadata.json');
          const mFile = await mHandle.getFile();
          const mText = await mFile.text();
          imgMetaList = JSON.parse(mText);
        } catch(e) {
        }

        const imagesToStore = [];
        
        for await (const entry of dsDirHandle.values()) {
          if (entry.kind === 'file' && entry.name !== 'metadata.json') {
            const fileHandle = await dsDirHandle.getFileHandle(entry.name);
            const file = await fileHandle.getFile();
            
            const idPart = entry.name.split('_')[0];
            const originalMeta = imgMetaList.find((m: any) => m.id && m.id.startsWith(idPart));
            
            const originalName = originalMeta ? originalMeta.name : file.name;
            const orderIndex = originalMeta ? originalMeta.orderIndex : Date.now();
            
            const imageRecord: ImageRecord = {
              id: `${originalName}-${file.lastModified}-${crypto.randomUUID()}`,
              datasetId: newDs.id,
              name: originalName,
              type: file.type || (originalMeta && originalMeta.type) || 'image/jpeg',
              size: file.size,
              lastModified: file.lastModified,
              addedAt: originalMeta ? originalMeta.addedAt : Date.now(),
              data: file,
              orderIndex: orderIndex,
              isHidden: Boolean(originalMeta && originalMeta.isHidden),
              autoBg: originalMeta ? originalMeta.autoBg : undefined,
              width: originalMeta ? originalMeta.width : undefined,
              height: originalMeta ? originalMeta.height : undefined,
            };
            imagesToStore.push(imageRecord);
            importedImages++;
            setLoadingMessage(`IMPORTING... ${importedImages}`);
          }
        }
        
        if (imagesToStore.length > 0) {
          imagesToStore.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0));
          await storeImages(imagesToStore);
        }
      }
      
      await loadDatasets();
      setLoadingMessage(`Import completed!
Images imported: ${importedImages}`);
    } catch (error: any) {
       if (error.name !== 'AbortError') {
        console.error("Import failed:", error);
        if (error.message && error.message.includes("Cross origin")) {
          setLoadingMessage("【⚠️ 新しいタブで開いてください】\nプレビュー画面（iFrame）のセキュリティ制限により、フォルダ選択ダイアログを開けません。\n画面右上の「↗️ Open in New Tab（新しいタブで開く）」ボタンからアプリを別タブで開いて実行してください。");
        } else {
          setLoadingMessage("Import failed:\n" + error.message);
        }
        setIsLoading(true);
      }
    } };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0 || !activeDatasetId)
      return;
    await processFiles(e.target.files, activeDatasetId);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleAddDatasetClick = (targetCatId: string | null = null) => {
    setDatasetNameInput("");
    setEditingDatasetId(null);
    setTargetCategoryIdForNewDataset(targetCatId !== null ? targetCatId : activeCategoryId);
    setShowNewDatasetModal(true);
  };

  const handleRenameDatasetClick = (
    e: React.MouseEvent,
    id: string,
    oldName: string,
  ) => {
    e.stopPropagation();
    setDatasetNameInput(oldName);
    setEditingDatasetId(id);
    const ds = datasets.find((d) => d.id === id);
    setTargetCategoryIdForNewDataset(ds?.categoryId || null);
    setShowNewDatasetModal(true);
  };

  const submitDatasetForm = async () => {
    if (!datasetNameInput.trim()) return;
    if (editingDatasetId) {
      await renameDataset(
        editingDatasetId,
        datasetNameInput.trim().toUpperCase(),
      );
      await updateDatasetCategory(editingDatasetId, targetCategoryIdForNewDataset || null);
    } else {
      const ds = await createDataset(datasetNameInput.trim().toUpperCase());
      if (targetCategoryIdForNewDataset) {
        await updateDatasetCategory(ds.id, targetCategoryIdForNewDataset);
      }
      setActiveDatasetId(ds.id);
    }
    setShowNewDatasetModal(false);
    setTargetCategoryIdForNewDataset(null);
    await loadDatasets();
  };

  const handleOpenNewCategoryModal = (parentId: string | null = null) => {
    setNewCategoryParentId(parentId !== null ? parentId : activeCategoryId);
    setEditingCategoryId(null);
    setCategoryNameInput("");
    setShowNewCategoryModal(true);
  };

  const handleOpenRenameCategoryModal = (e: React.MouseEvent, cat: CategoryRecord) => {
    e.stopPropagation();
    setEditingCategoryId(cat.id);
    setCategoryNameInput(cat.name);
    setNewCategoryParentId(cat.parentId || null);
    setShowNewCategoryModal(true);
  };

  const submitCategoryForm = async () => {
    if (!categoryNameInput.trim()) return;
    if (editingCategoryId) {
      await renameCategory(editingCategoryId, categoryNameInput.trim().toUpperCase());
      await updateCategoryParent(editingCategoryId, newCategoryParentId || null);
    } else {
      const newCat = await createCategory(categoryNameInput.trim().toUpperCase(), newCategoryParentId || null);
      if (newCategoryParentId) {
        setExpandedCategoryIds((prev) => new Set([...prev, newCategoryParentId]));
      }
    }
    setShowNewCategoryModal(false);
    setEditingCategoryId(null);
    setCategoryNameInput("");
    await loadDatasets();
  };

  const handleDeleteCategoryClick = (e: React.MouseEvent, cat: CategoryRecord) => {
    e.stopPropagation();
    setCategoryToDelete(cat);
    setShowDeleteCategoryModal(true);
  };

  const confirmDeleteCategory = async () => {
    if (!categoryToDelete) return;
    await deleteCategory(categoryToDelete.id);
    if (activeCategoryId === categoryToDelete.id) {
      setActiveCategoryId(categoryToDelete.parentId || null);
      setIsCategoryImagesView(false);
    }
    setShowDeleteCategoryModal(false);
    setCategoryToDelete(null);
    await loadDatasets();
  };

  const handleBulkDeleteItems = async (categoryIds: string[], datasetIds: string[]) => {
    try {
      for (const catId of categoryIds) {
        await deleteCategory(catId);
      }
      for (const dsId of datasetIds) {
        await deleteDataset(dsId);
      }
      if (activeCategoryId && categoryIds.includes(activeCategoryId)) {
        setActiveCategoryId(null);
        setIsCategoryImagesView(false);
      }
      if (activeDatasetId && datasetIds.includes(activeDatasetId)) {
        setActiveDatasetId(null);
      }
      await loadDatasets();
      const total = categoryIds.length + datasetIds.length;
      showNotification(
        language === "JP"
          ? `${total}件の項目を削除しました`
          : `Deleted ${total} item(s)`
      );
    } catch (err) {
      console.error("Failed bulk deletion", err);
      showNotification(language === "JP" ? "一括削除に失敗しました" : "Failed bulk deletion");
    }
  };

  const handleBulkMoveItems = async (
    categoryIds: string[],
    datasetIds: string[],
    targetCategoryId: string | null
  ) => {
    try {
      for (const catId of categoryIds) {
        if (catId !== targetCategoryId) {
          await updateCategoryParent(catId, targetCategoryId);
        }
      }
      for (const dsId of datasetIds) {
        await updateDatasetCategory(dsId, targetCategoryId);
      }
      if (targetCategoryId) {
        setExpandedCategoryIds((prev) => new Set([...prev, targetCategoryId]));
      }
      await loadDatasets();
      const total = categoryIds.length + datasetIds.length;
      const parentCat = targetCategoryId ? categories.find((c) => c.id === targetCategoryId) : null;
      const destName = parentCat ? parentCat.name : "ROOT";
      showNotification(
        language === "JP"
          ? `${total}件の項目を「${destName}」へ移動しました`
          : `Moved ${total} item(s) to "${destName}"`
      );
    } catch (err) {
      console.error("Failed bulk move", err);
      showNotification(language === "JP" ? "一括移動に失敗しました" : "Failed bulk move");
    }
  };

  const handleBulkRenameItems = async (
    renames: { id: string; type: "category" | "dataset"; newName: string }[]
  ) => {
    try {
      for (const item of renames) {
        if (!item.newName.trim()) continue;
        if (item.type === "category") {
          await renameCategory(item.id, item.newName.trim());
        } else {
          await renameDataset(item.id, item.newName.trim());
        }
      }
      await loadDatasets();
      showNotification(
        language === "JP"
          ? `${renames.length}件の名称を一括更新しました`
          : `Renamed ${renames.length} item(s)`
      );
    } catch (err) {
      console.error("Failed bulk rename", err);
      showNotification(language === "JP" ? "一括変更に失敗しました" : "Failed bulk rename");
    }
  };

  const handleMoveDatasetToCategory = async (datasetId: string, targetCategoryId: string | null) => {
    await updateDatasetCategory(datasetId, targetCategoryId);
    if (targetCategoryId) {
      setExpandedCategoryIds((prev) => new Set([...prev, targetCategoryId]));
    }
    await loadDatasets();
    const ds = datasets.find((d) => d.id === datasetId);
    const parentCat = targetCategoryId ? categories.find((c) => c.id === targetCategoryId) : null;
    showNotification(
      language === "JP"
        ? (targetCategoryId
            ? `「${ds?.name || "セット"}」を「${parentCat?.name || "フォルダー"}」へ移動しました`
            : `「${ds?.name || "セット"}」をルート（未分類）へ移動しました`)
        : (targetCategoryId
            ? `Moved "${ds?.name || "Dataset"}" to "${parentCat?.name || "Folder"}"`
            : `Moved "${ds?.name || "Dataset"}" to Root`)
    );
  };

  const handleMoveCategoryParent = async (categoryId: string, newParentId: string | null) => {
    if (categoryId === newParentId) return;
    await updateCategoryParent(categoryId, newParentId);
    if (newParentId) {
      setExpandedCategoryIds((prev) => new Set([...prev, newParentId]));
    }
    await loadDatasets();
    const cat = categories.find((c) => c.id === categoryId);
    const parentCat = newParentId ? categories.find((c) => c.id === newParentId) : null;
    showNotification(
      language === "JP"
        ? (newParentId
            ? `「${cat?.name || "フォルダー"}」を「${parentCat?.name || "フォルダー"}」の中へ移動しました`
            : `「${cat?.name || "フォルダー"}」をルート最上位へ移動しました`)
        : (newParentId
            ? `Moved folder "${cat?.name || "Folder"}" into "${parentCat?.name || "Folder"}"`
            : `Moved folder "${cat?.name || "Folder"}" to Root`)
    );
  };

  const handleReorderDatasetItems = async (
    draggedDatasetId: string,
    targetDatasetId: string | null,
    targetCategoryId: string | null
  ) => {
    const listInCat = datasets.filter(
      (d) => (d.categoryId || null) === (targetCategoryId || null)
    );
    const draggedDs = datasets.find((d) => d.id === draggedDatasetId);
    if (!draggedDs) return;

    const filtered = listInCat.filter((d) => d.id !== draggedDatasetId);

    let insertIdx = filtered.length;
    if (targetDatasetId) {
      const idx = filtered.findIndex((d) => d.id === targetDatasetId);
      if (idx !== -1) insertIdx = idx;
    }

    const updatedDs = { ...draggedDs, categoryId: targetCategoryId || undefined };
    filtered.splice(insertIdx, 0, updatedDs);

    const updates = filtered.map((d, index) => ({
      id: d.id,
      orderIndex: index,
    }));

    await updateDatasetsOrder(updates);
    if (draggedDs.categoryId !== (targetCategoryId || undefined)) {
      await updateDatasetCategory(draggedDatasetId, targetCategoryId);
    }
    await loadDatasets();
  };

  const handleReorderCategories = async (
    draggedCategoryId: string,
    targetCategoryId: string | null,
    targetParentId: string | null
  ) => {
    const listInParent = categories.filter(
      (c) => (c.parentId || null) === (targetParentId || null)
    );
    const draggedCat = categories.find((c) => c.id === draggedCategoryId);
    if (!draggedCat) return;

    const filtered = listInParent.filter((c) => c.id !== draggedCategoryId);

    let insertIdx = filtered.length;
    if (targetCategoryId) {
      const idx = filtered.findIndex((c) => c.id === targetCategoryId);
      if (idx !== -1) insertIdx = idx;
    }

    const updatedCat = { ...draggedCat, parentId: targetParentId || null };
    filtered.splice(insertIdx, 0, updatedCat);

    const updates = filtered.map((c, index) => ({
      id: c.id,
      orderIndex: index,
    }));

    await updateCategoriesOrder(updates);
    if (draggedCat.parentId !== (targetParentId || null)) {
      await updateCategoryParent(draggedCategoryId, targetParentId);
    }
    await loadDatasets();
  };

  const handleRequestMoveDatasetModal = (dataset: DatasetRecord) => {
    setItemToMove({ type: "dataset", item: dataset });
    setShowMoveItemModal(true);
  };

  const handleRequestMoveCategoryModal = (category: CategoryRecord) => {
    setItemToMove({ type: "category", item: category });
    setShowMoveItemModal(true);
  };

  const handleToggleCategoryExpand = (catId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedCategoryIds((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) {
        next.delete(catId);
      } else {
        next.add(catId);
      }
      return next;
    });
  };

  const handleExpandAllCategories = () => {
    setExpandedCategoryIds(new Set(categories.map((c) => c.id)));
  };

  const handleCollapseAllCategories = () => {
    setExpandedCategoryIds(new Set());
  };

  const handleRenameFileClick = (
    e: React.MouseEvent,
    id: string,
    oldName: string,
  ) => {
    e.stopPropagation();
    setFileNameInput(oldName);
    setEditingFileId(id);
    setShowRenameFileModal(true);
  };

  const submitFileRenameForm = async () => {
    if (!fileNameInput.trim() || !editingFileId || !activeDatasetId) return;
    await renameImage(editingFileId, fileNameInput.trim());
    setShowRenameFileModal(false);
    setEditingFileId(null);
    await loadImages(activeDatasetId);
  };

  const handleMoveDatasetTop = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    await updateDatasetDate(id, Date.now() + 1000);
    await loadDatasets();
  };

  const handleSortEnd = async (evt: any) => {
    if (sortField !== "custom") return;

    const oldIndex = evt.oldIndex;
    const newIndex = evt.newIndex;
    if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return;

    let newSorted = [...sortedImages];
    const draggedItem = sortedImages[oldIndex];

    if (isSelectionMode && selectedImageIds.has(draggedItem.id) && selectedImageIds.size > 1) {
      const selectedItems = sortedImages.filter(img => selectedImageIds.has(img.id));
      const remainingItems = sortedImages.filter(img => !selectedImageIds.has(img.id));

      let simArray = [...sortedImages];
      simArray.splice(oldIndex, 1);
      simArray.splice(newIndex, 0, draggedItem);

      let unselectedCount = 0;
      for (let i = 0; i < newIndex; i++) {
        if (!selectedImageIds.has(simArray[i].id)) {
          unselectedCount++;
        }
      }

      newSorted = [...remainingItems];
      newSorted.splice(unselectedCount, 0, ...selectedItems);
    } else {
      const [moved] = newSorted.splice(oldIndex, 1);
      newSorted.splice(newIndex, 0, moved);
    }

    const updates = newSorted.map((img, idx) => ({
      id: img.id,
      orderIndex: idx,
    }));

    const orderMap = new Map(updates.map((u) => [u.id, u.orderIndex]));
    setImages((prev) =>
      prev.map((img) =>
        orderMap.has(img.id)
          ? { ...img, orderIndex: orderMap.get(img.id)! }
          : img
      )
    );

    await updateImagesOrder(updates);
  };

  const handleMoveDatasetBottom = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const minDate =
      datasets.length > 0
        ? Math.min(...datasets.map((d) => d.createdAt))
        : Date.now();
    await updateDatasetDate(id, minDate - 1000);
    await loadDatasets();
  };

  const handleReorderDatasets = async (newOrder: DatasetRecord[]) => {
    // Preserve pinned separation: pinned datasets remain in their pinned subset, non-pinned in their non-pinned subset
    const pinned = newOrder.filter((d) => d.isPinned);
    const unpinned = newOrder.filter((d) => !d.isPinned);
    const finalOrder = [...pinned, ...unpinned];

    setDatasets(finalOrder);
    const now = Date.now();
    for (let i = 0; i < finalOrder.length; i++) {
      await updateDatasetDate(finalOrder[i].id, now - i * 1000);
    }
  };



  const handleDeleteDataset = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setDatasetToDelete(id);
    setShowDeleteDatasetModal(true);
  };

  const confirmOverwrite = async () => {
    if (!overwriteFiles) return;
    setIsLoading(true);
    const data = overwriteFiles;
    setOverwriteFiles(null);
    try {
      const { files, datasetId, forceLoad, existingMap } = data;
      
      const oldIds: string[] = [];
      const newRecords: ImageRecord[] = [];

      await Promise.all(files.map(async (f) => {
        const oldImg = existingMap.get(f.name);
        if (oldImg) {
          oldIds.push(oldImg.id);
        }
        
        const meta = await analyzeImageBlob(f);
        newRecords.push({
          id: `${datasetId}-${f.name}-${f.lastModified}-${f.size}`,
          datasetId,
          name: f.name,
          type: f.type,
          size: f.size,
          lastModified: f.lastModified,
          addedAt: oldImg?.addedAt || Date.now(),
          orderIndex: oldImg?.orderIndex,
          data: f,
          autoBg: meta.bg,
          width: meta.width,
          height: meta.height,
        });
      }));

      for (const oldId of oldIds) {
        await deleteImage(oldId);
      }

      await storeImages(newRecords);
      await loadDatasets();
      if (datasetId === activeDatasetId || forceLoad) {
        await loadImages(datasetId);
      }

      showNotification(
        language === "JP"
          ? `${files.length} 件のファイルを更新しました`
          : `Updated ${files.length} file(s)`
      );

    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const confirmDeleteDataset = async () => {
    if (!datasetToDelete) return;
    setIsLoading(true);
    await deleteDataset(datasetToDelete);
    if (activeDatasetId === datasetToDelete) {
      setActiveDatasetId(null);
    }
    await loadDatasets();
    setShowDeleteDatasetModal(false);
    setDatasetToDelete(null);
    setIsLoading(false);
  };

  const handleHideSelected = async (hide: boolean) => {
    await updateImagesVisibility(Array.from(selectedImageIds), hide);
    setImages(prev => prev.map(img => 
      selectedImageIds.has(img.id) ? { ...img, isHidden: hide } : img
    ));
    setSelectedImageIds(new Set());
    setLastSelectedIdx(null);
    setIsSelectionMode(false);
    
    // Background refresh
    if (activeDatasetId) {
      loadImages(activeDatasetId).finally(() => loadDatasets());
    }
    showNotification(language === "JP" ? `${hide ? "シークレット" : "通常表示"}にしました` : `Marked as ${hide ? "secret" : "revealed"}`);
  };

  const handleDeleteSelected = () => {
    setImageToDeleteContext('selected');
    setShowDeleteImageModal(true);
  };
  
  const executeDeleteSelectedImages = async () => {
    await Promise.all(Array.from(selectedImageIds).map(id => deleteImage(id as string)));
    setImages(prev => prev.filter(img => !selectedImageIds.has(img.id)));
    setSelectedImageIds(new Set());
    setLastSelectedIdx(null);
    setIsSelectionMode(false);
    
    if (activeDatasetId) {
      loadDatasets();
    }
    showNotification(language === "JP" ? "削除しました" : "Deleted");
    setShowDeleteImageModal(false);
    setImageToDeleteContext(null);
  };

  const executeHideFullscreenImage = async () => {
    if (!selectedImage) return;
    const newHiddenState = !selectedImage.isHidden;
    await updateImagesVisibility([selectedImage.id], newHiddenState);

    setImages(prev => prev.map(img => 
      img.id === selectedImage.id ? { ...img, isHidden: newHiddenState } : img
    ));

    const shouldClose = (showHiddenImages && !newHiddenState) || (!showHiddenImages && newHiddenState);
    if (shouldClose) {
        setIsFullscreen(false);
    } else {
        setSelectedImage(prev => prev ? { ...prev, isHidden: newHiddenState } as any : null);
    }

    if (activeDatasetId) {
      loadImages(activeDatasetId).finally(() => loadDatasets());
    }
    showNotification(language === "JP" ? `${newHiddenState ? "シークレット" : "通常表示"}にしました` : `Marked as ${newHiddenState ? "secret" : "revealed"}`);
  };

  const executeDeleteFullscreenImage = () => {
    if (!selectedImage) return;
    setImageToDeleteContext('fullscreen');
    setShowDeleteImageModal(true);
  };
  
  const performDeleteFullscreenImage = async () => {
    if (!selectedImage) return;
    
    await deleteImage(selectedImage.id);
    setImages(prev => prev.filter(img => img.id !== selectedImage.id));
    
    const currentIndex = sortedImages.findIndex((img) => img.id === selectedImage.id);
    const newSorted = sortedImages.filter(img => img.id !== selectedImage.id);
    
    if (newSorted.length > 0) {
      let nextIndex = currentIndex;
      if (nextIndex >= newSorted.length) {
        nextIndex = newSorted.length - 1;
      }
      setSelectedImage(newSorted[nextIndex]);
    } else {
      setIsFullscreen(false);
      setSelectedImage(null);
    }

    if (activeDatasetId) {
      loadDatasets();
    }
    showNotification(language === "JP" ? "削除しました" : "Deleted");
    setShowDeleteImageModal(false);
    setImageToDeleteContext(null);
  };

  const handleMoveSelected = async (newDatasetId: string) => {
    setIsLoading(true);
    await updateImagesDataset(Array.from(selectedImageIds), newDatasetId);
    setSelectedImageIds(new Set());
    setLastSelectedIdx(null);
    setIsSelectionMode(false);
    if (activeDatasetId) {
      await loadImages(activeDatasetId);
      await loadDatasets();
    }
    setIsLoading(false);
  };

  const handleCopySelected = async (newDatasetId: string, customIds?: string[]) => {
    setIsLoading(true);
    const idsToCopy = customIds || Array.from(selectedImageIds);
    await copyImagesToDataset(idsToCopy, newDatasetId);
    if (!customIds) {
      setSelectedImageIds(new Set());
      setLastSelectedIdx(null);
      setIsSelectionMode(false);
    }
    if (activeDatasetId) {
      await loadImages(activeDatasetId);
      await loadDatasets();
    } else {
      await loadDatasets();
    }
    await refreshFavoritedMap(favoriteDatasetIds);
    setIsLoading(false);
    showNotification(language === "JP" ? "コピーしました" : "Copied");
  };

  const handleToggleFavoriteDatasetSlot = (dsId: string) => {
    const dsName = datasets.find((d) => d.id === dsId)?.name || "";
    if (favoriteDatasetIds.includes(dsId)) {
      const next = favoriteDatasetIds.filter((id) => id !== dsId);
      setFavoriteDatasetIds(next);
      if (favoriteDatasetId === dsId) {
        setFavoriteDatasetId(next[0] || null);
      }
      showNotification(
        language === "JP"
          ? `お気に入り枠から解除: ${dsName}`
          : `Removed favorite slot: ${dsName}`
      );
      return;
    }

    if (favoriteDatasetIds.length < MAX_FAVORITE_SLOTS) {
      const next = [...favoriteDatasetIds, dsId];
      setFavoriteDatasetIds(next);
      if (!favoriteDatasetId) {
        setFavoriteDatasetId(dsId);
      }
      showNotification(
        language === "JP"
          ? `お気に入り枠に登録 (${next.length}/${MAX_FAVORITE_SLOTS}): ${dsName}`
          : `Added favorite slot (${next.length}/${MAX_FAVORITE_SLOTS}): ${dsName}`
      );
      return;
    }

    setSwapFavoriteTargetId(dsId);
    setSwapAsMainChecked(false);
  };

  const handleSwapFavoriteSlot = (oldFavId: string) => {
    if (!swapFavoriteTargetId) return;
    const newName = datasets.find((d) => d.id === swapFavoriteTargetId)?.name || "";
    const next = favoriteDatasetIds.map((id) => (id === oldFavId ? swapFavoriteTargetId : id));
    setFavoriteDatasetIds(next);
    if (favoriteDatasetId === oldFavId || swapAsMainChecked) {
      setFavoriteDatasetId(swapFavoriteTargetId);
    }
    setSwapFavoriteTargetId(null);
    setSwapAsMainChecked(false);
    showNotification(
      language === "JP"
        ? `お気に入り枠を入れ替えました: ${newName}`
        : `Swapped favorite slot: ${newName}`
    );
  };

  const handleSetMainFavoriteDataset = (dsId: string) => {
    const dsName = datasets.find((d) => d.id === dsId)?.name || "";
    if (!favoriteDatasetIds.includes(dsId)) {
      if (favoriteDatasetIds.length < MAX_FAVORITE_SLOTS) {
        setFavoriteDatasetIds((prev) => [...prev, dsId]);
      } else {
        setSwapFavoriteTargetId(dsId);
        setSwapAsMainChecked(true);
        return;
      }
    }
    setFavoriteDatasetId(dsId);
    showNotification(
      language === "JP"
        ? `メインお気に入りを変更: ${dsName}`
        : `Main favorite: ${dsName}`
    );
  };

  const ensureMainFavoriteDataset = async (): Promise<{ mainId: string; allIds: string[] }> => {
    if (favoriteDatasetId && favoriteDatasetIds.includes(favoriteDatasetId)) {
      return { mainId: favoriteDatasetId, allIds: favoriteDatasetIds };
    }
    if (favoriteDatasetIds.length > 0) {
      const firstId = favoriteDatasetIds[0];
      setFavoriteDatasetId(firstId);
      return { mainId: firstId, allIds: favoriteDatasetIds };
    }
    const existing = datasets.find(
      (d) =>
        d.name.includes("★") ||
        d.name.toUpperCase().includes("FAVORITE") ||
        d.name.toUpperCase().includes("FAV") ||
        d.name.includes("お気に入り") ||
        d.name.includes("推し")
    );
    if (existing) {
      const next = [existing.id];
      setFavoriteDatasetIds(next);
      setFavoriteDatasetId(existing.id);
      return { mainId: existing.id, allIds: next };
    }
    const targetFolderId = await ensureFavoriteFolder();
    const newDs = await createDataset("★ FAVORITES");
    await updateDatasetCategory(newDs.id, targetFolderId);
    const next = [newDs.id];
    setFavoriteDatasetIds(next);
    setFavoriteDatasetId(newDs.id);
    await loadDatasets();
    return { mainId: newDs.id, allIds: next };
  };

  const handleToggleFavoriteImage = async (targetImg: ImageRecord) => {
    const { mainId: favId, allIds } = await ensureMainFavoriteDataset();
    const favName = datasets.find((d) => d.id === favId)?.name || "MAIN";

    // 1. When currently inside the main favorite dataset
    if (activeDatasetId === favId) {
      setIsLoading(true);
      await deleteImage(targetImg.id);

      const remaining = images.filter((i) => i.id !== targetImg.id);
      setImages(remaining);

      setIsCurrentFavorited(false);
      await loadDatasets();
      await refreshFavoritedMap(allIds);
      setIsLoading(false);
      showNotification(
        language === "JP"
          ? `お気に入り(${favName})から解除しました`
          : `Removed from ${favName}`
      );
      return;
    }

    // 2. When in another dataset
    const favImages = await getImagesByDataset(favId);
    const existing = favImages.find(
      (fi) =>
        fi.id === `${favId}-${targetImg.name}-${targetImg.lastModified}-${targetImg.size}` ||
        (fi.name === targetImg.name &&
          fi.size === targetImg.size &&
          fi.lastModified === targetImg.lastModified)
    );

    if (existing) {
      setIsLoading(true);
      await deleteImage(existing.id);
      setIsCurrentFavorited(false);
      setFullscreenFavorited((prev) => {
        const next = new Set(prev);
        next.delete(targetImg.id);
        return next;
      });
      await loadDatasets();
      await refreshFavoritedMap(allIds);
      setIsLoading(false);
      showNotification(
        language === "JP"
          ? `お気に入り(${favName})から解除しました`
          : `Removed from ${favName}`
      );
    } else {
      setIsLoading(true);
      await copyImagesToDataset([targetImg.id], favId);
      setIsCurrentFavorited(true);
      setFullscreenFavorited((prev) => {
        const next = new Set(prev);
        next.add(targetImg.id);
        return next;
      });
      await loadDatasets();
      await refreshFavoritedMap(allIds);
      setIsLoading(false);
      showNotification(
        language === "JP"
          ? `お気に入り(${favName})に追加しました`
          : `Added to ${favName}`
      );
    }
  };

  const handleSetImageFavoriteSlot = async (
    targetImg: ImageRecord,
    favId: string,
    shouldInclude: boolean
  ) => {
    const slotKey = `${targetImg.id}::${favId}`;
    if (busyFavSlots.has(slotKey)) return;
    setBusyFavSlots((prev) => {
      const next = new Set(prev);
      next.add(slotKey);
      return next;
    });
    try {
      const favName = datasets.find((d) => d.id === favId)?.name || "";
      if (shouldInclude) {
        const favImages = await getImagesByDataset(favId);
        const already = favImages.some(
          (fi) =>
            fi.id === `${favId}-${targetImg.name}-${targetImg.lastModified}-${targetImg.size}` ||
            (fi.name === targetImg.name &&
              fi.size === targetImg.size &&
              fi.lastModified === targetImg.lastModified)
        );
        if (!already) {
          await copyImagesToDataset([targetImg.id], favId);
        }
        if (favId === favoriteDatasetId && selectedImage?.id === targetImg.id) {
          setIsCurrentFavorited(true);
        }
        showNotification(
          language === "JP" ? `「${favName}」に追加しました` : `Added to "${favName}"`
        );
      } else {
        if (activeDatasetId === favId) {
          await deleteImage(targetImg.id);
          setImages((prev) => prev.filter((i) => i.id !== targetImg.id));
          if (favId === favoriteDatasetId && selectedImage?.id === targetImg.id) {
            setIsCurrentFavorited(false);
          }
        } else {
          const favImages = await getImagesByDataset(favId);
          const matches = favImages.filter(
            (fi) =>
              fi.id === `${favId}-${targetImg.name}-${targetImg.lastModified}-${targetImg.size}` ||
              (fi.name === targetImg.name &&
                fi.size === targetImg.size &&
                fi.lastModified === targetImg.lastModified)
          );
          for (const m of matches) {
            await deleteImage(m.id);
          }
          if (favId === favoriteDatasetId && selectedImage?.id === targetImg.id) {
            setIsCurrentFavorited(false);
          }
        }
        showNotification(
          language === "JP" ? `「${favName}」から解除しました` : `Removed from "${favName}"`
        );
      }
      await loadDatasets();
      await refreshFavoritedMap(favoriteDatasetIds);
    } finally {
      setBusyFavSlots((prev) => {
        const next = new Set(prev);
        next.delete(slotKey);
        return next;
      });
    }
  };

  const handleCopySelectedToFavoriteSlots = async (targetFavIds: string[]) => {
    if (selectedImageIds.size === 0 || targetFavIds.length === 0) return;
    setIsLoading(true);
    const idsToCopy: string[] = Array.from(selectedImageIds, (id) => String(id));
    for (const fid of targetFavIds) {
      await copyImagesToDataset(idsToCopy, fid);
    }
    setSelectedImageIds(new Set());
    setLastSelectedIdx(null);
    setIsSelectionMode(false);
    setShowBulkFavPicker(null);
    if (activeDatasetId) {
      await loadImages(activeDatasetId);
    }
    await loadDatasets();
    await refreshFavoritedMap(favoriteDatasetIds);
    setIsLoading(false);
    showNotification(
      language === "JP"
        ? `${targetFavIds.length}件のお気に入り枠へ登録しました`
        : `Copied to ${targetFavIds.length} favorite slot(s)`
    );
  };

  const getSuggestedFavSlotName = () => {
    const existingNames = new Set(datasets.map((d) => d.name));
    const prefix = language === "JP" ? "お気に入り " : "FAVORITE ";
    for (let i = 1; i <= 999; i++) {
      const candidate = `${prefix}${String(i).padStart(3, "0")}`;
      if (!existingNames.has(candidate)) return candidate;
    }
    return `${prefix}NEW`;
  };

  const handleCreateNewFavoriteSlot = async (autoSelectBulk = false) => {
    const trimmed = newFavSlotName.trim();
    if (!trimmed) return;
    if (favoriteDatasetIds.length >= MAX_FAVORITE_SLOTS) {
      showNotification(
        language === "JP"
          ? `お気に入り枠は最大${MAX_FAVORITE_SLOTS}つまでです`
          : `Maximum ${MAX_FAVORITE_SLOTS} favorite slots reached`
      );
      return;
    }
    const targetFolderId = await ensureFavoriteFolder();
    const newDs = await createDataset(trimmed);
    await updateDatasetCategory(newDs.id, targetFolderId);
    const nextFavIds = [...favoriteDatasetIds, newDs.id];
    setFavoriteDatasetIds(nextFavIds);
    if (!favoriteDatasetId) {
      setFavoriteDatasetId(newDs.id);
    }
    if (autoSelectBulk) {
      setBulkFavSelectedSlots((prev) => new Set(prev).add(newDs.id));
    }
    setIsCreatingFavSlot(false);
    setNewFavSlotName("");
    await loadDatasets();
    await refreshFavoritedMap(nextFavIds);
    const targetFolderName =
      categories.find((c) => c.id === targetFolderId)?.name ||
      (language === "JP" ? "お気に入りフォルダー" : "FAVORITE FOLDER");
    showNotification(
      language === "JP"
        ? `お気に入り枠を新規作成（${targetFolderName}）: ${trimmed}`
        : `Created favorite slot (${targetFolderName}): ${trimmed}`
    );
  };

  const handleAddExistingFavoriteSlot = async (dsId: string, autoSelectBulk = false) => {
    if (!dsId || favoriteDatasetIds.includes(dsId)) return;
    if (favoriteDatasetIds.length >= MAX_FAVORITE_SLOTS) return;
    const dsName = datasets.find((d) => d.id === dsId)?.name || "";
    const nextFavIds = [...favoriteDatasetIds, dsId];
    setFavoriteDatasetIds(nextFavIds);
    if (!favoriteDatasetId) {
      setFavoriteDatasetId(dsId);
    }
    if (autoSelectBulk) {
      setBulkFavSelectedSlots((prev) => new Set(prev).add(dsId));
    }
    await refreshFavoritedMap(nextFavIds);
    showNotification(
      language === "JP"
        ? `お気に入り枠へ戻しました (${nextFavIds.length}/${MAX_FAVORITE_SLOTS}): ${dsName}`
        : `Restored favorite slot (${nextFavIds.length}/${MAX_FAVORITE_SLOTS}): ${dsName}`
    );
  };

  const handleRenameFavoriteSlot = async (fid: string) => {
    const trimmed = editingFavSlotName.trim();
    const current = datasets.find((d) => d.id === fid);
    if (!trimmed || (current && current.name === trimmed)) {
      setEditingFavSlotId(null);
      setEditingFavSlotName("");
      return;
    }
    await renameDataset(fid, trimmed);
    setEditingFavSlotId(null);
    setEditingFavSlotName("");
    await loadDatasets();
    showNotification(
      language === "JP" ? `名称を変更しました: ${trimmed}` : `Renamed to: ${trimmed}`
    );
  };

  const openImageFavPicker = (
    img: ImageRecord,
    anchorEl: HTMLElement,
    preferAbove = false
  ) => {
    const r = anchorEl.getBoundingClientRect();
    setShowBulkFavPicker(null);
    resetFavPickerEditState();
    setFavPickerTarget((prev) =>
      prev && prev.image.id === img.id
        ? null
        : {
            image: img,
            rect: { top: r.top, right: r.right, bottom: r.bottom, left: r.left },
            preferAbove,
          }
    );
  };

  const handleRemoveSelectedFromFavorite = async () => {
    if (selectedImageIds.size === 0) return;
    setIsLoading(true);
    for (const id of selectedImageIds) {
      await deleteImage(id);
    }
    const remaining = images.filter((i) => !selectedImageIds.has(i.id));
    setImages(remaining);
    setSelectedImageIds(new Set());
    setLastSelectedIdx(null);
    setIsSelectionMode(false);
    await loadDatasets();
    await refreshFavoritedMap(favoriteDatasetIds);
    setIsLoading(false);
    showNotification(language === "JP" ? "お気に入りから解除しました" : "Removed from favorites");
  };

  const findOriginalDatasetForImage = async (img: LoadedImage | ImageRecord): Promise<{ dataset: DatasetRecord; image: ImageRecord } | null> => {
    // 1. Check if originalDatasetId is explicitly set and exists
    if ((img as any).originalDatasetId && (img as any).originalDatasetId !== img.datasetId) {
      const origDs = datasets.find((d) => d.id === (img as any).originalDatasetId);
      if (origDs) {
        const allDbImages = await getImagesByDataset(origDs.id);
        const match = allDbImages.find(
          (i) => i.name === img.name && i.size === img.size && i.lastModified === img.lastModified
        );
        if (match) return { dataset: origDs, image: match };
        if (allDbImages.length > 0) return { dataset: origDs, image: allDbImages[0] };
      }
    }

    // 2. Search across all images in IndexedDB for an image with matching name, size, lastModified in another dataset
    const allImages = await getAllImages();
    const match = allImages.find(
      (i) =>
        i.datasetId !== img.datasetId &&
        i.name === img.name &&
        i.size === img.size &&
        i.lastModified === img.lastModified
    );

    if (match) {
      const origDs = datasets.find((d) => d.id === match.datasetId);
      if (origDs) {
        return { dataset: origDs, image: match };
      }
    }

    // 3. Fallback: if img.datasetId is a valid non-favorite dataset
    if (img.datasetId && !favoriteDatasetIds.includes(img.datasetId)) {
      const currentDs = datasets.find((d) => d.id === img.datasetId);
      if (currentDs) {
        return { dataset: currentDs, image: img };
      }
    }

    return null;
  };

  const handleJumpToOriginalLocation = async (img: LoadedImage | ImageRecord, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }

    setIsLoading(true);
    try {
      const result = await findOriginalDatasetForImage(img);
      if (!result) {
        showNotification(
          language === "JP"
            ? "元のフォルダー（データセット）が見つかりませんでした"
            : "Original dataset/folder not found"
        );
        return;
      }

      const { dataset: targetDs, image: targetImg } = result;

      // 1. Expand parent category if the dataset is in a category/folder
      if (targetDs.categoryId) {
        setActiveCategoryId(targetDs.categoryId);
        setExpandedCategoryIds((prev) => {
          const next = new Set(prev);
          let cId: string | null | undefined = targetDs.categoryId;
          while (cId) {
            next.add(cId);
            const cat = categories.find((c) => c.id === cId);
            cId = cat?.parentId;
          }
          return next;
        });
      }

      // 2. Close fullscreen and category view
      skipAutoResetToTopRef.current = true;
      setIsFullscreen(false);
      setIsCategoryImagesView(false);

      // 3. Set active dataset
      setActiveDatasetId(targetDs.id);

      // 4. Load dataset images
      await loadImages(targetDs.id);

      // 5. Select target image and scroll to it
      const targetLoaded: LoadedImage = {
        ...targetImg,
        url: URL.createObjectURL(targetImg.data),
        randomX: Math.random() * 80 - 40,
        randomY: Math.random() * 80 - 40,
        randomRotation: Math.random() * 30 - 15,
      };

      setSelectedImage(targetLoaded);

      showNotification(
        language === "JP"
          ? `「${targetDs.name}」の元の場所へジャンプしました`
          : `Jumped to location: ${targetDs.name}`
      );
    } catch (err) {
      console.error("Failed to jump to original location", err);
      showNotification(
        language === "JP"
          ? "元の場所への移動に失敗しました"
          : "Failed to jump to location"
      );
    } finally {
      setIsLoading(false);
      setTimeout(() => {
        skipAutoResetToTopRef.current = false;
      }, 300);
    }
  };

  // カスタム並び替えの基準プリセット選択ハンドラー（一旦その並びで整列＆EDITモード起動）
  const handleApplyBaseForCustom = (
    field: "name" | "date" | "size" | "type",
    order: "asc" | "desc",
    label: string
  ) => {
    setIsCustomMenuOpen(false);

    // 1. 現在の画像を基準フィールド・昇降順で整列
    const sorted = [...images].sort((a, b) => {
      let cmp = 0;
      if (field === "name") {
        cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
      } else if (field === "date") {
        cmp = (a.addedAt || a.lastModified) - (b.addedAt || b.lastModified);
      } else if (field === "size") {
        cmp = a.size - b.size;
      } else if (field === "type") {
        cmp = a.type.localeCompare(b.type);
      }
      return order === "asc" ? cmp : -cmp;
    });

    // 2. 一時的な orderIndex を付与
    const updated = sorted.map((img, idx) => ({
      ...img,
      orderIndex: idx,
    }));

    setImages(updated);
    setSortField("custom");
    setSortOrders((prev) => ({ ...prev, custom: "asc" }));
    setIsSelectionMode(true); // 自動でEDITモード起動
    setIsCustomOrderingPending(true); // 適用ボタン表示
    setSelectedImageIds(new Set());

    showNotification(
      language === "JP"
        ? `「${label}」を基準に並び替えました。微調整後に『適用』を押して保存してください`
        : `Sorted by ${label}. Adjust order and click 'APPLY' to save.`
    );
  };

  // カスタム並び順の確定・永続保存ハンドラー
  const handleSaveCustomOrder = async () => {
    if (sortedImages.length === 0) return;

    setIsLoading(true);
    try {
      // 1. 現在の画面の並び順（0..N）で全件の updates を作成
      const updates = sortedImages.map((img, idx) => ({
        id: img.id,
        orderIndex: idx,
      }));

      // 2. ステートの images にも確実に反映（イミュータブル）
      const orderMap = new Map(updates.map((u) => [u.id, u.orderIndex]));
      setImages((prev) =>
        prev.map((img) =>
          orderMap.has(img.id)
            ? { ...img, orderIndex: orderMap.get(img.id)! }
            : img
        )
      );

      // 3. IndexedDB へ確実に保存（updateImagesOrder 内部で DB と比較し、変更のあったレコードのみ put するため高速かつ確実）
      await updateImagesOrder(updates);

      // 4. 保存完了後に通常モードへ復帰
      setIsSelectionMode(false);
      setIsCustomOrderingPending(false);
      setSelectedImageIds(new Set());
      setSortField("custom");
      setSortOrders((prev) => ({ ...prev, custom: "asc" }));

      showNotification(
        language === "JP"
          ? "現在の並び順をカスタム順（CUSTOM）として保存しました！"
          : "Custom order saved successfully!"
      );
    } catch (err) {
      console.error("Failed to save custom order", err);
      showNotification(language === "JP" ? "カスタム順の保存に失敗しました" : "Failed to save custom order");
    } finally {
      setIsLoading(false);
    }
  };

  const handleCustomMove = (direction: "top" | "bottom" | "up" | "down") => {
    if (selectedImageIds.size === 0) return;

    if (sortField !== "custom" || sortOrders.custom !== "asc") {
      setSortField("custom");
      setSortOrders(prev => ({ ...prev, custom: "asc" }));
    }

    // 常に orderIndex 昇順（画面上＝0、画面下＝N）で基準配列を構築
    const currentImages = [...sortedImages].sort((a, b) => {
      const orderA = a.orderIndex !== undefined ? a.orderIndex : Infinity;
      const orderB = b.orderIndex !== undefined ? b.orderIndex : Infinity;
      const cmp = orderA - orderB;
      return cmp !== 0 ? cmp : (a.addedAt || a.lastModified) - (b.addedAt || b.lastModified);
    });

    const selectedIdsArray = Array.from(selectedImageIds);
    const selectedIndexes = selectedIdsArray
      .map(id => currentImages.findIndex(img => img.id === id))
      .filter(idx => idx !== -1)
      .sort((a, b) => a - b);

    if (selectedIndexes.length === 0) {
      return;
    }

    let newImages = [...currentImages];

    if (direction === "top") {
      const selected = selectedIndexes.map(idx => currentImages[idx]);
      const unselected = currentImages.filter((_, idx) => !selectedIndexes.includes(idx));
      newImages = [...selected, ...unselected];
    } else if (direction === "bottom") {
      const selected = selectedIndexes.map(idx => currentImages[idx]);
      const unselected = currentImages.filter((_, idx) => !selectedIndexes.includes(idx));
      newImages = [...unselected, ...selected];
    } else if (direction === "up") {
      for (let i = 0; i < selectedIndexes.length; i++) {
        const idx = selectedIndexes[i];
        if (idx > 0 && !selectedImageIds.has(newImages[idx - 1].id)) {
          const temp = newImages[idx - 1];
          newImages[idx - 1] = newImages[idx];
          newImages[idx] = temp;
          selectedIndexes[i] = idx - 1;
        }
      }
    } else if (direction === "down") {
      for (let i = selectedIndexes.length - 1; i >= 0; i--) {
        const idx = selectedIndexes[i];
        if (idx < newImages.length - 1 && !selectedImageIds.has(newImages[idx + 1].id)) {
          const temp = newImages[idx + 1];
          newImages[idx + 1] = newImages[idx];
          newImages[idx] = temp;
          selectedIndexes[i] = idx + 1;
        }
      }
    }

    // 微調整中はメモリ上のステートを瞬時に更新（Apply Custom を押した時にIndexedDBへ確定保存）
    const orderMap = new Map(newImages.map((img, i) => [img.id, i]));
    setImages(prev =>
      prev.map(item =>
        orderMap.has(item.id)
          ? { ...item, orderIndex: orderMap.get(item.id)! }
          : item
      )
    );
  };

  const handleSelectAll = () => {
    if (selectedImageIds.size === sortedImages.length) {
      setSelectedImageIds(new Set());
      setLastSelectedIdx(null);
    } else {
      setSelectedImageIds(new Set(sortedImages.map((img) => img.id)));
      setLastSelectedIdx(null);
    }
  };

  const goToNextDataset = React.useCallback(() => {
    if (!activeDatasetId) return;
    const currentIndex = datasets.findIndex((d) => d.id === activeDatasetId);
    if (currentIndex < 0 || datasets.length <= 1) return;
    const nextIndex = (currentIndex + 1) % datasets.length;
    
    pendingFullscreenNav.current = { direction: "next", datasetId: datasets[nextIndex].id };
    setActiveDatasetId(datasets[nextIndex].id);
  }, [activeDatasetId, datasets]);

  const goToPrevDataset = React.useCallback(() => {
    if (!activeDatasetId) return;
    const currentIndex = datasets.findIndex((d) => d.id === activeDatasetId);
    if (currentIndex < 0 || datasets.length <= 1) return;
    const prevIndex = (currentIndex - 1 + datasets.length) % datasets.length;
    
    pendingFullscreenNav.current = { direction: "prev", datasetId: datasets[prevIndex].id };
    setActiveDatasetId(datasets[prevIndex].id);
  }, [activeDatasetId, datasets]);

  useEffect(() => {
    if (isFullscreen && pendingFullscreenNav.current) {
      const { direction, datasetId } = pendingFullscreenNav.current;
      
      const isUpdated = images.length === 0 || images.every(img => img.datasetId === datasetId);
      
      if (isUpdated) {
        if (sortedImages.length > 0) {
          if (direction === "next") {
            setSelectedImage(sortedImages[0]);
          } else if (direction === "prev") {
            setSelectedImage(sortedImages[sortedImages.length - 1]);
          }
        }
        pendingFullscreenNav.current = null;
      }
    }
  }, [sortedImages, images, isFullscreen]);

  const goToNextImage = React.useCallback(() => {
    lastNavSourceRef.current = "keyboard";
    if (!selectedImage || sortedImages.length <= 1) return;
    const currentIndex = sortedImages.findIndex(
      (img) => img.id === selectedImage.id,
    );
    if (currentIndex < 0) return;
    const nextIndex = (currentIndex + 1) % sortedImages.length;
    setSelectedImage(sortedImages[nextIndex]);
  }, [selectedImage, sortedImages]);

  const goToPrevImage = React.useCallback(() => {
    lastNavSourceRef.current = "keyboard";
    if (!selectedImage || sortedImages.length <= 1) return;
    const currentIndex = sortedImages.findIndex(
      (img) => img.id === selectedImage.id,
    );
    if (currentIndex < 0) return;
    const prevIndex =
      (currentIndex - 1 + sortedImages.length) % sortedImages.length;
    setSelectedImage(sortedImages[prevIndex]);
  }, [selectedImage, sortedImages]);

  // Fullscreen Slideshow Loop
  const [slideshowProgressKey, setSlideshowProgressKey] = useState(0);

  useEffect(() => {
    if (!isFullscreen) {
      setIsSlideshowPlaying(false);
      return;
    }
    if (!isSlideshowPlaying || sortedImages.length <= 1) return;

    setSlideshowProgressKey((k) => k + 1);

    const timer = setInterval(() => {
      setSlideshowProgressKey((k) => k + 1);
      if (slideshowDirection === "fwd") {
        goToNextImage();
      } else {
        goToPrevImage();
      }
    }, slideshowIntervalSec * 1000);

    return () => clearInterval(timer);
  }, [
    isSlideshowPlaying,
    isFullscreen,
    sortedImages.length,
    slideshowDirection,
    slideshowIntervalSec,
    goToNextImage,
    goToPrevImage,
  ]);

  useEffect(() => {
    if (isScrollTrackingUpdateRef.current) {
      isScrollTrackingUpdateRef.current = false;
      return;
    }
    // 選択画像が変わったらスクロール (キーボード操作やクリックなど、スクロール追従時以外の選択で実行)
    if (selectedImage && !isFullscreen && !isScrollingRef.current) {
      const el = document.getElementById(`image-card-${selectedImage.id}`);
      if (el) {
        el.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
      }
    }
  }, [selectedImage, isFullscreen]);

  useEffect(() => {
    let shiftOnlyPressed = false;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.target instanceof HTMLInputElement && e.target.type !== "range") ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) return;

      if (e.key === "Shift") {
        shiftOnlyPressed = true;
      } else if (e.key !== "Shift") {
        shiftOnlyPressed = false;
      }

      if (!isFullscreen && !e.shiftKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        const currentDir = autoScrollDirRef.current;
        const mode = kbdStopModeRef.current;

        if (e.key === "ArrowDown") {
          if (mode === "REVERSE") {
            // [REVERSE] 上移動中に「下」を押すと停止
            if (currentDir === "up") {
              if (e.repeat) return;
              setAutoScrollDir(null);
              return;
            }
            if (currentDir === null) {
              if (e.repeat) return;
              setAutoScrollDir("down");
            }
          } else {
            // [SAME] 下移動中に「下」を押すと停止
            if (currentDir === "down") {
              if (e.repeat) return;
              setAutoScrollDir(null);
              return;
            }
            if (currentDir === null || currentDir === "up") {
              if (e.repeat) return;
              setAutoScrollDir("down");
            }
          }
        } else if (e.key === "ArrowUp") {
          if (mode === "REVERSE") {
            // [REVERSE] 下移動中に「上」を押すと停止
            if (currentDir === "down") {
              if (e.repeat) return;
              setAutoScrollDir(null);
              return;
            }
            if (currentDir === null) {
              if (e.repeat) return;
              setAutoScrollDir("up");
            }
          } else {
            // [SAME] 上移動中に「上」を押すと停止
            if (currentDir === "up") {
              if (e.repeat) return;
              setAutoScrollDir(null);
              return;
            }
            if (currentDir === null || currentDir === "down") {
              if (e.repeat) return;
              setAutoScrollDir("up");
            }
          }
        }
        return;
      }
      // 共通ショートカット
      const key = e.key;
      const code = e.code;
      
      // input などの入力中は除外（スライダー range は操作対象として許可）
      if (
        (e.target instanceof HTMLInputElement && e.target.type !== "range") ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (
        key === "f" ||
        key === "F" ||
        code === "NumpadDivide" ||
        key === "/" ||
        code === "Slash" ||
        key === "F11" ||
        code === "F11"
      ) {
        if (e.repeat) return;
        e.preventDefault();
        toggleAppFullscreen();
        return;
      }
      if (
        key === "p" ||
        key === "P" ||
        code === "NumpadDecimal" ||
        code === "NumpadComma" ||
        (isFullscreen && (key === "." || key === ","))
      ) {
        if (e.repeat) return;
        e.preventDefault();
        if (portraitMode === "off") setPortraitMode("left");
        else if (portraitMode === "left") setPortraitMode("right");
        else setPortraitMode("off");
        return;
      }
      if (key === "h" || key === "H") {
        if (e.repeat) return;
        e.preventDefault();
        if (isFullscreen) {
          setFullscreenFlipX(flip => {
            const next = !flip;
            imgControls.start({ rotateY: next ? 180 : 0, transition: { duration: 0.2 } });
            return next;
          });
        }
        return;
      }

      if (
        key === "u" ||
        key === "U" ||
        code === "KeyU" ||
        code === "NumpadMultiply" ||
        key === "*" ||
        key === "Clear"
      ) {
        if (e.repeat) return;
        e.preventDefault();
        if (isFullscreen) {
          setShowFullscreenUI((prev) => !prev);
        } else {
          toggleCleanViewRef.current();
        }
        return;
      }

      if (!isFullscreen) {
        // 一覧画面での操作
        if (key === " " || code === "Space") {
          if (e.repeat) return;
          e.preventDefault();
          setAutoScrollDir((prev) => (prev !== null ? null : (lastAutoScrollDirRef.current || "down")));
          return;
        }
        if (key === "t" || key === "T") {
          if (e.repeat) return;
          e.preventDefault();
          setAutoScrollSpeed((s) => {
            const next = s >= 4 ? 1 : s + 1;
            const px = next === 1 ? 100 : next === 2 ? 250 : next === 3 ? 500 : 1000;
            setAutoScrollPxPerSec(px);
            return next;
          });
          return;
        }
        if (key === "k" || key === "K") {
          if (e.repeat) return;
          e.preventDefault();
          if (e.shiftKey) {
            setIsQuickStockDrawerOpen((prev) => !prev);
          } else {
            handleCreateQuickStock();
          }
          return;
        }
        // Dedicated Numpad Speed Controls (+ / -)
        if (key === "+" || code === "NumpadAdd") {
          e.preventDefault();
          setAutoScrollPxPerSec((prev) => {
            const next = Math.min(3600, prev + 50);
            const approx = next < 175 ? 1 : next < 375 ? 2 : next < 750 ? 3 : 4;
            setAutoScrollSpeed(approx);
            triggerWheelHud(autoScrollDirRef.current, next);
            return next;
          });
          return;
        }
        if (key === "-" || code === "NumpadSubtract") {
          e.preventDefault();
          setAutoScrollPxPerSec((prev) => {
            const next = Math.max(50, prev - 50);
            const approx = next < 175 ? 1 : next < 375 ? 2 : next < 750 ? 3 : 4;
            setAutoScrollSpeed(approx);
            triggerWheelHud(autoScrollDirRef.current, next);
            return next;
          });
          return;
        }

        // Dedicated Numpad 4 (Prev Image) / Numpad 6 (Next Image)
        if (code === "Numpad4" || key === "4") {
          e.preventDefault();
          lastNavSourceRef.current = "keyboard";
          goToPrevImage();
          return;
        }
        if (code === "Numpad6" || key === "6") {
          e.preventDefault();
          lastNavSourceRef.current = "keyboard";
          goToNextImage();
          return;
        }

        // Dedicated Numpad 8 (Scroll/Move Up) / Numpad 2 (Scroll/Move Down) / Numpad 5 (Stop)
        if (code === "Numpad8" || key === "8") {
          e.preventDefault();
          lastNavSourceRef.current = "keyboard";
          if (e.shiftKey) {
            if (!e.repeat) goToPrevDataset();
          } else {
            if (e.repeat) {
              setAutoScrollDir("up");
            } else {
              setAutoScrollDir((prev) => (prev === "up" ? null : "up"));
            }
          }
          return;
        }
        if (code === "Numpad2" || key === "2") {
          e.preventDefault();
          lastNavSourceRef.current = "keyboard";
          if (e.shiftKey) {
            if (!e.repeat) goToNextDataset();
          } else {
            if (e.repeat) {
              setAutoScrollDir("down");
            } else {
              setAutoScrollDir((prev) => (prev === "down" ? null : "down"));
            }
          }
          return;
        }
        if (code === "Numpad5" || key === "5") {
          e.preventDefault();
          setAutoScrollDir(null);
          return;
        }

        if (key === "ArrowRight") {
          e.preventDefault();
          lastNavSourceRef.current = "keyboard";
          if (arrowKeyModeRef.current === "SPEED" && !e.shiftKey) {
            setAutoScrollPxPerSec((prev) => {
              const next = Math.min(3600, prev + 50);
              const approx = next < 175 ? 1 : next < 375 ? 2 : next < 750 ? 3 : 4;
              setAutoScrollSpeed(approx);
              triggerWheelHud(autoScrollDirRef.current, next);
              return next;
            });
          } else {
            goToNextImage();
          }
        } else if (key === "ArrowLeft") {
          e.preventDefault();
          lastNavSourceRef.current = "keyboard";
          if (arrowKeyModeRef.current === "SPEED" && !e.shiftKey) {
            setAutoScrollPxPerSec((prev) => {
              const next = Math.max(50, prev - 50);
              const approx = next < 175 ? 1 : next < 375 ? 2 : next < 750 ? 3 : 4;
              setAutoScrollSpeed(approx);
              triggerWheelHud(autoScrollDirRef.current, next);
              return next;
            });
          } else {
            goToPrevImage();
          }
        } else if (key === "ArrowDown" && e.shiftKey) {
          e.preventDefault();
          lastNavSourceRef.current = "keyboard";
          goToNextDataset();
        } else if (key === "ArrowUp" && e.shiftKey) {
          e.preventDefault();
          lastNavSourceRef.current = "keyboard";
          goToPrevDataset();
        } else if (key === "Enter") {
          e.preventDefault();
          if (e.target instanceof HTMLElement) {
            e.target.blur();
          }
          let targetImg: LoadedImage | null = null;

          // 1. キーボードで枠移動した直後の場合は、枠線で選ばれている画像を最優先
          if (
            lastNavSourceRef.current === "keyboard" &&
            selectedImage &&
            sortedImages.some((img) => img.id === selectedImage.id)
          ) {
            targetImg = selectedImage;
          }

          // 2. マウス操作直後、またはキーボード選択画像が無ければ、マウスホバー中の画像を優先
          if (!targetImg && hoveredImageIdRef.current) {
            const hImg = sortedImages.find((img) => img.id === hoveredImageIdRef.current);
            if (hImg) targetImg = hImg;
          }

          // 3. ホバー画像も無ければ画面中央に最も近い画像を取得
          if (!targetImg) {
            targetImg = getCenterImage();
          }

          // 4. それでも無ければ選択中の画像
          if (!targetImg && selectedImage && sortedImages.some((img) => img.id === selectedImage.id)) {
            targetImg = selectedImage;
          }

          if (targetImg) {
            setSelectedImage(targetImg);
            setIsFullscreen(true);
          }
        }
        return;
      }

      // フルスクリーン時
      if (key === " " || code === "Space") {
        if (e.repeat) return;
        e.preventDefault();
        setIsSlideshowPlaying((prev) => !prev);
        return;
      }
      if (key === "s" || key === "S") {
        if (e.repeat) return;
        e.preventDefault();
        setSlideshowDirection((d) => (d === "fwd" ? "rev" : "fwd"));
        return;
      }
      if (key === "t" || key === "T") {
        if (e.repeat) return;
        e.preventDefault();
        const intervals = [1, 2, 3, 5, 8, 10];
        setSlideshowIntervalSec((sec) => {
          const idx = intervals.indexOf(sec);
          return intervals[(idx + 1) % intervals.length];
        });
        return;
      }
      if (key === "z" || key === "Z" || code === "Numpad5" || key === "5") {
        if (e.repeat) return;
        handleToggleZoomFill(e);
        return;
      }
      if (key === "c" || key === "C") {
        if (e.repeat) return;
        e.preventDefault();
        if (activeDatasetId && selectedImage) {
          handleSetAsCover(activeDatasetId, selectedImage);
        }
        return;
      }
      if (key === "r" || key === "R" || code === "Numpad0" || key === "0") {
        if (e.repeat) return;
        e.preventDefault();
        handleKeyRDown();
        return;
      }
      if (key === "h" || key === "H") {
        if (e.repeat) return;
        e.preventDefault();
        setFullscreenFlipX((f) => {
          const next = !f;
          imgControls.start({ rotateY: next ? 180 : 0, transition: { duration: 0.2 } });
          return next;
        });
        return;
      }
      if (key === "i" || key === "I") {
        if (e.repeat) return;
        e.preventDefault();
        setIsPromptModalOpen((prev) => !prev);
        return;
      }
      if (key === "Delete") {
        if (e.repeat) return;
        e.preventDefault();
        executeHideFullscreenImage();
        return;
      }
      
      if (key === "Escape" || key === "Backspace" || key === "Enter") {
        if (e.repeat) return;
        if (key === "Escape" && isPromptModalOpen) {
          e.preventDefault();
          setIsPromptModalOpen(false);
          return;
        }
        e.preventDefault();
        setIsFullscreen(false);
        return;
      }

      const getDragBounds = () => {
        let mX = 0;
        let mY = 0;
        const cw = (isPortraitMode ? window.innerHeight : window.innerWidth);
        const ch = (isPortraitMode ? window.innerWidth : window.innerHeight);
        if (imgDims.w > 0 && imgDims.h > 0) {
          const aspectImg = imgDims.w / imgDims.h;
          const aspectScreen = cw / ch;
          const renderedW = aspectImg > aspectScreen ? cw : ch * aspectImg;
          const renderedH = aspectImg > aspectScreen ? cw / aspectImg : ch;
          const rotW = Math.abs(fullscreenRotation % 180) === 90 ? renderedH : renderedW;
          const rotH = Math.abs(fullscreenRotation % 180) === 90 ? renderedW : renderedH;
          mX = Math.max(0, (rotW * fullscreenScale - cw) / 2);
          mY = Math.max(0, (rotH * fullscreenScale - ch) / 2);
        }
        return { mX, mY };
      };

      const panX = (delta: number) => {
        if (fullscreenScale <= 1) return;
        const { mX } = getDragBounds();
        const newX = Math.max(-mX, Math.min(mX, imgX.get() + delta));
        imgControls.start({ x: newX, transition: { duration: 0.05, ease: "linear" } });
      };
      
      const panY = (delta: number) => {
        if (fullscreenScale <= 1) return;
        const { mY } = getDragBounds();
        const newY = Math.max(-mY, Math.min(mY, imgY.get() + delta));
        imgControls.start({ y: newY, transition: { duration: 0.05, ease: "linear" } });
      };

      let isNext = key === "ArrowRight";
      let isPrev = key === "ArrowLeft";
      let isPanRight = code === "Numpad6" || key === "6";
      let isPanLeft = code === "Numpad4" || key === "4";
      let isPanUp = key === "ArrowUp" || code === "Numpad8" || key === "8";
      let isPanDown = key === "ArrowDown" || code === "Numpad2" || key === "2";

      if (portraitMode === "left") {
        isPanRight = key === "ArrowDown" || code === "Numpad2" || key === "2";
        isPanLeft = key === "ArrowUp" || code === "Numpad8" || key === "8";
        isPanUp = code === "Numpad4" || key === "4";
        isPanDown = code === "Numpad6" || key === "6";
      } else if (portraitMode === "right") {
        isPanRight = key === "ArrowUp" || code === "Numpad8" || key === "8";
        isPanLeft = key === "ArrowDown" || code === "Numpad2" || key === "2";
        isPanUp = code === "Numpad6" || key === "6";
        isPanDown = code === "Numpad4" || key === "4";
      }

      if (key === "ArrowDown" && e.shiftKey) {
        e.preventDefault();
        goToNextDataset();
        return;
      } else if (key === "ArrowUp" && e.shiftKey) {
        e.preventDefault();
        goToPrevDataset();
        return;
      }

      if (isNext) {
        e.preventDefault();
        goToNextImage();
      } else if (isPrev) {
        e.preventDefault();
        goToPrevImage();
      } else if (isPanRight) {
        e.preventDefault();
        if (portraitMode === "left") panY(20);
        else if (portraitMode === "right") panY(-20);
        else panX(-20);
      } else if (isPanLeft) {
        e.preventDefault();
        if (portraitMode === "left") panY(-20);
        else if (portraitMode === "right") panY(20);
        else panX(20);
      } else if (isPanUp) {
        e.preventDefault();
        if (portraitMode === "left") panX(20);
        else if (portraitMode === "right") panX(-20);
        else panY(20);
      } else if (isPanDown) {
        e.preventDefault();
        if (portraitMode === "left") panX(-20);
        else if (portraitMode === "right") panX(20);
        else panY(-20);
      } else if (e.key === "+" || e.code === "NumpadAdd") {
        e.preventDefault();
        if (!e.repeat) startZoomIn();
      } else if (e.key === "-" || e.code === "NumpadSubtract") {
        e.preventDefault();
        if (!e.repeat) startZoomOut();
      }
    };
    
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "r" || e.key === "R" || e.code === "Numpad0" || e.key === "0") {
        e.preventDefault();
        handleKeyRUp();
        return;
      }
      if (e.key === "Shift") {
        if (shiftOnlyPressed) {
          shiftOnlyPressed = false;
          if (!isFullscreen) {
            setArrowKeyMode((prev) => {
              const next = prev === "SPEED" ? "NAVIGATE" : "SPEED";
              const label = next === "SPEED"
                ? (language === "JP" ? "左右キー機能: 速度調整 (←/→)" : "Arrow keys: SPEED CONTROL")
                : (language === "JP" ? "左右キー機能: 画像選択 (←/→)" : "Arrow keys: IMAGE SELECT");
              showNotification(label);
              triggerWheelHud(autoScrollDirRef.current, autoScrollPxPerSecRef.current);
              return next;
            });
          }
        }
      }
      if (e.key === "+" || e.code === "NumpadAdd" || e.key === "-" || e.code === "NumpadSubtract") {
        stopZooming();
      }
    };
    
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

  return () => {
    window.removeEventListener("keydown", handleKeyDown);
    window.removeEventListener("keyup", handleKeyUp);
  };
  }, [
    isFullscreen,
    goToNextImage,
    goToPrevImage,
    goToNextDataset,
    goToPrevDataset,
    imgControls,
    fullscreenScale,
    fullscreenRotation,
    imgDims,
    imgX,
    imgY,
    isAppFullscreen,
    portraitMode,
    handleToggleZoomFill,
    startZoomIn,
    startZoomOut,
    stopZooming,
    handleKeyRDown,
    handleKeyRUp,
    isPromptModalOpen,
  ]);

  const handleDownloadImage = (image: ImageRecord) => {
    const url = URL.createObjectURL(image.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = image.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 100);
  };

  const externalDragBlobUrlRef = React.useRef<string | null>(null);
  const externalDragRevokeTimerRef = React.useRef<number | null>(null);

  const handleExternalImageDragStart = (
    e: React.DragEvent<HTMLElement>,
    image: LoadedImage,
  ) => {
    if (!e.dataTransfer) return;

    if (externalDragRevokeTimerRef.current !== null) {
      window.clearTimeout(externalDragRevokeTimerRef.current);
      externalDragRevokeTimerRef.current = null;
    }
    if (externalDragBlobUrlRef.current) {
      URL.revokeObjectURL(externalDragBlobUrlRef.current);
      externalDragBlobUrlRef.current = null;
    }

    const mimeType =
      image.type || image.data?.type || "application/octet-stream";

    // DownloadURL uses ':' as delimiter; also strip characters invalid in Windows filenames
    let safeFileName = (image.name || "image")
      .replace(/[:/\\*?"<>|\r\n]+/g, "_")
      .trim();
    if (!safeFileName) safeFileName = "image";

    if (!/\.[a-z0-9]{2,5}$/i.test(safeFileName)) {
      const extMap: Record<string, string> = {
        "image/png": ".png",
        "image/jpeg": ".jpg",
        "image/webp": ".webp",
        "image/gif": ".gif",
        "image/avif": ".avif",
        "image/bmp": ".bmp",
        "image/svg+xml": ".svg",
      };
      const fallbackExt = extMap[mimeType.toLowerCase()] || "";
      if (fallbackExt) safeFileName += fallbackExt;
    }

    let dragUrl = image.url;
    if (image.data) {
      dragUrl = URL.createObjectURL(image.data);
      externalDragBlobUrlRef.current = dragUrl;
    }

    e.dataTransfer.effectAllowed = "copy";
    if (dragUrl) {
      // Chromium DownloadURL payload: "<mime>:<filename>:<url>" (preserves original raw PNG/prompt metadata)
      e.dataTransfer.setData(
        "DownloadURL",
        `${mimeType}:${safeFileName}:${dragUrl}`,
      );
    }
  };

  const handleExternalImageDragEnd = () => {
    const urlToRevoke = externalDragBlobUrlRef.current;
    if (!urlToRevoke) return;
    externalDragRevokeTimerRef.current = window.setTimeout(() => {
      URL.revokeObjectURL(urlToRevoke);
      if (externalDragBlobUrlRef.current === urlToRevoke) {
        externalDragBlobUrlRef.current = null;
      }
      externalDragRevokeTimerRef.current = null;
    }, 15000);
  };

  useEffect(() => {
    return () => {
      if (externalDragRevokeTimerRef.current !== null) {
        window.clearTimeout(externalDragRevokeTimerRef.current);
      }
      if (externalDragBlobUrlRef.current) {
        URL.revokeObjectURL(externalDragBlobUrlRef.current);
      }
    };
  }, []);

  const handleDownloadSelected = async () => {
    const selected = images.filter(img => selectedImageIds.has(img.id));
    if (selected.length === 0) return;
    
    if (selected.length === 1) {
      handleDownloadImage(selected[0]);
      return;
    }

    const zip = new JSZip();
    selected.forEach(img => {
      zip.file(img.name, img.data);
    });

    const blob = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    
    const ds = datasets.find(d => d.id === activeDatasetId);
    a.download = ds ? `${ds.name}.zip` : "download.zip";
    
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 100);
  };

  const handleClear = () => {
    setShowClearAllModal(true);
  };

  const confirmClearAll = async () => {
    await clearAll();
    await loadDatasets();
    setImages([]);
    setSelectedImage(null);
    setShowClearAllModal(false);
  };

  const handleFilesDrop = async (e: React.DragEvent | DragEvent, forceNewDataset: boolean) => {
    e.preventDefault();
    e.stopPropagation();
    setDragTarget(null);
    setMainDragTarget(null);
    setIsMainDragging(false);
    mainDragCounterRef.current = 0;
    
    if (e.dataTransfer && e.dataTransfer.items) {
      setIsReadingDirectory(true);
      const { files, folderNames } = await getFilesFromDataTransferItems(e.dataTransfer.items as any);
      setIsReadingDirectory(false);
      
      if (files.length === 0) return;
      
      let targetDatasetId = activeDatasetId;
      
      if (forceNewDataset || !targetDatasetId || targetDatasetId === "all") {
        const dsName = folderNames.length > 0 ? folderNames[0] : "NEW DATASET";
        const ds = await createDataset(dsName.toUpperCase());
        // カオルさまのご指定: D&Dによる新規作成時は常にルート直下に作成
        targetDatasetId = ds.id;
        setActiveDatasetId(ds.id);
        setActiveCategoryId(null);
        setIsCategoryImagesView(false);
        await loadDatasets();
      }
      
      if (targetDatasetId && targetDatasetId !== "all") {
        await processFiles(files, targetDatasetId, forceNewDataset || !activeDatasetId || activeDatasetId === "all");
      }
    } else if (e.dataTransfer && e.dataTransfer.files) {
      if (forceNewDataset || !activeDatasetId || activeDatasetId === "all") {
         const ds = await createDataset("NEW DATASET");
         // カオルさまのご指定: D&Dによる新規作成時は常にルート直下に作成
         setActiveDatasetId(ds.id);
         setActiveCategoryId(null);
         setIsCategoryImagesView(false);
         await loadDatasets();
         await processFiles(e.dataTransfer.files, ds.id, true);
      } else {
         await processFiles(e.dataTransfer.files, activeDatasetId);
      }
    }
  };

  // Global drag prevention: Prevent browser from opening dropped files, restricting D&D exclusively to dedicated sidebar drop zones
  useEffect(() => {
    const preventDefault = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };

    window.addEventListener("dragenter", preventDefault);
    window.addEventListener("dragleave", preventDefault);
    window.addEventListener("dragover", preventDefault);
    window.addEventListener("drop", preventDefault);

    return () => {
      window.removeEventListener("dragenter", preventDefault);
      window.removeEventListener("dragleave", preventDefault);
      window.removeEventListener("dragover", preventDefault);
      window.removeEventListener("drop", preventDefault);
    };
  }, []);

  const cW = typeof window !== "undefined" ? (isPortraitMode ? window.innerHeight : window.innerWidth) : 1000;
  const cH = typeof window !== "undefined" ? (isPortraitMode ? window.innerWidth : window.innerHeight) : 1000;
  let maxDragX = 0;
  let maxDragY = 0;

  if (imgDims.w > 0 && imgDims.h > 0) {
    const aspectImg = imgDims.w / imgDims.h;
    const aspectScreen = cW / cH;
    let renderedW, renderedH;
    if (aspectImg > aspectScreen) {
      renderedW = cW;
      renderedH = cW / aspectImg;
    } else {
      renderedH = cH;
      renderedW = cH * aspectImg;
    }
    const scaledW = renderedW * fullscreenScale;
    const scaledH = renderedH * fullscreenScale;
    const rotW = Math.abs(fullscreenRotation % 180) === 90 ? scaledH : scaledW;
    const rotH = Math.abs(fullscreenRotation % 180) === 90 ? scaledW : scaledH;
    maxDragX = Math.max(0, (rotW - cW) / 2);
    maxDragY = Math.max(0, (rotH - cH) / 2);
  }

  const getCanvasBgClass = (imgBg?: "black" | "white" | "checkerboard") => {
    if (canvasBg === "theme") {
      // 透過マーク・ロゴ（checkerboard）の場合のみ、黒テーマ等で黒ロゴが消えないよう白背景 (bg-white) を適用
      if (imgBg === "checkerboard") {
        return "bg-white";
      }
      // 通常の長方形写真・イラスト画像は、画像ごとの明暗解析で混在せず選択テーマ背景色で100%完全統一！
      const curTheme = theme.toUpperCase();
      if (curTheme === "WHITE" || curTheme === "LIGHT" || curTheme === "PAPER" || curTheme === "LIGHT_GRAY" || curTheme === "GRAY") {
        return "bg-white"; // WHITE・LIGHT・PAPER・LIGHT_GRAY・GRAY時は白 (White)
      }
      if (curTheme === "NAVY") {
        return "bg-[#080c14]"; // NAVY時は落ち着いたダークネイビー
      }
      if (curTheme === "RED") {
        return "bg-[#100505]"; // RED時は落ち着いた深紅黒
      }
      if (curTheme === "BLACK") {
        return "bg-[#0e1013]"; // BLACK時はチャコールブラック
      }
      if (curTheme === "TRUE_BLACK") {
        return "bg-black"; // TRUE_BLACK時は完全なピュアブラック
      }
      if (curTheme === "BROWN") {
        return "bg-[#1a1614]"; // BROWN時はダークブラウン
      }
      if (curTheme === "PINK") {
        return "bg-[#1a1215]"; // PINK時はダークピンク
      }
      if (curTheme === "MOCHA") {
        return "bg-[#f8ede2]"; // MOCHA時は明るいウォームモカベージュ
      }
      if (curTheme === "OLIVE") {
        return "bg-[#12160d]"; // OLIVE時はダークオリーブ
      }
      return "bg-root-bg";
    }
    if (canvasBg === "auto") {
      // AUTOモード: 画像個別の自動解析結果 (white / checkerboard -> bg-white, black -> bg-black) をそのまま個別適用
      if (imgBg === "white" || imgBg === "checkerboard") return "bg-white";
      if (imgBg === "black") return "bg-black";
      return "bg-root-bg";
    }
    if (canvasBg === "black") return "bg-black";
    if (canvasBg === "white") return "bg-white";
    if (canvasBg === "checker") return "bg-checkerboard";
    return "";
  };

  const isFullscreenDarkText = (() => {
    if (canvasBg === "theme") {
      if (selectedImage?.autoBg === "checkerboard") return true;
      const curTheme = theme.toUpperCase();
      return curTheme === "WHITE" || curTheme === "LIGHT" || curTheme === "PAPER" || curTheme === "MOCHA" || curTheme === "LIGHT_GRAY" || curTheme === "GRAY";
    }
    if (canvasBg === "auto") {
      return selectedImage?.autoBg === "white" || selectedImage?.autoBg === "checkerboard";
    }
    return canvasBg === "white" || canvasBg === "checker";
  })();

  const renderImageCard = (
    img: LoadedImage,
    i: number,
    isSelected: boolean,
    isMultiSelected: boolean,
  ) => {
    const currentDs = datasets.find(d => d.id === activeDatasetId);
    const isCover = currentDs?.coverImageId === img.id;
    const imgFavSlots = getImageFavoriteSlots(img);
    const isInMainFav = Boolean(
      favoriteDatasetId &&
        ((activeDatasetId && activeDatasetId === favoriteDatasetId) || imgFavSlots.has(favoriteDatasetId))
    );
    const isFavorited = isInMainFav || imgFavSlots.size > 0;
    const isFavoriteDatasetView = Boolean(
      activeDatasetId && favoriteDatasetIds.includes(activeDatasetId)
    );
    const showOriginButton =
      !isSelectionMode && (isFavoriteDatasetView || Boolean((img as any).originalDatasetId));

    const isCardRotating = activeRotatingScatterId === img.id;

    return (
      <motion.div
        id={`image-card-${img.id}`}
        key={img.id}
        data-id={img.id}
        layout={false}
        drag={viewMode === "free" && !isFullscreen && !isCardRotating}
        dragConstraints={viewMode === "free" && !isFullscreen && !isCardRotating ? scatterContainerRef : false}
        dragElastic={0}
        dragMomentum={false}
        onDragStart={() => {
          if (isFullscreen || isRotatingScatterRef.current || activeRotatingScatterId) return;
          suppressNextClickRef.current = true;
          setActiveScatterDragId(img.id);
          setLastDraggedImageId(img.id);
        }}
        onDragEnd={(event, info) => {
          setActiveScatterDragId(null);
          setTimeout(() => {
            suppressNextClickRef.current = false;
          }, 200);
          if (isRotatingScatterRef.current || activeRotatingScatterId === img.id) {
            return; // 回転操作終了時の座標誤計算（すっ飛んでいく現象）を完全に防ぐ！
          }
          if (viewMode === "free" && containerWidth > 0 && containerHeight > 0) {
            const deltaXPercent = (info.offset.x / containerWidth) * 100;
            const deltaYPercent = (info.offset.y / containerHeight) * 100;
            const newX = Math.max(-45, Math.min(45, img.randomX + deltaXPercent));
            const newY = Math.max(-45, Math.min(45, img.randomY + deltaYPercent));
            setImages((prev) =>
              prev.map((item) =>
                item.id === img.id ? { ...item, randomX: newX, randomY: newY } : item
              )
            );
          }
        }}
        whileDrag={
          viewMode === "free" && !isFullscreen && !isCardRotating
            ? {
                scale: 1.05,
                zIndex: 250,
                boxShadow: "0 20px 40px rgba(0,0,0,0.6)",
              }
            : undefined
        }
        whileHover={
          viewMode === "free" && !isFullscreen && !isCardRotating ? { scale: 1.02, zIndex: 150 } : {}
        }
        initial={
          viewMode === "free"
            ? {
                opacity: 0,
                scale: 0.8,
                x: (img.randomX * containerWidth) / 100,
                y: (img.randomY * containerHeight) / 100,
                rotate: img.randomRotation,
              }
            : { opacity: 0, scale: 0.8 }
        }
        animate={
          viewMode === "free"
            ? {
                opacity:
                  isSelectionMode && selectedImageIds.size > 0 && !isMultiSelected
                    ? 0.8
                    : 1,
                scale: 1,
                x: (img.randomX * containerWidth) / 100,
                y: (img.randomY * containerHeight) / 100,
                rotate: img.randomRotation,
              }
            : {
                opacity:
                  isSelectionMode && selectedImageIds.size > 0 && !isMultiSelected
                    ? 0.8
                    : 1,
                scale: 1,
                x: 0,
                y: 0,
                rotate: 0,
              }
        }
        transition={{
          layout: {
            type: "tween",
            ease: "circOut",
            duration: 0.3,
          },
          opacity: {
            duration: 0.1,
            delay: isSelectionMode
              ? 0
              : Math.min(i * 0.015, 1.0),
          },
          scale: {
            type: "tween",
            ease: "circOut",
            duration: 0.2,
            delay: isSelectionMode
              ? 0
              : Math.min(i * 0.015, 1.0),
          },
          rotate: isCardRotating ? { duration: 0 } : undefined,
        }}
      onClick={(e) => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        if (autoScrollDirRef.current !== null) {
          setAutoScrollDir(null);
          return;
        }
        if (isSelectionMode) {
          const next = new Set(selectedImageIds);
          
          if (e.shiftKey && lastSelectedIdx !== null) {
            const start = Math.min(lastSelectedIdx, i);
            const end = Math.max(lastSelectedIdx, i);
            for (let idx = start; idx <= end; idx++) {
              next.add(sortedImages[idx].id);
            }
          } else {
            if (next.has(img.id)) next.delete(img.id);
            else next.add(img.id);
          }
          
          setSelectedImageIds(next);
          if (!e.shiftKey || lastSelectedIdx === null) {
            setLastSelectedIdx(i);
          }
        } else {
          setSelectedImage(img);
          if (openAction === "click") {
            setActiveScatterDragId(null);
            setHoveredImageId(null);
            setLastDraggedImageId(null);
            suppressNextClickRef.current = false;
            setIsFullscreen(true);
          } else {
            const container = scrollContainerRef.current;
            const el = document.getElementById(`image-card-${img.id}`);
            if (el && container && viewMode !== "free") {
              el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
              scaleAnchorRef.current = {
                id: img.id,
                targetOffsetY: container.getBoundingClientRect().height / 2,
                isTop: false,
                isBottom: false,
              };
            }
          }
        }
      }}
      onMouseEnter={() => {
        setHoveredImageId(img.id);
        lastNavSourceRef.current = "mouse";
      }}
      onMouseMove={() => {
        if (lastNavSourceRef.current !== "mouse") {
          lastNavSourceRef.current = "mouse";
        }
        if (hoveredImageId !== img.id) {
          setHoveredImageId(img.id);
        }
      }}
      onMouseLeave={() => {
        setHoveredImageId((prev) => (prev === img.id ? null : prev));
        setLastDraggedImageId((prev) => (prev === img.id ? null : prev));
      }}
      onWheel={(e) => {
        if (viewMode === "free") {
          e.preventDefault();
          e.stopPropagation();
          let delta = e.deltaY;
          if (wheelInvertRef.current) {
            delta = -delta;
          }
          if (Math.abs(delta) < 1) return;
          const change = delta > 0 ? -0.1 : 0.1;
          handleIndividualWheelScale(img.id, change);
        }
      }}
      onDoubleClick={() => {
        if (suppressNextClickRef.current || isSelectionMode) return;
        setSelectedImage(img);
        if (openAction === "dblclick" || viewMode === "free") {
          setActiveScatterDragId(null);
          setHoveredImageId(null);
          setLastDraggedImageId(null);
          suppressNextClickRef.current = false;
          setIsFullscreen(true);
        }
      }}
      className={cn(
        "cursor-pointer overflow-hidden min-w-0 min-h-0 relative transition-colors rounded-none group",
        isSelectionMode && sortField === "custom" && (viewMode === "grid-sq" || viewMode === "grid-un" || viewMode === "list") && "image-sort-handle cursor-grab active:cursor-grabbing",
        viewMode === "free" || isFramelessMode ? "bg-transparent border-none" : "bg-panel-bg border",
        isSelected || isMultiSelected
          ? "border-2 border-accent ring-2 ring-accent/60 ring-offset-1 ring-offset-panel-bg shadow-[0_0_18px_var(--color-accent-glow)] z-10 scale-[1.01]"
          : viewMode === "free"
          ? "border-none shadow-2xl z-0"
          : isFramelessMode
          ? "border-none z-0"
          : "border border-panel-border hover:border-text-secondary z-0",
        viewMode === "grid-ma" && "w-full",
        viewMode === "grid-sq" &&
          "w-full aspect-square flex items-center justify-center",
        viewMode === "grid-un" &&
          "w-full flex items-center justify-center",
        viewMode === "free" && "absolute shadow-2xl",
        viewMode === "list" &&
          "w-full flex items-center shrink-0 group/listitem",
      )}
      style={
        viewMode === "free"
          ? (() => {
              const customFactor = individualScales[img.id] ?? 1.0;
              const scaledBase = Math.round(itemScale * customFactor);

              let freeW = scaledBase;
              let freeH = scaledBase;
              if (scatterAspectMode === "natural") {
                const imgW = img.width && img.height ? img.width : 1;
                const imgH = img.width && img.height ? img.height : 1;
                const aspect = imgW / imgH;
                if (aspect >= 1) {
                  // 横長・長方形
                  freeW = scaledBase;
                  freeH = Math.max(24, Math.round(scaledBase / aspect));
                } else {
                  // 縦長・長方形
                  freeH = scaledBase;
                  freeW = Math.max(24, Math.round(scaledBase * aspect));
                }
              }

              const isHovered = hoveredImageId === img.id;
              const isDraggingThis = activeScatterDragId === img.id;
              const isLastDraggedThis = lastDraggedImageId === img.id;

              let zIndexVal = 1;
              if (isDraggingThis) {
                zIndexVal = 250;
              } else if (isHovered || isLastDraggedThis) {
                zIndexVal = 150; // マウスカーソルが離れるまでは最前面(zIndex: 150)を死守！
              } else if (isSelected) {
                zIndexVal = 50;
              }

              return {
                opacity: img.isHidden ? 0.4 : 1,
                width: freeW,
                height: freeH,
                left: `50%`,
                top: `50%`,
                marginLeft: `-${freeW / 2}px`,
                marginTop: `-${freeH / 2}px`,
                zIndex: zIndexVal,
              };
            })()
          : viewMode === "list"
            ? {
                height: "auto",
                width: "100%",
                zIndex: isSelected ? 50 : 1,
                padding: gridGap === 0 ? "0px 8px" : `${Math.min(12, Math.round(gridGap / 2))}px ${Math.max(8, Math.min(16, gridGap))}px`,
              }
            : viewMode === "grid-ma"
              ? {
                  width: "100%",
                  height: "auto",
                  zIndex: isSelected ? 50 : 1,
                }
              : viewMode === "grid-un"
                ? {
                    opacity: img.isHidden ? 0.4 : 1,
                    width: "100%",
                    height: "auto",
                    aspectRatio: String(uniformActiveAspect),
                    zIndex: isSelected ? 50 : 1,
                  }
                : { opacity: img.isHidden ? 0.4 : 1,
                    width: "100%",
                    height: "auto",
                    zIndex: isSelected ? 50 : 1,
                  }
      }
    >
      {viewMode === "list" ? (
        <>
          {(() => {
            // Masonry同様にスライダー最大（750px）まで巨大化対応。
            // 右側のメタデータ領域（最低200px確保）に合わせて画面幅内で限界までデカく拡大
            const maxBoxLimit = typeof containerWidth === "number" && containerWidth > 320
              ? Math.max(60, Math.min(itemScale, containerWidth - 200))
              : itemScale;
            const boxSize = Math.max(40, maxBoxLimit);

            return (
              <div
                className="shrink-0 border border-panel-border overflow-hidden flex items-center justify-center bg-panel-bg transition-colors"
                style={{
                  width: `${boxSize}px`,
                  height: `${boxSize}px`,
                }}
              >
                <div
                  className={cn(
                    "relative flex items-center justify-center w-full h-full p-1",
                    getCanvasBgClass(img.autoBg),
                  )}
                >
                  <img
                    src={img.url}
                    draggable={false}
                    className="max-w-full max-h-full object-contain block mx-auto my-auto"
                  />
                </div>
              </div>
            );
          })()}
          <div
            className="flex-1 min-w-0 flex flex-col justify-center group/name transition-colors rounded hover:bg-panel-border/30 h-full"
            style={{
              marginLeft: gridGap === 0 ? "8px" : `${Math.max(8, Math.min(16, gridGap))}px`,
              paddingLeft: "8px",
              paddingRight: "8px",
            }}
          >
            <div className="flex items-center justify-between w-full">
              <span className="font-mono text-sm text-text-primary truncate block pr-2">{img.name}</span>
              <div className="flex items-center gap-1 shrink-0">
                {datasets.find(d => d.id === activeDatasetId)?.coverImageId === img.id ? (
                  <span className="flex items-center gap-1 bg-amber-500/90 text-black font-bold font-mono text-[9px] px-1.5 py-0.5 rounded shadow-xs">
                    <Bookmark size={10} className="fill-black" /> COVER
                  </span>
                ) : (
                  activeDatasetId && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        if (activeDatasetId) handleSetAsCover(activeDatasetId, img);
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="text-text-muted hover:text-amber-400 transition-colors opacity-0 group-hover/name:opacity-100 px-1 py-0.5 flex items-center gap-1 font-mono text-[9px] rounded hover:bg-panel-border/50"
                      title={t("Set as list cover thumbnail", "この画像をリストのカバー画像に設定")}
                    >
                      <Bookmark size={12} /> COVER
                    </button>
                  )
                )}
                {/* Favorite Star & Multi-Slot Split Picker in List View */}
                {favoriteDatasetId && (
                  <div
                    className={cn(
                      "inline-flex items-center h-5 rounded border transition-opacity shrink-0 overflow-hidden",
                      favPickerTarget?.image.id === img.id
                        ? "border-accent bg-accent/10 opacity-100"
                        : isFavorited
                        ? "border-panel-border/80 bg-panel-bg/60 opacity-90 hover:opacity-100"
                        : "border-panel-border/50 bg-panel-bg/40 opacity-30 group-hover/name:opacity-90"
                    )}
                  >
                    {activeDatasetId !== favoriteDatasetId && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFavoriteImage(img);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className={cn(
                          "h-full px-1.5 flex items-center justify-center gap-0.5 transition-colors cursor-pointer",
                          isInMainFav
                            ? "text-text-primary hover:bg-panel-border/40"
                            : isFavorited
                            ? "text-text-secondary hover:text-text-primary hover:bg-panel-border/40"
                            : "text-text-muted hover:text-text-primary hover:bg-panel-border/40"
                        )}
                        title={
                          isInMainFav
                            ? t("Remove from Main Favorite", "メインお気に入りから解除")
                            : t("Add to Main Favorite (1-click)", "メインお気に入りに追加（ワンクリック）")
                        }
                      >
                        <Star
                          size={11}
                          strokeWidth={1.6}
                          fill={isInMainFav ? "currentColor" : "none"}
                          className="text-current"
                        />
                        {imgFavSlots.size > 0 && (
                          <span className="text-[9px] font-mono tabular-nums text-text-muted leading-none">
                            {imgFavSlots.size}
                          </span>
                        )}
                      </button>
                    )}
                    {activeDatasetId !== favoriteDatasetId && favoriteDatasetIds.length > 0 && (
                      <div className="w-px h-3 bg-panel-border/70 shrink-0" />
                    )}
                    {favoriteDatasetIds.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openImageFavPicker(img, e.currentTarget);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className={cn(
                          "fav-picker-trigger w-4 h-full flex items-center justify-center transition-colors cursor-pointer",
                          favPickerTarget?.image.id === img.id
                            ? "text-accent bg-accent/15"
                            : "text-text-muted hover:text-text-primary hover:bg-panel-border/40"
                        )}
                        title={t("Select Favorite Folders (Multiple allowed)", "登録先お気に入りフォルダーを選択（複数重複可）")}
                      >
                        {favPickerTarget?.image.id === img.id ? (
                          <ChevronUp size={11} />
                        ) : (
                          <ChevronDown size={11} />
                        )}
                      </button>
                    )}
                  </div>
                )}

                {showOriginButton && (
                  <button
                    onClick={(e) => handleJumpToOriginalLocation(img, e)}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="p-1 flex items-center justify-center text-text-muted hover:text-white transition-opacity flex-shrink-0 opacity-0 group-hover/name:opacity-100 cursor-pointer"
                    title={t("Jump to original dataset/folder location", "この画像が本来入っている元のフォルダー（データセット）の場所へジャンプ")}
                  >
                    <RotateCcw size={12} strokeWidth={1.8} />
                  </button>
                )}
                <button
                  onClick={(e) => handleRenameFileClick(e, img.id, img.name)}
                  onDoubleClick={(e) => e.stopPropagation()}
                  className="text-text-muted hover:text-accent transition-colors flex-shrink-0 opacity-0 group-hover/name:opacity-100 px-2 flex items-center justify-center cursor-pointer"
                  title="RENAME FILE"
                >
                  <Edit2 size={14} />
                </button>
              </div>
            </div>
          </div>
          <div className="font-mono text-sm text-text-muted w-24 text-right shrink-0">
            {formatBytes(img.size)}
          </div>
        </>
      ) : (
        <div
          className={cn(
            "w-full relative flex items-center justify-center group overflow-hidden",
            viewMode === "free" ? "bg-transparent h-full" : "bg-panel-bg",
            (viewMode === "grid-sq" || viewMode === "grid-un") && "h-full",
          )}
        >
          <div
            className={cn(
              "relative flex items-center justify-center w-full h-full transition-transform duration-500 will-change-transform group-hover:scale-105",
              viewMode === "free" ? "bg-transparent" : getCanvasBgClass(img.autoBg),
            )}
          >
            <img
              src={img.url}
              draggable={false}
              onLoad={(e) => {
                const nw = e.currentTarget.naturalWidth;
                const nh = e.currentTarget.naturalHeight;
                if (nw > 0 && nh > 0 && (!img.hasDimensions || !img.width || !img.height || img.width !== nw || img.height !== nh)) {
                  setImages((prev) =>
                    prev.map((item) =>
                      item.id === img.id ? { ...item, width: nw, height: nh, hasDimensions: true } : item
                    )
                  );
                  queueDimensionPersist(img.id, nw, nh);
                }
              }}
              style={
                viewMode === "grid-un"
                  ? { objectPosition: uniformCropObjectPosition }
                  : undefined
              }
              className={cn(
                "block",
                viewMode === "free"
                  ? (scatterAspectMode === "square" ? "w-full h-full object-cover" : "w-full h-full object-fill")
                  : viewMode === "grid-un"
                  ? "w-full h-full object-cover"
                  : viewMode === "grid-sq"
                  ? "max-w-full max-h-full object-contain"
                  : "w-full h-auto",
              )}
            />
          </div>
          <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
        </div>
      )}

      {/* Top-Right Action Controls on Image Cards (Favorite Split Button, Origin Jump, Secret) */}
      {!isSelectionMode && viewMode !== "list" && (
        <div className="absolute top-2 right-2 z-20 flex items-center gap-1">
          {favoriteDatasetId &&
            (activeDatasetId !== favoriteDatasetId || favoriteDatasetIds.length > 1) && (
              <div
                className={cn(
                  "inline-flex items-center h-6 rounded backdrop-blur-xs border shadow-xs overflow-hidden transition-all duration-150",
                  favPickerTarget?.image.id === img.id
                    ? "bg-black/75 border-white/60 text-white opacity-100"
                    : isInMainFav
                    ? "bg-black/55 border-white/40 text-white opacity-90 hover:opacity-100"
                    : isFavorited
                    ? "bg-black/45 border-white/25 text-white/85 opacity-85 hover:opacity-100"
                    : "bg-black/30 border-white/15 hover:border-white/35 text-white/55 hover:text-white opacity-25 group-hover:opacity-90"
                )}
              >
                {activeDatasetId !== favoriteDatasetId && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleFavoriteImage(img);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="h-full min-w-[24px] px-1.5 flex items-center justify-center gap-0.5 hover:bg-white/10 transition-colors cursor-pointer select-none"
                    title={
                      isInMainFav
                        ? t("Remove from Main Favorite", "メインお気に入りから解除")
                        : t("Add to Main Favorite (1-click)", "メインお気に入りに追加（ワンクリック）")
                    }
                  >
                    <Star
                      size={11}
                      strokeWidth={1.6}
                      fill={isInMainFav ? "currentColor" : "none"}
                      className="text-current"
                    />
                    {imgFavSlots.size > (isInMainFav ? 1 : 0) && (
                      <span className="text-[9px] font-mono font-bold tabular-nums leading-none">
                        {imgFavSlots.size}
                      </span>
                    )}
                  </button>
                )}

                {activeDatasetId !== favoriteDatasetId && favoriteDatasetIds.length > 0 && (
                  <div className="w-px h-3.5 bg-white/20 shrink-0" />
                )}

                {favoriteDatasetIds.length > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openImageFavPicker(img, e.currentTarget);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className={cn(
                      "fav-picker-trigger w-5 h-full flex items-center justify-center transition-colors cursor-pointer select-none",
                      favPickerTarget?.image.id === img.id
                        ? "bg-white text-black"
                        : "hover:bg-white/15 text-white/75 hover:text-white"
                    )}
                    title={t("Select Favorite Folders (Multiple allowed)", "お気に入り先を選択（複数重複登録可）")}
                  >
                    {favPickerTarget?.image.id === img.id ? (
                      <ChevronUp size={11} />
                    ) : (
                      <ChevronDown size={11} />
                    )}
                  </button>
                )}
              </div>
            )}

          {showOriginButton && (
            <button
              type="button"
              onClick={(e) => handleJumpToOriginalLocation(img, e)}
              onDoubleClick={(e) => e.stopPropagation()}
              className="w-6 h-6 flex items-center justify-center rounded transition-all duration-150 backdrop-blur-xs cursor-pointer select-none bg-black/35 hover:bg-black/65 border border-white/20 text-white/75 hover:text-white opacity-0 group-hover:opacity-100 shadow-sm"
              title={t("Jump to original dataset/folder location", "この画像が本来入っている元のフォルダー（データセット）の場所へジャンプ")}
            >
              <RotateCcw size={12} strokeWidth={1.8} />
            </button>
          )}

          {img.isHidden && (
            <div
              className="pointer-events-none text-amber-500/80 bg-root-bg/80 rounded p-0.5 backdrop-blur-sm"
              title="Secret"
            >
              <EyeOff size={15} />
            </div>
          )}
        </div>
      )}

      {/* Cover Image Indicator */}
      {isCover && (() => {
        const currentPos = currentDs?.coverImagePosition || "top";
        const posLabel = currentPos === "center" ? "MID" : currentPos === "bottom" ? "BTM" : "TOP";
        return (
          <div
            className="absolute top-2 left-2 z-20 flex items-center gap-1 bg-amber-500/95 text-black font-bold font-mono text-[9px] px-1.5 py-0.5 rounded shadow-[0_2px_8px_rgba(0,0,0,0.5)] backdrop-blur-xs tracking-wider select-none"
            title={t("Cover Image: Click to cycle crop position (TOP -> CENTER -> BOTTOM)", "カバー画像: クリックでトリミング位置切替（上部 -> 中央 -> 下部）")}
            onClick={(e) => {
              e.stopPropagation();
              if (activeDatasetId) handleCycleCoverPosition(activeDatasetId, e);
            }}
          >
            <Bookmark size={11} className="fill-black" />
            <span>COVER</span>
            <span className="bg-black/20 text-black px-1 rounded text-[8px] ml-0.5">{posLabel}</span>
          </div>
        );
      })()}

      {(isSelectionMode || viewMode === "list") && img.isHidden && (
        <div className="absolute top-2 right-2 z-20 pointer-events-none text-amber-500/80 bg-root-bg/80 rounded p-0.5 backdrop-blur-sm" title="Secret">
          <EyeOff size={16} />
        </div>
      )}
      {isSelectionMode && (
        <div
          className={cn(
            "absolute left-2 z-20 pointer-events-none transition-all",
            isCover ? "top-[34px]" : "top-2",
          )}
        >
          <div className={cn(
            "w-5 h-5 flex items-center justify-center transition-colors shadow-sm rounded-none border",
            isMultiSelected 
              ? "bg-accent border-accent text-root-bg" 
              : "bg-black/60 border-white/70"
          )}>
            {isMultiSelected && <Check size={14} strokeWidth={2.5} />}
          </div>
        </div>
      )}

      {/* Custom Sort Reorder Handle (カスタムソート時の並び替え用専用ハンドル: EDITモード時のみ表示。Masonry時は誤操作防止のため非表示) */}
      {isSelectionMode && sortField === "custom" && viewMode !== "free" && viewMode !== "grid-ma" && (
        <div
          className={cn(
            "image-sort-handle z-20 cursor-grab active:cursor-grabbing select-none transition-all flex items-center justify-center",
            viewMode === "list"
              ? "shrink-0 p-1.5 text-text-muted hover:text-accent rounded hover:bg-panel-border/50"
              : "absolute bottom-2 right-2 bg-black/80 hover:bg-accent text-text-muted hover:text-root-bg border border-panel-border/70 rounded-xs px-1.5 py-1 gap-1 shadow-md opacity-60 hover:opacity-100 group-hover:opacity-90 font-mono text-[9px] backdrop-blur-xs",
          )}
          title={t("Drag to reorder in Custom Sort", "ドラッグして並び替え（カスタムソート）")}
          onClick={(e) => e.stopPropagation()}
        >
          <GripVertical size={viewMode === "list" ? 16 : 11} />
          {viewMode !== "list" && <span className="font-bold tracking-wider text-[8px]">SORT</span>}
        </div>
      )}

      {/* SCATTER / FREE MODE ROTATION HANDLE (画像の中心軸ドラッグ回転ハンドル) */}
      {viewMode === "free" && !isSelectionMode && (
        <div
          onPointerDown={(e) => handleStartRotateScatterImage(e, img)}
          onClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            e.preventDefault();
            // ダブルクリックで角度を0度(正位置)にリセット
            setImages((prev) =>
              prev.map((item) => (item.id === img.id ? { ...item, randomRotation: 0 } : item))
            );
          }}
          className="absolute bottom-2 right-2 z-30 opacity-0 group-hover:opacity-100 transition-all duration-150 bg-black/80 hover:bg-accent text-white hover:text-black border border-white/20 hover:border-accent shadow-xl rounded-full w-7 h-7 flex items-center justify-center cursor-grab active:cursor-grabbing select-none backdrop-blur-xs hover:scale-110"
          title={t("Drag to rotate image around center (Double click to reset rotation)", "ドラッグで画像の中心を軸に回転（ダブルクリックで角度を0°にリセット）")}
        >
          <RotateCw size={13} className="stroke-[2.2]" />
        </div>
      )}
    </motion.div>
    );
  };

  return (
    <div
      className={cn(
        "h-screen w-screen flex flex-col box-border overflow-hidden select-none",
        isFramelessMode ? "p-0" : isHeaderVisible ? "p-4" : "p-2"
      )}
    >
      

      {/* Notification Toast */}
      <AnimatePresence>
        {notification && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            onClick={() => setNotification(null)}
            className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[110] bg-panel-border text-text-primary px-4 py-2 font-mono text-sm shadow-xl flex items-center gap-2 border border-accent/20 cursor-pointer hover:border-accent/50 select-none transition-colors"
            title="Click to dismiss"
          >
            <span className="text-accent">!</span> {notification}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Extended Floating SHOW UI Control Bar when Header is hidden */}
      {!isHeaderVisible && (
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: -8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: -8 }}
          className={cn(
            "floating-ui-bar fixed top-2.5 right-4 z-[100] h-7 px-1.5 border border-btn-border bg-panel-bg/95 rounded-xs shadow-[0_6px_20px_rgba(0,0,0,0.45)] backdrop-blur-md flex items-center gap-1.5 font-mono text-[10px] tracking-wider select-none"
          )}
        >
          {/* 1. ワンクリック全復元 (SHOW UI) */}
          <button
            type="button"
            onClick={restoreAllUi}
            className="h-5 px-2 rounded-[2px] bg-accent/20 hover:bg-accent text-text-primary hover:text-accent-text border border-accent/60 flex items-center gap-1.5 font-bold uppercase tracking-widest transition-colors cursor-pointer shrink-0"
            title={t("Restore all UI panels [U / Numpad *]", "すべてのUIを一括復元 [U / テンキー *]")}
          >
            <Eye size={12} strokeWidth={2.2} className="shrink-0" />
            <span>{t("SHOW UI", "UI復元")}</span>
          </button>

          {isFloatingUiExpanded && (
            <>
              <div className="floating-bar-divider w-px h-3.5 bg-btn-border shrink-0" />

              {/* 2. 段階別 UI 表示トグル群 (HEADER / BANK / SEARCH / SIDE / FRAME) */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsHeaderVisible(true)}
                  className="floating-bar-btn-inactive h-5 px-1.5 rounded-[2px] border border-btn-border border-b-btn-border-b border-r-btn-border-r bg-btn-bg text-text-primary/85 hover:text-btn-hover-text hover:bg-btn-hover-bg hover:border-t-btn-hover-border-t text-[9px] font-bold uppercase transition-colors cursor-pointer"
                  title={t("Show Top Header (keep current Bank/Search state)", "最上段ヘッダーのみ表示（下のバー状態は維持）")}
                >
                  HEADER
                </button>
                <button
                  type="button"
                  onClick={() => setUiVisibilityLayer({ bank: !isDataBankBarVisible })}
                  className={cn(
                    "h-5 px-1.5 rounded-[2px] border text-[9px] font-bold uppercase transition-colors cursor-pointer",
                    isDataBankBarVisible
                      ? "bg-btn-active-bg border-btn-active-border border-b-btn-active-border-b border-r-btn-active-border-r text-btn-active-text shadow-xs"
                      : "floating-bar-btn-inactive border-btn-border border-b-btn-border-b border-r-btn-border-r bg-btn-bg text-text-primary/85 hover:text-btn-hover-text hover:bg-btn-hover-bg hover:border-t-btn-hover-border-t"
                  )}
                  title={t("Toggle Data Bank & Breadcrumb bar", "04 DATA BANKS・パンくずバーの表示/非表示")}
                >
                  BANK
                </button>
                <button
                  type="button"
                  onClick={() => setUiVisibilityLayer({ search: !isSearchBarVisible })}
                  className={cn(
                    "h-5 px-1.5 rounded-[2px] border text-[9px] font-bold uppercase transition-colors cursor-pointer",
                    isSearchBarVisible
                      ? "bg-btn-active-bg border-btn-active-border border-b-btn-active-border-b border-r-btn-active-border-r text-btn-active-text shadow-xs"
                      : "floating-bar-btn-inactive border-btn-border border-b-btn-border-b border-r-btn-border-r bg-btn-bg text-text-primary/85 hover:text-btn-hover-text hover:bg-btn-hover-bg hover:border-t-btn-hover-border-t"
                  )}
                  title={t("Toggle Search & Size Filter bar", "検索・サイズ抽出バーの表示/非表示")}
                >
                  SEARCH
                </button>
                <button
                  type="button"
                  onClick={() => setUiVisibilityLayer({ sidebar: !sidebarVisible })}
                  className={cn(
                    "h-5 px-1.5 rounded-[2px] border text-[9px] font-bold uppercase transition-colors cursor-pointer",
                    sidebarVisible
                      ? "bg-btn-active-bg border-btn-active-border border-b-btn-active-border-b border-r-btn-active-border-r text-btn-active-text shadow-xs"
                      : "floating-bar-btn-inactive border-btn-border border-b-btn-border-b border-r-btn-border-r bg-btn-bg text-text-primary/85 hover:text-btn-hover-text hover:bg-btn-hover-bg hover:border-t-btn-hover-border-t"
                  )}
                  title={t("Toggle Sidebar", "サイドバーの表示/非表示")}
                >
                  SIDE
                </button>
                <button
                  type="button"
                  onClick={() => setUiVisibilityLayer({ frameless: !isFramelessMode })}
                  className={cn(
                    "h-5 px-1.5 rounded-[2px] border text-[9px] font-bold uppercase transition-colors cursor-pointer",
                    !isFramelessMode
                      ? "bg-btn-active-bg border-btn-active-border border-b-btn-active-border-b border-r-btn-active-border-r text-btn-active-text shadow-xs"
                      : "floating-bar-btn-inactive border-btn-border border-b-btn-border-b border-r-btn-border-r bg-btn-bg text-text-primary/85 hover:text-btn-hover-text hover:bg-btn-hover-bg hover:border-t-btn-hover-border-t"
                  )}
                  title={t("Show outer & image frames (OFF = Frameless)", "外枠・画像の枠線を表示（OFFで枠なし表示）")}
                >
                  {t("FRAME", "枠あり")}
                </button>
              </div>

              <div className="floating-bar-divider w-px h-3.5 bg-btn-border shrink-0" />

              {/* 3. クイック画像サイズ調整スライダー (SIZE) */}
              <div className="flex items-center gap-1.5 px-1 shrink-0" title={t("Adjust thumbnail size", "一覧の画像サイズを調整")}>
                <span className="text-[9px] uppercase text-text-primary/85 font-bold">SIZE</span>
                <div className="w-20 flex items-center">
                  <input
                    type="range"
                    min="60"
                    max={sliderMaxScale}
                    value={Math.min(itemScale, sliderMaxScale)}
                    onPointerDown={() => {
                      isSliderInteractingRef.current = true;
                      scaleAnchorRef.current = captureScrollAnchor();
                    }}
                    onChange={(e) => setItemScale(Number(e.target.value))}
                    onPointerUp={(e) => {
                      isSliderInteractingRef.current = false;
                      requestAnimationFrame(() => {
                        adjustAnchorScroll();
                        setTimeout(() => {
                          adjustAnchorScroll();
                          scaleAnchorRef.current = null;
                        }, 80);
                      });
                      (e.currentTarget as HTMLElement).blur();
                    }}
                    onMouseUp={(e) => {
                      isSliderInteractingRef.current = false;
                      requestAnimationFrame(() => {
                        adjustAnchorScroll();
                        setTimeout(() => {
                          adjustAnchorScroll();
                          scaleAnchorRef.current = null;
                        }, 80);
                      });
                      (e.currentTarget as HTMLElement).blur();
                    }}
                    onTouchEnd={() => {
                      isSliderInteractingRef.current = false;
                      requestAnimationFrame(() => {
                        adjustAnchorScroll();
                        setTimeout(() => {
                          adjustAnchorScroll();
                          scaleAnchorRef.current = null;
                        }, 80);
                      });
                    }}
                    onPointerCancel={() => {
                      isSliderInteractingRef.current = false;
                      setTimeout(() => {
                        scaleAnchorRef.current = null;
                      }, 80);
                    }}
                    onBlur={() => {
                      isSliderInteractingRef.current = false;
                      setTimeout(() => {
                        scaleAnchorRef.current = null;
                      }, 80);
                    }}
                  />
                </div>
                <span className="text-[9px] font-bold text-text-primary w-10 text-right tabular-nums">
                  {displayedScalePx}px
                </span>
              </div>

              <div className="floating-bar-divider w-px h-3.5 bg-btn-border shrink-0" />

              {/* 4. コンパクト全画面切替ボタン */}
              <button
                type="button"
                onClick={toggleAppFullscreen}
                className={cn(
                  "h-5 w-6 rounded-[2px] border flex items-center justify-center transition-colors cursor-pointer shrink-0",
                  isAppFullscreen
                    ? "bg-btn-active-bg border-btn-active-border border-b-btn-active-border-b border-r-btn-active-border-r text-btn-active-text shadow-xs"
                    : "floating-bar-btn-inactive border-btn-border border-b-btn-border-b border-r-btn-border-r bg-btn-bg text-text-primary/90 hover:text-btn-hover-text hover:bg-btn-hover-bg hover:border-t-btn-hover-border-t"
                )}
                title={t("Toggle Fullscreen [F / Numpad / / F11]", "フルスクリーン切替 [F / テンキー / / F11]")}
              >
                {isAppFullscreen ? <Minimize size={13} strokeWidth={2.2} /> : <Maximize size={13} strokeWidth={2.2} />}
              </button>
            </>
          )}

          {/* 5. 拡張バーの折りたたみトグル */}
          <button
            type="button"
            onClick={() => setIsFloatingUiExpanded((prev) => !prev)}
            className="floating-bar-btn-inactive h-5 w-5 rounded-[2px] border border-btn-border border-b-btn-border-b border-r-btn-border-r bg-btn-bg text-text-primary/90 hover:text-btn-hover-text hover:bg-btn-hover-bg hover:border-t-btn-hover-border-t flex items-center justify-center transition-colors cursor-pointer shrink-0"
            title={
              isFloatingUiExpanded
                ? t("Minimize floating controls", "フローティング操作を最小化")
                : t("Expand UI & Size controls", "UI個別切替・サイズ調整を展開")
            }
          >
            {isFloatingUiExpanded ? <ChevronRight size={13} strokeWidth={2.2} /> : <ChevronLeft size={13} strokeWidth={2.2} />}
          </button>
        </motion.div>
      )}

      {/* Top Header */}
      <header className={cn(
        "flex items-center gap-4 shrink-0 transition-all duration-300",
        isHeaderVisible
          ? cn("h-10 opacity-100", isFramelessMode ? "px-4 pt-3 pb-3 box-content mb-0" : "mb-4")
          : "h-0 opacity-0 overflow-hidden pointer-events-none mb-0"
      )}>
        {/* Left Title Column (aligned at least to sidebar width, protected from right-side tool intrusion) */}
        <div
          className="flex items-start gap-3 shrink-0"
          style={sidebarVisible ? { minWidth: `${sidebarWidth}px` } : undefined}
        >
          <div
            className={cn(
              "w-8 h-8 flex items-center justify-center rounded-none text-accent shrink-0",
              isLightGrayTheme || isGrayTheme || isWhiteTheme
                ? "bg-white border border-panel-border"
                : "bg-panel-border"
            )}
          >
            <ScatterChart size={18} />
          </div>
          <div className="flex-1 min-w-0 flex flex-col pt-0.5">
            <h1 className="font-sans font-semibold tracking-widest text-lg text-text-primary uppercase leading-none whitespace-nowrap">
              SOLID DESKTOP IMAGE VIEWER
            </h1>
            <div className="flex items-center justify-between gap-3 mt-1">
              <span className="text-[10px] font-mono text-text-muted uppercase tracking-widest opacity-80 leading-none whitespace-nowrap">
                v1.1.0 OS
              </span>
              <div className="flex bg-btn-bg rounded-[2px] border border-btn-border overflow-hidden text-[9px] font-mono font-bold leading-none h-[16px] shrink-0">
                <button
                  type="button"
                  className={cn(
                    "px-1.5 transition-colors cursor-pointer",
                    language === "EN"
                      ? "bg-btn-active-bg text-btn-active-text"
                      : "bg-btn-bg text-btn-text opacity-75 hover:opacity-100 hover:bg-btn-hover-bg hover:text-btn-hover-text"
                  )}
                  onClick={() => setLanguage("EN")}
                  title="English"
                >
                  EN
                </button>
                <button
                  type="button"
                  className={cn(
                    "px-1.5 transition-colors cursor-pointer border-l border-btn-border",
                    language === "JP"
                      ? "bg-btn-active-bg text-btn-active-text"
                      : "bg-btn-bg text-btn-text opacity-75 hover:opacity-100 hover:bg-btn-hover-bg hover:text-btn-hover-text"
                  )}
                  onClick={() => setLanguage("JP")}
                  title="日本語"
                >
                  JP
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Toolbar Column (single fixed row, never wraps or enters title/sidebar column) */}
        <div className="flex-1 min-w-0 h-full flex items-center overflow-x-clip">
          <div className="flex items-center gap-4 h-full flex-nowrap shrink-0 ml-auto">
            <div className="flex items-center gap-2 h-full shrink-0">
              <span className="text-[10px] uppercase font-mono tracking-widest text-text-muted">SIZE:</span>
              <div className="w-40 flex items-center">
                <input
                  type="range"
                  min="60"
                  max={sliderMaxScale}
                  value={Math.min(itemScale, sliderMaxScale)}
                  onPointerDown={() => {
                    isSliderInteractingRef.current = true;
                    scaleAnchorRef.current = captureScrollAnchor();
                  }}
                  onChange={(e) => setItemScale(Number(e.target.value))}
                  onPointerUp={(e) => {
                    isSliderInteractingRef.current = false;
                    requestAnimationFrame(() => {
                      adjustAnchorScroll();
                      setTimeout(() => {
                        adjustAnchorScroll();
                        scaleAnchorRef.current = null;
                      }, 80);
                    });
                    (e.currentTarget as HTMLElement).blur();
                  }}
                  onMouseUp={(e) => {
                    isSliderInteractingRef.current = false;
                    requestAnimationFrame(() => {
                      adjustAnchorScroll();
                      setTimeout(() => {
                        adjustAnchorScroll();
                        scaleAnchorRef.current = null;
                      }, 80);
                    });
                    (e.currentTarget as HTMLElement).blur();
                  }}
                  onTouchEnd={() => {
                    isSliderInteractingRef.current = false;
                    requestAnimationFrame(() => {
                      adjustAnchorScroll();
                      setTimeout(() => {
                        adjustAnchorScroll();
                        scaleAnchorRef.current = null;
                      }, 80);
                    });
                  }}
                  onPointerCancel={() => {
                    isSliderInteractingRef.current = false;
                    setTimeout(() => {
                      scaleAnchorRef.current = null;
                    }, 80);
                  }}
                  onBlur={() => {
                    isSliderInteractingRef.current = false;
                    setTimeout(() => {
                      scaleAnchorRef.current = null;
                    }, 80);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      (e.currentTarget as HTMLElement).blur();
                    }
                  }}
                />
              </div>
              <span className="text-[10px] font-mono text-text-primary w-12 text-right tabular-nums">{displayedScalePx}px</span>
            </div>

            <div className="flex items-center gap-2 h-full shrink-0">
              <span className="text-[10px] uppercase font-mono tracking-widest text-text-muted">GAP:</span>
              <div className="w-40 flex items-center">
                <input
                  type="range"
                  min="0"
                  max="120"
                  value={gridGap}
                  onPointerDown={() => {
                    isSliderInteractingRef.current = true;
                    scaleAnchorRef.current = captureScrollAnchor();
                  }}
                  onChange={(e) => setGridGap(Number(e.target.value))}
                  onPointerUp={(e) => {
                    isSliderInteractingRef.current = false;
                    requestAnimationFrame(() => {
                      adjustAnchorScroll();
                      setTimeout(() => {
                        adjustAnchorScroll();
                        scaleAnchorRef.current = null;
                      }, 80);
                    });
                    (e.currentTarget as HTMLElement).blur();
                  }}
                  onMouseUp={(e) => {
                    isSliderInteractingRef.current = false;
                    requestAnimationFrame(() => {
                      adjustAnchorScroll();
                      setTimeout(() => {
                        adjustAnchorScroll();
                        scaleAnchorRef.current = null;
                      }, 80);
                    });
                    (e.currentTarget as HTMLElement).blur();
                  }}
                  onTouchEnd={() => {
                    isSliderInteractingRef.current = false;
                    requestAnimationFrame(() => {
                      adjustAnchorScroll();
                      setTimeout(() => {
                        adjustAnchorScroll();
                        scaleAnchorRef.current = null;
                      }, 80);
                    });
                  }}
                  onPointerCancel={() => {
                    isSliderInteractingRef.current = false;
                    setTimeout(() => {
                      scaleAnchorRef.current = null;
                    }, 80);
                  }}
                  onBlur={() => {
                    isSliderInteractingRef.current = false;
                    setTimeout(() => {
                      scaleAnchorRef.current = null;
                    }, 80);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      (e.currentTarget as HTMLElement).blur();
                    }
                  }}
                />
              </div>
              <span className="text-[10px] font-mono text-text-primary w-10 text-right">{gridGap}px</span>
            </div>

            <div className="flex items-center gap-2 h-full shrink-0">
              <span className="text-[10px] uppercase font-mono tracking-widest text-text-muted">
                CANVAS:
              </span>
              <div className="flex gap-1 h-full py-2 items-center font-mono">
                <SolidButton active={canvasBg === "theme"} onClick={() => setCanvasBg("theme")} className="w-[52px] h-6 px-0 py-0 text-[10px] tracking-wider justify-center flex items-center" title={t("Blend with current UI theme", "テーマ背景になじむ色")}>THEME</SolidButton>
                <SolidButton active={canvasBg === "auto"} onClick={() => setCanvasBg("auto")} className="w-[52px] h-6 px-0 py-0 text-[10px] tracking-wider justify-center flex items-center" title={t("Auto detect image background", "画像解析オート（白・黒自動判定）")}>AUTO</SolidButton>
                <SolidButton active={canvasBg === "black"} onClick={() => setCanvasBg("black")} className="w-[52px] h-6 px-0 py-0 text-[10px] tracking-wider justify-center flex items-center" title={t("Force black background", "ブラック背景に固定")}>BLACK</SolidButton>
                <SolidButton active={canvasBg === "white"} onClick={() => setCanvasBg("white")} className="w-[52px] h-6 px-0 py-0 text-[10px] tracking-wider justify-center flex items-center" title={t("Force white background", "ホワイト背景に固定")}>WHITE</SolidButton>
                <SolidButton active={canvasBg === "checker"} onClick={() => setCanvasBg("checker")} className="w-[52px] h-6 px-0 py-0 text-[10px] tracking-widest justify-center flex items-center" title={t("Force checkerboard background", "透明格子背景に固定")}>CHK</SolidButton>
              </div>
            </div>

            <div className="flex items-center gap-2 h-full shrink-0">
              <span className="text-[10px] uppercase font-mono tracking-widest text-text-muted">
                FONT:
              </span>
              <select
                value={appFont}
                onChange={(e) => setAppFont(e.target.value as any)}
                className="bg-panel-bg outline-none text-[10px] uppercase font-mono tracking-wider text-text-primary cursor-pointer border h-6 px-2 border-panel-border rounded"
              >
                <option value="GOTHIC">GOTHIC</option>
                <option value="MARU">MARU</option>
                <option value="MEIRYO">MEIRYO</option>
                <option value="MONO">MONO</option>
              </select>
            </div>

            {/* THEME SWITCHER (SPLIT BUTTON + PULLDOWN DROPDOWN) */}
            <div className="relative flex items-center h-full shrink-0" ref={themeMenuRef}>
              <div
                className={cn(
                  "inline-flex items-center h-6 w-[116px] border border-panel-border bg-panel-bg rounded transition-all shrink-0",
                  theme === "TRUE_BLACK" ? "!border-neutral-600 bg-neutral-950" : "",
                  isThemeMenuOpen ? "border-accent ring-1 ring-accent/30" : ""
                )}
              >
                {/* トグルボタン: クリックで次のテーマへ順次切替（固定幅でサイズが一切変わらない） */}
                <button
                  type="button"
                  onClick={cycleTheme}
                  className={cn(
                    "flex-1 h-full pl-2 pr-1 flex items-center gap-1.5 text-[10px] font-mono font-bold tracking-wider text-text-primary hover:text-accent hover:bg-white/5 transition-colors cursor-pointer overflow-hidden select-none",
                    theme === "TRUE_BLACK" && "hover:bg-neutral-900"
                  )}
                  title={t("Cycle Theme (Click to toggle next theme)", "テーマをトグル切替（クリックで次のテーマへ）")}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/25 shadow-xs"
                    style={{
                      backgroundColor:
                        theme === "NAVY"
                          ? "#2563eb"
                          : theme === "BLACK"
                          ? "#334155"
                          : theme === "TRUE_BLACK"
                          ? "#000000"
                          : theme === "PAPER"
                          ? "#d9532f"
                          : theme === "PINK"
                          ? "#e06b8b"
                          : theme === "WHITE"
                          ? "#ffffff"
                          : theme === "LIGHT"
                          ? "#0284c7"
                          : theme === "LIGHT_GRAY"
                          ? "#bfbfbf"
                          : theme === "GRAY"
                          ? "#808080"
                          : theme === "BROWN"
                          ? "#b45309"
                          : theme === "MOCHA"
                          ? "#8c6853"
                          : theme === "OLIVE"
                          ? "#658348"
                          : "#dc2626",
                    }}
                  />
                  <span className="truncate">
                    {theme === "TRUE_BLACK" ? "T-BLACK" : theme === "LIGHT_GRAY" ? "L-GRAY" : theme}
                  </span>
                </button>

                {/* 区切り線 */}
                <div className="w-px h-3.5 bg-panel-border shrink-0" />

                {/* プルダウン展開ボタン（矢印） */}
                <button
                  type="button"
                  onClick={() => setIsThemeMenuOpen((prev) => !prev)}
                  className={cn(
                    "w-5 h-full flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer shrink-0 select-none",
                    isThemeMenuOpen && "text-accent bg-accent/10"
                  )}
                  title={t("Open Theme Menu", "テーマメニューを開く")}
                >
                  {isThemeMenuOpen ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                </button>
              </div>

              {/* プルダウンメニュー（真下に展開） */}
              {isThemeMenuOpen && (
                <div
                  className={cn(
                    "absolute top-full mt-1.5 right-0 z-50 w-44 py-1 rounded shadow-xl border border-panel-border bg-panel-bg backdrop-blur-md select-none",
                    theme === "TRUE_BLACK" && "bg-neutral-950 !border-neutral-700 shadow-2xl"
                  )}
                >
                  {/* メニューヘッダー */}
                  <div className="flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-bold border-b border-panel-border text-text-muted">
                    <Palette size={12} className="text-accent shrink-0" />
                    <span>{t("THEME SWITCH", "テーマ切り替え")}</span>
                  </div>

                  {/* テーマリスト */}
                  <div className="py-1">
                    {[
                      { id: "WHITE", label: "WHITE", dot: "#ffffff" },
                      { id: "LIGHT", label: "LIGHT", dot: "#0284c7" },
                      { id: "LIGHT_GRAY", label: "LIGHT GRAY", dot: "#bfbfbf" },
                      { id: "GRAY", label: "GRAY", dot: "#808080" },
                      { id: "NAVY", label: "NAVY", dot: "#2563eb" },
                      { id: "BLACK", label: "BLACK", dot: "#334155" },
                      { id: "TRUE_BLACK", label: "TRUE BLACK", dot: "#000000" },
                      { id: "PINK", label: "PINK", dot: "#e06b8b" },
                      { id: "BROWN", label: "BROWN", dot: "#b45309" },
                      { id: "MOCHA", label: "MOCHA", dot: "#8c6853" },
                      { id: "PAPER", label: "PAPER", dot: "#d9532f" },
                      { id: "OLIVE", label: "OLIVE", dot: "#658348" },
                      { id: "RED", label: "RED", dot: "#dc2626" },
                    ].map((thm) => {
                      const isSelected = theme === thm.id;
                      return (
                        <button
                          key={thm.id}
                          type="button"
                          onClick={() => {
                            setTheme(thm.id as any);
                            setIsThemeMenuOpen(false);
                          }}
                          className={cn(
                            "w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-mono font-bold transition-colors text-left cursor-pointer",
                            isSelected
                              ? "bg-accent/15 text-text-primary"
                              : "text-text-secondary hover:bg-white/5 hover:text-text-primary",
                            theme === "TRUE_BLACK" && !isSelected && "hover:bg-neutral-900"
                          )}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-3 h-3 rounded-full shrink-0 border border-black/25 shadow-xs"
                              style={{ backgroundColor: thm.dot }}
                            />
                            <span>{thm.label}</span>
                          </div>
                          {isSelected && <Check size={12} className="text-accent shrink-0 ml-1.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 h-full border-l border-panel-border pl-4 shrink-0">
            {!isOnline && (
              <div className="flex items-center gap-1.5 px-2 py-0.5 bg-amber-500/15 border border-amber-500/40 text-amber-400 text-[10px] font-mono tracking-wider animate-pulse select-none">
                <WifiOff size={11} />
                <span>OFFLINE</span>
              </div>
            )}
            {deferredInstallPrompt && (
              <SolidButton
                onClick={handleInstallPWA}
                className="px-2.5 py-0 h-6 text-[10px] flex items-center gap-1.5 text-accent border-accent/40 bg-accent/10 hover:bg-accent/20"
                title={t("Install app on this device", "この端末にアプリをインストール")}
              >
                <Download size={12} />
                <span>INSTALL</span>
              </SolidButton>
            )}
            {/* QUICK STOCK BUTTON */}
            <SolidButton
              onClick={() => setIsQuickStockDrawerOpen((prev) => !prev)}
              className={cn(
                "px-2.5 py-0 h-6 text-[10px] flex items-center gap-1.5 font-mono cursor-pointer transition-all",
                isQuickStockDrawerOpen
                  ? "border-accent bg-accent/20 text-accent font-bold shadow-xs"
                  : quickStocks.length > 0
                  ? "border-panel-border text-text-primary hover:border-accent hover:text-accent"
                  : "border-panel-border text-text-secondary hover:text-text-primary"
              )}
              title={t("Toggle Quick Stock Drawer (Save & restore scroll states)", "クイックストック一覧を開閉（閲覧・スクロール位置保存）")}
            >
              <Zap size={12} className={cn("shrink-0", isQuickStockDrawerOpen ? "text-accent fill-accent" : "text-text-secondary")} />
              <span>STOCK</span>
              {quickStocks.length > 0 && (
                <span className="bg-panel-border/60 text-text-muted px-1 py-0 rounded text-[9px] font-bold">
                  {quickStocks.length}
                </span>
              )}
            </SolidButton>

            {/* CLEAN VIEW / UI LAYERS SPLIT BUTTON */}
            <div className="relative flex items-center" ref={uiMenuRef}>
              <div
                className={cn(
                  "inline-flex items-center h-[34px] border border-btn-border border-b-btn-border-b border-r-btn-border-r bg-btn-bg shadow-[0_2px_4px_rgba(0,0,0,0.2)] transition-all shrink-0",
                  (!isHeaderVisible || !sidebarVisible || !isDataBankBarVisible || !isSearchBarVisible || isFramelessMode) &&
                    "border-accent/70 ring-1 ring-accent/25",
                  isUiMenuOpen && "border-accent ring-1 ring-accent/30"
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsUiMenuOpen(false);
                    handleUiButtonClick();
                  }}
                  className={cn(
                    "h-full px-3 flex items-center justify-center gap-1.5 font-mono transition-colors cursor-pointer select-none",
                    !isHeaderVisible || !sidebarVisible || !isDataBankBarVisible || !isSearchBarVisible || isFramelessMode
                      ? "text-accent bg-accent/15 hover:bg-accent/25"
                      : "text-btn-text hover:text-btn-hover-text hover:bg-btn-hover-bg"
                  )}
                  title={t(
                    "Apply saved UI visibility layout [U / Numpad *]",
                    "保存したUI非表示設定を適用 [U / テンキー *]"
                  )}
                >
                  <EyeOff size={15} strokeWidth={2.1} className="shrink-0" />
                  <span className="text-[11px] font-bold tracking-wider uppercase leading-none">UI</span>
                </button>
                <div className="w-px h-4 bg-btn-border shrink-0" />
                <button
                  type="button"
                  onClick={() => setIsUiMenuOpen((prev) => !prev)}
                  className={cn(
                    "w-5 h-full flex items-center justify-center text-btn-text hover:text-btn-hover-text hover:bg-btn-hover-bg transition-colors cursor-pointer shrink-0 select-none",
                    isUiMenuOpen && "text-accent bg-accent/10"
                  )}
                  title={t("UI Visibility Settings (Preset for UI button)", "UI表示設定（UIボタン押下時の表示項目を設定）")}
                >
                  {isUiMenuOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              </div>

              {isUiMenuOpen && (
                <div
                  className={cn(
                    "absolute top-full mt-1.5 right-0 z-50 w-56 py-1 rounded-xs shadow-xl border border-panel-border bg-panel-bg backdrop-blur-md select-none font-mono",
                    theme === "TRUE_BLACK" && "bg-neutral-950 !border-neutral-700 shadow-2xl"
                  )}
                >
                  <div className="flex items-center justify-between px-3 py-1.5 text-[10px] font-bold border-b border-panel-border text-text-muted">
                    <span>{t("UI HIDE SETTINGS", "UI非表示設定")}</span>
                    <span className="text-[9px] text-accent">U / *</span>
                  </div>

                  <div className="py-1 border-b border-panel-border/70">
                    {[
                      {
                        key: "header",
                        label: t("TOP HEADER", "最上段ヘッダー"),
                        active: savedUiPreset.header,
                        toggle: () => updatePresetFromDropdown({ header: !savedUiPreset.header }),
                      },
                      {
                        key: "bank",
                        label: t("DATA BANK BAR", "04 DATA BANKS・パンくず"),
                        active: savedUiPreset.bank,
                        toggle: () => updatePresetFromDropdown({ bank: !savedUiPreset.bank }),
                      },
                      {
                        key: "search",
                        label: t("SEARCH & SIZE BAR", "検索・サイズ抽出バー"),
                        active: savedUiPreset.search,
                        toggle: () => updatePresetFromDropdown({ search: !savedUiPreset.search }),
                      },
                      {
                        key: "sidebar",
                        label: t("SIDEBAR", "サイドバー"),
                        active: savedUiPreset.sidebar,
                        toggle: () => updatePresetFromDropdown({ sidebar: !savedUiPreset.sidebar }),
                      },
                      {
                        key: "frame",
                        label: t("FRAME (BORDERS)", "枠あり表示（外枠・画像枠線）"),
                        active: !savedUiPreset.frameless,
                        toggle: () => updatePresetFromDropdown({ frameless: !savedUiPreset.frameless }),
                      },
                    ].map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={item.toggle}
                        className="w-full flex items-center justify-between px-3 py-1.5 text-[10px] font-bold text-text-secondary hover:bg-white/5 hover:text-text-primary transition-colors text-left cursor-pointer"
                      >
                        <span>{item.label}</span>
                        <span
                          className={cn(
                            "px-1.5 py-0.5 rounded-[2px] text-[9px] border",
                            item.active
                              ? "border-accent/50 bg-accent/15 text-accent"
                              : "border-panel-border bg-root-bg text-text-muted"
                          )}
                        >
                          {item.active ? "ON" : "OFF"}
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="py-1 flex flex-col gap-0.5 px-1.5 pt-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setUiVisibilityLayer({
                          header: true,
                          bank: false,
                          search: false,
                          sidebar: false,
                        });
                        setIsUiMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2 py-1 text-[10px] text-text-secondary hover:text-text-primary hover:bg-white/5 rounded-[2px] transition-colors cursor-pointer"
                    >
                      <span>{t("HEADER ONLY MODE", "ヘッダーのみ残す")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        restoreAllUi();
                        setIsUiMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2 py-1 text-[10px] text-accent hover:bg-accent/15 rounded-[2px] font-bold transition-colors cursor-pointer"
                    >
                      <span>{t("RESTORE ALL UI", "すべて復元")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        hideAllUi();
                        setIsUiMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-2 py-1 text-[10px] text-text-muted hover:text-text-primary hover:bg-white/5 rounded-[2px] transition-colors cursor-pointer"
                    >
                      <span>{t("HIDE ALL (CLEAN VIEW)", "全UI非表示（クリーン）")}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <SolidButton
              onClick={() =>
                setSidebarPosition((p) => (p === "left" ? "right" : "left"))
              }
              className="px-2"
              title="TOGGLE SIDEBAR POSITION"
            >
              {sidebarPosition === "left" ? (
                <PanelLeft size={16} />
              ) : (
                <PanelRight size={16} />
              )}
            </SolidButton>

            {/* FULLSCREEN BUTTON (FAR RIGHT EDGE) */}
            <SolidButton
              onClick={toggleAppFullscreen}
              className="px-2"
              title="TOGGLE FULLSCREEN (F / テンキー / / F11)"
            >
              {isAppFullscreen ? (
                <Minimize size={16} />
              ) : (
                <Maximize size={16} />
              )}
            </SolidButton>
            </div>
          </div>
        </div>
      </header>

      <div
        className={cn(
          "flex flex-1 min-h-0 relative",
          sidebarVisible ? "gap-4" : "",
          sidebarPosition === "right" ? "flex-row-reverse" : "flex-row",
        )}
      >
        {/* Left Sidebar */}
        <aside
          className={cn(
            "flex flex-col gap-4 shrink-0 relative",
            !isResizingSidebar && "transition-all duration-300",
            !sidebarVisible && "w-0 overflow-hidden opacity-0",
          )}
          style={sidebarVisible ? { width: `${sidebarWidth}px` } : undefined}
        >
          {sidebarVisible && (
            <div
              className={cn(
                "absolute top-0 bottom-0 w-2 cursor-col-resize z-50 hover:bg-white/5 transition-colors",
                sidebarPosition === "left" ? "-right-1" : "-left-1"
              )}
              onPointerDown={(e) => {
                e.preventDefault();
                setIsResizingSidebar(true);
                const startX = e.clientX;
                const startWidth = sidebarWidth;

                const onPointerMove = (eMove: PointerEvent) => {
                  const delta = sidebarPosition === "left" ? eMove.clientX - startX : startX - eMove.clientX;
                  setSidebarWidth(Math.min(650, Math.max(300, startWidth + delta)));
                };

                const onPointerUp = () => {
                  setIsResizingSidebar(false);
                  window.removeEventListener("pointermove", onPointerMove);
                  window.removeEventListener("pointerup", onPointerUp);
                };

                window.addEventListener("pointermove", onPointerMove);
                window.addEventListener("pointerup", onPointerUp);
              }}
            />
          )}
          <ReactSortable
            list={sidebarOrder}
            setList={setSidebarOrder}
            animation={200}
            handle=".sidebar-drag-handle"
            className="flex flex-col gap-4 h-full"
          >
            {sidebarOrder.map((section) => {
              if (section.id === "formation") {

  return (
                  <Panel
                    key="formation"
                    title={t("01 FORMATION ENGINE", "01 フォーム設定")}
                    className="shrink-0"
                    isCollapsible
                    isExpanded={isFormationExpanded}
                    onToggle={() => setIsFormationExpanded(!isFormationExpanded)}
                    dragHandle
                  >
                    <div className="flex flex-col gap-1.5">
                      <div className="grid grid-cols-3 gap-1.5">
                        <SolidButton
                          active={viewMode === "grid-sq"}
                          onClick={() => setViewMode("grid-sq")}
                          className="justify-center text-[10px] h-9 px-0 flex items-center justify-center gap-1"
                          title="GRID: SQUARE"
                        >
                          <LayoutGrid size={13} /> SQUARE
                        </SolidButton>
                        <SolidButton
                          active={viewMode === "grid-ma"}
                          onClick={() => setViewMode("grid-ma")}
                          className="justify-center text-[10px] h-9 px-0 flex items-center justify-center gap-1"
                          title="GRID: MASONRY"
                        >
                          <LayoutGrid size={13} /> MASONRY
                        </SolidButton>
                        <SolidButton
                          active={viewMode === "grid-un"}
                          onClick={() => setViewMode("grid-un")}
                          className="justify-center text-[10px] h-9 px-0 flex items-center justify-center gap-1"
                          title={t("GRID: UNIFORM (Auto/Fixed Ratio Crop)", "均等トリミング表示 (AUTO中間値 / 指定比率)")}
                        >
                          <Crop size={13} /> UNIFORM
                        </SolidButton>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <SolidButton
                          active={viewMode === "list"}
                          onClick={() => setViewMode("list")}
                          className="justify-center text-[10px] h-9 px-0 flex items-center justify-center gap-1"
                          title="DATA LIST"
                        >
                          <List size={13} /> LIST
                        </SolidButton>
                        <SolidButton
                          active={viewMode === "free"}
                          onClick={() => setViewMode("free")}
                          className="justify-center text-[10px] h-9 px-0 flex items-center justify-center gap-1"
                          title="FREE SCATTER"
                        >
                          <ScatterChart size={13} /> SCATTER
                        </SolidButton>
                      </div>
                    </div>

            {/* UNIFORM RATIO & CROP CONTROLS (COLLAPSIBLE) */}
            {viewMode === "grid-un" && (
              <div className="mt-3 p-2 bg-panel-bg/90 border border-accent/30 rounded flex flex-col gap-2 font-mono text-[10px] shadow-xs">
                {/* Panel Header Toggle */}
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={toggleUniformSettingsExpanded}
                    className="flex items-center gap-1.5 text-text-muted hover:text-text-primary transition-colors cursor-pointer text-[10px] font-bold uppercase tracking-wider text-left min-w-0"
                    title={t("Toggle UNIFORM settings panel", "UNIFORM詳細設定パネルの展開/折りたたみ")}
                  >
                    {isUniformSettingsExpanded ? (
                      <ChevronDown size={14} className="text-accent shrink-0" />
                    ) : (
                      <ChevronRight size={14} className="text-accent shrink-0" />
                    )}
                    <Crop size={12} className="text-accent shrink-0" />
                    <span className="truncate">{t("UNIFORM SETTINGS", "均等枠・トリミング設定")}</span>
                  </button>

                  <span className="text-accent font-bold text-[10px] tabular-nums shrink-0">
                    {uniformRatioMode === "auto" ? "AUTO" : "FIX"} {formatUniformAspectLabel(uniformActiveAspect)}
                  </span>
                </div>

                {isUniformSettingsExpanded && (
                  <div className="flex flex-col gap-2.5 pt-2 border-t border-panel-border/60">
                    {/* 1. RATIO MODE (AUTO vs FIXED) */}
                    <div className="flex flex-col gap-1">
                      <span className="text-text-muted uppercase tracking-wider font-bold text-[9px]">
                        {t("ASPECT RATIO MODE", "縦横比モード")}
                      </span>
                      <div className="grid grid-cols-2 gap-1 font-mono text-[9px]">
                        <button
                          type="button"
                          onClick={() => handleUpdateUniformRatioMode("auto")}
                          className={cn(
                            "py-1 px-1.5 border transition-all text-center rounded-xs cursor-pointer font-bold",
                            uniformRatioMode === "auto"
                              ? "border-accent bg-accent/20 text-accent shadow-xs"
                              : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                          )}
                          title={t("Automatically calculate median/mean aspect ratio from current images", "現在のフォルダー/カテゴリー内の中間値比率を自動算出")}
                        >
                          {t("AUTO (MEAN)", "AUTO (中間値)")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateUniformRatioMode("fixed")}
                          className={cn(
                            "py-1 px-1.5 border transition-all text-center rounded-xs cursor-pointer font-bold",
                            uniformRatioMode === "fixed"
                              ? "border-accent bg-accent/20 text-accent shadow-xs"
                              : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                          )}
                          title={t("Force all cards to a specified aspect ratio", "指定した縦横比に強制統一")}
                        >
                          {t("FIXED (CUSTOM)", "FIXED (指定比率)")}
                        </button>
                      </div>
                    </div>

                    {/* 2A. AUTO DETAILS */}
                    {uniformRatioMode === "auto" && (
                      <div className="flex flex-col gap-1.5 pt-1.5 border-t border-panel-border/60">
                        <div className="flex items-center justify-between text-[9px]">
                          <span className="text-text-muted uppercase tracking-wider font-bold">
                            {t("AUTO CALCULATION", "中間値の算出方式")}
                          </span>
                          <span className="text-text-secondary tabular-nums">
                            {uniformAutoStats.measuredCount}/{uniformAutoStats.totalCount} {t("MEASURED", "計測済")}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1 font-mono text-[9px]">
                          <button
                            type="button"
                            onClick={() => handleUpdateUniformAutoMethod("geometric")}
                            className={cn(
                              "py-1 px-1 border transition-all text-center rounded-xs cursor-pointer font-bold",
                              uniformAutoMethod === "geometric"
                                ? "border-accent bg-accent/20 text-accent shadow-xs"
                                : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                            )}
                            title={t("Geometric mean balances portrait and landscape evenly", "幾何平均（縦長・横長のバランス中間）")}
                          >
                            {t("BALANCED", "バランス (幾何平均)")}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateUniformAutoMethod("median")}
                            className={cn(
                              "py-1 px-1 border transition-all text-center rounded-xs cursor-pointer font-bold",
                              uniformAutoMethod === "median"
                                ? "border-accent bg-accent/20 text-accent shadow-xs"
                                : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                            )}
                            title={t("Median follows the majority aspect ratio in this folder", "中央値（多数派の比率に合わせる）")}
                          >
                            {t("MEDIAN", "中央値 (多数派)")}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 2B. FIXED DETAILS (PRESETS + SLIDER) */}
                    {uniformRatioMode === "fixed" && (
                      <div className="flex flex-col gap-1.5 pt-1.5 border-t border-panel-border/60">
                        <div className="flex items-center justify-between text-[9px]">
                          <span className="text-text-muted uppercase tracking-wider font-bold">
                            {t("TARGET RATIO", "指定縦横比")}
                          </span>
                          <span className="text-accent font-bold tabular-nums">
                            {formatUniformAspectLabel(uniformFixedAspect)}
                          </span>
                        </div>
                        <div className="grid grid-cols-4 gap-1 font-mono text-[9px]">
                          {[
                            { label: "1:1", val: 1 },
                            { label: "4:3", val: 4 / 3 },
                            { label: "3:2", val: 3 / 2 },
                            { label: "16:9", val: 16 / 9 },
                            { label: "3:4", val: 3 / 4 },
                            { label: "2:3", val: 2 / 3 },
                            { label: "9:16", val: 9 / 16 },
                            { label: "4:5", val: 4 / 5 },
                          ].map((preset) => {
                            const isActive = Math.abs(uniformFixedAspect - preset.val) < 0.015;
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => handleUpdateUniformFixedAspect(preset.val)}
                                className={cn(
                                  "py-1 border transition-all text-center rounded-xs cursor-pointer font-bold tabular-nums",
                                  isActive
                                    ? "border-accent bg-accent/20 text-accent shadow-xs"
                                    : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                                )}
                                title={`Set ratio to ${preset.label}`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex items-center gap-2 pt-0.5">
                          <span className="text-[8px] text-text-muted shrink-0">0.40</span>
                          <input
                            type="range"
                            min="0.4"
                            max="2.4"
                            step="0.02"
                            value={uniformFixedAspect}
                            onChange={(e) => handleUpdateUniformFixedAspect(Number(e.target.value))}
                            className="flex-1 h-1.5 bg-panel-border rounded-lg appearance-none cursor-pointer accent-accent"
                            title={t("Fine-tune target aspect ratio (Portrait < 1.0 < Landscape)", "縦横比を細かく調整（1.0未満=縦長 / 1.0超=横長）")}
                          />
                          <span className="text-[8px] text-text-muted shrink-0">2.40</span>
                        </div>
                      </div>
                    )}

                    {/* 3. CROP POSITION (TRIMMING ANCHOR) */}
                    <div className="flex flex-col gap-1 pt-1.5 border-t border-panel-border/60">
                      <div className="flex items-center justify-between text-[9px]">
                        <span className="text-text-muted uppercase tracking-wider font-bold">
                          {t("CROP POSITION", "トリミング基準位置")}
                        </span>
                        <span className="text-accent font-bold uppercase">{uniformCropPosition}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1 font-mono text-[9px]">
                        {[
                          { id: "top" as const, label: t("TOP", "上寄せ") },
                          { id: "upper" as const, label: t("UPPER", "やや上") },
                          { id: "center" as const, label: t("CENTER", "中央") },
                          { id: "bottom" as const, label: t("BOTTOM", "下寄せ") },
                          { id: "left" as const, label: t("LEFT", "左寄せ") },
                          { id: "right" as const, label: t("RIGHT", "右寄せ") },
                        ].map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() => handleUpdateUniformCropPosition(pos.id)}
                            className={cn(
                              "py-1 px-1 border transition-all text-center rounded-xs cursor-pointer font-bold",
                              uniformCropPosition === pos.id
                                ? "border-accent bg-accent/20 text-accent shadow-xs"
                                : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                            )}
                            title={t(`Crop anchor: ${pos.label}`, `切り抜き基準位置: ${pos.label}`)}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* SCATTER DISPLAY COUNT LIMIT & SHUFFLE CONTROLS (COLLAPSIBLE) */}
            {viewMode === "free" && (
              <div className="mt-3 p-2 bg-panel-bg/90 border border-accent/30 rounded flex flex-col gap-2 font-mono text-[10px] shadow-xs">
                {/* Panel Header Toggle */}
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={toggleScatterSettingsExpanded}
                    className="flex items-center gap-1.5 text-text-muted hover:text-text-primary transition-colors cursor-pointer text-[10px] font-bold uppercase tracking-wider text-left"
                    title={t("Toggle SCATTER settings panel", "スケーター詳細設定パネルの展開/折りたたみ")}
                  >
                    {isScatterSettingsExpanded ? (
                      <ChevronDown size={14} className="text-accent shrink-0" />
                    ) : (
                      <ChevronRight size={14} className="text-accent shrink-0" />
                    )}
                    <ScatterChart size={12} className="text-accent shrink-0" />
                    <span>{t("SCATTER SETTINGS", "スケーター詳細設定")}</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <span className="text-accent font-bold text-[10px] tabular-nums">
                      {scatterLimit}枚
                    </span>
                    <button
                      type="button"
                      onClick={handleReshuffleScatter}
                      className="px-1.5 py-0.5 bg-accent/20 hover:bg-accent text-accent hover:text-accent-text border border-accent/40 rounded transition-all font-bold text-[9px] flex items-center gap-1 cursor-pointer"
                      title={t("Reshuffle layout and sampled images", "スケーター配置・抽出画像を再シャッフル")}
                    >
                      <RefreshCw size={10} />
                      <span>{t("SHUFFLE", "再シャッフル")}</span>
                    </button>
                  </div>
                </div>

                {/* Collapsible Body */}
                {isScatterSettingsExpanded && (
                  <div className="flex flex-col gap-2 pt-2 border-t border-panel-border/60">
                    <div className="flex items-center justify-between">
                      <span className="text-text-muted uppercase tracking-wider font-bold flex items-center gap-1">
                        <ScatterChart size={12} className="text-accent" />
                        {t("SCATTER DISPLAY MAX", "SCATTER表示枚数上限")}
                      </span>
                      <span className="text-accent font-bold text-xs">{scatterLimit}枚</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="range"
                        min="10"
                        max="100"
                        step="5"
                        value={scatterLimit}
                        onChange={(e) => handleUpdateScatterLimit(Number(e.target.value))}
                        className="flex-1 h-1.5 bg-panel-border rounded-lg appearance-none cursor-pointer accent-accent"
                        title={t("Adjust SCATTER max display count (10 - 100 images)", "SCATTER表示上限枚数を調整 (10枚〜100枚)")}
                      />
                    </div>
                    <div className="flex justify-between items-center gap-1 pt-0.5">
                      {[10, 20, 30, 50, 75, 100].map((num) => (
                        <button
                          key={num}
                          type="button"
                          onClick={() => handleUpdateScatterLimit(num)}
                          className={cn(
                            "flex-1 py-1 text-[9px] font-bold rounded transition-all text-center border cursor-pointer",
                            scatterLimit === num
                              ? "bg-accent border-accent text-accent-text shadow-xs"
                              : "bg-panel-bg border-panel-border/80 text-text-muted hover:text-text-primary hover:border-text-muted"
                          )}
                          title={`Set limit to ${num} images`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>

                    {/* ASPECT RATIO MODE TOGGLE */}
                    <div className="flex flex-col gap-1 pt-1.5 border-t border-panel-border/60">
                      <span className="text-text-muted uppercase tracking-wider font-bold text-[9px]">
                        {t("CARD RATIO (ASPECT)", "枠形状 (アスペクト比)")}
                      </span>
                      <div className="grid grid-cols-2 gap-1 font-mono text-[9px]">
                        <button
                          type="button"
                          onClick={() => handleUpdateScatterAspectMode("natural")}
                          className={cn(
                            "py-1 px-1 border transition-all text-center rounded-xs cursor-pointer flex items-center justify-center gap-1",
                            scatterAspectMode === "natural"
                              ? "border-accent bg-accent/20 text-accent font-bold shadow-xs"
                              : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                          )}
                          title={t("Keep original aspect ratio (Portrait / Landscape / Square mixed)", "長方形・縦長・横長・正方形の混在表示")}
                        >
                          <Smartphone size={10} className="rotate-90 text-accent" />
                          <span>{t("MIXED / NATURAL", "縦横比混在")}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleUpdateScatterAspectMode("square")}
                          className={cn(
                            "py-1 px-1 border transition-all text-center rounded-xs cursor-pointer flex items-center justify-center gap-1",
                            scatterAspectMode === "square"
                              ? "border-accent bg-accent/20 text-accent font-bold shadow-xs"
                              : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                          )}
                          title={t("Force all cards to square", "すべての枠を正方形に統一")}
                        >
                          <Square size={10} />
                          <span>{t("SQUARE", "正方形統一")}</span>
                        </button>
                      </div>
                    </div>

                    <div className="text-[9px] text-text-muted pt-1.5 border-t border-panel-border/60 flex items-center justify-between">
                      <span>💡 {t("Wheel to Zoom Image Scale", "ホイール回転で拡大縮小")}</span>
                      <span className="text-accent font-bold tabular-nums">{itemScale}px</span>
                    </div>

                    {/* ROTATION ANGLE RANGE TOGGLE */}
                    <div className="flex flex-col gap-1 pt-1.5 border-t border-panel-border/60">
                      <div className="flex items-center justify-between font-mono text-[9px]">
                        <span className="text-text-muted uppercase tracking-wider font-bold">
                          {t("ROTATION ANGLE", "傾き角度範囲")}
                        </span>
                        <span className="text-accent font-bold">±{scatterRotationRange}°</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 font-mono text-[9px]">
                        {[
                          { label: "±15°", val: 15 },
                          { label: "±30°", val: 30 },
                          { label: "±45°", val: 45 },
                          { label: "±60°", val: 60 },
                        ].map((item) => (
                          <button
                            key={item.val}
                            type="button"
                            onClick={() => handleUpdateScatterRotationRange(item.val)}
                            className={cn(
                              "py-1 border transition-all text-center rounded-xs cursor-pointer font-bold",
                              scatterRotationRange === item.val
                                ? "border-accent bg-accent/20 text-accent shadow-xs"
                                : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                            )}
                            title={`Scatter rotation range: ±${item.val}°`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

                  </Panel>
                );
              } else if (section.id === "navigation") {
                return (
                  <Panel
                    key="navigation"
                    title={
                      <div className="flex items-center justify-between w-full pr-1">
                        <div className="flex items-center gap-1.5">
                          <Undo size={13} className="text-accent" />
                          <span>{t("NAVIGATION HISTORY", "閲覧ナビゲーション")}</span>
                        </div>
                        <span className="text-[9px] font-mono text-accent font-bold tabular-nums">
                          {navIndex + 1} / {navHistory.length}
                        </span>
                      </div>
                    }
                    className="shrink-0"
                    isCollapsible
                    isExpanded={isNavExpanded}
                    onToggle={() => setIsNavExpanded(!isNavExpanded)}
                    dragHandle
                  >
                    <div className="flex gap-2">
                      <SolidButton
                        disabled={!canNavBack}
                        onClick={handleNavBack}
                        className={cn(
                          "flex-1 justify-center text-[10px] h-8 gap-1.5 font-mono transition-opacity cursor-pointer",
                          !canNavBack && "opacity-40 cursor-not-allowed"
                        )}
                        title={t("Go back to previous folder/dataset view", "前の閲覧状態に戻る")}
                      >
                        <ChevronLeft size={14} /> BACK (戻る)
                      </SolidButton>
                      <SolidButton
                        disabled={!canNavNext}
                        onClick={handleNavNext}
                        className={cn(
                          "flex-1 justify-center text-[10px] h-8 gap-1.5 font-mono transition-opacity cursor-pointer",
                          !canNavNext && "opacity-40 cursor-not-allowed"
                        )}
                        title={t("Go forward to next folder/dataset view", "次の閲覧状態に進む")}
                      >
                        NEXT (進む) <ChevronRight size={14} />
                      </SolidButton>
                    </div>
                  </Panel>
                );
              } else if (section.id === "datasets") {

  return (
                  <Panel
                    key="datasets"
                    title={
                      <div className="flex items-center justify-between w-full pr-1">
                        <span>{t("02 DATA SETS", "02 データセット")}</span>
                        <div className="flex items-center gap-1 font-mono text-[9px] shrink-0" onClick={(e) => e.stopPropagation()}>
                          <span className="text-text-muted text-[9px] mr-0.5">{t("SIZE:", "サイズ:")}</span>
                          {[
                            { id: "xs", label: "XS" },
                            { id: "sm", label: "SM" },
                            { id: "base", label: "MD" },
                            { id: "lg", label: "LG" },
                            { id: "xl", label: "XL" },
                          ].map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setSidebarFontSize(f.id as any)}
                              className={cn(
                                "px-1.5 py-0.5 border transition-all text-[9px] rounded-xs cursor-pointer",
                                sidebarFontSize === f.id
                                  ? "border-accent bg-accent/30 text-accent font-bold"
                                  : "border-panel-border/60 text-text-muted hover:text-text-primary bg-panel-bg"
                              )}
                              title={`Sidebar font size: ${f.label}`}
                            >
                              {f.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    }
                    className={cn("shrink-0 flex flex-col", isDataSetsExpanded && "flex-1 min-h-[200px]")}
                    contentClassName="flex flex-col p-4 overflow-hidden gap-3 h-full"
                    isCollapsible
                    isExpanded={isDataSetsExpanded}
                    onToggle={() => setIsDataSetsExpanded(!isDataSetsExpanded)}
                    dragHandle
                  >
                    <div className="flex gap-1.5 shrink-0">
                      <SolidButton
                        onClick={() => handleOpenNewCategoryModal(activeCategoryId)}
                        className="flex-1 justify-center text-folder-icon text-[11px] gap-1 px-1.5"
                        title={t("Create new folder", "新規フォルダーを作成")}
                      >
                        <FolderPlus size={13} />
                        <span>+ {t("NEW FOLDER", "フォルダー")}</span>
                      </SolidButton>
                      <SolidButton
                        onClick={() => handleAddDatasetClick(activeCategoryId)}
                        className="flex-1 justify-center text-accent text-[11px] gap-1 px-1.5"
                        title={t("Create new dataset", "新規データセットを作成")}
                      >
                        <FilePlus size={13} />
                        <span>+ {t("NEW SET", "セット")}</span>
                      </SolidButton>
                      <SolidButton
                        onClick={() =>
                          setDatasetViewMode((v) =>
                            v === "list" ? "dropdown" : "list",
                          )
                        }
                        className="px-2.5"
                        title="TOGGLE VIEW MODE"
                      >
                        {datasetViewMode === "dropdown" ? (
                          <List size={16} />
                        ) : (
                          <ChevronDown size={16} />
                        )}
                      </SolidButton>

                      <SolidButton
                        onClick={handleClear}
                        className="px-2.5"
                        title="CLEAR DATABASE"
                      >
                        <Trash2 size={16} />
                      </SolidButton>
                    </div>

            <div className="shrink-0 flex flex-col gap-2">
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                className="hidden"
                webkitdirectory=""
                directory=""
                multiple
              />
              <SolidButton
                onClick={handleReadDirectoryClick}
                disabled={isLoading || isReadingDirectory || !activeDatasetId || activeDatasetId === "all"}
                className="w-full text-[10px] relative"
              >
                <div className="absolute left-4 top-1/2 -translate-y-1/2">
                  <FolderOpen size={14} />
                </div>
                <span className="w-full text-center tracking-widest">
                  {isReadingDirectory
                    ? t("READING...", "読み込み中...")
                    : t("ADD DIR TO SET", "ディレクトリ追加")}
                </span>
              </SolidButton>
              <div className="flex justify-between text-[10px] font-mono text-text-muted px-1">
                <span>{t("TOTAL DB IMAGES:", "総データ数:")}</span>
                <span className="text-text-primary">{totalImagesCount}</span>
              </div>
            </div>
            
            <div className="border-t border-panel-border flex flex-col min-h-[80px] flex-1 overflow-hidden">
              {datasetViewMode === "list" ? (
                <CategoryTree
                  categories={categories}
                  datasets={datasets}
                  datasetCounts={datasetCounts}
                  activeDatasetId={activeDatasetId}
                  activeCategoryId={activeCategoryId}
                  expandedCategoryIds={expandedCategoryIds}
                  favoriteDatasetId={favoriteDatasetId}
                  favoriteDatasetIds={favoriteDatasetIds}
                  sidebarFontSize={sidebarFontSize}
                  onSelectDataset={(id) => {
                    pendingScrollRestoreRef.current = null;
                    pendingResetToTopRef.current = true;
                    resetViewScrollToTop();
                    if (activeDatasetId === id && sortedImages.length > 0) {
                      isScrollTrackingUpdateRef.current = true;
                      setSelectedImage(sortedImages[0]);
                    }
                    setActiveDatasetId(id);
                    setSearchQuery("");
                    setSearchInput("");
                  }}
                  onSelectCategory={(id) => {
                    pendingScrollRestoreRef.current = null;
                    pendingResetToTopRef.current = true;
                    resetViewScrollToTop();
                    setActiveCategoryId(id);
                    setActiveDatasetId(null);
                    setIsCategoryImagesView(false);
                    setSearchQuery("");
                    setSearchInput("");
                  }}
                  onToggleExpand={handleToggleCategoryExpand}
                  onExpandAllCategories={handleExpandAllCategories}
                  onCollapseAllCategories={handleCollapseAllCategories}
                  onTogglePinDataset={handleTogglePinDataset}
                  onToggleFavorite={(id, e) => {
                    e.stopPropagation();
                    handleToggleFavoriteDatasetSlot(id);
                  }}
                  onSetMainFavorite={(id, e) => {
                    e.stopPropagation();
                    handleSetMainFavoriteDataset(id);
                  }}
                  onExportDataset={(id) => handleExportDatasets([id])}
                  onRenameDataset={handleRenameDatasetClick}
                  onDeleteDataset={handleDeleteDataset}
                  onAddCategory={handleOpenNewCategoryModal}
                  onAddDataset={(catId) => handleAddDatasetClick(catId)}
                  onRenameCategory={handleOpenRenameCategoryModal}
                  onDeleteCategory={handleDeleteCategoryClick}
                  onMoveDatasetToCategory={handleMoveDatasetToCategory}
                  onMoveCategoryParent={handleMoveCategoryParent}
                  onReorderDatasets={handleReorderDatasetItems}
                  onReorderCategories={handleReorderCategories}
                  onRequestMoveDatasetModal={handleRequestMoveDatasetModal}
                  onRequestMoveCategoryModal={handleRequestMoveCategoryModal}
                  onRequestColorCategoryModal={(cat) => {
                    setColorCategoryModalTarget(cat);
                    setColorCategoryInput(cat.color || themeFolderColors[theme] || "#fbbf24");
                    setCategoryIconInput(cat.icon || "folder");
                  }}
                  onBulkDeleteItems={handleBulkDeleteItems}
                  onBulkMoveItems={handleBulkMoveItems}
                  t={t}
                />
              ) : (
                <div className="pt-3 overflow-y-auto flex flex-col gap-3 h-full scrollbar-dark pr-1">
                  <select
                    className="w-full bg-root-bg border border-panel-border text-text-primary px-3 py-2 outline-none text-xs font-mono"
                    value={activeDatasetId || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      pendingScrollRestoreRef.current = null;
                      pendingResetToTopRef.current = true;
                      resetViewScrollToTop();
                      setActiveDatasetId(val === "" ? null : val);
                      setSearchQuery("");
                      setSearchInput("");
                    }}
                  >
                    <option value="" className="bg-white text-black">ALL IMAGE DATA ({totalImagesCount})</option>
                    {/* Unclassified datasets */}
                    {datasets.filter((d) => !d.categoryId).length > 0 && (
                      <optgroup label="── ROOT / UNCLASSIFIED ──">
                        {datasets
                          .filter((d) => !d.categoryId)
                          .map((ds) => (
                            <option key={ds.id} value={ds.id} className="bg-white text-black">
                              {ds.isPinned ? "📌 " : ""}{ds.name} ({datasetCounts[ds.id] || 0})
                            </option>
                          ))}
                      </optgroup>
                    )}
                    {/* Categorized datasets */}
                    {categories.map((cat) => {
                      const catDs = datasets.filter((d) => d.categoryId === cat.id);
                      if (catDs.length === 0) return null;
                      const catBreadcrumbs = getCategoryBreadcrumbs(cat.id)
                        .map((c) => c.name)
                        .join(" > ");
                      return (
                        <optgroup key={cat.id} label={`📁 ${catBreadcrumbs}`}>
                          {catDs.map((ds) => (
                            <option key={ds.id} value={ds.id} className="bg-white text-black">
                              {ds.isPinned ? "📌 " : ""}{ds.name} ({datasetCounts[ds.id] || 0})
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                  {activeDatasetId && (
                    <div className="flex justify-between items-center px-1">
                      <span className="text-text-muted text-[10px]">
                        ACTIONS
                      </span>
                      <div className="flex gap-3 text-text-secondary">
                        <button
                          onClick={(e) =>
                            handleMoveDatasetTop(e, activeDatasetId)
                          }
                          title="MOVE TO TOP"
                          className="hover:text-amber-500"
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          onClick={(e) =>
                            handleMoveDatasetBottom(e, activeDatasetId)
                          }
                          title="MOVE TO BOTTOM"
                          className="hover:text-amber-500"
                        >
                          <ArrowDown size={14} />
                        </button>
                        {activeDatasetId !== "all" && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleExportDatasets([activeDatasetId]);
                            }}
                            title="EXPORT THIS DATASET"
                            className="hover:text-accent"
                          >
                            <Download size={14} />
                          </button>
                        )}
                        <button
                          onClick={(e) => {
                            const ds = datasets.find(
                              (d) => d.id === activeDatasetId,
                            );
                            if (ds) handleRenameDatasetClick(e, ds.id, ds.name);
                          }}
                          title="RENAME DATASET"
                          className="hover:text-amber-500 font-mono text-xs "
                        >
                          [E]
                        </button>
                        <button
                          onClick={(e) =>
                            handleDeleteDataset(e, activeDatasetId)
                          }
                          title="DELETE DATASET"
                          className="hover:text-red-500"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
            {/* DROP ZONES */}
            <div className="shrink-0 flex gap-2 pt-2 border-t border-panel-border mt-auto">
              {/* ADD TO ACTIVE DATASET AREA */}
              <div
                className={cn(
                  "flex-1 border border-dashed flex flex-col items-center justify-center transition-all duration-300 py-3 rounded cursor-pointer",
                  dragTarget === "add" ? "border-accent bg-accent/10" : "border-text-muted bg-panel-bg text-text-muted hover:border-text-secondary hover:text-text-secondary"
                )}
                onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget("add"); }}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget("add"); e.dataTransfer.dropEffect = "copy"; }}
                onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget(null); }}
                onDrop={(e) => { 
                   e.preventDefault(); e.stopPropagation();
                   handleFilesDrop(e, false);
                   setDragTarget(null);
                }}
              >
                <FolderPlus size={16} className={dragTarget === "add" ? "text-accent mb-1" : "mb-1"} />
                <span className={cn("text-[9px] tracking-widest text-center leading-tight font-mono", dragTarget === "add" ? "text-text-primary" : "")}>
                  {t("ADD TO", "現在のリストに")}<br/>{t("ACTIVE", "追加")}
                </span>
              </div>
              
              {/* CREATE NEW DATASET AREA */}
              <div
                className={cn(
                  "flex-1 border border-dashed flex flex-col items-center justify-center transition-all duration-300 py-3 rounded cursor-pointer",
                  dragTarget === "new" ? "border-accent bg-accent/10" : "border-text-muted bg-panel-bg text-text-muted hover:border-text-secondary hover:text-text-secondary"
                )}
                onDragEnter={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget("new"); }}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget("new"); e.dataTransfer.dropEffect = "copy"; }}
                onDragLeave={(e) => { e.preventDefault(); e.stopPropagation(); setDragTarget(null); }}
                onDrop={(e) => {
                   e.preventDefault(); e.stopPropagation();
                   handleFilesDrop(e, true);
                   setDragTarget(null);
                }}
              >
                <FolderOpen size={16} className={dragTarget === "new" ? "text-accent mb-1" : "mb-1"} />
                <span className={cn("text-[9px] tracking-widest text-center leading-tight font-mono", dragTarget === "new" ? "text-text-primary" : "")}>
                  {t("CREATE BY", "フォルダー名で")}<br/>{t("FOLDER", "リストを作成")}
                </span>
              </div>
            </div>
                  </Panel>
                );
              } else if (section.id === "trackInfo" || section.id === "commandInfo") {
                return (
                  <Panel
                    key="commandInfo"
                    title={
                      <div className="flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider">
                        {/* 03 COMMAND */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isTrackInfoCollapsed) {
                              setIsTrackInfoCollapsed(false);
                              setBottomPanelTab("command");
                            } else if (bottomPanelTab === "command") {
                              setIsTrackInfoCollapsed(true);
                            } else {
                              setBottomPanelTab("command");
                            }
                          }}
                          className={cn(
                            "px-1.5 py-0.5 transition-colors duration-150 flex items-center gap-1 border rounded-xs cursor-pointer font-bold shrink-0 select-none",
                            !isTrackInfoCollapsed && bottomPanelTab === "command"
                              ? "bg-accent text-accent-text border-accent shadow-xs"
                              : "border-transparent text-text-secondary hover:text-text-primary hover:bg-white/5"
                          )}
                          title={t("Command Shortcut List", "ショートカット一覧")}
                        >
                          <Terminal size={11} className="shrink-0" />
                          <span>{t("03 CMD", "03 コマンド")}</span>
                        </button>

                        {/* GENERAL SETTINGS */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isTrackInfoCollapsed) {
                              setIsTrackInfoCollapsed(false);
                              setBottomPanelTab("general");
                            } else if (bottomPanelTab === "general") {
                              setIsTrackInfoCollapsed(true);
                            } else {
                              setBottomPanelTab("general");
                            }
                          }}
                          className={cn(
                            "px-1.5 py-0.5 transition-colors duration-150 flex items-center gap-1 border rounded-xs cursor-pointer font-bold shrink-0 select-none",
                            !isTrackInfoCollapsed && bottomPanelTab === "general"
                              ? "bg-accent text-accent-text border-accent shadow-xs"
                              : "border-transparent text-text-secondary hover:text-text-primary hover:bg-white/5"
                          )}
                          title={t("General & Wheel Settings", "ホイール・一般設定")}
                        >
                          <Mouse size={11} className="shrink-0" />
                          <span>{t("GENERAL", "一般設定")}</span>
                        </button>

                        {/* APPEARANCE / COLOR SETTINGS */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isTrackInfoCollapsed) {
                              setIsTrackInfoCollapsed(false);
                              setBottomPanelTab("appearance");
                            } else if (bottomPanelTab === "appearance") {
                              setIsTrackInfoCollapsed(true);
                            } else {
                              setBottomPanelTab("appearance");
                            }
                          }}
                          className={cn(
                            "px-1.5 py-0.5 transition-colors duration-150 flex items-center gap-1 border rounded-xs cursor-pointer font-bold shrink-0 select-none",
                            !isTrackInfoCollapsed && bottomPanelTab === "appearance"
                              ? "bg-accent text-accent-text border-accent shadow-xs"
                              : "border-transparent text-text-secondary hover:text-text-primary hover:bg-white/5"
                          )}
                          title={t("Appearance & Color Settings", "外観・カラー設定")}
                        >
                          <Palette size={11} className="shrink-0" />
                          <span>{t("COLOR", "外観・カラー")}</span>
                        </button>

                        {/* 04 QUICK STOCK */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isTrackInfoCollapsed) {
                              setIsTrackInfoCollapsed(false);
                              setBottomPanelTab("stock");
                            } else if (bottomPanelTab === "stock") {
                              setIsTrackInfoCollapsed(true);
                            } else {
                              setBottomPanelTab("stock");
                            }
                          }}
                          className={cn(
                            "px-1.5 py-0.5 transition-colors duration-150 flex items-center gap-1 border rounded-xs cursor-pointer font-bold shrink-0 select-none",
                            !isTrackInfoCollapsed && bottomPanelTab === "stock"
                              ? "bg-accent text-accent-text border-accent shadow-xs"
                              : "border-transparent text-text-secondary hover:text-text-primary hover:bg-white/5"
                          )}
                          title={t("Quick Stock (Save & restore scroll states)", "クイックストック（閲覧・スクロール位置保存）")}
                        >
                          <Zap size={11} className={cn("shrink-0", !isTrackInfoCollapsed && bottomPanelTab === "stock" ? "fill-current" : "text-text-muted")} />
                          <span>{t("STOCK", "ストック")}</span>
                          {quickStocks.length > 0 && (
                            <span className={cn(
                              "text-[8px] px-1 py-0 rounded-full font-mono font-bold leading-none shrink-0 tabular-nums",
                              !isTrackInfoCollapsed && bottomPanelTab === "stock" ? "bg-black/20 text-accent-text" : "bg-panel-border/60 text-text-muted"
                            )}>
                              {quickStocks.length}
                            </span>
                          )}
                        </button>
                      </div>
                    }
                    headerRight={
                      !isTrackInfoCollapsed && (
                        <div className="flex items-center gap-1 font-mono text-[9px] mr-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isBottomPanelWide) {
                                setIsBottomPanelWide(false);
                                setBottomPanelHeight(330);
                              } else {
                                setIsBottomPanelWide(true);
                              }
                            }}
                            className={cn(
                              "px-1.5 py-0.5 border rounded-xs transition-all cursor-pointer font-bold",
                              isBottomPanelWide
                                ? "border-accent bg-accent/20 text-accent shadow-xs"
                                : "border-panel-border hover:border-accent hover:text-accent text-text-muted"
                            )}
                            title={t("Toggle wide panel (expands to the bottom) or compact", "ワイド表示（最下部まで全開）／コンパクト表示切替")}
                          >
                            {isBottomPanelWide ? "COMPACT" : "WIDE"}
                          </button>
                        </div>
                      )
                    }
                    className={cn(
                      "flex flex-col items-center min-w-0 w-full relative group/bpanel",
                      !isResizingBottomPanel && "transition-all duration-200",
                      isTrackInfoCollapsed
                        ? "h-[34px] shrink-0"
                        : isBottomPanelWide
                        ? "flex-1 min-h-[280px]"
                        : "shrink-0",
                    )}
                    style={!isTrackInfoCollapsed && !isBottomPanelWide ? { height: `${bottomPanelHeight}px` } : undefined}
                    contentClassName={cn(
                      "flex flex-col w-full min-w-0 transition-opacity duration-300 relative",
                      isTrackInfoCollapsed
                        ? "opacity-0 p-0 pointer-events-none hidden"
                        : "opacity-100 p-3 flex-1 min-h-0 overflow-hidden",
                    )}
                    isCollapsible
                    isExpanded={!isTrackInfoCollapsed}
                    onToggle={() => setIsTrackInfoCollapsed(!isTrackInfoCollapsed)}
                    dragHandle
                  >
                    {!isTrackInfoCollapsed && (
                      <div className="flex flex-col gap-3 h-full w-full min-w-0 overflow-y-auto pr-1 select-none text-[11px] relative">
                        {/* TOP RESIZE HANDLE (DRAG UP TO EXPAND) */}
                        <div
                          className="absolute -top-3 left-0 right-0 h-4 cursor-row-resize z-40 flex items-center justify-center opacity-0 group-hover/bpanel:opacity-100 hover:!opacity-100 transition-opacity"
                          title={t("Drag up to expand height, down to shrink (Double click to reset)", "上にドラッグして広げる、下にドラッグして縮める（ダブルクリックで切替）")}
                          onDoubleClick={() => setIsBottomPanelWide((prev) => !prev)}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            setIsBottomPanelWide(false);
                            setIsResizingBottomPanel(true);
                            const startY = e.clientY;
                            const startH = bottomPanelHeight;
                            const onMove = (ev: PointerEvent) => {
                              const delta = startY - ev.clientY;
                              setBottomPanelHeight(Math.min(850, Math.max(160, startH + delta)));
                            };
                            const onUp = () => {
                              setIsResizingBottomPanel(false);
                              window.removeEventListener("pointermove", onMove);
                              window.removeEventListener("pointerup", onUp);
                            };
                            window.addEventListener("pointermove", onMove);
                            window.addEventListener("pointerup", onUp);
                          }}
                        >
                          <div className="w-16 h-1 rounded-full bg-panel-border/80 hover:bg-accent transition-colors shadow-xs" />
                        </div>

                        {/* BOTTOM RESIZE HANDLE (DRAG DOWN TO EXPAND) */}
                        <div
                          className="absolute -bottom-3 left-0 right-0 h-4 cursor-row-resize z-40 flex items-center justify-center opacity-0 group-hover/bpanel:opacity-100 hover:!opacity-100 transition-opacity"
                          title={t("Drag down to expand height, up to shrink (Double click to reset)", "下にドラッグして広げる、上にドラッグして縮める（ダブルクリックで切替）")}
                          onDoubleClick={() => setIsBottomPanelWide((prev) => !prev)}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            setIsBottomPanelWide(false);
                            setIsResizingBottomPanel(true);
                            const startY = e.clientY;
                            const startH = bottomPanelHeight;
                            const onMove = (ev: PointerEvent) => {
                              const delta = ev.clientY - startY;
                              setBottomPanelHeight(Math.min(850, Math.max(160, startH + delta)));
                            };
                            const onUp = () => {
                              setIsResizingBottomPanel(false);
                              window.removeEventListener("pointermove", onMove);
                              window.removeEventListener("pointerup", onUp);
                            };
                            window.addEventListener("pointermove", onMove);
                            window.addEventListener("pointerup", onUp);
                          }}
                        >
                          <div className="w-16 h-1 rounded-full bg-panel-border/80 hover:bg-accent transition-colors shadow-xs" />
                        </div>
                        {bottomPanelTab === "command" && (
                          <>
                            {/* 一覧画面 (LIST / GRID) */}
                            <div className="flex flex-col gap-1.5">
                              <span className="font-mono text-[9px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-0.5">
                                {t("GRID / LIST MODE", "一覧画面")}
                              </span>
                              <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-center">
                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Space
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Auto Scroll Play / Stop", "自動スクロール 開始/停止")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  ↑ / ↓
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Auto Scroll / Change Dir", "自動スクロール / 向き切替")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  T
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Scroll Speed (1x - 4x)", "スクロール速度切替 (1x〜4x)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Drag / Wheel
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("List Drag / Jog: Speed / Click: Stop", "一覧ドラッグ・ジョグで速度調整 / クリック停止")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  ← / → (or テンキー 4/6)
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Select Prev / Next Image", "前 / 次の画像選択 (テンキー 4/6)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-accent/40 text-accent text-center min-w-[24px]">
                                  テンキー + / -
                                </kbd>
                                <span className="text-text-secondary truncate font-bold text-accent">
                                  {t("Numpad Speed Adjust (+50px/s / -50px/s)", "テンキー速度調整 (+で加速 / -で減速)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  テンキー 8 / 2 / 5
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Scroll Up / Down / Stop", "スクロール移動 (8:上 / 2:下 / 5:停止)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Shift + ↑/↓
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Switch Dataset", "データセット切替")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Enter
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Open Fullscreen", "全画面で開く")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  P / テンキー .
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Portrait Rotate (P / Numpad .)", "画面向き回転 (縦/横)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  F / テンキー /
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Browser Fullscreen (F / Numpad /)", "ブラウザ全画面切替 (F / テンキー /)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-amber-500/40 text-amber-400 text-center min-w-[24px]">
                                  K
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Quick Stock Current Position", "現在位置をクイックストック保存")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-amber-500/40 text-amber-400 text-center min-w-[24px]">
                                  Shift + K
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Open Quick Stock Drawer", "ストック一覧パネルを開閉")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-accent/40 text-accent text-center min-w-[24px]">
                                  U / テンキー *
                                </kbd>
                                <span className="text-text-secondary truncate font-bold text-accent">
                                  {t("Toggle Clean View (Hide / Restore All UI)", "クリーン表示（全UIの一括非表示・復元）")}
                                </span>
                              </div>
                            </div>

                            {/* 全画面モード (FULLSCREEN & SLIDESHOW) */}
                            <div className="flex flex-col gap-1.5 mt-1">
                              <span className="font-mono text-[9px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-0.5">
                                {t("FULLSCREEN & SLIDESHOW", "全画面 & スライドショー")}
                              </span>
                              <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 items-center">
                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Space
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Play / Stop Slideshow", "スライドショー 再生/停止")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  S
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Direction (FWD / REV)", "再生方向切替 (順/逆)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  T
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Interval (1s - 10s)", "スライド秒数切替 (1s〜10s)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Z / テンキー 5
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Zoom to Fill / Reset (Z / 5)", "画面フィット (ズーム切替)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  C
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Set as List Cover", "カバー画像設定/解除")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  R / テンキー 0
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Rotate (Tap: Reset / Hold: Free)", "画像回転 (タップ: 復元・45° / 長押し: 連続回転)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  H
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Flip Horizontal", "左右反転")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  U / テンキー *
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Toggle UI Display (U / Numpad *)", "操作UIの表示/非表示 (U / テンキー *)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  + / -
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Zoom In / Out", "ズーム拡大 / 縮小")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  ← / →
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Prev / Next Image", "前 / 次の画像")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Shift + ←/→
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Switch Dataset", "データセット切替")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Delete
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Hide (Secret)", "一時非表示 (シークレット)")}
                                </span>

                                <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-btn-bg border border-btn-border text-text-primary text-center min-w-[24px]">
                                  Esc / BS
                                </kbd>
                                <span className="text-text-secondary truncate">
                                  {t("Close Fullscreen", "全画面を閉じる")}
                                </span>
                              </div>
                            </div>
                          </>
                        )}

                        {bottomPanelTab === "general" && (
                          <div className="flex flex-col gap-3.5 text-[11px]">
                            {/* 0. OPEN IMAGE ACTION (SINGLE / DOUBLE CLICK) */}
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Mouse size={12} className="text-accent" />
                                  <span>{t("OPEN IMAGE ACTION", "画像を開く操作")}</span>
                                </div>
                                <span className="text-[9px] text-accent font-mono uppercase font-bold">
                                  {openAction === "click" ? t("SINGLE CLICK", "シングルクリック") : t("DOUBLE CLICK", "ダブルクリック")}
                                </span>
                              </div>

                              <div className="text-[10px] text-text-muted leading-tight">
                                {t(
                                  "Set click trigger to open images in full screen view.",
                                  "一覧画面で画像をクリックした時に全画面表示で開くトリガー（シングルクリック／ダブルクリック）を設定します。"
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setOpenAction("click")}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    openAction === "click"
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <span className="font-bold">{t("SINGLE CLICK", "シングルクリック (基本)")}</span>
                                  <span className="text-[9px] text-text-muted">1回クリックで開く</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setOpenAction("dblclick")}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    openAction === "dblclick"
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <span className="font-bold">{t("DOUBLE CLICK", "ダブルクリック")}</span>
                                  <span className="text-[9px] text-text-muted">2回連続クリックで開く</span>
                                </button>
                              </div>
                            </div>

                            {/* 1. MOUSE WHEEL SENSITIVITY / SCROLL WIDTH */}
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Mouse size={12} className="text-accent" />
                                  <span>{t("WHEEL SENSITIVITY", "ホイール感度・移動幅")}</span>
                                </div>
                                <span className="text-accent font-bold font-mono text-[11px] tabular-nums">
                                  {wheelSensitivity.toFixed(2)}x ({Math.round(wheelSensitivity * 100)}%)
                                </span>
                              </div>

                              <div className="text-[10px] text-text-muted leading-tight">
                                {t(
                                  "Adjust wheel acceleration & scroll step size for your mouse/PC.",
                                  "マウスホイール回転時の加速率・移動幅を調整します。PCやマウスの環境に合わせて微調整できます。"
                                )}
                              </div>

                              <div className="flex items-center gap-2 pt-0.5">
                                <input
                                  type="range"
                                  min="0.1"
                                  max="2.5"
                                  step="0.05"
                                  value={wheelSensitivity}
                                  tabIndex={-1}
                                  onChange={(e) => setWheelSensitivity(parseFloat(e.target.value))}
                                  onMouseUp={(e) => (e.target as HTMLElement).blur()}
                                  onPointerUp={(e) => (e.target as HTMLElement).blur()}
                                  className="w-full h-1.5 bg-btn-bg border border-btn-border rounded-lg appearance-none cursor-pointer accent-accent"
                                />
                              </div>

                              {/* Sensitivity Presets */}
                              <div className="flex items-center gap-1 font-mono text-[9px]">
                                {[
                                  { label: "0.3x (極低)", val: 0.3 },
                                  { label: "0.6x (控えめ)", val: 0.6 },
                                  { label: "1.0x (標準)", val: 1.0 },
                                  { label: "1.5x (高速)", val: 1.5 },
                                  { label: "2.0x (爆速)", val: 2.0 },
                                ].map((preset) => (
                                  <button
                                    key={preset.val}
                                    type="button"
                                    onClick={() => setWheelSensitivity(preset.val)}
                                    className={cn(
                                      "flex-1 py-1 border transition-all text-[9px] text-center rounded-xs cursor-pointer",
                                      Math.abs(wheelSensitivity - preset.val) < 0.01
                                        ? "border-accent bg-accent/20 text-accent font-bold shadow-xs"
                                        : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                                    )}
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* 2. WHEEL ROTATION DIRECTION (INVERT) */}
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <RotateCw size={12} className="text-accent" />
                                  <span>{t("WHEEL DIRECTION", "ホイール回転方向")}</span>
                                </div>
                                <span className="text-[9px] text-accent font-mono uppercase font-bold">
                                  {wheelInvert ? t("INVERTED (↑)", "反転 (上↑)") : t("NORMAL (↓)", "標準 (下↓)")}
                                </span>
                              </div>

                              <div className="text-[10px] text-text-muted leading-tight">
                                {t(
                                  "Choose whether wheel down scrolls forward/down or upward.",
                                  "ホイールを手前（下）に回した時のスクロール方向を切り替えます。"
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setWheelInvert(false)}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    !wheelInvert
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <ArrowDown size={12} className="text-sky-400" />
                                    <span>{t("NORMAL", "標準 (下回転: ↓)")}</span>
                                  </div>
                                  <span className="text-[9px] text-text-muted">下回転で下へスクロール</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setWheelInvert(true)}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    wheelInvert
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <ArrowUp size={12} className="text-amber-400" />
                                    <span>{t("INVERT", "反転 (下回転: ↑)")}</span>
                                  </div>
                                  <span className="text-[9px] text-text-muted">下回転で上へスクロール</span>
                                </button>
                              </div>
                            </div>

                            {/* 3. DRAG SCROLL DIRECTION (INVERT) */}
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <MoveVertical size={12} className="text-accent" />
                                  <span>{t("DRAG DIRECTION", "ドラッグスクロール方向")}</span>
                                </div>
                                <span className="text-[9px] text-accent font-mono uppercase font-bold">
                                  {dragInvert ? t("INVERTED (↑)", "反転 (下引: ↑)") : t("NORMAL (↓)", "標準 (下引: ↓)")}
                                </span>
                              </div>

                              <div className="text-[10px] text-text-muted leading-tight">
                                {t(
                                  "Choose whether dragging down scrolls forward/down or upward.",
                                  "一覧を掴んで下へ滑らせた時のスクロール方向を切り替えます。"
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setDragInvert(false)}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    !dragInvert
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <ArrowDown size={12} className="text-sky-400" />
                                    <span>{t("NORMAL", "標準 (下ドラッグ: ↓)")}</span>
                                  </div>
                                  <span className="text-[9px] text-text-muted">下へ引いて下へスクロール</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setDragInvert(true)}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    dragInvert
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <ArrowUp size={12} className="text-amber-400" />
                                    <span>{t("INVERT", "反転 (下ドラッグ: ↑)")}</span>
                                  </div>
                                  <span className="text-[9px] text-text-muted">下へ引いて上へスクロール</span>
                                </button>
                              </div>
                            </div>

                            {/* 4. KEYBOARD STOP MODE */}
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Keyboard size={12} className="text-accent" />
                                  <span>{t("KEYBOARD STOP MODE", "キー操作停止方式")}</span>
                                </div>
                                <span className="text-[9px] text-accent font-mono uppercase font-bold">
                                  {kbdStopMode === "REVERSE" ? t("REVERSE STOP", "対向キーで停止") : t("SAME STOP", "同キーで停止")}
                                </span>
                              </div>

                              <div className="text-[10px] text-text-muted leading-tight">
                                {t(
                                  "Select how arrow keys pause movement during list scrolling.",
                                  "一覧スクロール中、上下キー入力時にスクロールを一旦停止させる方式を選択します。"
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setKbdStopMode("REVERSE")}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    kbdStopMode === "REVERSE"
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <span>{t("REVERSE", "対向キーで停止")}</span>
                                  </div>
                                  <span className="text-[9px] text-text-muted">移動中に反対キーで停止</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setKbdStopMode("SAME")}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    kbdStopMode === "SAME"
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <span>{t("SAME KEY", "同キーで停止")}</span>
                                  </div>
                                  <span className="text-[9px] text-text-muted">移動中に同じキーで停止</span>
                                </button>
                              </div>
                            </div>

                            {/* 5. ARROW KEYS IN LIST VIEW */}
                            <div className="flex flex-col gap-1.5">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Sliders size={12} className="text-accent" />
                                  <span>{t("LIST ARROW KEYS", "一覧での左右キー機能")}</span>
                                </div>
                                <span className="text-[9px] text-accent font-mono uppercase font-bold">
                                  {arrowKeyMode === "SPEED" ? t("SPEED CONTROL", "速度微調整") : t("IMAGE SELECT", "画像選択移動")}
                                </span>
                              </div>

                              <div className="text-[10px] text-text-muted leading-tight">
                                {t(
                                  "Choose whether left/right keys adjust scroll speed or navigate images.",
                                  "一覧表示時に左右矢印キー（←/→）でスピードを調節するか、画像選択を移動するかを切り替えます。"
                                )}
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                                <button
                                  type="button"
                                  onClick={() => setArrowKeyMode("SPEED")}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    arrowKeyMode === "SPEED"
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <span>{t("SPEED ADJUST", "速度調整 (←/→)")}</span>
                                  </div>
                                  <span className="text-[9px] text-text-muted">←で減速 / →で加速 (+50px/s)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setArrowKeyMode("NAVIGATE")}
                                  className={cn(
                                    "flex flex-col items-center justify-center p-2 border transition-all text-center rounded-xs cursor-pointer gap-0.5",
                                    arrowKeyMode === "NAVIGATE"
                                      ? "border-accent bg-accent/15 text-text-primary font-bold ring-1 ring-accent"
                                      : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                  )}
                                >
                                  <div className="flex items-center gap-1">
                                    <span>{t("IMAGE SELECT", "画像選択 (←/→)")}</span>
                                  </div>
                                  <span className="text-[9px] text-text-muted">←前画像 / →次画像</span>
                                </button>
                              </div>
                            </div>

                            {/* 6. AUTO SCROLL SHORTCUT HINT */}
                            <div className="flex flex-col gap-1 p-2 bg-panel-bg border border-panel-border rounded-xs">
                              <span className="font-mono text-[9px] text-text-muted uppercase tracking-wider font-bold">
                                {t("AUTO SCROLL NOTES", "自動スクロールの操作補足")}
                              </span>
                              <div className="text-[9px] text-text-secondary leading-normal flex flex-col gap-0.5">
                                <span>• 一覧を掴んで上下にドラッグ（滑らす）で滑らかに無段階加速</span>
                                <span>• 右下のジョグパッドのドラッグやホイールでも微調整可能</span>
                                <span>• 動作中に画面や画像をクリックすると即座に安全停止（画像は開きません）</span>
                                <span>• Spaceキーで開始/一時停止、Shiftキーをポンと押すと左右キーモード切替（速度調整 ↔ 画像選択）</span>
                              </div>
                            </div>

                            {/* 5. OFFLINE & PWA CACHE STATUS */}
                            <div className="flex flex-col gap-1.5 p-2 bg-panel-bg border border-panel-border rounded-xs">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold">
                                <div className="flex items-center gap-1.5">
                                  {isOnline ? (
                                    <Wifi size={12} className="text-emerald-400" />
                                  ) : (
                                    <WifiOff size={12} className="text-amber-400 animate-pulse" />
                                  )}
                                  <span>{t("OFFLINE / PWA CACHE", "オフライン対応・キャッシュ")}</span>
                                </div>
                                <span className={cn(
                                  "text-[9px] font-bold font-mono px-1.5 py-0.5 rounded-2xs border",
                                  isOnline
                                    ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400"
                                    : "bg-amber-500/15 border-amber-500/40 text-amber-400"
                                )}>
                                  {isOnline ? t("ONLINE", "オンライン") : t("OFFLINE MODE", "オフライン動作中")}
                                </span>
                              </div>
                              <div className="text-[9px] text-text-secondary leading-normal flex flex-col gap-0.5">
                                <span>• 全画像データは端末内部（IndexedDB）に完全保存されています</span>
                                <span>• アプリプログラム（Service Worker）もキャッシュされ、ネット非接続でも起動可能です</span>
                              </div>
                              {deferredInstallPrompt && (
                                <button
                                  type="button"
                                  onClick={handleInstallPWA}
                                  className="mt-1 w-full py-1 bg-accent/15 hover:bg-accent/25 border border-accent/40 text-accent font-mono text-[10px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer rounded-xs"
                                >
                                  <Download size={12} />
                                  <span>{t("INSTALL AS DESKTOP APP", "アプリとして端末にインストール")}</span>
                                </button>
                              )}
                            </div>

                            {/* 6. DATA BACKUP (EXPORT & IMPORT DATA) */}
                            <div className="flex flex-col gap-1.5 p-2 bg-panel-bg border border-panel-border rounded-xs">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Download size={12} className="text-accent" />
                                  <span>{t("DATA BACKUP (EXPORT / IMPORT)", "データバックアップ")}</span>
                                </div>
                              </div>
                              <div className="text-[9px] text-text-secondary leading-normal">
                                {t(
                                  "Export all database image data to local backup or import saved data.",
                                  "全データベース情報をローカルに保存、またはバックアップデータから復元します。"
                                )}
                              </div>
                              <div className="flex gap-2 pt-1">
                                <SolidButton
                                  onClick={handleExportAll}
                                  className="flex-1 justify-center text-[10px] py-1.5"
                                  title="Export all data to a local folder"
                                  disabled={isLoading || isReadingDirectory}
                                >
                                  EXPORT DATA
                                </SolidButton>
                                <SolidButton
                                  onClick={handleImportAll}
                                  className="flex-1 justify-center text-[10px] py-1.5"
                                  title="Import data from a local folder"
                                  disabled={isLoading || isReadingDirectory}
                                >
                                  IMPORT DATA
                                </SolidButton>
                              </div>
                            </div>

                            {/* 6.5. SYSTEM CONFIG BACKUP (LIGHTWEIGHT JSON WITHOUT IMAGES) */}
                            <div className="flex flex-col gap-1.5 p-2 bg-panel-bg border border-panel-border rounded-xs">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Settings size={12} className="text-accent" />
                                  <span>{t("SYSTEM CONFIG BACKUP (.JSON)", "システム設定・置換パターン (.JSON)")}</span>
                                </div>
                              </div>
                              <div className="text-[9px] text-text-secondary leading-normal">
                                {t(
                                  "Export/import app settings & rename replace patterns as a lightweight JSON file (excludes images, stocks & favorites).",
                                  "画像データやストック等を含まず、アプリ設定と文字置換パターンのみを軽量JSONファイルで保存・復元します。"
                                )}
                              </div>
                              <div className="flex gap-2 pt-1">
                                <SolidButton
                                  onClick={handleExportSystemConfig}
                                  className="flex-1 justify-center text-[10px] py-1.5 gap-1"
                                  title={t("Export system config & rename patterns to JSON", "システム設定と置換パターンをJSONファイルとして出力")}
                                >
                                  <Download size={11} />
                                  <span>{t("EXPORT JSON", "JSON出力")}</span>
                                </SolidButton>
                                <SolidButton
                                  onClick={() => systemConfigImportInputRef.current?.click()}
                                  className="flex-1 justify-center text-[10px] py-1.5 gap-1"
                                  title={t("Import system config or rename patterns JSON", "JSONファイルからシステム設定や置換パターンを読み込み")}
                                >
                                  <Upload size={11} />
                                  <span>{t("IMPORT JSON", "JSON読込")}</span>
                                </SolidButton>
                                <input
                                  ref={systemConfigImportInputRef}
                                  type="file"
                                  accept=".json,application/json"
                                  onChange={handleImportSystemConfigChange}
                                  className="hidden"
                                />
                              </div>
                            </div>

                            {/* 7. RESET GENERAL SETTINGS */}
                            <div className="pt-1.5 border-t border-panel-border flex items-center justify-between">
                              <span className="text-[10px] text-text-muted font-mono">{t("GENERAL SETTINGS", "一般設定の初期化")}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setWheelSensitivity(1.0);
                                  setWheelInvert(false);
                                  setDragInvert(false);
                                  setKbdStopMode("REVERSE");
                                  setArrowKeyMode("SPEED");
                                }}
                                className="px-2 py-1 border border-panel-border bg-panel-bg hover:border-accent hover:text-accent text-[9px] font-mono transition-colors rounded-xs cursor-pointer"
                              >
                                {t("RESET TO DEFAULT", "標準設定に戻す")}
                              </button>
                            </div>
                          </div>
                        )}

                        {bottomPanelTab === "appearance" && (
                          <div className="flex flex-col gap-4 text-[11px]">
                            {/* 1. COLOR THEME SETTING */}
                            <div className="flex flex-col gap-2">
                              <div className="flex items-center gap-1.5 font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <Palette size={12} className="text-accent" />
                                <span>{t("THEME COLOR", "テーマカラー")}</span>
                              </div>
                              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                                 {[
                                  { id: "WHITE", label: "WHITE (ホワイト)", bg: "#ffffff", panel: "#ffffff", accent: "#111111" },
                                  { id: "LIGHT", label: "LIGHT (ライト)", bg: "#e2e8f0", panel: "#f8fafc", accent: "#0f172a" },
                                  { id: "LIGHT_GRAY", label: "LIGHT GRAY (ライトグレー)", bg: "#e3e3e3", panel: "#ffffff", accent: "#333333" },
                                  { id: "GRAY", label: "GRAY (グレー)", bg: "#c7c7c7", panel: "#d9d9d9", accent: "#262626" },
                                  { id: "NAVY", label: "NAVY (ネイビー)", bg: "#06090e", panel: "#0b111a", accent: "#3b82f6" },
                                  { id: "BLACK", label: "BLACK (ブラック)", bg: "#0B0C0D", panel: "#14161A", accent: "#e2e5e9" },
                                  { id: "TRUE_BLACK", label: "TRUE BLACK (有機EL)", bg: "#000000", panel: "#0a0a0a", accent: "#ffffff" },
                                  { id: "PINK", label: "PINK (ピンク)", bg: "#1a1215", panel: "#241a1d", accent: "#e06b8b" },
                                  { id: "BROWN", label: "BROWN (ブラウン)", bg: "#1a1614", panel: "#241e1b", accent: "#d6a076" },
                                  { id: "MOCHA", label: "MOCHA (モカ)", bg: "#f8ede2", panel: "#fdf6ee", accent: "#59483a" },
                                  { id: "PAPER", label: "PAPER (ペーパー)", bg: "#F2EFE6", panel: "#ffffff", accent: "#d9532f" },
                                  { id: "OLIVE", label: "OLIVE (オリーブ)", bg: "#12160d", panel: "#191e13", accent: "#688647" },
                                  { id: "RED", label: "RED (レッド)", bg: "#0d0404", panel: "#170707", accent: "#d33c3c" },
                                ].map((thm) => (
                                  <button
                                    key={thm.id}
                                    type="button"
                                    onClick={() => setTheme(thm.id as any)}
                                    className={cn(
                                      "flex items-center justify-between p-1.5 border transition-all text-left cursor-pointer",
                                      theme === thm.id
                                        ? "border-accent bg-accent/10 text-text-primary font-bold ring-1 ring-accent"
                                        : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                    )}
                                  >
                                    <span className="truncate pr-1">{thm.label}</span>
                                    <div className="flex items-center gap-1 shrink-0">
                                      <div className="w-2.5 h-2.5 rounded-full border border-white/20 ring-1 ring-black/25" style={{ backgroundColor: thm.panel }} title={t("Panel Color", "パネル色")} />
                                      <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: thm.accent }} title={t("Accent Color", "アクセント色")} />
                                      <div
                                        className="w-2.5 h-2.5 rounded-full border border-white/20 ring-1 ring-black/30"
                                        style={{ backgroundColor: themeFolderColors[thm.id as AppTheme] || DEFAULT_THEME_FOLDER_COLORS[thm.id as AppTheme] }}
                                        title={t("Folder Color", "フォルダー色")}
                                      />
                                    </div>
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* 2. COVER OPACITY SETTING */}
                            <div className="flex flex-col gap-2">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Sliders size={12} className="text-accent" />
                                  <span>{t("COVER OPACITY", "カバー不透明度 (濃さ)")}</span>
                                </div>
                                <span className="text-accent font-bold font-mono text-[11px] tabular-nums">
                                  {coverOpacity}%
                                </span>
                              </div>

                              <div className="flex items-center gap-2 pt-0.5">
                                <input
                                  type="range"
                                  min="10"
                                  max="100"
                                  step="5"
                                  value={coverOpacity}
                                  tabIndex={-1}
                                  onChange={(e) => setCoverOpacity(parseInt(e.target.value, 10))}
                                  onMouseUp={(e) => (e.target as HTMLElement).blur()}
                                  onPointerUp={(e) => (e.target as HTMLElement).blur()}
                                  className="w-full h-1.5 bg-btn-bg border border-btn-border rounded-lg appearance-none cursor-pointer accent-accent"
                                />
                              </div>

                              <div className="flex items-center gap-1 font-mono text-[9px] pt-0.5">
                                {[
                                  { label: "15%", val: 15 },
                                  { label: "30% (標準)", val: 30 },
                                  { label: "50%", val: 50 },
                                  { label: "70%", val: 70 },
                                  { label: "90%", val: 90 },
                                ].map((preset) => (
                                  <button
                                    key={preset.val}
                                    type="button"
                                    onClick={() => setCoverOpacity(preset.val)}
                                    className={cn(
                                      "px-1.5 py-0.5 border transition-all text-[9px] cursor-pointer",
                                      coverOpacity === preset.val
                                        ? "border-accent bg-accent/20 text-accent font-bold"
                                        : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                                    )}
                                  >
                                    {preset.label}
                                  </button>
                                ))}
                              </div>

                              <div className="flex items-center justify-between text-[10px] pt-1">
                                <span className="text-text-muted font-mono">{t("COVER BLUR", "カバー背景のぼかし")}</span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setCoverBlur(false)}
                                    className={cn(
                                      "px-2 py-0.5 border text-[9px] font-mono transition-all cursor-pointer",
                                      !coverBlur
                                        ? "border-accent bg-accent/20 text-accent font-bold"
                                        : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                                    )}
                                  >
                                    OFF (クッキリ)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCoverBlur(true)}
                                    className={cn(
                                      "px-2 py-0.5 border text-[9px] font-mono transition-all cursor-pointer",
                                      coverBlur
                                        ? "border-accent bg-accent/20 text-accent font-bold"
                                        : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                                    )}
                                  >
                                    ON (ぼかし)
                                  </button>
                                </div>
                              </div>
                            </div>

                            {/* 3. SIDEBAR FONT SIZE */}
                            <div className="flex flex-col gap-2">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Sliders size={12} className="text-accent" />
                                  <span>{t("SIDEBAR FONT SIZE", "サイドバー文字サイズ")}</span>
                                </div>
                                <span className="text-[9px] text-accent font-mono uppercase font-bold">{sidebarFontSize}</span>
                              </div>

                              <div className="flex items-center gap-1">
                                {[
                                  { id: "xs", label: "XS (10px)" },
                                  { id: "sm", label: "SM (11px/標準)" },
                                  { id: "base", label: "MD (12px)" },
                                  { id: "lg", label: "LG (14px)" },
                                  { id: "xl", label: "XL (16px)" },
                                ].map((f) => (
                                  <button
                                    key={f.id}
                                    type="button"
                                    onClick={() => setSidebarFontSize(f.id as any)}
                                    className={cn(
                                      "flex-1 py-1 border text-[9px] font-mono transition-all text-center rounded-xs cursor-pointer",
                                      sidebarFontSize === f.id
                                        ? "border-accent bg-accent/20 text-accent font-bold shadow-xs"
                                        : "border-panel-border text-text-muted hover:text-text-primary bg-panel-bg"
                                    )}
                                  >
                                    {f.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            {/* 4. FOLDER ICON COLOR */}
                            <div className="flex flex-col gap-2">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <Folder size={12} className="text-folder-icon" />
                                  <span>{t("FOLDER ICON COLOR", "フォルダーアイコン色")} ({theme})</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setThemeFolderColors((prev) => ({
                                      ...prev,
                                      [theme]: DEFAULT_THEME_FOLDER_COLORS[theme],
                                    }));
                                  }}
                                  className={cn(
                                    "px-1.5 py-0.5 text-[9px] border transition-colors cursor-pointer",
                                    themeFolderColors[theme] === DEFAULT_THEME_FOLDER_COLORS[theme]
                                      ? "bg-accent/20 border-accent text-accent font-bold"
                                      : "border-panel-border text-text-muted hover:text-text-primary"
                                  )}
                                >
                                  {t("RESET", "標準色に戻す")}
                                </button>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5">
                                {[
                                  { name: "アンバー", hex: "#fbbf24" },
                                  { name: "スカイ", hex: "#38bdf8" },
                                  { name: "ブルー", hex: "#3b82f6" },
                                  { name: "エメラルド", hex: "#10b981" },
                                  { name: "ローズ", hex: "#f43f5e" },
                                  { name: "パープル", hex: "#a855f7" },
                                  { name: "シルバー", hex: "#9ca3af" },
                                  { name: "ホワイト", hex: "#ffffff" },
                                  { name: "シアン", hex: "#06b6d4" },
                                  { name: "ピンク", hex: "#ec4899" },
                                ].map((c) => {
                                  const curColor = themeFolderColors[theme] || DEFAULT_THEME_FOLDER_COLORS[theme];
                                  const isSelected = curColor.toLowerCase() === c.hex.toLowerCase();
                                  return (
                                    <button
                                      key={c.hex}
                                      type="button"
                                      onClick={() => {
                                        setThemeFolderColors((prev) => ({
                                          ...prev,
                                          [theme]: c.hex,
                                        }));
                                      }}
                                      title={c.name}
                                      className={cn(
                                        "w-5 h-5 rounded-xs border transition-transform flex items-center justify-center shrink-0 hover:scale-110 cursor-pointer",
                                        isSelected
                                          ? "border-text-primary ring-2 ring-accent ring-offset-1 scale-105"
                                          : "border-black/30"
                                      )}
                                      style={{ backgroundColor: c.hex }}
                                    >
                                      {isSelected && (
                                        <Check size={10} className="text-black drop-shadow-xs" />
                                      )}
                                    </button>
                                  );
                                })}

                                {/* Custom Color Input */}
                                <label
                                  className="flex items-center gap-1 px-1.5 py-0.5 border border-panel-border bg-panel-bg hover:border-accent text-[9px] font-mono cursor-pointer transition-colors"
                                  title={t("Pick Custom Color", "カスタム色を選択")}
                                >
                                  <input
                                    type="color"
                                    value={themeFolderColors[theme] || DEFAULT_THEME_FOLDER_COLORS[theme]}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setThemeFolderColors((prev) => ({
                                        ...prev,
                                        [theme]: val,
                                      }));
                                    }}
                                    className="w-3.5 h-3.5 cursor-pointer border-0 bg-transparent p-0"
                                  />
                                  <span>{t("CUSTOM", "カスタム")}</span>
                                </label>
                              </div>
                            </div>

                            {/* 5. MAIN SCREEN BG COLOR OVERRIDE */}
                            <div className="flex flex-col gap-2">
                              <div className="flex items-center justify-between font-mono text-[10px] text-text-muted tracking-wider uppercase font-bold border-b border-panel-border pb-1">
                                <div className="flex items-center gap-1.5">
                                  <MonitorSmartphone size={12} className="text-accent" />
                                  <span>{t("MAIN SCREEN BG", "メイン画面背景色 (右カラム)")}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setMainBgColorOverride("default")}
                                  className={cn(
                                    "px-1.5 py-0.5 text-[9px] border transition-colors cursor-pointer",
                                    mainBgColorOverride === "default"
                                      ? "bg-accent/20 border-accent text-accent font-bold"
                                      : "border-panel-border text-text-muted hover:text-text-primary"
                                  )}
                                >
                                  {t("THEME DEFAULT", "テーマ標準")}
                                </button>
                              </div>

                              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                                {[
                                  { label: "白 (ホワイト)", hex: "#ffffff" },
                                  { label: "オフホワイト", hex: "#f8fafc" },
                                  { label: "ダークブラック", hex: "#0B0C0D" },
                                  { label: "有機ELブラック", hex: "#000000" },
                                ].map((bgOpt) => (
                                  <button
                                    key={bgOpt.hex}
                                    type="button"
                                    onClick={() => setMainBgColorOverride(bgOpt.hex)}
                                    className={cn(
                                      "flex items-center justify-between p-1.5 border transition-all text-left cursor-pointer",
                                      mainBgColorOverride === bgOpt.hex
                                        ? "border-accent bg-accent/10 text-text-primary font-bold ring-1 ring-accent"
                                        : "border-panel-border hover:border-text-muted text-text-secondary hover:text-text-primary bg-panel-bg"
                                    )}
                                  >
                                    <span className="truncate pr-1">{bgOpt.label}</span>
                                    <div
                                      className="w-3 h-3 rounded-xs border border-white/20 shrink-0"
                                      style={{ backgroundColor: bgOpt.hex }}
                                    />
                                  </button>
                                ))}
                              </div>

                              <div className="flex items-center gap-2 mt-0.5">
                                <label
                                  className="flex items-center gap-1 px-2 py-1 border border-panel-border bg-panel-bg hover:border-accent text-[10px] font-mono cursor-pointer transition-colors"
                                  title={t("Pick Custom Main BG Color", "背景色のカスタム選択")}
                                >
                                  <input
                                    type="color"
                                    value={mainBgColorOverride !== "default" ? mainBgColorOverride : "#000000"}
                                    onChange={(e) => setMainBgColorOverride(e.target.value)}
                                    className="w-3.5 h-3.5 cursor-pointer border-0 bg-transparent p-0"
                                  />
                                  <span>{t("PICK CUSTOM BG COLOR", "カスタム色で指定")}</span>
                                </label>
                              </div>
                            </div>
                          </div>
                        )}

                        {bottomPanelTab === "stock" && (
                          <div className="flex flex-col gap-2.5 h-full w-full min-w-0 text-[11px]">
                            {/* ACTION BAR: CREATE, VIEW MODE (LIST/TILE), CLEAR */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={handleCreateQuickStock}
                                className="flex-1 py-1.5 px-2 bg-panel-bg hover:bg-white/5 text-text-primary border border-panel-border hover:border-accent font-mono text-[10px] font-bold flex items-center justify-center gap-1.5 rounded-xs transition-all shadow-xs cursor-pointer"
                                title={t("Save current view and scroll position to Quick Stock", "現在の画面表示とスクロール位置をストックに保存")}
                              >
                                <Zap size={12} className="text-text-secondary" />
                                <span>{t("+ STORE POSITION", "+ 位置をストック")}</span>
                              </button>

                              {/* LIST / TILE MODE TOGGLE */}
                              <div className="flex items-center border border-panel-border rounded-xs overflow-hidden bg-panel-bg shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setStockDisplayMode("list")}
                                  className={cn(
                                    "px-2 py-1 flex items-center gap-1 text-[9px] font-mono transition-colors cursor-pointer",
                                    stockDisplayMode === "list"
                                      ? "bg-accent text-accent-text font-bold"
                                      : "text-text-muted hover:text-text-primary hover:bg-white/5"
                                  )}
                                  title={t("List view", "リスト表示")}
                                >
                                  <List size={11} />
                                  <span>LIST</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setStockDisplayMode("tile")}
                                  className={cn(
                                    "px-2 py-1 flex items-center gap-1 text-[9px] font-mono transition-colors cursor-pointer",
                                    stockDisplayMode === "tile"
                                      ? "bg-accent text-accent-text font-bold"
                                      : "text-text-muted hover:text-text-primary hover:bg-white/5"
                                  )}
                                  title={t("Tile view (Compact squares)", "タイル表示（四角いストックマーク）")}
                                >
                                  <LayoutGrid size={11} />
                                  <span>TILE</span>
                                </button>
                              </div>

                              {quickStocks.length > 0 && (
                                <button
                                  type="button"
                                  onClick={handleClearAllQuickStocks}
                                  className="px-2 py-1 text-text-muted hover:text-red-400 border border-panel-border hover:border-red-400/40 text-[9px] font-mono transition-all rounded-xs cursor-pointer shrink-0"
                                  title={t("Clear all quick stocks", "全ストックを削除")}
                                >
                                  {t("CLEAR", "全消去")}
                                </button>
                              )}
                            </div>

                            {/* STOCKS CONTAINER (LIST OR TILE) */}
                            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
                              {quickStocks.length === 0 ? (
                                <div className="flex flex-col items-center justify-center py-8 text-center text-text-muted font-mono text-[10px] gap-2 border border-dashed border-panel-border/60 rounded p-4">
                                  <Zap size={20} className="text-text-muted/40" />
                                  <span>{t("NO STOCKS SAVED", "ストックがありません")}</span>
                                  <span className="text-[9px] text-text-muted/80 leading-relaxed">
                                    {t("Save scroll positions at mid or bottom and jump back anytime.", "閲覧中の中段・下段の位置を何件でも記録し、いつでもワンクリックで再現できます。")}
                                  </span>
                                </div>
                              ) : stockDisplayMode === "tile" ? (
                                /* TILE VIEW: COMPACT SQUARE PINS GRID */
                                <div className="grid grid-cols-4 sm:grid-cols-5 gap-2 p-1">
                                  {quickStocks.map((stk, idx) => {
                                    const pct = Math.round(stk.scrollRatio * 100);
                                    const isActive = activeStockId === stk.id;
                                    return (
                                      <button
                                        key={stk.id}
                                        type="button"
                                        onClick={() => handleRestoreQuickStock(stk)}
                                        className={cn(
                                          "group relative aspect-square flex flex-col items-center justify-center rounded-none border-2 transition-all cursor-pointer select-none shadow-xs",
                                          isActive
                                            ? "border-accent bg-accent/20 ring-1 ring-accent shadow-md"
                                            : "border-panel-border bg-panel-bg hover:border-accent hover:bg-white/5 hover:shadow-md"
                                        )}
                                        title={`#${idx + 1} ${stk.name}\n${stk.datasetName || stk.categoryName || "ALL"} • ${pct}% (${new Date(stk.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`}
                                      >
                                        {/* PIN MARK ICON */}
                                        <Pin
                                          size={18}
                                          className={cn(
                                            "transition-transform duration-150 group-hover:scale-115",
                                            isActive
                                              ? "text-accent fill-accent"
                                              : "text-text-primary fill-current opacity-90"
                                          )}
                                        />

                                        {/* TOP-LEFT INDEX */}
                                        <span className="absolute top-1 left-1.5 text-[8px] font-mono text-text-muted font-bold leading-none">
                                          #{idx + 1}
                                        </span>

                                        {/* BOTTOM-RIGHT PERCENT / POS */}
                                        <span className="absolute bottom-1 right-1 text-[8px] font-mono px-1 py-0.2 rounded-none font-bold leading-none bg-root-bg/90 text-text-secondary border border-panel-border/60">
                                          {pct <= 5 ? "TOP" : pct >= 95 ? "BTM" : `${pct}%`}
                                        </span>

                                        {/* HOVER DELETE BUTTON */}
                                        <span
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleDeleteQuickStock(stk.id);
                                          }}
                                          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-none bg-red-600 hover:bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 hover:scale-110 transition-all shadow-xs z-10 cursor-pointer"
                                          title={t("Delete stock", "ストックを削除")}
                                        >
                                          <X size={9} />
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              ) : (
                                /* LIST VIEW */
                                <div className="flex flex-col gap-1.5">
                                  {quickStocks.map((stk, idx) => {
                                  const isEditing = editingStockId === stk.id;
                                  const pct = Math.round(stk.scrollRatio * 100);
                                  const isActive = activeStockId === stk.id;
                                  return (
                                    <div
                                      key={stk.id}
                                      className={cn(
                                        "group flex flex-col gap-1 p-2 rounded-none transition-all text-[10px] select-none border",
                                        isActive
                                          ? "bg-accent/15 border-2 border-accent shadow-xs ring-1 ring-accent/40"
                                          : "bg-panel-bg/90 hover:bg-panel-bg border-panel-border hover:border-accent"
                                      )}
                                    >
                                      {/* TOP: NAME & POSITION BADGE */}
                                      <div className="flex items-center justify-between gap-1.5">
                                        {isEditing ? (
                                          <input
                                            type="text"
                                            autoFocus
                                            value={editingStockName}
                                            onChange={(e) => setEditingStockName(e.target.value)}
                                            onKeyDown={(e) => {
                                              if (e.key === "Enter") {
                                                handleRenameQuickStock(stk.id, editingStockName);
                                                setEditingStockId(null);
                                              } else if (e.key === "Escape") {
                                                setEditingStockId(null);
                                              }
                                            }}
                                            onBlur={() => {
                                              handleRenameQuickStock(stk.id, editingStockName);
                                              setEditingStockId(null);
                                            }}
                                            className="flex-1 bg-black/40 border border-accent px-1 py-0.5 text-text-primary text-[10px] rounded-none outline-none font-mono"
                                          />
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => handleRestoreQuickStock(stk)}
                                            className={cn(
                                              "flex-1 text-left font-mono font-bold truncate cursor-pointer transition-colors flex items-center gap-1.5",
                                              isActive ? "text-accent" : "text-text-primary hover:text-accent"
                                            )}
                                            title={t("Click to jump to this position", "クリックしてこの位置へジャンプ")}
                                          >
                                            {isActive && (
                                              <span className="text-accent font-black text-[10px] leading-none shrink-0 select-none">■</span>
                                            )}
                                            <span className="truncate">{stk.name}</span>
                                          </button>
                                        )}
                                        <span
                                          className={cn(
                                            "shrink-0 font-mono text-[9px] px-1.5 py-0.2 rounded-none font-bold uppercase",
                                            isActive
                                              ? "bg-accent text-accent-text border border-accent"
                                              : pct <= 5
                                              ? "bg-panel-border/50 text-text-secondary border border-panel-border"
                                              : pct >= 95
                                              ? "bg-panel-border/50 text-text-secondary border border-panel-border"
                                              : "bg-panel-border/40 text-text-secondary border border-panel-border"
                                          )}
                                        >
                                          {pct <= 5 ? "TOP" : pct >= 95 ? "BTM" : `${pct}%`}
                                        </span>
                                      </div>

                                      {/* BOTTOM: META INFO & ACTIONS */}
                                      <div className="flex items-center justify-between text-text-muted text-[9px] font-mono pt-0.5">
                                        <div className="flex items-center gap-1.5 truncate">
                                          <span className="truncate">{stk.datasetName || stk.categoryName || "ALL"}</span>
                                          <span className="opacity-40">•</span>
                                          <span className="uppercase">{stk.viewMode.replace("grid-", "")}</span>
                                        </div>
                                        <div className="flex items-center gap-1 shrink-0">
                                          {/* MOVE UP */}
                                          <button
                                            type="button"
                                            onClick={(e) => handleMoveQuickStock(stk.id, "up", e)}
                                            disabled={idx === 0}
                                            className="p-1 hover:text-text-primary disabled:opacity-20 transition-colors"
                                            title={t("Move up in list", "上へ並び替え")}
                                          >
                                            <ArrowUp size={10} />
                                          </button>
                                          {/* MOVE DOWN */}
                                          <button
                                            type="button"
                                            onClick={(e) => handleMoveQuickStock(stk.id, "down", e)}
                                            disabled={idx === quickStocks.length - 1}
                                            className="p-1 hover:text-text-primary disabled:opacity-20 transition-colors"
                                            title={t("Move down in list", "下へ並び替え")}
                                          >
                                            <ArrowDown size={10} />
                                          </button>
                                          {/* OVERWRITE / UPDATE */}
                                          <button
                                            type="button"
                                            onClick={(e) => handleUpdateQuickStock(stk.id, e)}
                                            className={cn(
                                              "p-1 transition-all cursor-pointer rounded-none",
                                              isActive
                                                ? "text-accent bg-accent/25 hover:bg-accent hover:text-accent-text border border-accent font-bold"
                                                : "text-text-muted hover:text-accent border border-transparent"
                                            )}
                                            title={t("Overwrite with current scroll position", "現在の位置で上書き更新")}
                                          >
                                            <RefreshCw size={11} />
                                          </button>
                                          {/* EDIT NAME */}
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setEditingStockId(stk.id);
                                              setEditingStockName(stk.name);
                                            }}
                                            className="p-1 hover:text-text-primary transition-colors"
                                            title={t("Rename stock", "名前を変更")}
                                          >
                                            <Edit2 size={10} />
                                          </button>
                                          {/* DELETE */}
                                          <button
                                            type="button"
                                            onClick={(e) => handleDeleteQuickStock(stk.id, e)}
                                            className="p-1 hover:text-red-400 transition-colors"
                                            title={t("Delete stock", "削除")}
                                          >
                                            <X size={10} />
                                          </button>
                                          {/* JUMP BUTTON */}
                                          <button
                                            type="button"
                                            onClick={() => handleRestoreQuickStock(stk)}
                                            className={cn(
                                              "px-1.5 py-0.5 rounded-none font-bold text-[9px] transition-colors ml-0.5 cursor-pointer",
                                              isActive
                                                ? "bg-accent text-accent-text border border-accent shadow-xs"
                                                : "bg-accent/20 hover:bg-accent text-accent hover:text-accent-text border border-accent/40"
                                            )}
                                            title={t("Restore this view and jump to scroll position", "この位置へ復元ジャンプ")}
                                          >
                                            JUMP
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </Panel>
                );
              }
              return null;
            })}
          </ReactSortable>
        </aside>

        {/* Main Display */}
        <div className="flex-1 min-w-0 relative flex flex-col">
          {/* Sidebar Toggle Pill */}
          <div
            onClick={() => setSidebarVisible((v) => !v)}
            className={cn(
              "absolute top-1/2 -translate-y-1/2 z-50 flex items-center justify-center cursor-pointer transition-all duration-300",
              "w-4 h-16 bg-panel-border/80 backdrop-blur-sm text-text-muted hover:text-text-primary",
              isFramelessMode ? "opacity-25 hover:opacity-100" : "opacity-50 hover:opacity-100",
              isFramelessMode
                ? (sidebarPosition === "left" ? "left-0 rounded-r-full" : "right-0 rounded-l-full")
                : cn("rounded-full", sidebarPosition === "left" ? "-left-2" : "-right-2"),
            )}
          >
            {sidebarPosition === "left" ? (
              sidebarVisible ? (
                <ChevronLeft size={14} />
              ) : (
                <ChevronRight size={14} />
              )
            ) : sidebarVisible ? (
              <ChevronRight size={14} />
            ) : (
              <ChevronLeft size={14} />
            )}
          </div>

          <Panel
            className={cn(
              "main-content-panel flex-1 relative overflow-hidden",
              isFramelessMode && "!border-0"
            )}
            title={(isDataBankBarVisible || isSelectionMode) ? <span>{t("04 DATA BANKS", "04 データバンク")}</span> : undefined}
            headerRight={
              !(isDataBankBarVisible || isSelectionMode) ? undefined : isSelectionMode ? (
                <div className="flex items-center gap-3">
                  {/* カオルさまご指定の「適用（カスタム順として保存）」ボタン: テーマ調和モノトーン */}
                  <button
                    type="button"
                    onClick={handleSaveCustomOrder}
                    className={cn(
                      "h-6 px-2.5 font-mono text-[10px] font-bold rounded-xs flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer select-none",
                      isPaperTheme
                        ? "bg-[#2d241e] hover:bg-[#43372c] text-[#faf7f2] border border-[#2d241e]"
                        : isLightGrayTheme
                        ? "bg-[#333333] hover:bg-[#4a4a4a] text-white border border-[#333333]"
                        : isGrayTheme
                        ? "bg-[#262626] hover:bg-[#444444] text-white border border-[#262626]"
                        : isLightTheme || isWhiteTheme
                        ? "bg-black hover:bg-neutral-800 text-white border border-black"
                        : "bg-white hover:bg-neutral-200 text-black border border-white"
                    )}
                    title={t("Save current order permanently as Custom sort", "現在の並び順をカスタム順として登録・保存")}
                  >
                    <Check size={12} className="shrink-0" />
                    <span>{t("APPLY CUSTOM", "適用 (カスタム保存)")}</span>
                  </button>

                  <div className="w-px h-3.5 bg-panel-border shrink-0" />

                  <span className="text-[10px] uppercase text-text-primary bg-accent/20 px-2 py-0.5 rounded-none border border-accent/50 mr-1 flex items-center gap-1 font-mono">
                    <Check size={12} className="text-accent" />{" "}
                    {selectedImageIds.size} SELECTED
                  </span>
                  <button
                    onClick={handleSelectAll}
                    className="text-[10px] uppercase font-mono tracking-wider transition-colors text-text-secondary hover:text-text-primary cursor-pointer"
                  >
                    {selectedImageIds.size === sortedImages.length && sortedImages.length > 0 ? "DESELECT ALL" : "SELECT ALL"}
                  </button>
                  {/* CANCELボタンをSELECT ALLのすぐ隣に配置: 視認性の高い工業的スクエアスタイル */}
                  <button
                    onClick={() => {
                      setIsSelectionMode(false);
                      const wasPending = isCustomOrderingPending;
                      setIsCustomOrderingPending(false);
                      setSelectedImageIds(new Set());
                      setLastSelectedIdx(null);
                      if (wasPending) {
                        if (activeDatasetId) {
                          loadImages(activeDatasetId);
                        } else if (activeCategoryId) {
                          loadImagesForCategory(activeCategoryId);
                        }
                      }
                    }}
                    className="h-6 px-2.5 text-[10px] uppercase font-mono font-bold tracking-wider text-text-primary hover:text-red-400 rounded-none border border-panel-border hover:border-red-400/60 bg-panel-bg hover:bg-panel-border/40 transition-colors cursor-pointer select-none flex items-center justify-center shadow-xs"
                    title={t("Cancel and exit Edit mode", "キャンセルして通常表示に戻る")}
                  >
                    CANCEL
                  </button>
                  <div className="flex items-center gap-1 border-l border-r border-panel-border px-2 mx-1">
                    <button
                      onClick={() => handleCustomMove("top")}
                      disabled={selectedImageIds.size === 0}
                      title="MOVE TO TOP"
                      className={cn(
                        "p-1 rounded transition-colors",
                        selectedImageIds.size > 0 ? "text-text-secondary hover:text-accent hover:bg-panel-border/50" : "text-text-muted cursor-not-allowed"
                      )}
                    >
                      <ChevronsUp size={14} />
                    </button>
                    <button
                      onClick={() => handleCustomMove("up")}
                      disabled={selectedImageIds.size === 0}
                      title="MOVE UP"
                      className={cn(
                        "p-1 rounded transition-colors",
                        selectedImageIds.size > 0 ? "text-text-secondary hover:text-accent hover:bg-panel-border/50" : "text-text-muted cursor-not-allowed"
                      )}
                    >
                      <ChevronUp size={14} />
                    </button>
                    <button
                      onClick={() => handleCustomMove("down")}
                      disabled={selectedImageIds.size === 0}
                      title="MOVE DOWN"
                      className={cn(
                        "p-1 rounded transition-colors",
                        selectedImageIds.size > 0 ? "text-text-secondary hover:text-accent hover:bg-panel-border/50" : "text-text-muted cursor-not-allowed"
                      )}
                    >
                      <ChevronDown size={14} />
                    </button>
                    <button
                      onClick={() => handleCustomMove("bottom")}
                      disabled={selectedImageIds.size === 0}
                      title="MOVE TO BOTTOM"
                      className={cn(
                        "p-1 rounded transition-colors",
                        selectedImageIds.size > 0 ? "text-text-secondary hover:text-accent hover:bg-panel-border/50" : "text-text-muted cursor-not-allowed"
                      )}
                    >
                      <ChevronsDown size={14} />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    {selectedImageIds.size === 1 && activeDatasetId && (
                      <button
                        onClick={() => {
                          const selectedId = Array.from(selectedImageIds)[0];
                          const targetImg = sortedImages.find(img => img.id === selectedId);
                          if (targetImg) {
                            handleSetAsCover(activeDatasetId, targetImg);
                          }
                        }}
                        className={cn(
                          "text-[10px] uppercase font-mono tracking-wider transition-colors px-2 py-0.5 rounded mr-1 flex items-center gap-1",
                          datasets.find(d => d.id === activeDatasetId)?.coverImageId === Array.from(selectedImageIds)[0]
                            ? "bg-amber-500/30 text-amber-300 font-bold"
                            : "text-amber-400 hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20"
                        )}
                        title={t("SET AS DATASET COVER", "リストのカバー画像に設定")}
                      >
                        <Bookmark
                          size={12}
                          fill={datasets.find(d => d.id === activeDatasetId)?.coverImageId === Array.from(selectedImageIds)[0] ? "currentColor" : "none"}
                        />
                        {datasets.find(d => d.id === activeDatasetId)?.coverImageId === Array.from(selectedImageIds)[0] ? "COVER SET" : "SET COVER"}
                      </button>
                    )}
                    {favoriteDatasetId && selectedImageIds.size > 0 && (
                      <div className="inline-flex items-center gap-1 mr-1">
                        {activeDatasetId && favoriteDatasetIds.includes(activeDatasetId) && (
                          <button
                            onClick={handleRemoveSelectedFromFavorite}
                            className="text-[10px] uppercase font-mono tracking-wider transition-colors text-red-400 hover:text-red-300 px-2 py-0.5 bg-red-500/10 hover:bg-red-500/20 rounded flex items-center gap-1"
                            title={t("REMOVE FROM FAVORITES", "お気に入りから解除")}
                          >
                            <Star size={12} fill="none" /> REMOVE FROM FAV
                          </button>
                        )}
                        {activeDatasetId !== favoriteDatasetId && (
                          <button
                            onClick={() => handleCopySelected(favoriteDatasetId)}
                            className="text-[10px] uppercase font-mono tracking-wider transition-colors text-amber-400 hover:text-amber-300 px-2 py-0.5 bg-amber-500/10 hover:bg-amber-500/20 rounded flex items-center gap-1"
                            title={t("COPY TO MAIN FAVORITE", "メインお気に入りにコピー")}
                          >
                            <Star size={12} fill="currentColor" /> COPY TO FAV
                          </button>
                        )}
                        {favoriteDatasetIds.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const r = e.currentTarget.getBoundingClientRect();
                              setFavPickerTarget(null);
                              resetFavPickerEditState();
                              setBulkFavSelectedSlots(
                                new Set(
                                  favoriteDatasetId && favoriteDatasetId !== activeDatasetId
                                    ? [favoriteDatasetId]
                                    : []
                                )
                              );
                              setShowBulkFavPicker((prev) =>
                                prev
                                  ? null
                                  : { rect: { top: r.top, right: r.right, bottom: r.bottom, left: r.left } }
                              );
                            }}
                            className="fav-picker-trigger text-[10px] uppercase font-mono tracking-wider transition-colors text-text-primary px-2 py-0.5 bg-panel-bg border border-panel-border hover:border-accent rounded flex items-center gap-1 cursor-pointer"
                            title={t("Copy selected images to multiple favorite folders", "選択した画像を複数のお気に入り枠へ一括登録")}
                          >
                            <span>SLOTS</span>
                            <ChevronDown size={11} />
                          </button>
                        )}
                      </div>
                    )}
                    <select
                      value={moveTargetId}
                      onChange={(e) => setMoveTargetId(e.target.value)}
                      disabled={selectedImageIds.size === 0}
                      className={cn(
                        "bg-transparent outline-none text-[10px] uppercase font-mono tracking-wider transition-colors",
                        selectedImageIds.size > 0 ? "text-text-primary cursor-pointer border py-0.5 px-1 border-panel-border rounded" : "text-text-muted cursor-not-allowed border py-0.5 px-1 border-transparent"
                      )}
                    >
                      <option value="" className="bg-white text-black">SEND TO...</option>
                      {sendToGroups.length === 1 && sendToGroups[0].key === "root-unclassified"
                        ? sendToGroups[0].items.map((ds) => (
                            <option key={ds.id} value={ds.id} className="bg-white text-black">
                              {ds.name}
                            </option>
                          ))
                        : sendToGroups.map((group) => (
                            <optgroup
                              key={group.key}
                              label={group.label}
                              className="bg-white text-neutral-600 font-bold"
                            >
                              {group.items.map((ds) => (
                                <option key={ds.id} value={ds.id} className="bg-white text-black font-normal">
                                  {ds.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                    </select>
                    {moveTargetId && selectedImageIds.size > 0 && (
                      <>
                        <button
                          onClick={() => {
                            handleCopySelected(moveTargetId);
                            setMoveTargetId("");
                          }}
                          className="text-[10px] uppercase font-mono tracking-wider transition-colors text-blue-500 hover:text-blue-400 px-2 py-0.5 bg-blue-500/10 rounded mr-1"
                        >
                          COPY
                        </button>
                        <button
                          onClick={() => {
                            handleMoveSelected(moveTargetId);
                            setMoveTargetId("");
                          }}
                          className="text-[10px] uppercase font-mono tracking-wider transition-colors text-accent hover:text-accent/80 px-2 py-0.5 bg-accent/10 rounded"
                        >
                          MOVE
                        </button>
                      </>
                    )}
                  </div>
                  <button
                    onClick={handleDownloadSelected}
                    disabled={selectedImageIds.size === 0}
                    className={cn(
                      "text-[10px] uppercase font-mono tracking-wider transition-colors",
                      selectedImageIds.size > 0
                        ? "text-green-500 hover:text-green-400"
                        : "text-text-muted cursor-not-allowed",
                    )}
                  >
                    DOWNLOAD
                  </button>
                  <button
                    onClick={() => {
                      const allHidden = Array.from(selectedImageIds).every(id => {
                        const img = images.find(img => img.id === id);
                        return img?.isHidden;
                      });
                      handleHideSelected(!allHidden);
                    }}
                    disabled={selectedImageIds.size === 0}
                    className={cn(
                      "text-[10px] uppercase font-mono tracking-wider transition-colors",
                      selectedImageIds.size > 0
                        ? "text-amber-500 hover:text-amber-400"
                        : "text-text-muted cursor-not-allowed",
                    )}
                  >
                    {Array.from(selectedImageIds).every(id => {
                        const img = images.find(img => img.id === id);
                        return img?.isHidden;
                      }) ? "REVEAL" : "SECRET"}
                  </button>
                  <button
                    onClick={handleDeleteSelected}
                    disabled={selectedImageIds.size === 0}
                    className={cn(
                      "text-[10px] uppercase font-mono tracking-wider transition-colors",
                      selectedImageIds.size > 0
                        ? "text-red-500 hover:text-red-400"
                        : "text-text-muted cursor-not-allowed",
                    )}
                  >
                    DELETE
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-6">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] uppercase text-text-muted">
                      SECRET:
                    </span>
                    <button
                      onClick={() => setShowHiddenImages(prev => !prev)}
                      className={cn(
                        "h-6 min-w-[32px] px-2 flex items-center justify-center border rounded-[2px] transition-colors",
                        showHiddenImages
                          ? "border-amber-500/50 text-amber-400 bg-amber-500/10"
                          : "border-panel-border text-text-secondary bg-panel-bg hover:text-text-primary"
                      )}
                      title={showHiddenImages ? "HIDE SECRETS" : "SHOW SECRETS"}
                    >
                      {showHiddenImages ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                  
                  <div className="flex items-center gap-2 mr-2">
                    <span className="text-[10px] uppercase text-text-muted">
                      ORIENT:
                    </span>
                    <div className="flex items-center border border-panel-border bg-panel-bg rounded-[2px] overflow-hidden">
                      {(["all", "portrait", "landscape"] as const).map((f) => (
                        <button
                          key={f}
                          onClick={() => {
                            React.startTransition(() => {
                              setOrientationFilter(f);
                            });
                          }}
                          className={cn(
                            "h-6 min-w-[56px] flex items-center justify-center gap-1 text-[9px] uppercase font-mono tracking-wider transition-colors border-r border-panel-border last:border-r-0 px-2",
                            orientationFilter === f
                              ? "text-accent bg-accent/5"
                              : "text-text-secondary hover:text-text-primary hover:bg-root-bg",
                          )}
                        >
                          {f === "portrait" && <Smartphone size={10} />}
                          {f === "landscape" && <RectangleHorizontal size={10} />}
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] uppercase text-text-muted">
                        SORT:
                      </span>
                      <div className="flex items-center border border-panel-border bg-panel-bg rounded-[2px]">
                        {(["name", "size", "type", "date", "custom", "random"] as const).map((f) => {
                          if (f === "custom") {
                            return (
                              <div key="custom" className="relative flex items-center h-6 border-r border-panel-border" ref={customMenuRef}>
                                {/* CUSTOMメインボタン */}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSortField("custom");
                                    setSortOrders((prev) => ({ ...prev, custom: "asc" }));
                                  }}
                                  className={cn(
                                    "h-full px-2 flex items-center justify-center text-[9px] uppercase font-mono tracking-wider transition-colors cursor-pointer select-none",
                                    sortField === "custom"
                                      ? "text-accent bg-accent/15 font-bold"
                                      : "text-text-secondary hover:text-text-primary hover:bg-root-bg"
                                  )}
                                  title={t("Custom sort order", "カスタム並び順")}
                                >
                                  custom
                                </button>

                                {/* [+] 基準選択プルダウン展開ボタン */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setIsCustomMenuOpen((prev) => !prev);
                                  }}
                                  className={cn(
                                    "h-full px-1.5 border-l border-panel-border flex items-center justify-center text-text-muted hover:text-accent hover:bg-white/5 transition-colors cursor-pointer select-none",
                                    isCustomMenuOpen && "text-accent bg-accent/20"
                                  )}
                                  title={t("Select base order (Name, Date, Size, Type) & edit", "基準順序を選んで並び替え編集")}
                                >
                                  <Plus size={11} className={cn("transition-transform duration-150", isCustomMenuOpen && "rotate-45")} />
                                </button>

                                {/* プルダウンメニュー */}
                                {isCustomMenuOpen && (
                                  <div
                                    className={cn(
                                      "absolute top-full right-0 mt-1 z-50 w-60 py-1 rounded shadow-2xl border border-panel-border bg-panel-bg backdrop-blur-md select-none text-left",
                                      theme === "TRUE_BLACK" && "bg-neutral-950 !border-neutral-700"
                                    )}
                                  >
                                    <div className="flex items-center justify-between px-3 py-1.5 text-[10px] font-bold border-b border-panel-border text-text-muted">
                                      <span>{t("SELECT BASE FOR CUSTOM", "カスタム基準の選択")}</span>
                                      <span className="text-[9px] text-accent font-normal">{t("EDIT MODE", "編集起動")}</span>
                                    </div>
                                    <div className="py-1">
                                      {[
                                        { id: "name-asc", label: "NAME: A → Z (名前 昇順)", field: "name", order: "asc" },
                                        { id: "name-desc", label: "NAME: Z → A (名前 降順)", field: "name", order: "desc" },
                                        { id: "date-desc", label: "DATE: 新しい順 (最新↓)", field: "date", order: "desc" },
                                        { id: "date-asc", label: "DATE: 古い順 (時系列↑)", field: "date", order: "asc" },
                                        { id: "size-desc", label: "SIZE: 大きい順 (大→小)", field: "size", order: "desc" },
                                        { id: "size-asc", label: "SIZE: 小さい順 (小→大)", field: "size", order: "asc" },
                                        { id: "type-asc", label: "TYPE: 形式別 (拡張子順)", field: "type", order: "asc" },
                                      ].map((item) => (
                                        <button
                                          key={item.id}
                                          type="button"
                                          onClick={() => handleApplyBaseForCustom(item.field as any, item.order as any, item.label)}
                                          className="w-full flex items-center justify-between px-3 py-1.5 text-[10px] font-mono text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors text-left cursor-pointer"
                                        >
                                          <span>{item.label}</span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          }

                          return (
                            <button
                              key={f}
                              onClick={() => {
                                if (f === "random") {
                                  setSortField("random");
                                  setRandomSeed((prev) => prev + 1);
                                } else if (sortField === f) {
                                  setSortOrders((prev) => ({
                                    ...prev,
                                    [f]: prev[f] === "asc" ? "desc" : "asc",
                                  }));
                                } else {
                                  setSortField(f);
                                }
                              }}
                              className={cn(
                                "h-6 min-w-[72px] flex items-center justify-center text-[9px] uppercase font-mono tracking-wider transition-colors border-r border-panel-border last:border-r-0 px-2 cursor-pointer",
                                sortField === f
                                  ? "text-accent bg-accent/5 font-bold"
                                  : "text-text-secondary hover:text-text-primary hover:bg-root-bg",
                              )}
                            >
                              <span className="relative flex items-center justify-center">
                                <span>{f}</span>
                                {f !== "random" && (
                                  <span className={cn("absolute left-full ml-1 flex items-center justify-center", sortField === f ? "opacity-100" : "opacity-0")}>
                                    {sortOrders[f] === "asc" ? "↑" : "↓"}
                                  </span>
                                )}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  <button
                    onClick={() => {
                      if (activeDatasetId) {
                        loadImages(activeDatasetId);
                      }
                    }}
                    title="RELOAD DATASET"
                    className="text-[10px] uppercase font-mono tracking-wider text-text-secondary transition-colors hover:text-accent border border-panel-border hover:border-accent/50 px-2 py-0.5 rounded-sm flex items-center justify-center bg-panel-bg"
                  >
                    <RefreshCw size={12} className="mr-1" /> RELOAD
                  </button>
                  <button
                    onClick={() => {
                      setIsSelectionMode(true);
                      if (sortField !== "custom") {
                        const currentOrderUpdates = sortedImages.map((img, idx) => ({
                          id: img.id,
                          orderIndex: idx,
                        }));
                        const orderMap = new Map(currentOrderUpdates.map((u) => [u.id, u.orderIndex]));
                        setImages((prev) =>
                          prev.map((img) =>
                            orderMap.has(img.id) ? { ...img, orderIndex: orderMap.get(img.id)! } : img
                          )
                        );
                        setSortField("custom");
                        setSortOrders((prev) => ({ ...prev, custom: "asc" }));
                        setIsCustomOrderingPending(true);
                      } else {
                        setSortOrders((prev) => ({ ...prev, custom: "asc" }));
                      }
                    }}
                    className="text-[10px] uppercase font-mono tracking-wider text-accent transition-colors hover:text-accent border border-accent/20 hover:border-accent/50 px-2 py-0.5 rounded-sm flex items-center justify-center bg-accent/5 cursor-pointer"
                  >
                    EDIT
                  </button>
                  <span className="text-accent pl-4 border-l border-panel-border h-4 flex items-center justify-end w-[110px]">
                    {viewMode === "grid-un" ? "UNIFORM" : viewMode.toUpperCase()}{" "}
                    {viewMode === "free" ? "BOARD" : "VIEW"}
                  </span>
                </div>
              )
            }
            contentClassName="p-0 overflow-hidden flex flex-col flex-1 relative"
          >
            {/* Top Fixed Opaque Breadcrumb Bar for ALL Views (Folder Explorer, Category Images, and Dataset) */}
            {isDataBankBarVisible && (() => {
              const isExplorer = activeDatasetId === null && !isCategoryImagesView && !isScopeExtractView;
              const currentDataset = activeDatasetId ? datasets.find((d) => d.id === activeDatasetId) : null;
              const currentCatId = isCategoryImagesView ? activeCategoryId : (currentDataset?.categoryId || activeCategoryId || null);
              const breadcrumbs = getCategoryBreadcrumbs(currentCatId);
              const currentDepth = breadcrumbs.length;
              const canCreateSubcategory = true; // Unlimited folder nesting

              return (
                <div className="w-full bg-panel-bg border-b border-panel-border px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono shrink-0 select-none z-30 shadow-xs">
                  {/* Breadcrumbs matching CategoryExplorer / Dataset view style exactly */}
                  <div className="flex items-center flex-wrap gap-1.5">
                    {/* Root Crumb */}
                    <button
                      type="button"
                      onClick={() => {
                        pendingScrollRestoreRef.current = null;
                        pendingResetToTopRef.current = true;
                        resetViewScrollToTop();
                        setIsScopeExtractView(false);
                        setScopeScanResults(null);
                        setScopeScanLabel("");
                        setSizeFilterValue("all");
                        setActiveDatasetId(null);
                        setActiveCategoryId(null);
                        setIsCategoryImagesView(false);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = "move";
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const catId = e.dataTransfer.getData("application/x-category-id");
                        const dsId = e.dataTransfer.getData("application/x-dataset-id");
                        if (catId) handleMoveCategoryParent(catId, null);
                        else if (dsId) handleMoveDatasetToCategory(dsId, null);
                      }}
                      className={cn(
                        "flex items-center gap-1.5 px-2.5 py-1 rounded transition-all tracking-wide border cursor-pointer",
                        breadcrumbs.length === 0 && !currentDataset && !isCategoryImagesView && !isScopeExtractView
                          ? "bg-accent/15 text-accent font-bold border-accent/40 shadow-xs"
                          : "border-transparent text-text-secondary hover:text-text-primary hover:bg-panel-border/50"
                      )}
                      title={t("Return to All Image Data (Root)", "ルート一覧に戻る")}
                    >
                      <Folders size={13} className="text-accent -translate-y-[1px]" />
                      <span>ALL IMAGE DATA</span>
                    </button>

                    {/* Category Chain */}
                    {breadcrumbs.map((cat, idx) => {
                      const isCurrentActiveFolder = !currentDataset && !isCategoryImagesView && !isScopeExtractView && cat.id === activeCategoryId;
                      return (
                        <React.Fragment key={cat.id}>
                          <ChevronRight size={14} className="text-text-muted" />
                          <button
                            type="button"
                            onClick={() => {
                              pendingScrollRestoreRef.current = null;
                              pendingResetToTopRef.current = true;
                              resetViewScrollToTop();
                              setIsScopeExtractView(false);
                              setScopeScanResults(null);
                              setScopeScanLabel("");
                              setSizeFilterValue("all");
                              setActiveDatasetId(null);
                              setActiveCategoryId(cat.id);
                              setIsCategoryImagesView(false);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              e.dataTransfer.dropEffect = "move";
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const catId = e.dataTransfer.getData("application/x-category-id");
                              const dsId = e.dataTransfer.getData("application/x-dataset-id");
                              if (catId && catId !== cat.id) handleMoveCategoryParent(catId, cat.id);
                              else if (dsId) handleMoveDatasetToCategory(dsId, cat.id);
                            }}
                            className={cn(
                              "flex items-center gap-1.5 px-2.5 py-1 rounded transition-all tracking-wide border cursor-pointer",
                              isCurrentActiveFolder
                                ? "bg-accent/15 text-accent font-bold border-accent/40 shadow-xs"
                                : "border-transparent text-text-secondary hover:text-text-primary hover:bg-panel-border/50"
                            )}
                            title={cat.name}
                          >
                            <FolderIconComponent
                              iconType={cat.icon}
                              isOpen={false}
                              size={13}
                              className="shrink-0 -translate-y-[1px]"
                              style={{ color: cat.color || undefined }}
                            />
                            <span>{cat.name}</span>
                          </button>
                        </React.Fragment>
                      );
                    })}

                    {/* Active Dataset Crumb */}
                    {currentDataset && (
                      <>
                        <ChevronRight size={14} className="text-text-muted" />
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-accent/15 text-accent font-bold border border-accent/40 shadow-xs">
                          <Layers size={13} className="shrink-0 text-accent -translate-y-[1px]" />
                          <span className="truncate max-w-[220px] sm:max-w-[360px]">{currentDataset.name}</span>
                          <span className="text-[10px] opacity-80 font-normal ml-1 font-mono">
                            ({sortedImages.length} {t("IMAGES", "枚")})
                          </span>
                        </div>
                      </>
                    )}

                    {/* Active Folder All-Images View Crumb */}
                    {isCategoryImagesView && !isScopeExtractView && (
                      <>
                        <ChevronRight size={14} className="text-text-muted" />
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-accent/15 text-accent font-bold border border-accent/40 shadow-xs">
                          <span className="text-[11px] font-mono">
                            {t("FOLDER ALL IMAGES", "フォルダ内全画像")}: {sortedImages.length} {t("IMAGES", "枚")}
                          </span>
                        </div>
                      </>
                    )}

                    {/* Active Scope Size Extract View Crumb */}
                    {isScopeExtractView && (
                      <>
                        <ChevronRight size={14} className="text-text-muted" />
                        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-accent/15 text-accent font-bold border border-accent/40 shadow-xs">
                          <span className="text-[11px] font-mono tabular-nums">
                            {t("SIZE EXTRACT", "サイズ抽出")}: {scopeScanLabel} ({sortedImages.length} {t("IMAGES", "枚")})
                          </span>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Right Actions Bar */}
                  <div className="flex items-center gap-2 font-mono text-[10px]">
                    {isExplorer ? (
                      <>
                        {canCreateSubcategory && (
                          <button
                            type="button"
                            onClick={() => handleOpenNewCategoryModal(activeCategoryId)}
                            className="flex items-center gap-1 px-2.5 py-1 bg-panel-bg border border-panel-border hover:border-accent text-text-secondary hover:text-text-primary transition-colors cursor-pointer rounded-[2px]"
                            title={t("Create new folder in current location", "この階層に新規フォルダーを作成")}
                          >
                            <FolderPlus size={13} className="text-folder-icon" />
                            <span>+ {t("NEW FOLDER", "新規フォルダー")}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleAddDatasetClick(activeCategoryId)}
                          className="flex items-center gap-1 px-2.5 py-1 bg-panel-bg border border-panel-border hover:border-accent text-text-secondary hover:text-text-primary transition-colors cursor-pointer rounded-[2px]"
                          title={t("Create new dataset in current location", "この階層に新規データセットを作成")}
                        >
                          <FilePlus size={13} className="text-accent" />
                          <span>+ {t("NEW DATASET", "新規セット")}</span>
                        </button>
                        {activeCategoryId && getCategoryTotalImagesCount(activeCategoryId) > 0 && (
                          <button
                            type="button"
                            onClick={() => loadImagesForCategory(activeCategoryId)}
                            className="flex items-center gap-1 px-3 py-1 bg-accent text-accent-text font-bold hover:bg-accent/90 transition-colors shadow-xs cursor-pointer rounded-[2px]"
                            title={t("View all images across all datasets in this folder", "このフォルダー内の全画像を表示")}
                          >
                            <Eye size={13} />
                            <span>{t("VIEW ALL IMAGES", "全画像を表示")} ({getCategoryTotalImagesCount(activeCategoryId)})</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenNewCategoryModal(currentCatId)}
                          className="flex items-center gap-1 px-2.5 py-1 bg-panel-bg border border-panel-border hover:border-accent text-text-secondary hover:text-text-primary transition-colors cursor-pointer rounded-[2px]"
                          title={t("Create new folder in this location", "この階層に新規フォルダーを作成")}
                        >
                          <FolderPlus size={13} className="text-folder-icon" />
                          <span>+ {t("NEW FOLDER", "新規フォルダー")}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAddDatasetClick(currentCatId)}
                          className="flex items-center gap-1 px-2.5 py-1 bg-panel-bg border border-panel-border hover:border-accent text-text-secondary hover:text-text-primary transition-colors cursor-pointer rounded-[2px]"
                          title={t("Create new dataset in this location", "この階層に新規データセットを作成")}
                        >
                          <FilePlus size={13} className="text-accent" />
                          <span>+ {t("NEW DATASET", "新規セット")}</span>
                        </button>
                        {/* Quick Stock Current Scroll Position */}
                        <button
                          type="button"
                          onClick={handleCreateQuickStock}
                          className="flex items-center gap-1.5 px-2.5 py-1 bg-panel-bg border border-panel-border hover:border-accent text-text-secondary hover:text-text-primary transition-colors cursor-pointer rounded-[2px]"
                          title={t("Stock current view and scroll position", "現在の画面表示とスクロール位置をストック保存")}
                        >
                          <Zap size={13} className="text-text-secondary" />
                          <span>{t("STOCK POSITION", "位置をストック")}</span>
                        </button>
                        {/* Back to Explorer Quick Action Button */}
                        <button
                          type="button"
                          onClick={() => {
                            pendingScrollRestoreRef.current = null;
                            pendingResetToTopRef.current = true;
                            resetViewScrollToTop();
                            setIsScopeExtractView(false);
                            setScopeScanResults(null);
                            setScopeScanLabel("");
                            setSizeFilterValue("all");
                            setActiveDatasetId(null);
                            setIsCategoryImagesView(false);
                          }}
                          className="flex items-center gap-1 px-2.5 py-1 bg-panel-bg border border-panel-border/80 hover:border-accent hover:bg-accent/15 text-text-secondary hover:text-accent text-[11px] font-bold transition-all rounded shrink-0 shadow-2xs cursor-pointer"
                          title={t("Back to Folder Explorer", "フォルダー一覧に戻る")}
                        >
                          <ChevronLeft size={13} />
                          <span>{t("BACK TO EXPLORER", "一覧に戻る")}</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* 04 DATA BANKS 強化検索バー (Log Viewerスタイル) */}
            {isSearchBarVisible && (
            <div className="w-full bg-panel-bg/95 border-b border-panel-border p-2.5 px-4 font-mono text-xs flex flex-col gap-2 shrink-0 z-20 shadow-xs">
              {/* 上段: 検索キーワード入力欄 + 検索ボタン + 検索解除ボタン */}
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-2 border border-panel-border bg-root-bg px-3 py-1.5 rounded-xs focus-within:border-accent">
                  <Search size={14} className="text-text-muted shrink-0" />
                  <input
                    type="text"
                    placeholder={t("Search images by filename, dataset, or folder...", "画像名・データセット名・フォルダー名で検索...")}
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        executeSearch(searchInput, searchScope);
                      }
                    }}
                    className="bg-transparent border-none outline-none text-text-primary text-xs w-full placeholder:text-text-muted/60"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput("");
                        if (searchQuery) clearSearch();
                      }}
                      className="text-text-muted hover:text-text-primary p-0.5 transition-colors cursor-pointer"
                      title={t("Clear input", "入力をクリア")}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <SolidButton
                  onClick={() => executeSearch(searchInput, searchScope)}
                  disabled={isSearching}
                  className="px-3.5 py-1.5 text-xs shrink-0 flex items-center gap-1.5 font-bold cursor-pointer"
                >
                  <Search size={13} />
                  <span>{t("SEARCH", "検索")}</span>
                </SolidButton>

                {searchQuery && (
                  <button
                    type="button"
                    onClick={clearSearch}
                    className="px-3 py-1.5 text-xs shrink-0 font-bold border border-red-500/50 bg-red-500/10 text-red-400 hover:bg-red-500 hover:text-white rounded-xs transition-colors flex items-center gap-1 cursor-pointer"
                    title={t("Clear search and return", "検索解除して元の画面に戻る")}
                  >
                    <X size={13} />
                    <span>{t("CLEAR", "検索解除")}</span>
                  </button>
                )}
              </div>

              {/* 下段: 検索範囲選択 (ALL DATA / 配下全体 / 直下のみ) + 範囲サイズ抽出 */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-text-muted font-bold mr-1">{t("Search Scope:", "検索範囲:")}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchScope("all");
                      if (searchQuery) executeSearch(searchInput, "all");
                      if (scopeScanResults !== null) executeSizeScopeScan("all");
                    }}
                    className={cn(
                      "px-2.5 py-1 rounded-xs border font-bold transition-colors cursor-pointer",
                      searchScope === "all"
                        ? "border-accent bg-accent/20 text-accent shadow-xs"
                        : "border-panel-border bg-root-bg text-text-secondary hover:text-text-primary hover:border-text-muted"
                    )}
                  >
                    {t("ALL DATA (All Folders)", "ALL DATA (全階層)")}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSearchScope("sub");
                      if (searchQuery) executeSearch(searchInput, "sub");
                      if (scopeScanResults !== null) executeSizeScopeScan("sub");
                    }}
                    className={cn(
                      "px-2.5 py-1 rounded-xs border font-bold transition-colors cursor-pointer",
                      searchScope === "sub"
                        ? "border-accent bg-accent/20 text-accent shadow-xs"
                        : "border-panel-border bg-root-bg text-text-secondary hover:text-text-primary hover:border-text-muted"
                    )}
                  >
                    {t("Current Folder & Subfolders", "配下全体 (サブ含む)")}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSearchScope("direct");
                      if (searchQuery) executeSearch(searchInput, "direct");
                      if (scopeScanResults !== null) executeSizeScopeScan("direct");
                    }}
                    className={cn(
                      "px-2.5 py-1 rounded-xs border font-bold transition-colors cursor-pointer",
                      searchScope === "direct"
                        ? "border-accent bg-accent/20 text-accent shadow-xs"
                        : "border-panel-border bg-root-bg text-text-secondary hover:text-text-primary hover:border-text-muted"
                    )}
                  >
                    {t("Direct Only", "直下のみ")}
                  </button>

                  <div className="h-4 w-[1px] bg-panel-border/70 mx-0.5 hidden sm:block" />

                  <button
                    type="button"
                    onClick={() => {
                      if (scopeScanResults !== null) {
                        exitScopeExtract();
                      } else {
                        executeSizeScopeScan(searchScope);
                      }
                    }}
                    disabled={isScanningScope}
                    className={cn(
                      "px-2.5 py-1 rounded-xs border font-bold transition-colors cursor-pointer flex items-center gap-1.5",
                      scopeScanResults !== null
                        ? "border-accent bg-accent/20 text-accent shadow-xs"
                        : "border-panel-border bg-root-bg text-text-secondary hover:text-accent hover:border-accent"
                    )}
                    title={t(
                      "Scan image sizes & ratios in the selected scope without loading full image data",
                      "選択中の検索範囲にある画像のサイズ・比率を軽量スキャンして抽出ボタンを表示"
                    )}
                  >
                    {isScanningScope ? (
                      <RefreshCw size={11} className="animate-spin" />
                    ) : (
                      <Layers size={11} />
                    )}
                    <span>
                      {scopeScanResults !== null
                        ? t("CLOSE SIZE SCAN", "範囲サイズ抽出中 (解除)")
                        : t("SIZE EXTRACT (SCOPE)", "範囲サイズ抽出")}
                    </span>
                  </button>
                </div>

                {/* 現在の位置情報 */}
                <div className="text-text-muted text-[10px] truncate max-w-[300px] tabular-nums">
                  {isScopeExtractView
                    ? `[抽出表示: ${scopeScanLabel}${sizeFilterValue !== "all" ? ` · ${sizeFilterValue}` : ""}]`
                    : activeDatasetId
                    ? `[セット: ${datasets.find((d) => d.id === activeDatasetId)?.name || ""}]`
                    : activeCategoryId
                    ? `[フォルダー: ${categories.find((c) => c.id === activeCategoryId)?.name || ""}]`
                    : `[ルート: ALL DATA]`}
                </div>
              </div>

              {/* サイズ・比率フィルター & 段差なしグループ分けバー */}
              {(activeDatasetId !== null ||
                isCategoryImagesView ||
                isScopeExtractView ||
                scopeScanResults !== null ||
                Boolean(searchQuery.trim())) &&
                availableSizeBuckets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-panel-border/60 text-[10px]">
                    {/* モード切替: 比率 (RATIO) / ピクセル (PIXEL) */}
                    <div className="flex items-center border border-panel-border bg-root-bg rounded-[2px] overflow-hidden shrink-0">
                      <button
                        type="button"
                        onClick={() => setSizeFilterMode("ratio")}
                        className={cn(
                          "px-2 py-1 font-bold uppercase tracking-wider transition-colors cursor-pointer border-r border-panel-border",
                          sizeFilterMode === "ratio"
                            ? "bg-accent/20 text-accent"
                            : "text-text-muted hover:text-text-primary"
                        )}
                        title={t("Group by Aspect Ratio (e.g. 16:9, 1:1, 9:7)", "縦横比でまとめる（同比率なら解像度が違っても段差なし）")}
                      >
                        {t("RATIO", "比率")}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSizeFilterMode("pixel")}
                        className={cn(
                          "px-2 py-1 font-bold uppercase tracking-wider transition-colors cursor-pointer",
                          sizeFilterMode === "pixel"
                            ? "bg-accent/20 text-accent"
                            : "text-text-muted hover:text-text-primary"
                        )}
                        title={t("Group by Exact Pixel Dimensions (e.g. 1152×896)", "ピクセル解像度（幅×高さ）で厳密に分ける")}
                      >
                        {t("PIXEL", "解像度")}
                      </button>
                    </div>

                    {/* 段差なしグループ分けトグル (1画面内でサイズごとに区切る) */}
                    {!searchQuery.trim() && viewMode !== "free" && (
                      <button
                        type="button"
                        onClick={() => {
                          setGroupBySize((prev) => !prev);
                          if (sizeFilterValue !== "all") {
                            setSizeFilterValue("all");
                          }
                        }}
                        className={cn(
                          "px-2 py-1 rounded-[2px] border font-bold transition-colors cursor-pointer shrink-0 flex items-center gap-1",
                          isSizeGroupedActive
                            ? "border-accent bg-accent text-accent-text shadow-xs"
                            : "border-panel-border bg-root-bg text-text-secondary hover:text-text-primary hover:border-accent"
                        )}
                        title={t(
                          "Split page into sections by size/ratio so Masonry has no jagged height gaps",
                          "同じサイズ/比率ごとに区切って1ページに表示（Masonryの段差を解消）"
                        )}
                      >
                        <LayoutGrid size={11} />
                        <span>{t("SPLIT BY SIZE", "サイズ別区切り")}</span>
                      </button>
                    )}

                    <div className="h-4 w-[1px] bg-panel-border/70 mx-0.5 shrink-0" />

                    {/* 抽出サイズ・比率ボタン群 */}
                    <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          if (scopeScanResults !== null && isScopeExtractView) {
                            extractSizeFromScope("all");
                          } else {
                            setSizeFilterValue("all");
                          }
                        }}
                        className={cn(
                          "px-2 py-0.5 rounded-[2px] border font-bold transition-colors cursor-pointer tabular-nums flex items-center gap-1",
                          sizeFilterValue === "all" && !isScopeExtractView
                            ? "border-accent bg-accent/20 text-accent"
                            : sizeFilterValue === "all" && isScopeExtractView
                            ? "border-accent bg-accent/20 text-accent"
                            : "border-panel-border bg-root-bg text-text-secondary hover:text-text-primary hover:border-text-muted"
                        )}
                      >
                        <span>ALL</span>
                        <span className="opacity-75">
                          ({availableSizeBuckets.reduce((acc, b) => acc + b.count, 0)})
                        </span>
                      </button>

                      {availableSizeBuckets.map((bucket) => {
                        const isActive = sizeFilterValue === bucket.key;
                        return (
                          <button
                            key={bucket.key}
                            type="button"
                            onClick={() => {
                              if (scopeScanResults !== null) {
                                extractSizeFromScope(bucket.key);
                              } else {
                                setSizeFilterValue((prev) => (prev === bucket.key ? "all" : bucket.key));
                              }
                            }}
                            className={cn(
                              "px-2 py-0.5 rounded-[2px] border transition-colors cursor-pointer tabular-nums flex items-center gap-1.5",
                              isActive
                                ? "border-accent bg-accent/20 text-accent font-bold shadow-xs"
                                : "border-panel-border bg-root-bg text-text-secondary hover:text-text-primary hover:border-accent/60"
                            )}
                            title={
                              bucket.subLabel
                                ? `${bucket.label} (${bucket.subLabel}) - ${bucket.count} ${t("images", "枚")}`
                                : `${bucket.label} - ${bucket.count} ${t("images", "枚")}`
                            }
                          >
                            <span className="font-bold">{bucket.label}</span>
                            {bucket.subLabel && (
                              <span className="text-[9px] text-text-muted hidden xl:inline">
                                {bucket.subLabel}
                              </span>
                            )}
                            <span className="text-[9px] opacity-80">({bucket.count})</span>
                          </button>
                        );
                      })}

                      {/* 範囲スキャン時に未計測画像がある場合のみ、任意解析ボタンを表示 */}
                      {scopeScanResults !== null &&
                        availableSizeBuckets.some((b) => b.isUnknown) && (
                          <button
                            type="button"
                            onClick={measureUnknownDimensionsInScope}
                            disabled={isMeasuringUnknown}
                            className="px-2 py-0.5 rounded-[2px] border border-panel-border bg-panel-bg hover:border-accent text-text-muted hover:text-accent transition-colors cursor-pointer tabular-nums flex items-center gap-1 ml-1"
                            title={t(
                              "Measure uncached image dimensions in this scope",
                              "未計測画像のサイズを読み取ってデータベースに保存"
                            )}
                          >
                            {isMeasuringUnknown && <RefreshCw size={10} className="animate-spin" />}
                            <span>
                              {isMeasuringUnknown
                                ? t("MEASURING...", "計測中...")
                                : t("MEASURE UNANALYZED", "未計測を解析")}
                            </span>
                          </button>
                        )}
                    </div>
                  </div>
                )}
            </div>
            )}

            <div
              ref={scatterContainerRef}
              className={cn("w-full flex-1 relative overflow-hidden")}
              onDragEnter={(e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                e.stopPropagation();
                mainDragCounterRef.current++;
                setIsMainDragging(true);
                if (!mainDragTarget) {
                  setMainDragTarget(activeDatasetId ? "add" : "new");
                }
              }}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = "copy";
                if (!isMainDragging) {
                  setIsMainDragging(true);
                }
              }}
              onDragLeave={(e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                e.stopPropagation();
                if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
                  return;
                }
                mainDragCounterRef.current--;
                if (mainDragCounterRef.current <= 0 || !e.relatedTarget) {
                  mainDragCounterRef.current = 0;
                  setIsMainDragging(false);
                  setMainDragTarget(null);
                }
              }}
              onDrop={(e) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                e.stopPropagation();
                mainDragCounterRef.current = 0;
                setIsMainDragging(false);
                const isNew = mainDragTarget === "new" || !activeDatasetId;
                handleFilesDrop(e, isNew);
                setMainDragTarget(null);
              }}
              onClickCapture={(e) => {
                if (suppressNextClickRef.current) {
                  suppressNextClickRef.current = false;
                  e.stopPropagation();
                  e.preventDefault();
                  return;
                }
                if (autoScrollDirRef.current !== null) {
                  const target = e.target as HTMLElement;
                  if (target.closest('[data-scroll-controls="true"]')) {
                    return;
                  }
                  setAutoScrollDir(null);
                  e.stopPropagation();
                  e.preventDefault();
                }
              }}
            >
              <AnimatePresence mode="wait">
                <motion.div
                  ref={scrollContainerRef}
                  key={viewMode}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.15 } }}
                  onPointerDown={(e) => {
                    pendingResetToTopRef.current = false;
                    suppressScrollTrackingUntilRef.current = 0;
                    handleListPointerDown(e);
                  }}
                  onPointerMove={handleListPointerMove}
                  onPointerUp={handleListPointerUp}
                  onPointerCancel={handleListPointerCancel}
                  onScroll={handleContainerScroll}
                  onWheel={(e) => {
                    pendingResetToTopRef.current = false;
                    suppressScrollTrackingUntilRef.current = 0;
                    if (viewMode === "free") {
                      e.preventDefault();
                      let delta = e.deltaY;
                      if (wheelInvertRef.current) {
                        delta = -delta;
                      }
                      if (Math.abs(delta) < 1) return;
                      const step = Math.max(5, Math.round(15 * Math.abs(delta) / 100));
                      const change = delta > 0 ? -step : step;
                      setItemScale(Math.min(900, Math.max(40, itemScale + change)));
                      return;
                    }
                    if (autoScrollDirRef.current !== null) {
                      let delta = e.deltaY;
                      if (wheelInvertRef.current) {
                        delta = -delta;
                      }
                      if (Math.abs(delta) < 1) return;
                      const inputDir: "up" | "down" = delta > 0 ? "down" : "up";

                      // 自動スクロール中に対向方向へホイールを回した場合、即座にブレーキ・停止
                      if (autoScrollDirRef.current !== inputDir) {
                        e.preventDefault();
                        setAutoScrollDir(null);
                        wheelBrakeTimestampRef.current = performance.now();
                        wheelBrakeDirRef.current = inputDir;
                        setJogDragState({
                          active: false,
                          deltaY: 0,
                          currentSpeed: 0,
                          dir: null,
                        });
                        triggerWheelHud(null, 0);
                      }
                    }
                  }}
                  onDragStart={(e) => e.preventDefault()}
                  className={cn(
                    "w-full h-full absolute inset-0 select-none touch-pan-x isolate z-0",
                    isFramelessMode ? "p-0" : "p-4",
                    (viewMode === "grid-sq" ||
                      viewMode === "grid-ma" ||
                      viewMode === "grid-un" ||
                      viewMode === "list") &&
                      "overflow-y-auto overflow-x-hidden pb-[45vh]",
                    viewMode === "free" && "overflow-hidden",
                    isListDragging && "cursor-ns-resize",
                  )}
                >
                  {(() => {
                    // 0. Active Search Results View (Log Viewer Style)
                    if (searchQuery.trim()) {
                      const groups = new Map<
                        string,
                        {
                          folderPath: string;
                          datasetName: string;
                          datasetId: string;
                          items: LoadedImage[];
                        }
                      >();

                      filteredSearchResults.forEach((img) => {
                        const ds = datasets.find((d) => d.id === img.datasetId);
                        const dsName = ds?.name || "UNCLASSIFIED";
                        const cat = ds?.categoryId ? categories.find((c) => c.id === ds.categoryId) : null;

                        let folderPath = "ALL DATA (ルート)";
                        if (cat) {
                          const chain: string[] = [cat.name];
                          let cur = cat.parentId ? categories.find((c) => c.id === cat.parentId) : undefined;
                          while (cur) {
                            chain.unshift(cur.name);
                            cur = cur.parentId ? categories.find((c) => c.id === cur.parentId) : undefined;
                          }
                          folderPath = chain.join(" > ");
                        }

                        const groupKey = img.datasetId;
                        if (!groups.has(groupKey)) {
                          groups.set(groupKey, {
                            folderPath,
                            datasetName: dsName,
                            datasetId: img.datasetId,
                            items: [],
                          });
                        }
                        groups.get(groupKey)!.items.push(img);
                      });

                      const renderCard = (img: LoadedImage) => {
                        const isSel = selectedImageIds.has(img.id);
                        const formattedSize = (img.size / 1024).toFixed(1) + " KB";
                        const dateStr = img.lastModified
                          ? new Date(img.lastModified).toISOString().slice(0, 10)
                          : "";

                        return (
                          <div
                            key={img.id}
                            onClick={() => {
                              setSelectedImage(img);
                              setIsFullscreen(true);
                            }}
                            className={cn(
                              "group flex flex-col border border-panel-border bg-root-bg hover:border-accent transition-all rounded-xs overflow-hidden cursor-pointer shadow-xs",
                              isSel && "ring-2 ring-accent"
                            )}
                          >
                            <div className="w-full h-32 bg-panel-bg flex items-center justify-center overflow-hidden relative border-b border-panel-border/50">
                              <img
                                src={img.url}
                                alt={img.name}
                                className="max-w-full max-h-full object-contain group-hover:scale-105 transition-transform duration-200"
                                loading="lazy"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <span className="text-[10px] font-bold text-white bg-black/70 px-2 py-1 rounded-xs flex items-center gap-1 shadow-sm">
                                  <Maximize size={11} />
                                  <span>{t("EXPAND", "拡大")}</span>
                                </span>
                              </div>
                            </div>

                            <div className="p-2 flex flex-col gap-1 text-[11px] font-mono">
                              <div className="font-semibold text-text-primary line-clamp-2 leading-snug break-all text-[11px]" title={img.name}>
                                {highlightMatch(img.name, searchQuery)}
                              </div>
                              <div className="flex items-center justify-between text-[10px] text-text-muted mt-0.5 border-t border-panel-border/30 pt-1 tabular-nums">
                                <span>{formattedSize}</span>
                                <span>{dateStr}</span>
                              </div>
                            </div>
                          </div>
                        );
                      };

                      const renderListItem = (img: LoadedImage) => {
                        const isSel = selectedImageIds.has(img.id);
                        const formattedSize = (img.size / 1024).toFixed(1) + " KB";
                        const dateStr = img.lastModified
                          ? new Date(img.lastModified).toISOString().slice(0, 10)
                          : "";
                        const ds = datasets.find((d) => d.id === img.datasetId);
                        const dsName = ds?.name || "Root";

                        return (
                          <div
                            key={img.id}
                            onClick={() => {
                              setSelectedImage(img);
                              setIsFullscreen(true);
                            }}
                            className={cn(
                              "group flex items-center gap-3 p-2 px-3 border border-panel-border bg-root-bg hover:border-accent hover:bg-panel-bg/60 transition-all rounded-xs cursor-pointer shadow-xs",
                              isSel && "ring-2 ring-accent"
                            )}
                          >
                            <div className="w-14 h-14 shrink-0 bg-panel-bg border border-panel-border/60 rounded-xs flex items-center justify-center overflow-hidden relative">
                              <img
                                src={img.url}
                                alt={img.name}
                                className="max-w-full max-h-full object-contain group-hover:scale-105 transition-transform duration-200"
                                loading="lazy"
                              />
                              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                <Maximize size={12} className="text-white drop-shadow-sm" />
                              </div>
                            </div>

                            <div className="flex-1 min-w-0 flex flex-col gap-1">
                              <div className="text-[12px] font-semibold text-text-primary break-all leading-snug">
                                {highlightMatch(img.name, searchQuery)}
                              </div>
                              <div className="flex items-center gap-2 text-[10px] text-text-muted">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-panel-bg border border-panel-border/70 text-text-secondary">
                                  <Folder size={10} className="text-folder-icon" />
                                  <span>{dsName}</span>
                                </span>
                              </div>
                            </div>

                            <div className="shrink-0 flex items-center gap-3 text-[11px] text-text-muted tabular-nums ml-2">
                              <span className="hidden sm:inline-block w-16 text-right">{formattedSize}</span>
                              <span className="hidden md:inline-block w-20 text-right">{dateStr}</span>
                              <div className="flex items-center gap-1.5 pl-2 border-l border-panel-border/50">
                                <span className="text-[10px] font-bold text-accent px-2 py-1 bg-accent/10 border border-accent/30 rounded-xs group-hover:bg-accent group-hover:text-white transition-colors flex items-center gap-1">
                                  <Maximize size={10} />
                                  <span>{t("EXPAND", "拡大")}</span>
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      };

                      return (
                        <div className="flex flex-col w-full h-auto gap-4 font-mono select-none relative">
                          {/* 検索結果固定ヘッダーバー (スクロール時も上部に固定) */}
                          <div className="sticky -top-4 z-30 -mx-4 -mt-4 px-4 pt-4 pb-2 bg-root-bg/95 backdrop-blur-md border-b border-panel-border/80 shadow-md">
                            <div className="w-full bg-panel-bg border border-panel-border p-2.5 px-3 rounded-xs flex flex-wrap items-center justify-between gap-3 text-xs shadow-xs">
                              <div className="flex items-center gap-3">
                                <div className="flex items-center gap-1.5 font-bold text-text-primary">
                                  <Search size={14} className="text-accent shrink-0" />
                                  <span>{t("SEARCH RESULTS", "検索結果")}</span>
                                  <span className="text-accent font-bold tabular-nums">({filteredSearchResults.length} {t("items", "件")})</span>
                                </div>

                                <button
                                  type="button"
                                  onClick={clearSearch}
                                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-bold border border-red-500/40 text-red-400 hover:bg-red-500 hover:text-white rounded-xs transition-colors cursor-pointer"
                                >
                                  <X size={12} />
                                  <span>{t("CLEAR SEARCH", "検索解除")}</span>
                                </button>
                              </div>

                              {/* グルーピング切替: 全件一覧 / フォルダー別に整理 ＆ 表示形式: カード / リスト */}
                              <div className="flex items-center gap-3">
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setSearchResultGrouping("flat")}
                                    className={cn(
                                      "flex items-center gap-1.5 px-3 py-1 text-[11px] font-bold border rounded-xs transition-colors cursor-pointer",
                                      searchResultGrouping === "flat"
                                        ? "bg-accent/20 border-accent text-accent shadow-xs"
                                        : "bg-root-bg border-panel-border text-text-secondary hover:text-text-primary"
                                    )}
                                  >
                                    <LayoutGrid size={13} />
                                    <span>{t("ALL ITEMS LIST", "全件一覧")}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setSearchResultGrouping("folder")}
                                    className={cn(
                                      "flex items-center gap-1.5 px-3 py-1 text-[11px] font-bold border rounded-xs transition-colors cursor-pointer",
                                      searchResultGrouping === "folder"
                                        ? "bg-accent/20 border-accent text-accent shadow-xs"
                                        : "bg-root-bg border-panel-border text-text-secondary hover:text-text-primary"
                                    )}
                                  >
                                    <Folder size={13} />
                                    <span>{t("ORGANIZE BY FOLDER", "フォルダー別に整理")}</span>
                                  </button>
                                </div>

                                <div className="h-4 w-[1px] bg-panel-border/70" />

                                {/* 表示形式切替 (カード / リスト) */}
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setSearchViewType("card")}
                                    className={cn(
                                      "flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold border rounded-xs transition-colors cursor-pointer",
                                      searchViewType === "card"
                                        ? "bg-accent/20 border-accent text-accent shadow-xs"
                                        : "bg-root-bg border-panel-border text-text-secondary hover:text-text-primary"
                                    )}
                                    title={t("Square Card View", "カード型表示")}
                                  >
                                    <LayoutGrid size={12} />
                                    <span>{t("CARD", "カード")}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setSearchViewType("list")}
                                    className={cn(
                                      "flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold border rounded-xs transition-colors cursor-pointer",
                                      searchViewType === "list"
                                        ? "bg-accent/20 border-accent text-accent shadow-xs"
                                        : "bg-root-bg border-panel-border text-text-secondary hover:text-text-primary"
                                    )}
                                    title={t("Detailed List View for Long Filenames", "リスト型表示（長い文字対応）")}
                                  >
                                    <List size={13} />
                                    <span>{t("LIST", "リスト")}</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>

                          {/* 検索中ステート */}
                          {isSearching ? (
                            <div className="flex items-center justify-center p-16 text-text-muted text-xs">
                              <RefreshCw size={16} className="animate-spin mr-2 text-accent" />
                              <span>{t("SEARCHING DATABASE...", "検索中...")}</span>
                            </div>
                          ) : filteredSearchResults.length === 0 ? (
                            /* 一致なしステート */
                            <div className="flex flex-col items-center justify-center p-16 text-text-muted text-xs gap-2 border border-panel-border/50 bg-panel-bg/30 rounded-xs">
                              <Search size={32} className="opacity-30 text-accent mb-2" />
                              <span className="font-bold">{t("NO MATCHING IMAGES FOUND", "一致する画像が見つかりませんでした")}</span>
                              <span className="text-[11px] text-text-muted/70">
                                {t(
                                  "Try different keywords or change the search scope to 'ALL DATA (All Folders)'.",
                                  "別のキーワードを入力するか、検索範囲を「ALL DATA (全階層)」にしてお試しください。"
                                )}
                              </span>
                            </div>
                          ) : searchResultGrouping === "folder" ? (
                            /* フォルダー別に整理表示 (添付画像 📁 見出しバー風) */
                            <div className="flex flex-col gap-6 w-full">
                              {Array.from(groups.values()).map((grp) => (
                                <div key={grp.datasetId} className="flex flex-col gap-2 border border-panel-border bg-panel-bg/40 p-3 rounded-xs shadow-xs">
                                  {/* フォルダー・データセット見出しバー */}
                                  <div className="flex items-center justify-between border-b border-panel-border/50 pb-2">
                                    <div className="flex items-center gap-2 text-xs font-bold text-text-primary min-w-0 flex-1">
                                      <Folder size={14} className="text-folder-icon shrink-0" />
                                      <span className="text-text-muted text-[11px] truncate">{grp.folderPath}</span>
                                      <span className="text-text-muted text-[11px]">/</span>
                                      <span className="text-accent truncate">{grp.datasetName}</span>
                                      <span className="text-[10px] px-1.5 py-0.5 rounded-xs border border-accent/40 bg-accent/15 text-accent shrink-0 tabular-nums font-bold">
                                        {grp.items.length} {t("matches", "件一致")}
                                      </span>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => {
                                        pendingScrollRestoreRef.current = null;
                                        pendingResetToTopRef.current = true;
                                        resetViewScrollToTop();
                                        clearSearch();
                                        setActiveDatasetId(grp.datasetId);
                                      }}
                                      className="text-[11px] font-bold text-accent hover:underline flex items-center gap-1 shrink-0 cursor-pointer ml-2"
                                      title={t("Open this dataset", "このデータセットを開く")}
                                    >
                                      <span>{t("OPEN DATASET →", "開く →")}</span>
                                    </button>
                                  </div>

                                  {/* 画像カード一覧 または リスト一覧 */}
                                  {searchViewType === "card" ? (
                                    <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 pt-2">
                                      {grp.items.map((img) => renderCard(img))}
                                    </div>
                                  ) : (
                                    <div className="flex flex-col gap-1.5 pt-2 w-full">
                                      {grp.items.map((img) => renderListItem(img))}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          ) : (
                            /* 全件一覧表示 */
                            searchViewType === "card" ? (
                              <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 w-full">
                                {filteredSearchResults.map((img) => renderCard(img))}
                              </div>
                            ) : (
                              <div className="flex flex-col gap-1.5 w-full">
                                {filteredSearchResults.map((img) => renderListItem(img))}
                              </div>
                            )
                          )}
                        </div>
                      );
                    }

                    // 1. Home / Folder Explorer View
                    if (activeDatasetId === null && !isCategoryImagesView && !isScopeExtractView) {
                      return (
                        <CategoryExplorer
                          categories={categories}
                          datasets={datasets}
                          datasetCounts={datasetCounts}
                          datasetPreviewUrls={datasetPreviewUrls}
                          categoryPreviewUrls={categoryPreviewUrls}
                          activeCategoryId={activeCategoryId}
                          totalImagesCount={totalImagesCount}
                          homeViewMode={homeViewMode}
                          favoriteDatasetId={favoriteDatasetId}
                          favoriteDatasetIds={favoriteDatasetIds}
                          setHomeViewMode={setHomeViewMode}
                          onSelectCategory={(catId) => {
                            pendingScrollRestoreRef.current = null;
                            pendingResetToTopRef.current = true;
                            resetViewScrollToTop();
                            setActiveCategoryId(catId);
                            setActiveDatasetId(null);
                            setIsCategoryImagesView(false);
                            setSearchQuery("");
                            setSearchInput("");
                          }}
                          onSelectDataset={(dsId) => {
                            pendingScrollRestoreRef.current = null;
                            pendingResetToTopRef.current = true;
                            resetViewScrollToTop();
                            setActiveDatasetId(dsId);
                            setIsCategoryImagesView(false);
                            setSearchQuery("");
                            setSearchInput("");
                          }}
                          onViewCategoryImages={(catId) => {
                            pendingScrollRestoreRef.current = null;
                            pendingResetToTopRef.current = true;
                            resetViewScrollToTop();
                            loadImagesForCategory(catId);
                          }}
                          onAddCategory={handleOpenNewCategoryModal}
                          onAddDataset={(catId) => handleAddDatasetClick(catId)}
                          onRenameCategory={handleOpenRenameCategoryModal}
                          onDeleteCategory={handleDeleteCategoryClick}
                          onTogglePinDataset={handleTogglePinDataset}
                          onToggleFavorite={(id, e) => {
                            e.stopPropagation();
                            handleToggleFavoriteDatasetSlot(id);
                          }}
                          onSetMainFavorite={(id, e) => {
                            e.stopPropagation();
                            handleSetMainFavoriteDataset(id);
                          }}
                          onCycleCoverPosition={handleCycleCoverPosition}
                          onCycleCategoryCoverPosition={handleCycleCategoryCoverPosition}
                          onSetCategoryCoverImage={handleSetCategoryAsCover}
                          onSetDatasetCoverImage={handleSetDatasetCoverImageById}
                          onMoveDatasetToCategory={handleMoveDatasetToCategory}
                          onMoveCategoryParent={handleMoveCategoryParent}
                          onReorderDatasets={handleReorderDatasetItems}
                          onReorderCategories={handleReorderCategories}
                          onBatchReorderCategories={handleBatchReorderCategories}
                          onBatchReorderDatasets={handleBatchReorderDatasets}
                          onRequestMoveDatasetModal={handleRequestMoveDatasetModal}
                          onRequestMoveCategoryModal={handleRequestMoveCategoryModal}
                          onRequestColorCategoryModal={(cat) => {
                            setColorCategoryModalTarget(cat);
                            setColorCategoryInput(cat.color || themeFolderColors[theme] || "#fbbf24");
                            setCategoryIconInput(cat.icon || "folder");
                          }}
                          onBulkDeleteItems={handleBulkDeleteItems}
                          onBulkMoveItems={handleBulkMoveItems}
                          onBulkRenameItems={handleBulkRenameItems}
                          t={t}
                        />
                      );
                    }

                    // 2. Empty State when in dataset/category image view
                    if (sortedImages.length === 0 && !isLoading) {
                      return (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-text-muted font-mono text-xs pointer-events-none">
                          <ImageIcon size={48} className="mb-4 opacity-20" />
                          NO DATA IN INDEX
                        </div>
                      );
                    }

                    const isSortable =
                      isSelectionMode &&
                      !searchQuery.trim() &&
                      !isSizeGroupedActive &&
                      (viewMode === "grid-sq" || viewMode === "grid-un" || viewMode === "list") &&
                      sortField === "custom";
                    const Container: any = isSortable ? ReactSortable : "div";
                    const containerProps = isSortable ? {
                      list: sortedImages.map(img => ({ ...img, id: img.id })),
                      setList: () => {},
                      onEnd: handleSortEnd,
                      animation: 150,
                      disabled: sortOrders[sortField] !== "asc",
                      handle: ".image-sort-handle",
                    } : {};

                    return (
                      <>
                        {/* SCATTER Mode Status Badge (サイドバーへ設定を集約したためシンプルな表示に統一) */}
                        {viewMode === "free" && (
                          <div className="absolute top-3 right-4 z-40 flex items-center gap-2 pointer-events-auto">
                            <div className="bg-panel-bg/90 backdrop-blur-md border border-panel-border shadow-md rounded-full px-3 py-1 flex items-center gap-2 font-mono text-[10px] text-text-primary select-none opacity-80 hover:opacity-100 transition-opacity">
                              <ScatterChart size={12} className="text-accent shrink-0" />
                              <span className="shrink-0">
                                SCATTER: <strong className="text-accent font-bold text-xs">{scatterImages.length}</strong> / {sortedImages.length} {t("IMAGES", "枚")}
                              </span>
                            </div>
                          </div>
                        )}

                        <Container
                          {...containerProps}
                          className={cn(
                            "w-full h-auto",
                            isSizeGroupedActive && "flex flex-col gap-6",
                            !isSizeGroupedActive && !searchQuery.trim() && viewMode === "grid-sq" &&
                              "grid content-start justify-center",
                            !isSizeGroupedActive && !searchQuery.trim() && viewMode === "grid-un" &&
                              "grid content-start",
                            !isSizeGroupedActive && !searchQuery.trim() && viewMode === "grid-ma" && "flex items-start",
                            !isSizeGroupedActive && (!searchQuery.trim() && viewMode === "list") && "flex flex-col",
                          )}
                          style={{
                            ...(!isSizeGroupedActive && !searchQuery.trim() && viewMode === "grid-sq"
                              ? {
                                  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${effectiveGridScale}px), ${effectiveGridScale}px))`,
                                  gap: `${gridGap}px`,
                                }
                              : {}),
                            ...(!isSizeGroupedActive && !searchQuery.trim() && viewMode === "grid-un"
                              ? {
                                  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${effectiveGridScale}px), 1fr))`,
                                  gap: `${gridGap}px`,
                                }
                              : {}),
                            ...(!isSizeGroupedActive && !searchQuery.trim() && viewMode === "grid-ma"
                              ? { gap: `${gridGap}px` }
                              : {}),
                            ...(!isSizeGroupedActive && !searchQuery.trim() && viewMode === "list" ? { gap: `${gridGap}px` } : {}),
                          }}
                        >
                          {(() => {
                            if (searchQuery.trim() && viewMode !== "free") {
                              const groupedImages: Record<string, typeof sortedImages> = {};
                              sortedImages.forEach(img => {
                                 if (!groupedImages[img.datasetId]) {
                                    groupedImages[img.datasetId] = [];
                                 }
                                 groupedImages[img.datasetId].push(img);
                              });

                              return (
                                <div className="flex flex-col w-full h-auto mt-16">
                                  <div className="flex flex-col gap-8 w-full h-auto px-4 pb-8">
                                  {Object.entries(groupedImages).map(([datasetId, imgs]) => {
                                     const dataset = datasets.find(d => d.id === datasetId);
                                     const datasetName = dataset ? dataset.name : "UNKNOWN";

                                     return (
                                       <div key={datasetId} className="flex flex-col gap-2">
                                         <div 
                                           className="bg-panel-bg border border-panel-border px-4 py-2 font-mono text-accent text-sm tracking-widest font-bold border-l-2 border-l-accent uppercase flex items-center justify-between cursor-pointer hover:bg-black/10 transition-colors group"
                                           onClick={() => {
                                              setActiveDatasetId(datasetId);
                                              setIsCategoryImagesView(false);
                                              setSearchQuery("");
                                              setSearchInput("");
                                           }}
                                           title={t("Click to open this dataset", "クリックしてこのデータセットを開く")}
                                         >
                                           <span className="group-hover:underline">{datasetName}</span>
                                           <span className="text-xs text-text-muted group-hover:text-accent transition-colors">{imgs.length} IMAGES</span>
                                         </div>
                                         <div
                                           className={cn(
                                             "w-full h-auto",
                                             viewMode === "grid-sq" && "grid content-start justify-center",
                                              viewMode === "grid-un" && "grid content-start",
                                             viewMode === "grid-ma" && "flex items-start",
                                             viewMode === "list" && "flex flex-col",
                                           )}
                                           style={{
                                              ...(viewMode === "grid-sq" ? { gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${effectiveGridScale}px), ${effectiveGridScale}px))`, gap: `${gridGap}px` } : {}),
                                              ...(viewMode === "grid-un" ? { gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${effectiveGridScale}px), 1fr))`, gap: `${gridGap}px` } : {}),
                                              ...(viewMode === "grid-ma" ? { gap: `${gridGap}px` } : {}),
                                              ...(viewMode === "list" ? { gap: `${gridGap}px` } : {}),
                                           }}
                                         >
                                            {viewMode === "grid-ma" ? (
                                                (() => {
                                                  const colsCount = Math.max(1, Math.floor((availableGridWidth + gridGap) / (effectiveGridScale + gridGap)));
                                                  const columns = Array.from({ length: colsCount }, () => [] as typeof sortedImages);
                                                  imgs.forEach((img, index) => {
                                                    columns[index % colsCount].push(img);
                                                  });
                                                  return columns.map((col, colIndex) => (
                                                    <div key={colIndex} className="flex flex-col flex-1 min-w-0" style={{ gap: `${gridGap}px` }}>
                                                      {col.map(img => {
                                                        const globalIdx = sortedImages.findIndex(sim => sim.id === img.id);
                                                        return renderImageCard(img, globalIdx, selectedImage?.id === img.id, isSelectionMode && selectedImageIds.has(img.id));
                                                      })}
                                                    </div>
                                                  ));
                                                })()
                                            ) : (
                                                imgs.map(img => {
                                                   const globalIdx = sortedImages.findIndex(sim => sim.id === img.id);
                                                   return renderImageCard(img, globalIdx, selectedImage?.id === img.id, isSelectionMode && selectedImageIds.has(img.id));
                                                })
                                            )}
                                         </div>
                                       </div>
                                     );
                                  })}
                                  </div>
                                </div>
                              );
                            }

                            if (isSizeGroupedActive) {
                              return sizeGroupedSections.map(({ bucket, items, columns }) => {
                                const isCollapsed = collapsedSizeGroups.has(bucket.key);
                                return (
                                  <div key={bucket.key} className="flex flex-col gap-2.5 w-full">
                                    {/* サイズ/比率セクション見出しバー */}
                                    <div className="bg-panel-bg border border-panel-border border-l-2 border-l-accent px-3 py-1.5 font-mono text-xs flex items-center justify-between gap-2 select-none">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setCollapsedSizeGroups((prev) => {
                                            const next = new Set(prev);
                                            if (next.has(bucket.key)) next.delete(bucket.key);
                                            else next.add(bucket.key);
                                            return next;
                                          });
                                        }}
                                        className="flex items-center gap-2 text-left min-w-0 flex-1 cursor-pointer group"
                                      >
                                        {isCollapsed ? (
                                          <ChevronRight size={14} className="text-text-muted group-hover:text-accent shrink-0" />
                                        ) : (
                                          <ChevronDown size={14} className="text-text-muted group-hover:text-accent shrink-0" />
                                        )}
                                        <span className="font-bold text-accent tracking-wider">{bucket.label}</span>
                                        {bucket.subLabel && (
                                          <span className="text-[10px] text-text-muted truncate">{bucket.subLabel}</span>
                                        )}
                                        <span className="text-[10px] text-text-secondary tabular-nums font-bold ml-1">
                                          {items.length} {t("IMAGES", "枚")}
                                        </span>
                                      </button>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (scopeScanResults !== null && isScopeExtractView) {
                                            extractSizeFromScope(bucket.key);
                                          } else {
                                            setSizeFilterValue(bucket.key);
                                          }
                                        }}
                                        className="px-2 py-0.5 text-[10px] font-bold border border-panel-border bg-root-bg hover:border-accent hover:text-accent text-text-secondary rounded-[2px] transition-colors cursor-pointer shrink-0"
                                        title={t("Show only this size/ratio", "このサイズ/比率のみに絞り込む")}
                                      >
                                        {t("ONLY THIS", "このサイズのみ")}
                                      </button>
                                    </div>

                                    {!isCollapsed && (
                                      <div
                                        className={cn(
                                          "w-full h-auto",
                                          viewMode === "grid-sq" && "grid content-start justify-center",
                                          viewMode === "grid-un" && "grid content-start",
                                          viewMode === "grid-ma" && "flex items-start",
                                          viewMode === "list" && "flex flex-col",
                                        )}
                                        style={{
                                          ...(viewMode === "grid-sq"
                                            ? {
                                                gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${effectiveGridScale}px), ${effectiveGridScale}px))`,
                                                gap: `${gridGap}px`,
                                              }
                                            : {}),
                                          ...(viewMode === "grid-un"
                                            ? {
                                                gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${effectiveGridScale}px), 1fr))`,
                                                gap: `${gridGap}px`,
                                              }
                                            : {}),
                                          ...(viewMode === "grid-ma" ? { gap: `${gridGap}px` } : {}),
                                          ...(viewMode === "list" ? { gap: `${gridGap}px` } : {}),
                                        }}
                                      >
                                        {viewMode === "grid-ma"
                                          ? columns.map((col, colIdx) => (
                                              <div
                                                key={colIdx}
                                                className="flex flex-col flex-1 min-w-0"
                                                style={{ gap: `${gridGap}px` }}
                                              >
                                                {col.map((img) => {
                                                  const isSelected = selectedImage?.id === img.id;
                                                  const isMultiSelected =
                                                    isSelectionMode && selectedImageIds.has(img.id);
                                                  const globalIdx = sortedImages.findIndex(
                                                    (sim) => sim.id === img.id
                                                  );
                                                  return renderImageCard(
                                                    img,
                                                    globalIdx,
                                                    isSelected,
                                                    isMultiSelected
                                                  );
                                                })}
                                              </div>
                                            ))
                                          : items.map((img) => {
                                              const isSelected = selectedImage?.id === img.id;
                                              const isMultiSelected =
                                                isSelectionMode && selectedImageIds.has(img.id);
                                              const globalIdx = sortedImages.findIndex(
                                                (sim) => sim.id === img.id
                                              );
                                              return renderImageCard(
                                                img,
                                                globalIdx,
                                                isSelected,
                                                isMultiSelected
                                              );
                                            })}
                                      </div>
                                    )}
                                  </div>
                                );
                              });
                            }

                            if (viewMode === "grid-ma") {
                              return masonryColumns.map((col, colIdx) => (
                                <div
                                  key={colIdx}
                                  className="flex flex-col flex-1 min-w-0"
                                  style={{ gap: `${gridGap}px` }}
                                >
                                  {col.map((img) => {
                                    const isSelected = selectedImage?.id === img.id;
                                    const isMultiSelected =
                                      isSelectionMode && selectedImageIds.has(img.id);
                                    const globalIdx = sortedImages.findIndex(
                                      (sim) => sim.id === img.id,
                                    );
                                    return renderImageCard(
                                      img,
                                      globalIdx,
                                      isSelected,
                                      isMultiSelected,
                                    );
                                  })}
                                </div>
                              ));
                            }

                            const renderList = viewMode === "free" ? scatterImages : sortedImages;
                            return renderList.map((img, i) => {
                              const isSelected = selectedImage?.id === img.id;
                              const isMultiSelected =
                                isSelectionMode && selectedImageIds.has(img.id);
                              return renderImageCard(
                                img,
                                i,
                                isSelected,
                                isMultiSelected,
                              );
                            });
                          })()}
                        </Container>
                      </>
                    );
                  })()}
                </motion.div>
              </AnimatePresence>
              {viewMode !== "free" && sortedImages.length > 0 && (
                <div data-scroll-controls="true" className="absolute bottom-6 right-8 z-[60] flex flex-col items-end gap-1.5 select-none">
                  {/* Floating Drag / Wheel HUD (Appears during drag or wheel) */}
                  {(jogDragState.active || wheelHudVisible) && (
                    <div
                      className={cn(
                        "absolute right-full mr-3 bottom-0 whitespace-nowrap backdrop-blur-md px-3 py-1.5 shadow-2xl flex flex-col items-end pointer-events-none animate-in fade-in zoom-in-95 duration-100",
                        isPaperTheme
                          ? "bg-white/95 text-[#2d241e] border border-[#ded7c8] shadow-xl"
                          : isLightGrayTheme
                          ? "bg-white/95 text-[#1c1c1c] border border-[#c7c7c7] shadow-xl"
                          : isGrayTheme
                          ? "bg-white/95 text-[#1a1a1a] border border-[#adadad] shadow-xl"
                          : isWhiteTheme
                          ? "bg-white/98 text-[#0a0a0a] border border-[#8c8c8c] shadow-xl"
                          : isLightTheme
                          ? "bg-white/95 text-gray-900 border border-gray-300 shadow-xl"
                          : "bg-black/90 text-white border border-gray-600/80"
                      )}
                    >
                      <div className="flex items-center gap-1.5 font-mono text-[12px] font-bold tracking-tight tabular-nums">
                        {(jogDragState.active ? jogDragState.dir : autoScrollDir) === "up" ? (
                          <span className={cn("flex items-center gap-0.5", isPaperTheme ? "text-[#d9532f]" : isLightGrayTheme ? "text-[#4a4a4a]" : isGrayTheme ? "text-[#333333]" : isWhiteTheme || isLightTheme ? "text-amber-600" : "text-amber-400")}>
                            <ChevronUp size={13} className="stroke-[3]" />
                            UP
                          </span>
                        ) : (jogDragState.active ? jogDragState.dir : autoScrollDir) === "down" ? (
                          <span className={cn("flex items-center gap-0.5", isPaperTheme ? "text-sky-700" : isLightGrayTheme ? "text-[#333333]" : isGrayTheme ? "text-[#262626]" : isWhiteTheme || isLightTheme ? "text-sky-600" : "text-sky-400")}>
                            <ChevronDown size={13} className="stroke-[3]" />
                            DOWN
                          </span>
                        ) : (
                          <span className={isPaperTheme ? "text-[#8c8071]" : isLightGrayTheme ? "text-[#6b6b6b]" : isGrayTheme ? "text-[#616161]" : isWhiteTheme || isLightTheme ? "text-gray-500" : "text-gray-300"}>STOPPED</span>
                        )}
                        <span className={isPaperTheme ? "text-[#2d241e]" : isLightGrayTheme ? "text-[#1c1c1c]" : isGrayTheme ? "text-[#1a1a1a]" : isWhiteTheme || isLightTheme ? "text-gray-900" : "text-white"}>
                          {jogDragState.active ? jogDragState.currentSpeed : autoScrollPxPerSec}{" "}
                          <span className={cn("text-[10px]", isPaperTheme ? "text-[#5e5447]" : isLightGrayTheme ? "text-[#4a4a4a]" : isGrayTheme ? "text-[#444444]" : isWhiteTheme || isLightTheme ? "text-gray-500" : "text-gray-400")}>px/s</span>
                        </span>
                        <span className={cn("text-[11px] font-mono", isPaperTheme ? "text-[#d9532f]" : isLightGrayTheme ? "text-[#4a4a4a]" : isGrayTheme ? "text-[#333333]" : isWhiteTheme || isLightTheme ? "text-amber-700" : "text-amber-300")}>
                          ({((jogDragState.active ? jogDragState.currentSpeed : autoScrollPxPerSec) / 250).toFixed(1)}x)
                        </span>
                      </div>
                      <div className={cn("text-[9px] font-mono tracking-wider mt-0.5", isPaperTheme ? "text-[#5e5447]" : isLightGrayTheme ? "text-[#6b6b6b]" : isGrayTheme ? "text-[#616161]" : isWhiteTheme || isLightTheme ? "text-gray-500" : "text-gray-400")}>
                        WHEEL: SPEED • DRAG: SPEED • CLICK: STOP
                      </div>
                    </div>
                  )}

                  {/* Vertical Scroll Nav Bar & Jog Shuttle */}
                  <div
                    onWheel={handleJogWheel}
                    className={cn(
                      "flex flex-col items-center backdrop-blur-md shadow-md w-11 rounded-none overflow-hidden transition-colors",
                      isPaperTheme
                        ? "bg-white/95 border border-[#ded7c8] text-[#2d241e]"
                        : isLightGrayTheme
                        ? "bg-white/95 border border-[#c7c7c7] text-[#1c1c1c]"
                        : isGrayTheme
                        ? "bg-white/95 border border-[#adadad] text-[#1a1a1a]"
                        : isWhiteTheme
                        ? "bg-white/98 border border-[#8c8c8c] text-[#0a0a0a]"
                        : isLightTheme
                        ? "bg-white/95 border border-gray-300 text-gray-700"
                        : "bg-[#18181b]/95 border border-gray-700/80 text-gray-300"
                    )}
                  >
                    {/* Scroll To Top */}
                    <button
                      type="button"
                      onClick={() => {
                        setAutoScrollDir(null);
                        scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                      }}
                      className={cn(
                        "w-full h-7 flex items-center justify-center transition-colors outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0",
                        isPaperTheme
                          ? "text-[#5e5447] hover:text-[#2d241e] hover:bg-[#F2EFE6]"
                          : isLightGrayTheme
                          ? "text-[#4a4a4a] hover:text-[#1c1c1c] hover:bg-[#efefef]"
                          : isGrayTheme
                          ? "text-[#444444] hover:text-[#1a1a1a] hover:bg-[#e5e5e5]"
                          : isWhiteTheme
                          ? "text-[#2e2e2e] hover:text-black hover:bg-[#f2f2f2]"
                          : isLightTheme
                          ? "text-gray-600 hover:text-black hover:bg-gray-100"
                          : "text-gray-300 hover:text-white hover:bg-gray-800"
                      )}
                      title="SCROLL TO TOP (一番上へジャンプ)"
                    >
                      <ChevronsUp size={14} />
                    </button>

                    {/* Standard Auto Scroll UP Toggle Button */}
                    <button
                      type="button"
                      onClick={() => setAutoScrollDir((d) => (d === "up" ? null : "up"))}
                      className={cn(
                        "w-full h-7 flex items-center justify-center transition-colors cursor-pointer outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0",
                        isPaperTheme ? "border-t border-[#ded7c8]" : isLightGrayTheme ? "border-t border-[#d6d6d6]" : isGrayTheme ? "border-t border-[#cccccc]" : isWhiteTheme ? "border-t border-[#9e9e9e]" : isLightTheme ? "border-t border-gray-200" : "border-t border-gray-700/60",
                        autoScrollDir === "up"
                          ? (isPaperTheme ? "bg-[#d9532f]/20 text-[#d9532f] font-bold" : isLightGrayTheme ? "bg-[#333333]/15 text-[#1c1c1c] font-bold" : isGrayTheme ? "bg-[#262626]/15 text-[#1a1a1a] font-bold" : isWhiteTheme ? "bg-[#111111]/12 text-[#0a0a0a] font-bold" : isLightTheme ? "bg-amber-500/20 text-amber-700 font-bold" : "bg-amber-500/20 text-amber-400 font-bold")
                          : (isPaperTheme ? "text-[#5e5447] hover:text-[#2d241e] hover:bg-[#F2EFE6]" : isLightGrayTheme ? "text-[#4a4a4a] hover:text-[#1c1c1c] hover:bg-[#efefef]" : isGrayTheme ? "text-[#444444] hover:text-[#1a1a1a] hover:bg-[#e5e5e5]" : isWhiteTheme ? "text-[#2e2e2e] hover:text-black hover:bg-[#f2f2f2]" : isLightTheme ? "text-gray-600 hover:text-black hover:bg-gray-100" : "text-gray-300 hover:text-white hover:bg-gray-800")
                      )}
                      title="AUTO SCROLL UP (上へ自動スクロール開始/停止)"
                    >
                      <ChevronUp size={14} />
                    </button>

                    {/* JOG & SHUTTLE CONTROLLER PAD (Lengthened to h-36) */}
                    <div
                      onPointerDown={handleJogPointerDown}
                      onPointerMove={handleJogPointerMove}
                      onPointerUp={handleJogPointerUp}
                      onPointerCancel={handleJogPointerCancel}
                      onWheel={handleJogWheel}
                      className={cn(
                        "w-full h-36 relative flex flex-col items-center justify-between py-2 cursor-ns-resize select-none transition-colors touch-none",
                        isPaperTheme ? "border-y border-[#ded7c8]" : isLightGrayTheme ? "border-y border-[#d6d6d6]" : isGrayTheme ? "border-y border-[#cccccc]" : isWhiteTheme ? "border-y border-[#9e9e9e]" : isLightTheme ? "border-y border-gray-200" : "border-y border-gray-700/70",
                        jogDragState.active || wheelHudVisible
                          ? (isPaperTheme ? "bg-[#F2EFE6]" : isLightGrayTheme ? "bg-[#ededed]" : isGrayTheme ? "bg-[#d9d9d9]" : isWhiteTheme ? "bg-[#efefef]" : isLightTheme ? "bg-gray-100" : "bg-gray-800/90")
                          : autoScrollDir !== null
                          ? "bg-amber-500/15"
                          : (isPaperTheme ? "bg-white hover:bg-[#F2EFE6]" : isLightGrayTheme ? "bg-white hover:bg-[#efefef]" : isGrayTheme ? "bg-white hover:bg-[#e5e5e5]" : isWhiteTheme ? "bg-white hover:bg-[#f2f2f2]" : isLightTheme ? "bg-white hover:bg-gray-50" : "hover:bg-gray-800/50")
                      )}
                      title="ホイール回転 / 上下ドラッグ: 向き＆速度を無段階調整 / クリック: 停止"
                    >
                      {/* Active Tension Bar during Drag */}
                      {jogDragState.active && (
                        <div
                          className={cn(
                            "absolute left-0 right-0 pointer-events-none transition-all",
                            jogDragState.dir === "up" ? "bottom-1/2 bg-amber-500/30" : "top-1/2 bg-sky-500/30"
                          )}
                          style={{
                            height: `${Math.min(64, Math.abs(jogDragState.deltaY) * 0.4)}px`,
                          }}
                        />
                      )}

                      {/* UP Direction Indicator */}
                      <div
                        className={cn(
                          "flex flex-col items-center transition-colors pointer-events-none",
                          autoScrollDir === "up" || jogDragState.dir === "up"
                            ? (isPaperTheme ? "text-[#d9532f] font-bold" : isLightGrayTheme ? "text-[#1c1c1c] font-bold" : isGrayTheme ? "text-[#1a1a1a] font-bold" : isWhiteTheme ? "text-[#0a0a0a] font-bold" : isLightTheme ? "text-amber-600 font-bold" : "text-amber-500 font-bold")
                            : (isPaperTheme ? "text-[#8c8071]" : isLightGrayTheme ? "text-[#6b6b6b]" : isGrayTheme ? "text-[#616161]" : isWhiteTheme ? "text-[#595959]" : isLightTheme ? "text-gray-400" : "text-gray-500")
                        )}
                      >
                        <ChevronUp
                          size={13}
                          className={cn(
                            "stroke-[2.5]",
                            autoScrollDir === "up" && "animate-pulse"
                          )}
                        />
                      </div>

                      {/* Center Knurled Grip & State Badge */}
                      <div className="flex flex-col items-center justify-center gap-0.5 pointer-events-none z-10">
                        <div className="flex items-center gap-0.5">
                          <div className={cn("w-1 h-3.5", isPaperTheme ? "bg-[#8c8071]" : isLightGrayTheme ? "bg-[#6b6b6b]" : isGrayTheme ? "bg-[#616161]" : isWhiteTheme ? "bg-[#595959]" : isLightTheme ? "bg-gray-400" : "bg-gray-500")} />
                          <div className={cn("w-1 h-3.5", isPaperTheme ? "bg-[#8c8071]" : isLightGrayTheme ? "bg-[#6b6b6b]" : isGrayTheme ? "bg-[#616161]" : isWhiteTheme ? "bg-[#595959]" : isLightTheme ? "bg-gray-400" : "bg-gray-500")} />
                          <div className={cn("w-1 h-3.5", isPaperTheme ? "bg-[#8c8071]" : isLightGrayTheme ? "bg-[#6b6b6b]" : isGrayTheme ? "bg-[#616161]" : isWhiteTheme ? "bg-[#595959]" : isLightTheme ? "bg-gray-400" : "bg-gray-500")} />
                        </div>
                        <span className={cn(
                          "font-mono text-[8px] font-bold tracking-tighter uppercase mt-0.5",
                          isPaperTheme ? "text-[#5e5447]" : isLightGrayTheme ? "text-[#4a4a4a]" : isGrayTheme ? "text-[#444444]" : isWhiteTheme ? "text-[#2e2e2e]" : isLightTheme ? "text-gray-600" : "text-gray-400"
                        )}>
                          {jogDragState.active
                            ? "DRAG"
                            : autoScrollDir !== null
                            ? "STOP"
                            : "JOG"}
                        </span>
                      </div>

                      {/* DOWN Direction Indicator */}
                      <div
                        className={cn(
                          "flex flex-col items-center transition-colors pointer-events-none",
                          autoScrollDir === "down" || jogDragState.dir === "down"
                            ? (isPaperTheme ? "text-sky-700 font-bold" : isLightGrayTheme ? "text-[#1c1c1c] font-bold" : isGrayTheme ? "text-[#1a1a1a] font-bold" : isWhiteTheme ? "text-[#0a0a0a] font-bold" : isLightTheme ? "text-sky-600 font-bold" : "text-sky-500 font-bold")
                            : (isPaperTheme ? "text-[#8c8071]" : isLightGrayTheme ? "text-[#6b6b6b]" : isGrayTheme ? "text-[#616161]" : isWhiteTheme ? "text-[#595959]" : isLightTheme ? "text-gray-400" : "text-gray-500")
                        )}
                      >
                        <ChevronDown
                          size={13}
                          className={cn(
                            "stroke-[2.5]",
                            autoScrollDir === "down" && "animate-pulse"
                          )}
                        />
                      </div>
                    </div>

                    {/* Standard Auto Scroll DOWN Toggle Button */}
                    <button
                      type="button"
                      onClick={() => setAutoScrollDir((d) => (d === "down" ? null : "down"))}
                      className={cn(
                        "w-full h-7 flex items-center justify-center transition-colors cursor-pointer outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0",
                        isPaperTheme ? "border-b border-[#ded7c8]" : isLightGrayTheme ? "border-b border-[#d6d6d6]" : isGrayTheme ? "border-b border-[#cccccc]" : isWhiteTheme ? "border-b border-[#9e9e9e]" : isLightTheme ? "border-b border-gray-200" : "border-b border-gray-700/60",
                        autoScrollDir === "down"
                          ? (isPaperTheme ? "bg-sky-500/20 text-sky-800 font-bold" : isLightGrayTheme ? "bg-[#333333]/15 text-[#1c1c1c] font-bold" : isGrayTheme ? "bg-[#262626]/15 text-[#1a1a1a] font-bold" : isWhiteTheme ? "bg-[#111111]/12 text-[#0a0a0a] font-bold" : isLightTheme ? "bg-sky-500/20 text-sky-700 font-bold" : "bg-sky-500/20 text-sky-400 font-bold")
                          : (isPaperTheme ? "text-[#5e5447] hover:text-[#2d241e] hover:bg-[#F2EFE6]" : isLightGrayTheme ? "text-[#4a4a4a] hover:text-[#1c1c1c] hover:bg-[#efefef]" : isGrayTheme ? "text-[#444444] hover:text-[#1a1a1a] hover:bg-[#e5e5e5]" : isWhiteTheme ? "text-[#2e2e2e] hover:text-black hover:bg-[#f2f2f2]" : isLightTheme ? "text-gray-600 hover:text-black hover:bg-gray-100" : "text-gray-300 hover:text-white hover:bg-gray-800")
                      )}
                      title="AUTO SCROLL DOWN (下へ自動スクロール開始/停止)"
                    >
                      <ChevronDown size={14} />
                    </button>

                    {/* Scroll To Bottom */}
                    <button
                      type="button"
                      onClick={() => {
                        setAutoScrollDir(null);
                        if (scrollContainerRef.current) {
                          scrollContainerRef.current.scrollTo({
                            top: scrollContainerRef.current.scrollHeight,
                            behavior: "smooth",
                          });
                        }
                      }}
                      className={cn(
                        "w-full h-7 flex items-center justify-center transition-colors outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0",
                        isPaperTheme
                          ? "text-[#5e5447] hover:text-[#2d241e] hover:bg-[#F2EFE6]"
                          : isLightGrayTheme
                          ? "text-[#4a4a4a] hover:text-[#1c1c1c] hover:bg-[#efefef]"
                          : isGrayTheme
                          ? "text-[#444444] hover:text-[#1a1a1a] hover:bg-[#e5e5e5]"
                          : isWhiteTheme
                          ? "text-[#2e2e2e] hover:text-black hover:bg-[#f2f2f2]"
                          : isLightTheme
                          ? "text-gray-600 hover:text-black hover:bg-gray-100"
                          : "text-gray-300 hover:text-white hover:bg-gray-800"
                      )}
                      title="SCROLL TO BOTTOM (一番下へジャンプ)"
                    >
                      <ChevronsDown size={14} />
                    </button>
                  </div>

                  {/* Horizontal Speed Control Bar (Bottom) */}
                  <div
                    onWheel={handleJogWheel}
                    className={cn(
                      "flex items-center backdrop-blur-md shadow-md h-7 px-1 rounded-none transition-colors",
                      isPaperTheme
                        ? "bg-white/95 border border-[#ded7c8] text-[#2d241e] shadow-sm"
                        : isLightGrayTheme
                        ? "bg-white/95 border border-[#c7c7c7] text-[#1c1c1c] shadow-sm"
                        : isGrayTheme
                        ? "bg-white/95 border border-[#adadad] text-[#1a1a1a] shadow-sm"
                        : isWhiteTheme
                        ? "bg-white/98 border border-[#8c8c8c] text-[#0a0a0a] shadow-sm"
                        : isLightTheme
                        ? "bg-white/95 border border-gray-300 text-gray-800 shadow-sm"
                        : "bg-[#18181b]/95 border border-gray-700/80 text-gray-200"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setPresetSpeed(autoScrollSpeed - 1)}
                      disabled={autoScrollSpeed <= 1 && autoScrollPxPerSec <= 100}
                      className={cn(
                        "w-5 h-5 flex items-center justify-center text-[12px] font-bold transition-colors outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0",
                        autoScrollSpeed <= 1 && autoScrollPxPerSec <= 100
                          ? "opacity-30 cursor-not-allowed text-gray-400"
                          : isPaperTheme
                          ? "hover:bg-[#F2EFE6] text-[#2d241e] cursor-pointer"
                          : isLightGrayTheme
                          ? "hover:bg-[#efefef] text-[#1c1c1c] cursor-pointer"
                          : isGrayTheme
                          ? "hover:bg-[#e5e5e5] text-[#1a1a1a] cursor-pointer"
                          : isWhiteTheme
                          ? "hover:bg-[#f2f2f2] text-[#0a0a0a] cursor-pointer"
                          : isLightTheme
                          ? "hover:bg-gray-100 text-gray-700 cursor-pointer"
                          : "hover:bg-gray-700 text-gray-200 cursor-pointer"
                      )}
                      title="SPEED DOWN (-)"
                    >
                      <Minus size={11} />
                    </button>

                    <span
                      className={cn(
                        "font-mono font-bold text-[10px] tabular-nums px-1 pointer-events-none min-w-[34px] text-center select-none",
                        isPaperTheme ? "text-[#2d241e]" : isLightGrayTheme ? "text-[#1c1c1c]" : isGrayTheme ? "text-[#1a1a1a]" : isWhiteTheme ? "text-[#0a0a0a]" : isLightTheme ? "text-gray-800" : "text-gray-200"
                      )}
                      title={`${autoScrollPxPerSec} px/s`}
                    >
                      {(autoScrollPxPerSec / 250).toFixed(1)}x
                    </span>

                    <button
                      type="button"
                      onClick={() => setPresetSpeed(autoScrollSpeed + 1)}
                      disabled={autoScrollSpeed >= 4 && autoScrollPxPerSec >= 1000}
                      className={cn(
                        "w-5 h-5 flex items-center justify-center text-[12px] font-bold transition-colors outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0",
                        autoScrollSpeed >= 4 && autoScrollPxPerSec >= 1000
                          ? "opacity-30 cursor-not-allowed text-gray-400"
                          : isPaperTheme
                          ? "hover:bg-[#F2EFE6] text-[#2d241e] cursor-pointer"
                          : isLightGrayTheme
                          ? "hover:bg-[#efefef] text-[#1c1c1c] cursor-pointer"
                          : isGrayTheme
                          ? "hover:bg-[#e5e5e5] text-[#1a1a1a] cursor-pointer"
                          : isWhiteTheme
                          ? "hover:bg-[#f2f2f2] text-[#0a0a0a] cursor-pointer"
                          : isLightTheme
                          ? "hover:bg-gray-100 text-gray-700 cursor-pointer"
                          : "hover:bg-gray-700 text-gray-200 cursor-pointer"
                      )}
                      title="SPEED UP (+)"
                    >
                      <Plus size={11} />
                    </button>
                  </div>
                </div>
              )}

              {/* MAIN VIEW DRAG & DROP OVERLAY (ADD TO ACTIVE / CREATE BY FOLDER) */}
              <AnimatePresence>
                {isMainDragging && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12 }}
                    className="absolute inset-0 z-[80] bg-black/85 backdrop-blur-md p-6 flex flex-col md:flex-row gap-4 items-stretch justify-center select-none"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = "copy";
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.relatedTarget && e.currentTarget.contains(e.relatedTarget as Node)) {
                        return;
                      }
                      mainDragCounterRef.current = 0;
                      setIsMainDragging(false);
                      setMainDragTarget(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      mainDragCounterRef.current = 0;
                      setIsMainDragging(false);
                      const isNew = mainDragTarget === "new" || !activeDatasetId;
                      handleFilesDrop(e, isNew);
                      setMainDragTarget(null);
                    }}
                  >
                    {/* ADD TO ACTIVE DATASET ZONE */}
                    <div
                      className={cn(
                        "flex-1 border-2 border-dashed rounded-lg flex flex-col items-center justify-center p-6 text-center transition-all duration-150 cursor-pointer",
                        mainDragTarget === "add"
                          ? "border-accent bg-accent/25 text-accent shadow-2xl scale-[1.01]"
                          : "border-panel-border/80 bg-panel-bg/70 text-text-muted hover:border-text-secondary"
                      )}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMainDragTarget("add");
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMainDragTarget("add");
                        e.dataTransfer.dropEffect = "copy";
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        mainDragCounterRef.current = 0;
                        setIsMainDragging(false);
                        handleFilesDrop(e, false);
                        setMainDragTarget(null);
                      }}
                    >
                      <div className="pointer-events-none flex flex-col items-center justify-center w-full">
                        <div className={cn(
                          "w-16 h-16 rounded-full flex items-center justify-center mb-4 transition-colors",
                          mainDragTarget === "add" ? "bg-accent/30 text-accent" : "bg-panel-border/50 text-text-muted"
                        )}>
                          <FolderPlus size={32} className="stroke-[1.8]" />
                        </div>
                        <span className="font-mono text-base md:text-lg font-bold tracking-widest uppercase mb-1">
                          {t("ADD TO ACTIVE LIST", "現在のリストに追加")}
                        </span>
                        <span className="font-mono text-xs opacity-80 max-w-sm truncate px-2">
                          {activeDatasetId
                            ? t(
                                `Add files directly to active list "${datasets.find((d) => d.id === activeDatasetId)?.name || "ACTIVE"}"`,
                                `現在のリスト「${datasets.find((d) => d.id === activeDatasetId)?.name || "ACTIVE"}」に直接追加`
                              )
                            : t("No active list (will create new dataset)", "現在未選択（新規リストを作成して追加）")}
                        </span>
                      </div>
                    </div>

                    {/* CREATE BY FOLDER ZONE */}
                    <div
                      className={cn(
                        "flex-1 border-2 border-dashed rounded-lg flex flex-col items-center justify-center p-6 text-center transition-all duration-150 cursor-pointer",
                        mainDragTarget === "new"
                          ? "border-accent bg-accent/25 text-accent shadow-2xl scale-[1.01]"
                          : "border-panel-border/80 bg-panel-bg/70 text-text-muted hover:border-text-secondary"
                      )}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMainDragTarget("new");
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setMainDragTarget("new");
                        e.dataTransfer.dropEffect = "copy";
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        mainDragCounterRef.current = 0;
                        setIsMainDragging(false);
                        handleFilesDrop(e, true);
                        setMainDragTarget(null);
                      }}
                    >
                      <div className="pointer-events-none flex flex-col items-center justify-center w-full">
                        <div className={cn(
                          "w-16 h-16 rounded-full flex items-center justify-center mb-4 transition-colors",
                          mainDragTarget === "new" ? "bg-accent/30 text-accent" : "bg-panel-border/50 text-text-muted"
                        )}>
                          <FolderOpen size={32} className="stroke-[1.8]" />
                        </div>
                        <span className="font-mono text-base md:text-lg font-bold tracking-widest uppercase mb-1">
                          {t("CREATE BY FOLDER", "フォルダー名でリスト作成")}
                        </span>
                        <span className="font-mono text-xs opacity-80 max-w-sm truncate px-2">
                          {t("Create a new dataset directly at root level from folder name", "フォルダー名からルート直下に新しいリスト（データセット）を作成")}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </Panel>
        </div>
      </div>

      
      {/* Export / Import Loading & Message Overlay */}
      <AnimatePresence>
        {(Boolean(loadingMessage) || isReadingDirectory) && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          >
            <div className="flex flex-col items-center gap-6 max-w-md w-full bg-panel-bg border border-panel-border p-6 rounded-lg shadow-2xl">
              {loadingMessage && (loadingMessage.includes("EXPORTING") || loadingMessage.includes("IMPORTING") || loadingMessage.includes("READING")) ? (
                <RefreshCw size={32} className="animate-spin text-accent" />
              ) : null}
              <div className="text-sm tracking-widest text-center whitespace-pre-line text-text-primary">
                {loadingMessage || "PROCESSING..."}
              </div>
              {loadingMessage && !(loadingMessage.includes("EXPORTING") || loadingMessage.includes("IMPORTING") || loadingMessage.includes("READING") || loadingMessage === "") && (
                <SolidButton 
                  onClick={() => {
                     setIsLoading(false);
                     setLoadingMessage("");
                  }} 
                  className="mt-4 px-6 py-2"
                >
                  OK
                </SolidButton>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fullscreen Modal overlay */}
      <AnimatePresence>
        {isFullscreen && selectedImage && (
          <motion.div
            initial={{ opacity: 0, backdropFilter: "blur(0px)" }}
            animate={{ opacity: 1, backdropFilter: "blur(10px)", transition: { duration: 0.1 } }}
            exit={{ opacity: 0, backdropFilter: "blur(0px)", transition: { duration: 0 } }}
            className={cn(
              "fixed inset-0 z-[100] bg-root-bg/90 flex items-center justify-center transition-all duration-300",
              isAppFullscreen ? "p-0" : "p-8"
            )}
          >
            <motion.div
              className={cn(
                "relative rounded-none overflow-hidden flex items-center justify-center bg-panel-bg transition-all duration-300 origin-center",
                isAppFullscreen ? "border-0 shadow-none" : "border border-panel-border shadow-[0_0_50px_rgba(0,0,0,0.8)]",
              )}
              style={
                isPortraitMode
                  ? {
                      width: isAppFullscreen ? "100vh" : "95vh",
                      height: isAppFullscreen ? "100vw" : "95vw",
                      transform: portraitMode === "left" ? "rotate(-90deg)" : "rotate(90deg)",
                    }
                  : {
                      width: "100%",
                      height: "100%",
                      maxWidth: isAppFullscreen ? "100vw" : "95vw",
                      maxHeight: isAppFullscreen ? "100vh" : "95vh",
                    }
              }
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div
                ref={fullscreenContainerRef}
                className={cn(
                  "relative flex items-center justify-center w-full h-full overflow-hidden",
                  getCanvasBgClass(selectedImage.autoBg),
                )}
                onWheel={(e) => {
                  e.stopPropagation();
                  setFullscreenScale((s) => {
                    const MathMax = Math.max;
                    const MathMin = Math.min;
                    const newScale = MathMax(
                      0.1,
                      MathMin(s - e.deltaY * 0.001, 10),
                    );
                    const scaleRatio = newScale / s;

                    let targetX = imgX.get() * scaleRatio;
                    let targetY = imgY.get() * scaleRatio;

                    let newMaxX = 0;
                    let newMaxY = 0;
                    if (imgDims.w > 0 && imgDims.h > 0) {
                      const aspectImg = imgDims.w / imgDims.h;
                      const aspectScreen = cW / cH;
                      const renderedW =
                        aspectImg > aspectScreen ? cW : cH * aspectImg;
                      const renderedH =
                        aspectImg > aspectScreen ? cW / aspectImg : cH;
                      newMaxX = MathMax(0, (renderedW * newScale - cW) / 2);
                      newMaxY = MathMax(0, (renderedH * newScale - cH) / 2);
                    }

                    if (targetX > newMaxX) targetX = newMaxX;
                    if (targetX < -newMaxX) targetX = -newMaxX;
                    if (targetY > newMaxY) targetY = newMaxY;
                    if (targetY < -newMaxY) targetY = -newMaxY;

                    if (newScale <= 1.0) {
                      targetX = 0;
                      targetY = 0;
                    }

                    imgControls.start({
                      scale: newScale,
                      x: targetX,
                      y: targetY,
                    });
                    return newScale;
                  });
                }}
              >
                <motion.div
                  key={selectedImage.id}
                  style={{ x: imgX, y: imgY }}
                  initial={{
                    scale: fullscreenScale,
                    rotate: fullscreenRotation,
                    rotateY: fullscreenFlipX ? 180 : 0,
                  }}
                  animate={imgControls}
                  className="w-full h-full flex items-center justify-center select-none"
                  drag={fullscreenScale > 1.0}
                  dragConstraints={{
                    left: -maxDragX,
                    right: maxDragX,
                    top: -maxDragY,
                    bottom: maxDragY,
                  }}
                  dragElastic={0.1}
                >
                  <img
                    src={selectedImage.url}
                    alt={selectedImage.name}
                    className={cn(
                      "w-full h-full object-contain block select-none",
                      fullscreenScale > 1.0
                        ? "cursor-move"
                        : "cursor-grab active:cursor-grabbing",
                    )}
                    draggable={fullscreenScale <= 1.0}
                    onDragStart={(e) => {
                      if (fullscreenScale > 1.0) {
                        e.preventDefault();
                        return;
                      }
                      handleExternalImageDragStart(e, selectedImage);
                    }}
                    onDragEnd={handleExternalImageDragEnd}
                    onLoad={(e) => {
                      setImgDims({
                        w: e.currentTarget.naturalWidth,
                        h: e.currentTarget.naturalHeight,
                      });
                      imgControls.start({
                        scale: fullscreenScale,
                        rotate: fullscreenRotation,
                        rotateY: fullscreenFlipX ? 180 : 0,
                        transition: { duration: 0.05 },
                      });
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setFullscreenScale(1);
                      setFullscreenRotation(0);
                      setFullscreenFlipX(false);
                      wasContinuouslyRotatedRef.current = false;
                      imgControls.start({ x: 0, y: 0, scale: 1, rotate: 0, rotateY: 0 });
                    }}
                    title={
                      fullscreenScale > 1.0
                        ? t(
                            "Drag to Move / Scroll to Zoom / Double-click to Reset",
                            "ドラッグで移動 / ホイールでズーム / ダブルクリックでリセット",
                          )
                        : t(
                            "Drag to External App or Desktop / Scroll to Zoom / Double-click to Reset",
                            "外部アプリ・デスクトップへドラッグ可能 / ホイールでズーム / ダブルクリックでリセット",
                          )
                    }
                  />
                </motion.div>
              </div>

              <AnimatePresence>
                {showFullscreenUI && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                  >
              {/* Slideshow Pill Controls (Bottom Left) */}
              <div
                className={cn(
                  "absolute bottom-6 left-6 z-[60] flex flex-col bg-[#e4e4e7]/90 dark:bg-[#27272a]/90 backdrop-blur-md border border-black/10 dark:border-white/10 shadow-lg rounded-full pointer-events-auto select-none overflow-hidden",
                )}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center px-2 py-1">
                  {/* Direction: FWD » or « REV (Fixed width) */}
                  <button
                    type="button"
                    onClick={() => setSlideshowDirection((d) => (d === "fwd" ? "rev" : "fwd"))}
                    className="w-[52px] inline-flex items-center justify-center font-mono text-[11px] font-bold py-1 text-gray-800 dark:text-gray-200 hover:text-black dark:hover:text-white transition-colors cursor-pointer rounded-full"
                    title={slideshowDirection === "fwd" ? "Slideshow: Forward (Click to reverse, S)" : "Slideshow: Reverse (Click to forward, S)"}
                  >
                    {slideshowDirection === "fwd" ? "FWD »" : "« REV"}
                  </button>

                  <div className="h-3.5 w-px bg-black/20 dark:bg-white/20 mx-1" />

                  {/* PLAY / STOP */}
                  <button
                    type="button"
                    onClick={() => setIsSlideshowPlaying((p) => !p)}
                    className={cn(
                      "w-[68px] flex items-center justify-center gap-1.5 py-1 rounded-full text-[11px] font-bold font-mono transition-colors cursor-pointer",
                      isSlideshowPlaying
                        ? "bg-black text-white dark:bg-white dark:text-black shadow-sm"
                        : "bg-black/10 dark:bg-white/10 text-gray-900 dark:text-gray-100 hover:bg-black/20 dark:hover:bg-white/20"
                    )}
                    title={isSlideshowPlaying ? "Stop Slideshow (Space)" : "Play Slideshow (Space)"}
                  >
                    {isSlideshowPlaying ? (
                      <>
                        <Square size={9} className="fill-current" />
                        <span>STOP</span>
                      </>
                    ) : (
                      <>
                        <Play size={10} className="fill-current ml-0.5" />
                        <span>PLAY</span>
                      </>
                    )}
                  </button>

                  <div className="h-3.5 w-px bg-black/20 dark:bg-white/20 mx-1" />

                  {/* Interval: 1s, 2s, 3s, 5s, 8s, 10s (Fixed width for 2-digits) */}
                  <button
                    type="button"
                    onClick={() => {
                      const intervals = [1, 2, 3, 5, 8, 10];
                      setSlideshowIntervalSec((sec) => {
                        const idx = intervals.indexOf(sec);
                        return intervals[(idx + 1) % intervals.length];
                      });
                    }}
                    className="w-[38px] inline-flex items-center justify-center font-mono text-[11px] font-bold py-1 tabular-nums text-gray-800 dark:text-gray-200 hover:text-black dark:hover:text-white transition-colors cursor-pointer rounded-full"
                    title="Click to change slide interval (T)"
                  >
                    {slideshowIntervalSec}s
                  </button>
                </div>

                {/* Progress Bar (Always 2px height to avoid shifting) */}
                <div className="w-full h-[2px] bg-transparent overflow-hidden">
                  {isSlideshowPlaying && (
                    <motion.div
                      key={slideshowProgressKey}
                      initial={{ width: "0%" }}
                      animate={{ width: "100%" }}
                      transition={{ duration: slideshowIntervalSec, ease: "linear" }}
                      className="h-full bg-black dark:bg-white"
                    />
                  )}
                </div>
              </div>

              {/* Overlay Meta */}
              <div className="absolute top-0 left-0 p-3 pointer-events-none max-w-[80%] flex flex-col gap-1">
                <h2
                  onClick={(e) => {
                    handleRenameFileClick(e, selectedImage.id, selectedImage.name);
                  }}
                  className={cn(
                    "font-mono text-[10px] md:text-[11px] font-bold mb-0.5 truncate pointer-events-auto cursor-pointer flex items-center gap-1 group/fsname",
                    isFullscreenDarkText ? "text-black/60 drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)]" : "text-white/80 drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]",
                  )}
                  title="RENAME FILE"
                >
                  <span className="truncate">{selectedImage.name}</span>
                  <Edit2 size={12} className="opacity-0 group-hover/fsname:opacity-100 transition-opacity flex-shrink-0" />
                </h2>
                <div
                  className={cn(
                    "font-mono text-[9px] flex gap-3 items-center pointer-events-auto",
                    isFullscreenDarkText ? "text-black/60 drop-shadow-[0_1px_1px_rgba(255,255,255,0.8)]" : "text-white/70 drop-shadow-[0_1px_1px_rgba(0,0,0,0.8)]",
                  )}
                >
                  <span>{formatBytes(selectedImage.size)}</span>
                  <span>{selectedImage.type}</span>
                </div>
              </div>

              {/* Navigation Buttons */}
              {sortedImages.length > 1 && (
                <>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      goToPrevImage();
                    }}
                    className={cn(
                      "absolute left-6 top-1/2 -translate-y-1/2 p-2 transition-colors drop-shadow-md hover:scale-110 outline-none focus:outline-none",
                      isFullscreenDarkText
                        ? "text-black/50 hover:text-black"
                        : "text-white/50 hover:text-white",
                    )}
                  >
                    <ChevronLeft size={48} />
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      goToNextImage();
                    }}
                    className={cn(
                      "absolute right-6 top-1/2 -translate-y-1/2 p-2 transition-colors drop-shadow-md hover:scale-110 outline-none focus:outline-none",
                      isFullscreenDarkText
                        ? "text-black/50 hover:text-black"
                        : "text-white/50 hover:text-white",
                    )}
                  >
                    <ChevronRight size={48} />
                  </button>
                </>
              )}

              <div className="absolute bottom-6 right-6 flex items-center gap-2 pointer-events-auto">
                {/* Delete Button */}
                <button
                  onClick={(e) => { e.stopPropagation(); executeHideFullscreenImage(); }}
                  className={cn(
                    "p-1.5 flex items-center justify-center border rounded bg-black/15 backdrop-blur-sm transition-colors outline-none focus:outline-none",
                    isFullscreenDarkText
                      ? "border-black/15 text-black/60 hover:text-amber-600 hover:border-amber-600/50 hover:bg-amber-500/10"
                      : "border-white/15 text-white/60 hover:text-amber-400 hover:border-amber-400/50 hover:bg-amber-500/10",
                  )}
                  title={selectedImage?.isHidden ? "REVEAL (Del)" : "SECRET (Del)"}
                >
                  {selectedImage?.isHidden ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); executeDeleteFullscreenImage(); }}
                  className={cn(
                    "p-1.5 flex items-center justify-center border rounded bg-black/15 backdrop-blur-sm transition-colors outline-none focus:outline-none",
                    isFullscreenDarkText
                      ? "border-black/15 text-black/60 hover:text-red-600 hover:border-red-600/50 hover:bg-red-500/10"
                      : "border-white/15 text-white/60 hover:text-red-400 hover:border-red-400/50 hover:bg-red-500/10",
                  )}
                  title="DELETE IMAGE"
                >
                  <Trash2 size={16} />
                </button>

                {/* BG Toggle Button Group */}
                <div
                  className={cn(
                    "flex items-center gap-1.5 font-mono text-[9px] tracking-wider border px-2 py-1.5 rounded bg-black/15 backdrop-blur-sm transition-colors",
                    isFullscreenDarkText
                      ? "border-black/15 text-black"
                      : "border-white/15 text-white",
                  )}
                >
                <span className={isFullscreenDarkText ? "text-black/60" : "text-white/60"}>BG:</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCanvasBg("theme");
                  }}
                  className={cn(
                    "px-1.5 py-0.5 rounded transition-all",
                    canvasBg === "theme"
                      ? (isFullscreenDarkText ? "bg-black text-white " : "bg-white text-black ")
                      : "opacity-60 hover:opacity-100"
                  )}
                >
                  THEME
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCanvasBg("auto");
                  }}
                  className={cn(
                    "px-1.5 py-0.5 rounded transition-all",
                    canvasBg === "auto"
                      ? (isFullscreenDarkText ? "bg-black text-white " : "bg-white text-black ")
                      : "opacity-60 hover:opacity-100"
                  )}
                >
                  AUTO
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCanvasBg("white");
                  }}
                  className={cn(
                    "px-1.5 py-0.5 rounded transition-all",
                    canvasBg === "white"
                      ? (isFullscreenDarkText ? "bg-black text-white " : "bg-white text-black ")
                      : "opacity-60 hover:opacity-100"
                  )}
                >
                  WHT
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCanvasBg("black");
                  }}
                  className={cn(
                    "px-1.5 py-0.5 rounded transition-all",
                    canvasBg === "black"
                      ? (isFullscreenDarkText ? "bg-black text-white " : "bg-white text-black ")
                      : "opacity-60 hover:opacity-100"
                  )}
                >
                  BLK
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCanvasBg("checker");
                  }}
                  className={cn(
                    "px-1.5 py-0.5 rounded transition-all",
                    canvasBg === "checker"
                      ? (isFullscreenDarkText ? "bg-black text-white " : "bg-white text-black ")
                      : "opacity-60 hover:opacity-100"
                  )}
                >
                  CHK
                </button>
              </div>
              </div>

              {/* Image Controls Panel */}
              <div
                className={cn(
                  "absolute bottom-[64px] right-6 flex flex-col items-center gap-1 py-1 rounded transition-colors pointer-events-auto border backdrop-blur-sm w-11",
                  isFullscreenDarkText
                    ? "bg-black/15 border-black/15 text-black"
                    : "bg-white/10 border-white/15 text-white"
                )}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="font-mono text-[9px] py-0.5 mt-0.5 w-[85%] flex items-center justify-center rounded bg-black/40 text-white/90 shadow-inner pointer-events-none">
                  {Math.round(fullscreenScale * 100)}%
                </div>
                <button
                  onPointerDown={(e) => {
                    e.preventDefault();
                    startZoomIn();
                  }}
                  onPointerUp={stopZooming}
                  onPointerLeave={stopZooming}
                  className="p-1 hover:bg-white/20 rounded transition-colors touch-none"
                  title="Zoom In"
                >
                  <ChevronUp size={20} />
                </button>
                <div className="h-[150px] w-8 relative flex items-center justify-center">
                  <input
                    type="range"
                    min="-1"
                    max="1"
                    step="0.001"
                    value={Math.log10(fullscreenScale)}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      const newScale = Math.pow(10, val);
                      setFullscreenScale(newScale);
                      if (newScale <= 1) {
                        imgControls.start({ x: 0, y: 0, scale: newScale });
                      } else {
                        imgControls.start({ scale: newScale });
                      }
                    }}
                    className={cn(
                      "h-1.5 accent-accent rounded-lg appearance-none cursor-pointer shrink-0",
                      isFullscreenDarkText ? "bg-black/30" : "bg-white/30"
                    )}
                    style={{ width: "150px", transform: "rotate(-90deg)" }}
                  />
                </div>
                <button
                  onPointerDown={(e) => {
                    e.preventDefault();
                    startZoomOut();
                  }}
                  onPointerUp={stopZooming}
                  onPointerLeave={stopZooming}
                  className="p-1 hover:bg-white/20 rounded transition-colors touch-none"
                  title="Zoom Out"
                >
                  <ChevronDown size={20} />
                </button>
                
                <div className={cn("w-full h-px my-1", isFullscreenDarkText ? "bg-black/15" : "bg-white/15")}></div>
                
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setFullscreenFlipX(f => {
                      const next = !f;
                      imgControls.start({ rotateY: next ? 180 : 0, transition: { duration: 0.2 } });
                      return next;
                    });
                  }}
                  className="p-1.5 hover:bg-white/20 rounded transition-colors touch-none"
                  title={t("Flip Horizontal (H)", "左右反転 (H)")}
                >
                  <FlipHorizontal size={18} />
                </button>
                <button
                  onPointerDown={startHoldRotate}
                  onPointerUp={stopHoldRotate}
                  onPointerLeave={stopHoldRotate}
                  onPointerCancel={stopHoldRotate}
                  className="p-1.5 hover:bg-white/20 rounded transition-colors touch-none cursor-pointer"
                  title={t("Rotate (Click: +45° / Press & Hold: Continuous)", "回転 (クリック: 45°回転 / 長押し: 滑らか自由回転)")}
                >
                  <RotateCw size={18} />
                </button>
                <div className={cn("w-full h-px my-1", isFullscreenDarkText ? "bg-black/15" : "bg-white/15")}></div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsPromptModalOpen((prev) => !prev);
                  }}
                  className={cn(
                    "p-1.5 rounded transition-colors touch-none cursor-pointer",
                    isPromptModalOpen
                      ? isFullscreenDarkText
                        ? "bg-black/25 text-black"
                        : "bg-white/25 text-white"
                      : "hover:bg-white/20"
                  )}
                  title={t("Prompt & Details (I)", "プロンプト・詳細表示 (I)")}
                >
                  <FileText size={18} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (selectedImage) handleDownloadImage(selectedImage);
                  }}
                  className="p-1.5 hover:bg-white/20 rounded transition-colors touch-none cursor-pointer"
                  title={t("Download", "ダウンロード")}
                >
                  <Download size={18} />
                </button>
              </div>
              {/* Fullscreen Top Right Toolbar Group (Industrial slightly-rounded square buttons + Theme-style split favorite button) */}
              <div className="absolute top-6 right-6 z-50 flex items-center gap-2 pointer-events-auto">
                {/* Jump to Original Location Button in Fullscreen */}
                {selectedImage && ((activeDatasetId && favoriteDatasetIds.includes(activeDatasetId)) || isCurrentFavorited || getImageFavoriteSlots(selectedImage).size > 0 || Boolean((selectedImage as any).originalDatasetId)) && (
                  <button
                    onClick={(e) => handleJumpToOriginalLocation(selectedImage, e)}
                    className={cn(
                      "w-11 h-11 flex items-center justify-center rounded-md transition-all outline-none focus:outline-none backdrop-blur-sm border shadow-sm cursor-pointer",
                      isFullscreenDarkText
                        ? "bg-white/20 border-black/15 text-black/80 hover:text-black hover:bg-white/40"
                        : "bg-black/25 border-white/15 text-white/80 hover:text-white hover:bg-black/50"
                    )}
                    title={t("Jump to original dataset/folder location", "この画像が本来入っている元のフォルダー（データセット）の場所へジャンプ")}
                  >
                    <RotateCcw size={20} strokeWidth={1.8} />
                  </button>
                )}

                {/* Cover Image Set Button in Fullscreen */}
                {activeDatasetId && selectedImage && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSetAsCover(activeDatasetId, selectedImage);
                    }}
                    className={cn(
                      "w-11 h-11 flex items-center justify-center rounded-md transition-all outline-none focus:outline-none backdrop-blur-sm border shadow-sm cursor-pointer",
                      isFullscreenDarkText
                        ? "bg-white/20 border-black/15 text-black/70 hover:text-black hover:bg-white/40"
                        : "bg-black/25 border-white/15 text-white/70 hover:text-white hover:bg-black/50",
                      datasets.find(d => d.id === activeDatasetId)?.coverImageId === selectedImage.id && (
                        isFullscreenDarkText
                          ? "bg-amber-400/50 text-black border-amber-500/60"
                          : "bg-amber-500/35 text-amber-300 border-amber-400/60"
                      )
                    )}
                    title={
                      datasets.find(d => d.id === activeDatasetId)?.coverImageId === selectedImage.id
                        ? t("COVER IMAGE (CLICK TO RESET)", "カバー画像に設定中（クリックで初期解除）")
                        : t("SET AS COVER IMAGE", "この画像をリストのカバー画像に設定")
                    }
                  >
                    <Bookmark 
                      size={20} 
                      className={datasets.find(d => d.id === activeDatasetId)?.coverImageId === selectedImage.id ? "text-amber-400" : "text-inherit"} 
                      fill={datasets.find(d => d.id === activeDatasetId)?.coverImageId === selectedImage.id ? "currentColor" : "none"} 
                    />
                  </button>
                )}

                {/* Favorite Split Button (Left: 1-click MAIN ★ | Right: Multi-slot Checkbox Dropdown) */}
                {favoriteDatasetId && selectedImage && (() => {
                  const fsSlots = getImageFavoriteSlots(selectedImage);
                  const fsInMain = isCurrentFavorited || (favoriteDatasetId ? fsSlots.has(favoriteDatasetId) : false);
                  const isPickerOpen = favPickerTarget?.image.id === selectedImage.id;
                  return (
                    <div
                      className={cn(
                        "inline-flex items-center h-11 rounded-md backdrop-blur-sm border shadow-sm overflow-hidden transition-all",
                        isFullscreenDarkText
                          ? "bg-white/20 border-black/15 text-black/80"
                          : "bg-black/25 border-white/15 text-white/80",
                        fsInMain && (
                          isFullscreenDarkText
                            ? "bg-black/10 border-black/35 text-black"
                            : "bg-white/15 border-white/35 text-white"
                        ),
                        isPickerOpen && (
                          isFullscreenDarkText
                            ? "border-black/60"
                            : "border-white/60"
                        )
                      )}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFavoriteImage(selectedImage);
                        }}
                        className={cn(
                          "w-11 h-full flex items-center justify-center relative cursor-pointer transition-colors outline-none focus:outline-none",
                          isFullscreenDarkText
                            ? "hover:bg-white/30 hover:text-black"
                            : "hover:bg-white/10 hover:text-white"
                        )}
                        title={
                          fsInMain
                            ? t("REMOVE FROM MAIN FAVORITE", "メインお気に入りから解除")
                            : t("ADD TO MAIN FAVORITE", "メインお気に入りに追加")
                        }
                      >
                        <Star
                          size={20}
                          strokeWidth={1.6}
                          fill={fsInMain ? "currentColor" : "none"}
                          className="text-inherit"
                        />
                        {fsSlots.size > 0 && (
                          <span
                            className={cn(
                              "absolute bottom-1 right-1 text-[9px] font-mono font-bold tabular-nums leading-none",
                              isFullscreenDarkText ? "text-black/80" : "text-white/90"
                            )}
                          >
                            {fsSlots.size}
                          </span>
                        )}
                      </button>

                      {favoriteDatasetIds.length > 0 && (
                        <>
                          <div
                            className={cn(
                              "w-px h-6 shrink-0",
                              isFullscreenDarkText ? "bg-black/15" : "bg-white/20"
                            )}
                          />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openImageFavPicker(selectedImage, e.currentTarget, false);
                            }}
                            className={cn(
                              "fav-picker-trigger w-6 h-full flex items-center justify-center cursor-pointer transition-colors outline-none focus:outline-none",
                              isPickerOpen
                                ? isFullscreenDarkText
                                  ? "bg-black text-white"
                                  : "bg-white/25 text-white"
                                : isFullscreenDarkText
                                ? "text-black/70 hover:text-black hover:bg-white/30"
                                : "text-white/70 hover:text-white hover:bg-white/10"
                            )}
                            title={t("Select Favorite Folders (Multiple allowed)", "お気に入り登録先を選択（複数重複可）")}
                          >
                            {isPickerOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                          </button>
                        </>
                      )}
                    </div>
                  );
                })()}

                {/* Portrait Mode Toggle Button */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (portraitMode === "off") setPortraitMode("left");
                    else if (portraitMode === "left") setPortraitMode("right");
                    else setPortraitMode("off");
                  }}
                  className={cn(
                    "w-11 h-11 flex items-center justify-center rounded-md transition-all outline-none focus:outline-none backdrop-blur-sm border shadow-sm cursor-pointer",
                    isFullscreenDarkText
                      ? "bg-white/20 border-black/15 text-black/70 hover:text-black hover:bg-white/40"
                      : "bg-black/25 border-white/15 text-white/70 hover:text-white hover:bg-black/50",
                    portraitMode !== "off" && (isFullscreenDarkText ? "bg-white/50 text-black border-black/30" : "bg-white/15 text-white border-white/35")
                  )}
                  title={t("Portrait Mode (P)", "ポートレート切替 (P)")}
                >
                  <MonitorSmartphone size={21} className={cn("transition-transform duration-300", portraitMode === "left" ? "-rotate-90" : portraitMode === "right" ? "rotate-90" : "")} />
                </button>

                {/* Borderless Toggle Button */}
                <button
                  onClick={(e) => { e.stopPropagation(); toggleAppFullscreen(); }}
                  className={cn(
                    "w-11 h-11 flex items-center justify-center rounded-md transition-all outline-none focus:outline-none backdrop-blur-sm border shadow-sm cursor-pointer",
                    isFullscreenDarkText
                      ? "bg-white/20 border-black/15 text-black/70 hover:text-black hover:bg-white/40"
                      : "bg-black/25 border-white/15 text-white/70 hover:text-white hover:bg-black/50",
                    isAppFullscreen && (isFullscreenDarkText ? "bg-white/50 text-black border-black/30" : "bg-white/15 text-white border-white/35")
                  )}
                  title={t("Borderless (F / Numpad /)", "ボーダレス (F / テンキー /)")}
                >
                  {isAppFullscreen ? <Minimize size={21} /> : <Maximize size={21} />}
                </button>

                {/* Close Button */}
                <button
                  onClick={() => setIsFullscreen(false)}
                  className={cn(
                    "w-11 h-11 flex items-center justify-center rounded-md transition-all outline-none focus:outline-none backdrop-blur-sm border shadow-sm cursor-pointer",
                    isFullscreenDarkText
                      ? "bg-white/20 border-black/15 text-black/70 hover:text-black hover:bg-white/40"
                      : "bg-black/25 border-white/15 text-white/70 hover:text-white hover:bg-black/50"
                  )}
                  title={t("Close (Esc)", "閉じる (Esc)")}
                >
                  <X size={22} />
                </button>
              </div>

              {/* Status indicator when in favorite dataset but image was unstarred */}
              {activeDatasetId === favoriteDatasetId && !isCurrentFavorited && (
                <div className="absolute top-20 right-6 font-mono text-[11px] px-3 py-1 rounded bg-black/70 text-white border border-white/20 shadow backdrop-blur-sm pointer-events-none animate-fade-in flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-red-400"></span>
                  <span>{t("Removed from Fav (kept in view)", "お気に入り解除済み（表示維持中）")}</span>
                </div>
              )}
                  </motion.div>
                )}
              </AnimatePresence>

              <PromptInspectorModal
                isOpen={isPromptModalOpen}
                onClose={() => setIsPromptModalOpen(false)}
                image={selectedImage}
                portraitMode={portraitMode}
                formatBytes={formatBytes}
                t={t}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Swap Favorite Dataset Slot Modal (Max 15 Slots) */}
      <AnimatePresence>
        {swapFavoriteTargetId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[135] bg-root-bg/80 flex items-center justify-center p-6 backdrop-blur-sm"
            onClick={() => setSwapFavoriteTargetId(null)}
          >
            <div
              className="bg-panel-bg border border-panel-border p-5 font-mono w-[460px] max-w-full shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3 pb-2 border-b border-panel-border">
                <h2 className="text-text-primary uppercase flex items-center gap-2 font-bold text-xs tracking-wider">
                  <Star size={15} className="text-amber-400" fill="currentColor" />
                  {t(`FAVORITE SLOTS FULL (MAX ${MAX_FAVORITE_SLOTS})`, `お気に入り枠の入れ替え（最大${MAX_FAVORITE_SLOTS}つ）`)}
                </h2>
                <button
                  type="button"
                  onClick={() => setSwapFavoriteTargetId(null)}
                  className="text-text-muted hover:text-text-primary p-0.5 cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="text-[11px] text-text-secondary mb-3 space-y-1">
                <p>
                  {t(
                    `Maximum ${MAX_FAVORITE_SLOTS} favorite folders are registered. Select a slot below to replace with:`,
                    `お気に入り枠は最大${MAX_FAVORITE_SLOTS}つまで登録可能です。以下の枠から入れ替えるフォルダーを選択してください：`
                  )}
                </p>
                <div className="px-2.5 py-1.5 bg-root-bg border border-accent/40 text-accent font-bold truncate text-xs flex items-center gap-1.5">
                  <Layers size={13} className="shrink-0" />
                  <span className="truncate">
                    {datasets.find((d) => d.id === swapFavoriteTargetId)?.name || ""}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5 mb-4 max-h-[260px] overflow-y-auto">
                {favoriteDatasetIds.map((fid, idx) => {
                  const fDs = datasets.find((d) => d.id === fid);
                  const isMain = fid === favoriteDatasetId;
                  return (
                    <div
                      key={fid}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 bg-root-bg/70 border border-panel-border hover:border-accent/60 transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span className="text-[10px] text-text-muted tabular-nums w-4 shrink-0">
                          {idx + 1}.
                        </span>
                        <Star
                          size={12}
                          fill="currentColor"
                          className={isMain ? "text-amber-400 shrink-0" : "text-text-secondary shrink-0"}
                        />
                        <span className="text-xs text-text-primary truncate font-medium">
                          {fDs?.name || fid}
                        </span>
                        {isMain && (
                          <span className="px-1 py-0 text-[8px] font-bold border border-amber-500/40 bg-amber-500/10 text-amber-400 rounded-xs shrink-0">
                            MAIN
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSwapFavoriteSlot(fid)}
                        className="px-2.5 py-1 text-[10px] font-bold border border-panel-border hover:border-accent hover:bg-accent/15 text-text-primary hover:text-accent transition-colors shrink-0 cursor-pointer"
                      >
                        {t("REPLACE", "入れ替え")}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-panel-border">
                <label className="flex items-center gap-2 text-[11px] text-text-secondary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={swapAsMainChecked}
                    onChange={(e) => setSwapAsMainChecked(e.target.checked)}
                    className="accent-accent"
                  />
                  <span>{t("Set new folder as MAIN", "新しいフォルダーをメインに設定")}</span>
                </label>
                <SolidButton
                  onClick={() => setSwapFavoriteTargetId(null)}
                  className="bg-transparent border-panel-border text-text-secondary hover:text-text-primary text-[11px] px-3 py-1"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Portal: Per-Image Multi-Slot Favorite Checkbox Picker */}
      {favPickerTarget &&
        createPortal(
          (() => {
            const popWidth = isEditingFavSlots ? 324 : 292;
            const extraEditH = isEditingFavSlots
              ? favoriteDatasetIds.length < MAX_FAVORITE_SLOTS
                ? unslottedFavFolderDatasets.length > 0
                  ? 104
                  : 70
                : 34
              : isCreatingFavSlot
              ? 68
              : 0;
            const estHeight = 64 + Math.max(1, favoriteDatasetIds.length) * 36 + extraEditH;
            const left = Math.min(
              Math.max(12, favPickerTarget.rect.right - popWidth),
              window.innerWidth - popWidth - 12
            );
            const spaceBelow = window.innerHeight - favPickerTarget.rect.bottom;
            const placeAbove =
              favPickerTarget.preferAbove ||
              (spaceBelow < estHeight + 16 && favPickerTarget.rect.top > estHeight + 16);
            const top = placeAbove
              ? Math.max(12, favPickerTarget.rect.top - estHeight - 6)
              : Math.min(window.innerHeight - estHeight - 12, favPickerTarget.rect.bottom + 6);
            const imgSlots = getImageFavoriteSlots(favPickerTarget.image);

            return (
              <div
                style={{ top, left, width: popWidth }}
                className="fav-picker-popover fixed z-[145] bg-panel-bg border border-panel-border shadow-2xl font-mono text-xs select-none"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-panel-border bg-root-bg/60 gap-2">
                  <span className="text-[10px] font-bold text-text-secondary tracking-wider uppercase flex items-center gap-1.5 truncate">
                    <Star size={11} className="text-amber-400 shrink-0" fill="currentColor" />
                    <span className="truncate">
                      {isEditingFavSlots
                        ? t("EDIT FAVORITE SLOTS", "お気に入り枠の編集")
                        : t("FAVORITE SLOTS", "お気に入り登録先（重複可）")}
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingFavSlots((prev) => {
                          const next = !prev;
                          setEditingFavSlotId(null);
                          setEditingFavSlotName("");
                          if (!next) {
                            setIsCreatingFavSlot(false);
                            setNewFavSlotName("");
                          }
                          return next;
                        });
                      }}
                      className={cn(
                        "px-1.5 py-0.5 text-[9px] font-bold border rounded-xs transition-colors cursor-pointer",
                        isEditingFavSlots
                          ? "bg-accent text-accent-text border-accent"
                          : "border-panel-border text-text-muted hover:text-text-primary hover:border-accent/60"
                      )}
                      title={t("Edit favorite slots (Create / Rename / Unslot)", "お気に入り枠を編集（新規作成・名前変更・枠外し）")}
                    >
                      {isEditingFavSlots ? t("DONE", "完了") : t("EDIT", "編集")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFavPickerTarget(null);
                        resetFavPickerEditState();
                      }}
                      className="text-text-muted hover:text-text-primary p-0.5 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>

                <div className="py-1 max-h-[240px] overflow-y-auto divide-y divide-panel-border/40 scrollbar-dark">
                  {favoriteDatasetIds.length === 0 ? (
                    <div className="px-3 py-3 text-[10px] text-text-muted text-center">
                      {t("No favorite slots registered.", "お気に入り枠が未登録です。")}
                    </div>
                  ) : (
                    favoriteDatasetIds.map((fid) => {
                      const ds = datasets.find((d) => d.id === fid);
                      if (!ds) return null;
                      const isChecked = imgSlots.has(fid);
                      const isMain = fid === favoriteDatasetId;
                      const isBusy = busyFavSlots.has(`${favPickerTarget.image.id}::${fid}`);

                      if (isEditingFavSlots) {
                        if (editingFavSlotId === fid) {
                          return (
                            <div key={fid} className="px-2.5 py-1.5 flex items-center gap-1.5 bg-root-bg/50">
                              <input
                                type="text"
                                autoFocus
                                value={editingFavSlotName}
                                onChange={(e) => setEditingFavSlotName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleRenameFavoriteSlot(fid);
                                  }
                                }}
                                className="flex-1 min-w-0 bg-root-bg border border-accent px-1.5 py-0.5 text-[11px] text-text-primary outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleRenameFavoriteSlot(fid)}
                                className="px-1.5 py-0.5 text-[9px] font-bold bg-accent text-accent-text rounded-xs cursor-pointer shrink-0"
                              >
                                OK
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFavSlotId(null);
                                  setEditingFavSlotName("");
                                }}
                                className="p-0.5 text-text-muted hover:text-text-primary cursor-pointer shrink-0"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={fid}
                            className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 hover:bg-panel-border/35 transition-colors"
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => handleSetMainFavoriteDataset(fid)}
                                className={cn(
                                  "p-0.5 shrink-0 cursor-pointer transition-colors",
                                  isMain ? "text-amber-400" : "text-text-muted hover:text-amber-400"
                                )}
                                title={
                                  isMain
                                    ? t("Main Favorite", "メインお気に入り")
                                    : t("Set as Main Favorite", "メインお気に入りに設定")
                                }
                              >
                                <Star size={12} fill={isMain ? "currentColor" : "none"} />
                              </button>
                              <span className="truncate text-[11px] text-text-primary" title={ds.name}>
                                {ds.name}
                              </span>
                              <span className="text-[9px] text-text-muted tabular-nums shrink-0">
                                ({datasetCounts[fid] || 0})
                              </span>
                              {isMain && (
                                <span className="px-1 py-0 text-[8px] font-bold border border-amber-500/40 bg-amber-500/10 text-amber-400 rounded-xs shrink-0">
                                  MAIN
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFavSlotId(fid);
                                  setEditingFavSlotName(ds.name);
                                }}
                                className="p-1 text-text-muted hover:text-text-primary hover:bg-panel-border/50 rounded-xs cursor-pointer transition-colors"
                                title={t("Rename folder", "名前を変更")}
                              >
                                <Edit2 size={11} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleFavoriteDatasetSlot(fid)}
                                className="px-1.5 py-0.5 text-[9px] border border-panel-border text-text-muted hover:text-amber-400 hover:border-amber-400/60 rounded-xs cursor-pointer transition-colors"
                                title={t(
                                  "Remove from slots (keeps folder & images; delete sets from sidebar)",
                                  "枠から外す（リストと画像は残ります／完全削除はサイドバーから実行）"
                                )}
                              >
                                {t("UNSLOT", "外す")}
                              </button>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={fid}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-panel-border/35 transition-colors"
                        >
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              handleSetImageFavoriteSlot(favPickerTarget.image, fid, !isChecked)
                            }
                            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer disabled:opacity-50"
                          >
                            <span
                              className={cn(
                                "w-4 h-4 border flex items-center justify-center shrink-0 transition-colors",
                                isChecked
                                  ? "bg-accent border-accent text-accent-text"
                                  : "border-panel-border bg-root-bg text-transparent"
                              )}
                            >
                              <Check size={11} strokeWidth={3} />
                            </span>
                            <span
                              className={cn(
                                "truncate text-[11px]",
                                isChecked ? "text-text-primary font-bold" : "text-text-secondary"
                              )}
                              title={ds.name}
                            >
                              {ds.name}
                            </span>
                            <span className="text-[9px] text-text-muted tabular-nums shrink-0">
                              ({datasetCounts[fid] || 0})
                            </span>
                          </button>

                          {isMain ? (
                            <span className="px-1 py-0 text-[8px] font-bold border border-amber-500/40 bg-amber-500/10 text-amber-400 rounded-xs shrink-0">
                              MAIN
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetMainFavoriteDataset(fid)}
                              className="px-1 py-0 text-[8px] border border-panel-border text-text-muted hover:text-text-primary hover:border-accent/60 rounded-xs shrink-0 cursor-pointer"
                              title={t("Set as Main Favorite", "メインお気に入りに設定")}
                            >
                              SET MAIN
                            </button>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Inline Create New / Restore Favorite Folder Slot Controls */}
                {(isEditingFavSlots || isCreatingFavSlot) && (
                  <div className="px-2.5 py-2 border-t border-panel-border bg-root-bg/50 space-y-1.5">
                    {favoriteDatasetIds.length < MAX_FAVORITE_SLOTS ? (
                      <>
                        <div className="flex items-center gap-1.5 text-[9px] text-text-muted">
                          <Folder size={10} className="shrink-0 text-accent/80" />
                          <span className="truncate">
                            {t("FOLDER:", "作成先:")}{" "}
                            {favoriteFolderObj?.name ||
                              (language === "JP" ? "お気に入りフォルダー" : "FAVORITE FOLDER")}
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            autoFocus={isCreatingFavSlot}
                            value={newFavSlotName}
                            onChange={(e) => setNewFavSlotName(e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleCreateNewFavoriteSlot(false);
                              }
                            }}
                            placeholder={t("New favorite name...", "新規お気に入り名...")}
                            className="flex-1 min-w-0 bg-root-bg border border-panel-border focus:border-accent px-2 py-1 text-[11px] text-text-primary outline-none"
                          />
                          <button
                            type="button"
                            disabled={!newFavSlotName.trim()}
                            onClick={() => handleCreateNewFavoriteSlot(false)}
                            className={cn(
                              "px-2 py-1 text-[9px] font-bold border rounded-xs shrink-0 flex items-center gap-0.5 transition-colors",
                              newFavSlotName.trim()
                                ? "bg-accent text-accent-text border-accent hover:opacity-90 cursor-pointer"
                                : "border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                            )}
                          >
                            <Plus size={10} />
                            <span>{t("ADD", "作成")}</span>
                          </button>
                          {!isEditingFavSlots && (
                            <button
                              type="button"
                              onClick={() => {
                                setIsCreatingFavSlot(false);
                                setNewFavSlotName("");
                              }}
                              className="p-1 text-text-muted hover:text-text-primary cursor-pointer shrink-0"
                            >
                              <X size={11} />
                            </button>
                          )}
                        </div>

                        {isEditingFavSlots && unslottedFavFolderDatasets.length > 0 && (
                          <select
                            value=""
                            onChange={(e) => {
                              if (e.target.value) {
                                handleAddExistingFavoriteSlot(e.target.value, false);
                              }
                            }}
                            className="w-full bg-root-bg border border-panel-border text-text-secondary px-2 py-1 text-[10px] font-mono outline-none focus:border-accent cursor-pointer"
                          >
                            <option value="" className="bg-white text-black">
                              {t(
                                `+ RESTORE FROM "${favoriteFolderObj?.name || "FAVORITE FOLDER"}"...`,
                                `+ 「${favoriteFolderObj?.name || "お気に入りフォルダー"}」から枠へ戻す...`
                              )}
                            </option>
                            {unslottedFavFolderDatasets.map((ds) => (
                              <option
                                key={ds.id}
                                value={ds.id}
                                className="bg-white text-black font-normal"
                              >
                                {ds.name} ({datasetCounts[ds.id] || 0})
                              </option>
                            ))}
                          </select>
                        )}
                      </>
                    ) : (
                      <div className="text-[9px] text-text-muted text-center py-0.5">
                        {t(
                          `Max ${MAX_FAVORITE_SLOTS} slots registered (unslot to add).`,
                          `最大${MAX_FAVORITE_SLOTS}枠まで登録済み（枠から外すと追加可）`
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="px-2.5 py-1 border-t border-panel-border/70 bg-root-bg/40 text-[9px] text-text-muted flex items-center justify-between gap-2">
                  <span className="truncate">
                    {isEditingFavSlots
                      ? t(`Edit favorite slots (Max ${MAX_FAVORITE_SLOTS})`, `お気に入り枠を編集（最大${MAX_FAVORITE_SLOTS}）`)
                      : t("Check multiple to duplicate", "複数チェックで重複登録")}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isEditingFavSlots &&
                      !isCreatingFavSlot &&
                      favoriteDatasetIds.length < MAX_FAVORITE_SLOTS && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewFavSlotName(getSuggestedFavSlotName());
                            setIsCreatingFavSlot(true);
                          }}
                          className="px-1.5 py-0.5 text-[9px] font-bold border border-panel-border hover:border-accent text-text-secondary hover:text-accent rounded-xs cursor-pointer transition-colors flex items-center gap-0.5"
                          title={t("Create new favorite slot", "新しいお気に入り枠を作成")}
                        >
                          <Plus size={9} />
                          <span>{t("NEW", "新規")}</span>
                        </button>
                      )}
                    <span className="tabular-nums">
                      {isEditingFavSlots
                        ? `${favoriteDatasetIds.length}/${MAX_FAVORITE_SLOTS}`
                        : `${imgSlots.size}/${favoriteDatasetIds.length}`}
                    </span>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}

      {/* Portal: Bulk Selection Multi-Slot Copy Picker */}
      {showBulkFavPicker &&
        createPortal(
          (() => {
            const popWidth = isEditingFavSlots ? 324 : 292;
            const extraEditH = isEditingFavSlots
              ? favoriteDatasetIds.length < MAX_FAVORITE_SLOTS
                ? unslottedFavFolderDatasets.length > 0
                  ? 104
                  : 70
                : 34
              : isCreatingFavSlot
              ? 68
              : 0;
            const estHeight = 70 + Math.max(1, favoriteDatasetIds.length) * 36 + 44 + extraEditH;
            const left = Math.min(
              Math.max(12, showBulkFavPicker.rect.left),
              window.innerWidth - popWidth - 12
            );
            const spaceBelow = window.innerHeight - showBulkFavPicker.rect.bottom;
            const placeAbove =
              spaceBelow < estHeight + 16 && showBulkFavPicker.rect.top > estHeight + 16;
            const top = placeAbove
              ? Math.max(12, showBulkFavPicker.rect.top - estHeight - 6)
              : Math.min(window.innerHeight - estHeight - 12, showBulkFavPicker.rect.bottom + 6);

            return (
              <div
                style={{ top, left, width: popWidth }}
                className="fav-picker-popover fixed z-[145] bg-panel-bg border border-panel-border shadow-2xl font-mono text-xs select-none"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-panel-border bg-root-bg/60 gap-2">
                  <span className="text-[10px] font-bold text-text-secondary tracking-wider uppercase truncate">
                    {isEditingFavSlots
                      ? t("EDIT FAVORITE SLOTS", "お気に入り枠の編集")
                      : t(
                          `COPY ${selectedImageIds.size} ITEMS TO SLOTS`,
                          `選択${selectedImageIds.size}枚をお気に入り枠へ登録`
                        )}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingFavSlots((prev) => {
                          const next = !prev;
                          setEditingFavSlotId(null);
                          setEditingFavSlotName("");
                          if (!next) {
                            setIsCreatingFavSlot(false);
                            setNewFavSlotName("");
                          }
                          return next;
                        });
                      }}
                      className={cn(
                        "px-1.5 py-0.5 text-[9px] font-bold border rounded-xs transition-colors cursor-pointer",
                        isEditingFavSlots
                          ? "bg-accent text-accent-text border-accent"
                          : "border-panel-border text-text-muted hover:text-text-primary hover:border-accent/60"
                      )}
                      title={t("Edit favorite slots (Create / Rename / Unslot)", "お気に入り枠を編集（新規作成・名前変更・枠外し）")}
                    >
                      {isEditingFavSlots ? t("DONE", "完了") : t("EDIT", "編集")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowBulkFavPicker(null);
                        resetFavPickerEditState();
                      }}
                      className="text-text-muted hover:text-text-primary p-0.5 cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>

                <div className="py-1 max-h-[240px] overflow-y-auto divide-y divide-panel-border/40 scrollbar-dark">
                  {favoriteDatasetIds.length === 0 ? (
                    <div className="px-3 py-3 text-[10px] text-text-muted text-center">
                      {t("No favorite slots registered.", "お気に入り枠が未登録です。")}
                    </div>
                  ) : (
                    favoriteDatasetIds.map((fid) => {
                      const ds = datasets.find((d) => d.id === fid);
                      if (!ds) return null;
                      const checked = bulkFavSelectedSlots.has(fid);
                      const isMain = fid === favoriteDatasetId;

                      if (isEditingFavSlots) {
                        if (editingFavSlotId === fid) {
                          return (
                            <div key={fid} className="px-2.5 py-1.5 flex items-center gap-1.5 bg-root-bg/50">
                              <input
                                type="text"
                                autoFocus
                                value={editingFavSlotName}
                                onChange={(e) => setEditingFavSlotName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    handleRenameFavoriteSlot(fid);
                                  }
                                }}
                                className="flex-1 min-w-0 bg-root-bg border border-accent px-1.5 py-0.5 text-[11px] text-text-primary outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleRenameFavoriteSlot(fid)}
                                className="px-1.5 py-0.5 text-[9px] font-bold bg-accent text-accent-text rounded-xs cursor-pointer shrink-0"
                              >
                                OK
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFavSlotId(null);
                                  setEditingFavSlotName("");
                                }}
                                className="p-0.5 text-text-muted hover:text-text-primary cursor-pointer shrink-0"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          );
                        }

                        return (
                          <div
                            key={fid}
                            className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 hover:bg-panel-border/35 transition-colors"
                          >
                            <div className="flex items-center gap-1.5 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => handleSetMainFavoriteDataset(fid)}
                                className={cn(
                                  "p-0.5 shrink-0 cursor-pointer transition-colors",
                                  isMain ? "text-amber-400" : "text-text-muted hover:text-amber-400"
                                )}
                                title={
                                  isMain
                                    ? t("Main Favorite", "メインお気に入り")
                                    : t("Set as Main Favorite", "メインお気に入りに設定")
                                }
                              >
                                <Star size={12} fill={isMain ? "currentColor" : "none"} />
                              </button>
                              <span className="truncate text-[11px] text-text-primary" title={ds.name}>
                                {ds.name}
                              </span>
                              <span className="text-[9px] text-text-muted tabular-nums shrink-0">
                                ({datasetCounts[fid] || 0})
                              </span>
                              {isMain && (
                                <span className="px-1 py-0 text-[8px] font-bold border border-amber-500/40 bg-amber-500/10 text-amber-400 rounded-xs shrink-0">
                                  MAIN
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingFavSlotId(fid);
                                  setEditingFavSlotName(ds.name);
                                }}
                                className="p-1 text-text-muted hover:text-text-primary hover:bg-panel-border/50 rounded-xs cursor-pointer transition-colors"
                                title={t("Rename folder", "名前を変更")}
                              >
                                <Edit2 size={11} />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  handleToggleFavoriteDatasetSlot(fid);
                                  setBulkFavSelectedSlots((prev) => {
                                    if (!prev.has(fid)) return prev;
                                    const next = new Set(prev);
                                    next.delete(fid);
                                    return next;
                                  });
                                }}
                                className="px-1.5 py-0.5 text-[9px] border border-panel-border text-text-muted hover:text-amber-400 hover:border-amber-400/60 rounded-xs cursor-pointer transition-colors"
                                title={t(
                                  "Remove from slots (keeps folder & images; delete sets from sidebar)",
                                  "枠から外す（リストと画像は残ります／完全削除はサイドバーから実行）"
                                )}
                              >
                                {t("UNSLOT", "外す")}
                              </button>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={fid}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 hover:bg-panel-border/35 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setBulkFavSelectedSlots((prev) => {
                                const next = new Set(prev);
                                if (next.has(fid)) next.delete(fid);
                                else next.add(fid);
                                return next;
                              });
                            }}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <span
                              className={cn(
                                "w-4 h-4 border flex items-center justify-center shrink-0 transition-colors",
                                checked
                                  ? "bg-accent border-accent text-accent-text"
                                  : "border-panel-border bg-root-bg text-transparent"
                              )}
                            >
                              <Check size={11} strokeWidth={3} />
                            </span>
                            <span className="truncate text-[11px] text-text-primary">
                              {ds.name}
                            </span>
                            <span className="text-[9px] text-text-muted tabular-nums shrink-0">
                              ({datasetCounts[fid] || 0})
                            </span>
                          </button>
                          {isMain && (
                            <span className="px-1 py-0 text-[8px] font-bold border border-amber-500/40 bg-amber-500/10 text-amber-400 rounded-xs shrink-0">
                              MAIN
                            </span>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Inline Create New / Restore Favorite Folder Slot Controls */}
                {(isEditingFavSlots || isCreatingFavSlot) && (
                  <div className="px-2.5 py-2 border-t border-panel-border bg-root-bg/50 space-y-1.5">
                    {favoriteDatasetIds.length < MAX_FAVORITE_SLOTS ? (
                      <>
                        <div className="flex items-center gap-1.5 text-[9px] text-text-muted">
                          <Folder size={10} className="shrink-0 text-accent/80" />
                          <span className="truncate">
                            {t("FOLDER:", "作成先:")}{" "}
                            {favoriteFolderObj?.name ||
                              (language === "JP" ? "お気に入りフォルダー" : "FAVORITE FOLDER")}
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            autoFocus={isCreatingFavSlot}
                            value={newFavSlotName}
                            onChange={(e) => setNewFavSlotName(e.target.value)}
                            onFocus={(e) => e.currentTarget.select()}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleCreateNewFavoriteSlot(true);
                              }
                            }}
                            placeholder={t("New favorite name...", "新規お気に入り名...")}
                            className="flex-1 min-w-0 bg-root-bg border border-panel-border focus:border-accent px-2 py-1 text-[11px] text-text-primary outline-none"
                          />
                          <button
                            type="button"
                            disabled={!newFavSlotName.trim()}
                            onClick={() => handleCreateNewFavoriteSlot(true)}
                            className={cn(
                              "px-2 py-1 text-[9px] font-bold border rounded-xs shrink-0 flex items-center gap-0.5 transition-colors",
                              newFavSlotName.trim()
                                ? "bg-accent text-accent-text border-accent hover:opacity-90 cursor-pointer"
                                : "border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                            )}
                          >
                            <Plus size={10} />
                            <span>{t("ADD", "作成")}</span>
                          </button>
                          {!isEditingFavSlots && (
                            <button
                              type="button"
                              onClick={() => {
                                setIsCreatingFavSlot(false);
                                setNewFavSlotName("");
                              }}
                              className="p-1 text-text-muted hover:text-text-primary cursor-pointer shrink-0"
                            >
                              <X size={11} />
                            </button>
                          )}
                        </div>

                        {isEditingFavSlots && unslottedFavFolderDatasets.length > 0 && (
                          <select
                            value=""
                            onChange={(e) => {
                              if (e.target.value) {
                                handleAddExistingFavoriteSlot(e.target.value, true);
                              }
                            }}
                            className="w-full bg-root-bg border border-panel-border text-text-secondary px-2 py-1 text-[10px] font-mono outline-none focus:border-accent cursor-pointer"
                          >
                            <option value="" className="bg-white text-black">
                              {t(
                                `+ RESTORE FROM "${favoriteFolderObj?.name || "FAVORITE FOLDER"}"...`,
                                `+ 「${favoriteFolderObj?.name || "お気に入りフォルダー"}」から枠へ戻す...`
                              )}
                            </option>
                            {unslottedFavFolderDatasets.map((ds) => (
                              <option
                                key={ds.id}
                                value={ds.id}
                                className="bg-white text-black font-normal"
                              >
                                {ds.name} ({datasetCounts[ds.id] || 0})
                              </option>
                            ))}
                          </select>
                        )}
                      </>
                    ) : (
                      <div className="text-[9px] text-text-muted text-center py-0.5">
                        {t(
                          `Max ${MAX_FAVORITE_SLOTS} slots registered (unslot to add).`,
                          `最大${MAX_FAVORITE_SLOTS}枠まで登録済み（枠から外すと追加可）`
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="px-2.5 py-2 border-t border-panel-border bg-root-bg/50 flex items-center justify-between gap-2">
                  {!isEditingFavSlots &&
                  !isCreatingFavSlot &&
                  favoriteDatasetIds.length < MAX_FAVORITE_SLOTS ? (
                    <button
                      type="button"
                      onClick={() => {
                        setNewFavSlotName(getSuggestedFavSlotName());
                        setIsCreatingFavSlot(true);
                      }}
                      className="px-1.5 py-0.5 text-[9px] font-bold border border-panel-border hover:border-accent text-text-secondary hover:text-accent rounded-xs cursor-pointer transition-colors flex items-center gap-0.5 shrink-0"
                      title={t("Create new favorite slot", "新しいお気に入り枠を作成")}
                    >
                      <Plus size={9} />
                      <span>{t("NEW", "新規")}</span>
                    </button>
                  ) : (
                    <span className="text-[9px] text-text-muted tabular-nums">
                      {favoriteDatasetIds.length}/{MAX_FAVORITE_SLOTS}
                    </span>
                  )}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setShowBulkFavPicker(null);
                        resetFavPickerEditState();
                      }}
                      className="px-2 py-1 text-[10px] text-text-muted hover:text-text-primary cursor-pointer"
                    >
                      {t("CANCEL", "キャンセル")}
                    </button>
                    {!isEditingFavSlots && (
                      <button
                        type="button"
                        disabled={bulkFavSelectedSlots.size === 0}
                        onClick={() =>
                          handleCopySelectedToFavoriteSlots(Array.from(bulkFavSelectedSlots))
                        }
                        className={cn(
                          "px-2.5 py-1 text-[10px] font-bold border transition-colors cursor-pointer",
                          bulkFavSelectedSlots.size > 0
                            ? "bg-accent text-accent-text border-accent hover:opacity-90"
                            : "border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                        )}
                      >
                        {t("COPY SELECTED", "チェック先へ登録")} ({bulkFavSelectedSlots.size})
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}

      {/* New/Rename Dataset Modal */}
      <AnimatePresence>
        {showNewDatasetModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-panel-border p-6 font-mono w-[440px] shadow-2xl">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-text-primary uppercase flex items-center gap-2 font-bold text-sm">
                  <Layers size={18} className="text-accent" />
                  {editingDatasetId ? t("RENAME DATASET", "データセット名の変更") : t("NEW DATASET", "新規データセットの作成")}
                </h2>
                {!editingDatasetId && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewDatasetModal(false);
                      handleOpenNewCategoryModal(targetCategoryIdForNewDataset);
                    }}
                    className="text-[10px] text-folder-icon hover:underline flex items-center gap-1 cursor-pointer"
                    title={t("Switch to Create Folder", "フォルダー作成に切り替え")}
                  >
                    <FolderPlus size={12} />
                    <span>{t("CREATE FOLDER INSTEAD", "フォルダー作成はこちら")}</span>
                  </button>
                )}
              </div>

              <div className="space-y-4 mb-6">
                <div>
                  <label className="block text-[10px] text-text-muted mb-1 font-bold uppercase">
                    {t("DATASET NAME", "データセット名")}
                  </label>
                  <input
                    autoFocus
                    type="text"
                    value={datasetNameInput}
                    onChange={(e) => setDatasetNameInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && submitDatasetForm()}
                    className="w-full bg-root-bg border border-panel-border text-text-primary px-3 py-2 text-xs font-mono outline-none focus:border-accent"
                    placeholder={t("ENTER DATASET NAME...", "データセット名を入力...")}
                  />
                </div>

                <div>
                  <label className="block text-[10px] text-text-muted mb-1 font-bold uppercase">
                    {t("FOLDER LOCATION", "作成先（所属フォルダー）の選択")}
                  </label>
                  <select
                    value={targetCategoryIdForNewDataset || ""}
                    onChange={(e) => setTargetCategoryIdForNewDataset(e.target.value || null)}
                    className="w-full bg-root-bg border border-panel-border text-text-primary px-3 py-2 text-xs font-mono outline-none focus:border-accent cursor-pointer"
                  >
                    <option value="">📁 {t("ALL IMAGE DATA (ROOT LEVEL)", "ALL IMAGE DATA (ルート / トップ階層)")}</option>
                    {(() => {
                      const renderCategoryOptions = (parentId: string | null = null, depth: number = 0): React.ReactNode => {
                        const subCats = categories.filter((c) => (c.parentId || null) === parentId);
                        return subCats.map((cat) => (
                          <React.Fragment key={cat.id}>
                            <option value={cat.id}>
                              {depth === 0 ? "📁 " : `${"  ".repeat(depth)}└─ 📁 `}{cat.name}
                            </option>
                            {renderCategoryOptions(cat.id, depth + 1)}
                          </React.Fragment>
                        ));
                      };

                      return renderCategoryOptions(null, 0);
                    })()}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => setShowNewDatasetModal(false)}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
                <SolidButton
                  onClick={submitDatasetForm}
                  className="text-accent hover:text-accent"
                >
                  {t("CONFIRM", "確定")}
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* New/Rename Category Modal */}
      <AnimatePresence>
        {showNewCategoryModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-panel-border p-6 font-mono w-[440px] shadow-2xl">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-text-primary uppercase flex items-center gap-2 font-bold text-sm">
                  <Folder size={18} className="text-folder-icon" />
                  {editingCategoryId ? t("RENAME CATEGORY", "フォルダー名の変更") : t("NEW CATEGORY", "新規フォルダーの作成")}
                </h2>
                {!editingCategoryId && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewCategoryModal(false);
                      handleAddDatasetClick(newCategoryParentId);
                    }}
                    className="text-[10px] text-accent hover:underline flex items-center gap-1 cursor-pointer"
                    title={t("Switch to Create Dataset", "データセット作成に切り替え")}
                  >
                    <FilePlus size={12} />
                    <span>{t("CREATE DATASET INSTEAD", "セット作成はこちら")}</span>
                  </button>
                )}
              </div>

              <div className="space-y-4 mb-6">
                <div>
                  <label className="block text-[10px] text-text-muted mb-1 font-bold uppercase">
                    {t("FOLDER NAME", "フォルダー名")}
                  </label>
                  <input
                    autoFocus
                    type="text"
                    value={categoryNameInput}
                    onChange={(e) => setCategoryNameInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && submitCategoryForm()}
                    className="w-full bg-root-bg border border-panel-border text-text-primary px-3 py-2 text-xs font-mono outline-none focus:border-accent"
                    placeholder={t("ENTER CATEGORY NAME...", "フォルダー名を入力...")}
                  />
                </div>

                <div>
                  <label className="block text-[10px] text-text-muted mb-1 font-bold uppercase">
                    {t("LOCATION / PARENT FOLDER", "作成先（親フォルダー）の選択")}
                  </label>
                  <select
                    value={newCategoryParentId || ""}
                    onChange={(e) => setNewCategoryParentId(e.target.value || null)}
                    className="w-full bg-root-bg border border-panel-border text-text-primary px-3 py-2 text-xs font-mono outline-none focus:border-accent cursor-pointer"
                  >
                    <option value="">📁 {t("ALL IMAGE DATA (ROOT LEVEL)", "ALL IMAGE DATA (ルート / トップ階層)")}</option>
                    {(() => {
                      const isDescendant = (catId: string, potentialChildId: string): boolean => {
                        if (catId === potentialChildId) return true;
                        const children = categories.filter((c) => c.parentId === potentialChildId);
                        for (const ch of children) {
                          if (isDescendant(catId, ch.id)) return true;
                        }
                        return false;
                      };

                      const renderCategoryOptions = (parentId: string | null = null, depth: number = 0): React.ReactNode => {
                        const subCats = categories.filter((c) => (c.parentId || null) === parentId);
                        return subCats.map((cat) => {
                          const isSelfOrChild = editingCategoryId && isDescendant(cat.id, editingCategoryId);
                          return (
                            <React.Fragment key={cat.id}>
                              <option value={cat.id} disabled={!!isSelfOrChild}>
                                {depth === 0 ? "📁 " : `${"  ".repeat(depth)}└─ 📁 `}{cat.name}
                              </option>
                              {renderCategoryOptions(cat.id, depth + 1)}
                            </React.Fragment>
                          );
                        });
                      };

                      return renderCategoryOptions(null, 0);
                    })()}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => setShowNewCategoryModal(false)}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
                <SolidButton
                  onClick={submitCategoryForm}
                  className="text-accent hover:text-accent"
                >
                  {t("CONFIRM", "確定")}
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Category Confirmation Modal */}
      <AnimatePresence>
        {showDeleteCategoryModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-red-500/50 p-6 font-mono w-[420px] shadow-[0_0_30px_rgba(239,68,68,0.2)]">
              <h2 className="text-red-500 mb-4 flex items-center gap-2">
                <Trash2 size={20} /> {t("DELETE CATEGORY", "カテゴリーの削除")}
              </h2>
              <p className="text-text-primary text-xs mb-6 leading-relaxed">
                {t(
                  "Are you sure you want to delete this category? Any datasets inside will be moved to the parent level.",
                  "このカテゴリーを削除しますか？含まれるデータセットは親階層（またはルート）に移動されます。"
                )}
              </p>
              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => setShowDeleteCategoryModal(false)}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
                <button
                  onClick={confirmDeleteCategory}
                  className="px-4 py-2 border border-red-500 text-red-500 hover:bg-red-500/10 uppercase transition-colors outline-none"
                >
                  {t("DELETE", "削除")}
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Move Target Selection Modal (For Folder or Dataset) */}
      <AnimatePresence>
        {showMoveItemModal && itemToMove && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-panel-border p-6 font-mono w-[460px] max-h-[85vh] flex flex-col shadow-2xl">
              <h2 className="text-text-primary mb-2 uppercase flex items-center gap-2 text-sm font-bold">
                <FolderOpen size={18} className="text-accent" />
                {itemToMove.type === "category"
                  ? t("MOVE FOLDER TO...", "フォルダーの移動先を選択")
                  : t("MOVE DATASET TO...", "データセットの移動先フォルダーを選択")}
              </h2>
              <p className="text-xs text-text-muted mb-4">
                {t("TARGET: ", "対象: ")}
                <span className="text-text-primary font-bold">{itemToMove.item.name}</span>
              </p>

              <div className="flex-1 overflow-y-auto border border-panel-border bg-root-bg p-2 flex flex-col gap-1 mb-5 max-h-[320px] scrollbar-dark">
                {/* Option 1: Root / Top level */}
                <button
                  type="button"
                  onClick={() => {
                    if (itemToMove.type === "category") {
                      handleMoveCategoryParent(itemToMove.item.id, null);
                    } else {
                      handleMoveDatasetToCategory(itemToMove.item.id, null);
                    }
                    setShowMoveItemModal(false);
                    setItemToMove(null);
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-mono flex items-center justify-between border border-panel-border/50 hover:border-accent hover:bg-accent/15 transition-colors group text-text-primary"
                >
                  <div className="flex items-center gap-2">
                    <Folders size={14} className="text-accent -translate-y-[1px]" />
                    <span className="font-bold">{t("ALL IMAGE DATA (ROOT / UNCLASSIFIED)", "ALL IMAGE DATA (ルート / 未分類)")}</span>
                  </div>
                  <span className="text-[10px] text-accent opacity-0 group-hover:opacity-100 font-bold">
                    {t("SELECT →", "選択 →")}
                  </span>
                </button>

                {/* Option List: Category Tree Nodes */}
                {(() => {
                  // Recursive check for descendants if moving a category
                  const isDescendantCat = (catId: string, potentialChildId: string): boolean => {
                    if (catId === potentialChildId) return true;
                    const children = categories.filter((c) => c.parentId === potentialChildId);
                    for (const ch of children) {
                      if (isDescendantCat(catId, ch.id)) return true;
                    }
                    return false;
                  };

                  const renderTreeOptions = (parentId: string | null, depth: number): React.ReactNode => {
                    const subCats = categories.filter((c) => (c.parentId || null) === parentId);
                    return subCats.map((cat) => {
                      // Disabled if category itself or child of it (to prevent cycle)
                      const isSelfOrChild =
                        itemToMove.type === "category" &&
                        (cat.id === itemToMove.item.id || isDescendantCat(cat.id, itemToMove.item.id));
                      
                      const isCurrentParent =
                        itemToMove.type === "category"
                          ? (itemToMove.item as CategoryRecord).parentId === cat.id
                          : (itemToMove.item as DatasetRecord).categoryId === cat.id;

                      return (
                        <React.Fragment key={cat.id}>
                          <button
                            type="button"
                            disabled={isSelfOrChild || isCurrentParent}
                            onClick={() => {
                              if (itemToMove.type === "category") {
                                handleMoveCategoryParent(itemToMove.item.id, cat.id);
                              } else {
                                handleMoveDatasetToCategory(itemToMove.item.id, cat.id);
                              }
                              setShowMoveItemModal(false);
                              setItemToMove(null);
                            }}
                            style={{ paddingLeft: `${Math.max(12, depth * 16 + 12)}px` }}
                            className={cn(
                              "w-full text-left pr-3 py-2 text-xs font-mono flex items-center justify-between border transition-colors group",
                              isSelfOrChild
                                ? "opacity-30 cursor-not-allowed border-transparent text-text-muted"
                                : isCurrentParent
                                ? "border-accent/40 bg-accent/10 text-accent cursor-default font-bold"
                                : "border-panel-border/30 hover:border-accent hover:bg-accent/15 text-text-primary"
                            )}
                          >
                            <div className="flex items-center gap-2 truncate min-w-0">
                              <Folder size={14} className="text-folder-icon shrink-0" />
                              <span className="truncate">{cat.name}</span>
                              {isCurrentParent && (
                                <span className="text-[9px] text-accent bg-accent/20 px-1 py-0.5 rounded font-mono shrink-0">
                                  {t("CURRENT", "現在位置")}
                                </span>
                              )}
                            </div>
                            {!isSelfOrChild && !isCurrentParent && (
                              <span className="text-[10px] text-accent opacity-0 group-hover:opacity-100 font-bold shrink-0">
                                {t("MOVE HERE →", "ここへ移動 →")}
                              </span>
                            )}
                          </button>
                          {renderTreeOptions(cat.id, depth + 1)}
                        </React.Fragment>
                      );
                    });
                  };

                  return renderTreeOptions(null, 0);
                })()}
              </div>

              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => {
                    setShowMoveItemModal(false);
                    setItemToMove(null);
                  }}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Rename File Modal */}
      <AnimatePresence>
        {showRenameFileModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-panel-border p-6 font-mono w-[400px]">
              <h2 className="text-text-primary mb-4 uppercase">
                RENAME FILE
              </h2>
              <input
                autoFocus
                type="text"
                value={fileNameInput}
                onChange={(e) => setFileNameInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && submitFileRenameForm()}
                className="w-full bg-root-bg border border-panel-border text-text-primary px-3 py-2 mb-6 outline-none focus:border-accent"
                placeholder="ENTER FILE NAME..."
              />
              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => setShowRenameFileModal(false)}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  CANCEL
                </SolidButton>
                <SolidButton
                  onClick={submitFileRenameForm}
                  className="text-accent hover:text-accent"
                >
                  CONFIRM
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>



      {/* Clear All Modal */}
      <AnimatePresence>
        {showClearAllModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-red-500/50 p-6 font-mono w-[400px] shadow-[0_0_30px_rgba(239,68,68,0.2)]">
              <h2 className="text-red-500 mb-4 flex items-center gap-2">
                <Trash2 size={20} /> CLEAR ENTIRE DATABASE
              </h2>
              <p className="text-text-secondary text-sm mb-6 uppercase leading-relaxed">
                Warning: This will delete all datasets and all{" "}
                {totalImagesCount} stored images. This action cannot be undone.
                Are you sure?
              </p>
              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => setShowClearAllModal(false)}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  CANCEL
                </SolidButton>
                <button
                  onClick={confirmClearAll}
                  className="px-4 py-2 border border-red-500 text-red-500 hover:bg-red-500/10  uppercase transition-colors outline-none"
                >
                  CONFIRM CLEAR
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      

      {/* Overwrite Confirmation Modal */}
      <AnimatePresence>
        {overwriteFiles && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-orange-500/50 p-6 font-mono w-[400px] shadow-[0_0_30px_rgba(249,115,22,0.2)]">
              <h2 className="text-orange-500 mb-4 uppercase">
                {t("UPDATE EXISTING FILES", "既存のファイルを更新")}
              </h2>
              <p className="text-text-primary text-xs mb-6 leading-relaxed">
                {t(
                  `${overwriteFiles.files.length} file(s) already exist. Do you want to overwrite and update them?`,
                  `同じ名前の画像が ${overwriteFiles.files.length} 件あります。これらを新しい画像で上書き更新しますか？`
                )}
              </p>
              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => setOverwriteFiles(null)}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
                <SolidButton
                  onClick={confirmOverwrite}
                  className="text-orange-500 hover:text-orange-400 border-orange-900/50"
                >
                  {t("UPDATE", "更新する")}
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Image(s) Modal */}
      <AnimatePresence>
        {showDeleteImageModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-red-500/50 p-6 font-mono w-[400px] shadow-[0_0_30px_rgba(239,68,68,0.2)]">
              <h2 className="text-red-500 mb-4 flex items-center gap-2">
                <Trash2 size={20} /> {imageToDeleteContext === 'selected' ? "DELETE IMAGES" : "DELETE IMAGE"}
              </h2>
              <p className="text-text-secondary text-sm mb-6 uppercase leading-relaxed">
                {language === "JP" 
                  ? "完全に削除してもよろしいですか？この操作は元に戻せません。"
                  : "Are you sure you want to permanently delete? This action cannot be undone."}
              </p>
              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => {
                    setShowDeleteImageModal(false);
                    setImageToDeleteContext(null);
                  }}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
                <SolidButton
                  onClick={() => {
                    if (imageToDeleteContext === 'selected') {
                      executeDeleteSelectedImages();
                    } else if (imageToDeleteContext === 'fullscreen') {
                      performDeleteFullscreenImage();
                    }
                  }}
                  className="bg-red-500/10 text-red-500 hover:text-red-400 hover:bg-red-500/20 border-red-500/30 hover:border-red-500/50"
                >
                  {t("DELETE", "削除する")}
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Delete Dataset Modal */}
      <AnimatePresence>
        {showDeleteDatasetModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-red-500/50 p-6 font-mono w-[400px] shadow-[0_0_30px_rgba(239,68,68,0.2)]">
              <h2 className="text-red-500 mb-4 uppercase">
                DELETE DATASET
              </h2>
              <p className="text-text-primary text-xs mb-6">
                Are you sure you want to delete this dataset? This action cannot be undone.
              </p>
              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => {
                    setShowDeleteDatasetModal(false);
                    setDatasetToDelete(null);
                  }}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  CANCEL
                </SolidButton>
                <SolidButton
                  onClick={confirmDeleteDataset}
                  className="text-red-500 hover:text-red-400 border-red-900/50"
                >
                  DELETE DATASET
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Export Datasets Modal */}
      <AnimatePresence>
        {showExportModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-accent/50 p-6 font-mono w-[480px] max-w-[90vw] shadow-[0_0_30px_rgba(59,130,246,0.2)]">
              <h2 className="text-accent mb-2 flex items-center gap-2 text-sm uppercase">
                <Download size={18} /> {t("EXPORT DATASETS", "データセットのエクスポート")}
              </h2>
              <p className="text-text-secondary text-xs mb-4 leading-relaxed">
                {t(
                  "Select the datasets to backup and export:",
                  "バックアップ（エクスポート）するリストを選択してください："
                )}
              </p>

              <div className="flex items-center justify-between text-[11px] mb-2 px-1">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedExportDatasetIds(datasets.map(d => d.id))}
                    className="text-accent hover:underline"
                  >
                    {t("SELECT ALL", "すべて選択")}
                  </button>
                  <span className="text-text-muted">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedExportDatasetIds([])}
                    className="text-text-muted hover:text-text-primary hover:underline"
                  >
                    {t("DESELECT ALL", "全解除")}
                  </button>
                </div>
                <span className="text-text-secondary font-mono">
                  {selectedExportDatasetIds.length} / {datasets.length} {t("selected", "件選択中")}
                </span>
              </div>

              <div className="max-h-[340px] overflow-y-auto flex flex-col gap-1 pr-1 border border-panel-border/60 p-2 bg-root-bg/40 rounded-[2px] scrollbar-dark mb-6">
                {datasets.map((ds) => {
                  const isChecked = selectedExportDatasetIds.includes(ds.id);
                  const count = datasetCounts[ds.id] || 0;
                  return (
                    <div
                      key={ds.id}
                      onClick={() => {
                        setSelectedExportDatasetIds(prev =>
                          isChecked ? prev.filter(id => id !== ds.id) : [...prev, ds.id]
                        );
                      }}
                      className={cn(
                        "flex items-center justify-between px-3 py-2 text-xs font-mono cursor-pointer border rounded-[2px] transition-colors select-none",
                        isChecked
                          ? "bg-accent/10 border-accent/50 text-text-primary"
                          : "border-transparent text-text-muted hover:bg-panel-border/30 hover:text-text-primary"
                      )}
                    >
                      <div className="flex items-center gap-2.5 truncate min-w-0 pr-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}} // handled by parent onClick
                          className="accent-accent cursor-pointer"
                        />
                        <span className="truncate">{ds.name}</span>
                      </div>
                      <span className="text-[10px] font-mono text-text-muted shrink-0">
                        {count} {t("images", "枚")}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-3">
                <SolidButton
                  onClick={() => setShowExportModal(false)}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
                <SolidButton
                  onClick={() => {
                    if (selectedExportDatasetIds.length === 0) return;
                    setShowExportModal(false);
                    handleExportDatasets(selectedExportDatasetIds);
                  }}
                  disabled={selectedExportDatasetIds.length === 0}
                  className={cn(
                    "text-accent hover:text-accent border-accent/50",
                    selectedExportDatasetIds.length === 0 && "opacity-40 cursor-not-allowed"
                  )}
                >
                  {t(
                    `EXPORT (${selectedExportDatasetIds.length})`,
                    `エクスポート (${selectedExportDatasetIds.length}件)`
                  )}
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Category Appearance Modal (Color & Icon) */}
      <AnimatePresence>
        {colorCategoryModalTarget && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[110] bg-root-bg/80 flex items-center justify-center p-8 backdrop-blur-sm"
          >
            <div className="bg-panel-bg border border-accent/50 p-6 font-mono w-[460px] max-w-[92vw] shadow-[0_0_30px_rgba(59,130,246,0.2)]">
              <h2 className="text-accent mb-2 flex items-center gap-2 text-sm uppercase font-bold">
                <Palette size={18} /> {t("SET FOLDER APPEARANCE", "フォルダーの外観設定")}
              </h2>
              <p className="text-text-secondary text-xs mb-4 leading-relaxed">
                {t(
                  `Customize icon variation and color for folder "${colorCategoryModalTarget.name}":`,
                  `フォルダー「${colorCategoryModalTarget.name}」の表示アイコンと個別カラーを設定します：`
                )}
              </p>

              {/* 1. Folder Icon Variation Selector */}
              <div className="mb-5 border-b border-panel-border/60 pb-4">
                <span className="block text-[11px] font-mono text-text-muted mb-2 font-bold uppercase tracking-wider">
                  {t("FOLDER ICON VARIATION", "フォルダーアイコンの種類")}:
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {FOLDER_ICON_OPTIONS.map((opt) => {
                    const isSelected = categoryIconInput === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCategoryIconInput(opt.id)}
                        className={cn(
                          "flex items-center gap-2 p-2 border text-xs font-mono transition-all rounded-[2px] cursor-pointer text-left select-none",
                          isSelected
                            ? "bg-accent/20 border-accent text-accent font-bold ring-1 ring-accent"
                            : "bg-root-bg/40 border-panel-border/80 text-text-secondary hover:text-text-primary hover:border-text-muted"
                        )}
                      >
                        <FolderIconComponent
                          iconType={opt.id}
                          size={16}
                          style={{ color: colorCategoryInput || undefined }}
                          className="shrink-0"
                        />
                        <span className="truncate text-[10px]">{language === "JP" ? opt.labelJp : opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Folder Color Selector */}
              <div className="flex flex-col gap-3 mb-6">
                <span className="block text-[11px] font-mono text-text-muted font-bold uppercase tracking-wider">
                  {t("FOLDER ICON COLOR", "アイコンの個別カラー")}:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { name: "アンバー", hex: "#fbbf24" },
                    { name: "スカイ", hex: "#38bdf8" },
                    { name: "ブルー", hex: "#3b82f6" },
                    { name: "エメラルド", hex: "#10b981" },
                    { name: "ローズ", hex: "#f43f5e" },
                    { name: "パープル", hex: "#a855f7" },
                    { name: "シルバー", hex: "#9ca3af" },
                    { name: "ホワイト", hex: "#ffffff" },
                    { name: "シアン", hex: "#06b6d4" },
                    { name: "ピンク", hex: "#ec4899" },
                  ].map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setColorCategoryInput(c.hex)}
                      title={c.name}
                      className={cn(
                        "w-6 h-6 rounded border transition-transform flex items-center justify-center cursor-pointer hover:scale-110",
                        colorCategoryInput.toLowerCase() === c.hex.toLowerCase()
                          ? "border-text-primary ring-2 ring-accent ring-offset-1 scale-105"
                          : "border-black/30"
                      )}
                      style={{ backgroundColor: c.hex }}
                    >
                      {colorCategoryInput.toLowerCase() === c.hex.toLowerCase() && (
                        <Check size={12} className="text-black drop-shadow-xs" />
                      )}
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between border-t border-panel-border/60 pt-3">
                  <label className="flex items-center gap-2 text-xs text-text-muted cursor-pointer">
                    <span>{t("Custom Color", "カスタムカラー")}:</span>
                    <input
                      type="color"
                      value={colorCategoryInput || "#fbbf24"}
                      onChange={(e) => setColorCategoryInput(e.target.value)}
                      className="w-6 h-6 border-0 bg-transparent cursor-pointer p-0"
                    />
                    <span className="font-mono text-[11px] text-text-primary uppercase">{colorCategoryInput || "THEME"}</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setColorCategoryInput("");
                    }}
                    className={cn(
                      "px-2 py-1 text-[10px] border transition-colors",
                      !colorCategoryInput
                        ? "bg-accent/20 border-accent text-accent font-bold"
                        : "border-panel-border text-text-muted hover:text-text-primary"
                    )}
                  >
                    {t("Clear (Use Theme)", "標準色に戻す")}
                  </button>
                </div>
              </div>

              <div className="flex justify-end gap-3 border-t border-panel-border/60 pt-4">
                <SolidButton
                  onClick={() => setColorCategoryModalTarget(null)}
                  className="bg-transparent border-transparent text-text-secondary hover:text-text-primary shadow-none"
                >
                  {t("CANCEL", "キャンセル")}
                </SolidButton>
                <SolidButton
                  onClick={async () => {
                    if (colorCategoryModalTarget) {
                      await updateCategoryColor(colorCategoryModalTarget.id, colorCategoryInput || null);
                      await updateCategoryIcon(
                        colorCategoryModalTarget.id,
                        categoryIconInput === "folder" ? null : categoryIconInput
                      );
                      const updatedCats = await getAllCategories();
                      setCategories(updatedCats);
                      setColorCategoryModalTarget(null);
                    }
                  }}
                  className="text-accent hover:text-accent border-accent/50"
                >
                  {t("SAVE SETTINGS", "設定を保存")}
                </SolidButton>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Stock Drawer / Modal */}
      <AnimatePresence>
        {isQuickStockDrawerOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[120] bg-root-bg/70 backdrop-blur-xs flex items-center justify-center p-4"
            onClick={() => setIsQuickStockDrawerOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, y: 10 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 10 }}
              transition={{ duration: 0.15 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-panel-bg border border-panel-border w-[520px] max-w-[96vw] max-h-[85vh] flex flex-col font-mono shadow-2xl rounded-xs overflow-hidden"
            >
              {/* DRAWER HEADER */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-panel-border/80 bg-root-bg/60 shrink-0">
                <div className="flex items-center gap-2">
                  <div className="w-5 h-5 rounded-xs bg-panel-bg border border-panel-border flex items-center justify-center">
                    <Zap size={13} className="text-text-secondary" />
                  </div>
                  <span className="text-sm font-bold tracking-wider text-text-primary uppercase">
                    {t("QUICK STOCK", "クイックストック")}
                  </span>
                  <span className="text-[10px] bg-panel-border/40 text-text-muted border border-panel-border px-1.5 py-0.2 rounded-full font-bold">
                    {quickStocks.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsQuickStockDrawerOpen(false)}
                  className="w-7 h-7 flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-white/5 rounded-xs transition-colors cursor-pointer"
                  title="CLOSE"
                >
                  <X size={15} />
                </button>
              </div>

              {/* ACTION BAR */}
              <div className="p-3 border-b border-panel-border/60 bg-panel-bg flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    handleCreateQuickStock();
                  }}
                  className="flex-1 py-2 px-3 bg-panel-bg hover:bg-white/5 text-text-primary border border-panel-border hover:border-accent text-xs font-bold flex items-center justify-center gap-2 rounded-xs transition-all shadow-xs cursor-pointer"
                  title={t("Save current view and scroll position to Quick Stock", "現在の画面表示とスクロール位置をストックに保存")}
                >
                  <Zap size={14} className="text-text-secondary" />
                  <span>{t("+ STORE CURRENT SCROLL POSITION", "+ 現在の閲覧位置をストック保存")}</span>
                </button>

                {/* LIST / TILE MODE TOGGLE */}
                <div className="flex items-center border border-panel-border rounded-xs overflow-hidden bg-root-bg shrink-0">
                  <button
                    type="button"
                    onClick={() => setStockDisplayMode("list")}
                    className={cn(
                      "px-2.5 py-1.5 flex items-center gap-1.5 text-[10px] font-mono transition-colors cursor-pointer",
                      stockDisplayMode === "list"
                        ? "bg-accent text-accent-text font-bold"
                        : "text-text-muted hover:text-text-primary hover:bg-white/5"
                    )}
                    title={t("List view", "リスト表示")}
                  >
                    <List size={12} />
                    <span>LIST</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockDisplayMode("tile")}
                    className={cn(
                      "px-2.5 py-1.5 flex items-center gap-1.5 text-[10px] font-mono transition-colors cursor-pointer",
                      stockDisplayMode === "tile"
                        ? "bg-accent text-accent-text font-bold"
                        : "text-text-muted hover:text-text-primary hover:bg-white/5"
                    )}
                    title={t("Tile view (Compact squares)", "タイル表示（四角いストックマーク）")}
                  >
                    <LayoutGrid size={12} />
                    <span>TILE</span>
                  </button>
                </div>

                {quickStocks.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllQuickStocks}
                    className="px-2.5 py-2 text-text-muted hover:text-red-400 border border-panel-border hover:border-red-400/40 text-[10px] transition-all rounded-xs cursor-pointer"
                    title={t("Clear all quick stocks", "全ストックを削除")}
                  >
                    {t("CLEAR ALL", "全消去")}
                  </button>
                )}
              </div>

              {/* STOCKS LIST CONTAINER */}
              <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-2 min-h-[160px]">
                {quickStocks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-center text-text-muted text-xs gap-2.5 border border-dashed border-panel-border/60 rounded p-6 my-auto">
                    <Zap size={28} className="text-text-muted/40" />
                    <span className="font-bold text-text-primary">{t("NO STOCKS SAVED", "ストックが記録されていません")}</span>
                    <span className="text-[11px] text-text-muted/80 max-w-sm leading-relaxed">
                      {t(
                        "Click '+ STORE CURRENT SCROLL POSITION' or use the 'STOCK POSITION' button on the breadcrumbs bar to save your exact scroll state at mid or bottom. Jump back anytime with 1 click.",
                        "一覧表示中に「+ 現在の閲覧位置をストック保存」またはパンくずバーの「位置をストック」を押すと、中段や下段のスクロール位置を何件でも記録できます。いつでもワンクリックでその場所へ復元できます。"
                      )}
                    </span>
                  </div>
                ) : stockDisplayMode === "tile" ? (
                  /* TILE VIEW: COMPACT SQUARE PINS GRID */
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5 p-1">
                    {quickStocks.map((stk, idx) => {
                      const pct = Math.round(stk.scrollRatio * 100);
                      const isActive = activeStockId === stk.id;
                      return (
                        <button
                          key={stk.id}
                          type="button"
                          onClick={() => {
                            handleRestoreQuickStock(stk);
                            setIsQuickStockDrawerOpen(false);
                          }}
                          className={cn(
                            "group relative aspect-square flex flex-col items-center justify-center rounded-none border-2 transition-all cursor-pointer select-none shadow-xs",
                            isActive
                              ? "border-accent bg-accent/20 ring-1 ring-accent shadow-md"
                              : "border-panel-border bg-root-bg hover:border-accent hover:bg-white/5 hover:shadow-md"
                          )}
                          title={`#${idx + 1} ${stk.name}\n${stk.datasetName || stk.categoryName || "ALL"} • ${pct}% (${new Date(stk.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`}
                        >
                          {/* PIN MARK ICON */}
                          <Pin
                            size={20}
                            className={cn(
                              "transition-transform duration-150 group-hover:scale-115",
                              isActive
                                ? "text-accent fill-accent"
                                : "text-text-primary fill-current opacity-90"
                            )}
                          />

                          {/* TOP-LEFT INDEX */}
                          <span className="absolute top-1 left-1.5 text-[9px] font-mono text-text-muted font-bold leading-none">
                            #{idx + 1}
                          </span>

                          {/* BOTTOM-RIGHT PERCENT / POS */}
                          <span className="absolute bottom-1 right-1 text-[9px] font-mono px-1 py-0.2 rounded-none font-bold leading-none bg-panel-bg/90 text-text-secondary border border-panel-border/60">
                            {pct <= 5 ? "TOP" : pct >= 95 ? "BTM" : `${pct}%`}
                          </span>

                          {/* HOVER DELETE BUTTON */}
                          <span
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteQuickStock(stk.id);
                            }}
                            className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-none bg-red-600 hover:bg-red-500 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 hover:scale-110 transition-all shadow-xs z-10 cursor-pointer"
                            title={t("Delete stock", "ストックを削除")}
                          >
                            <X size={9} />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  /* LIST VIEW */
                  <div className="flex flex-col gap-2">
                    {quickStocks.map((stk, idx) => {
                    const isEditing = editingStockId === stk.id;
                    const pct = Math.round(stk.scrollRatio * 100);
                    const isActive = activeStockId === stk.id;
                    return (
                      <div
                        key={stk.id}
                        className={cn(
                          "group flex flex-col gap-1.5 p-2.5 rounded-none transition-all text-[11px] select-none border",
                          isActive
                            ? "bg-accent/15 border-2 border-accent shadow-xs ring-1 ring-accent/40"
                            : "bg-root-bg/50 hover:bg-root-bg/80 border-panel-border hover:border-accent"
                        )}
                      >
                        {/* TOP ROW: NAME & POSITION BADGE */}
                        <div className="flex items-center justify-between gap-2">
                          {isEditing ? (
                            <input
                              type="text"
                              autoFocus
                              value={editingStockName}
                              onChange={(e) => setEditingStockName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  handleRenameQuickStock(stk.id, editingStockName);
                                  setEditingStockId(null);
                                } else if (e.key === "Escape") {
                                  setEditingStockId(null);
                                }
                              }}
                              onBlur={() => {
                                handleRenameQuickStock(stk.id, editingStockName);
                                setEditingStockId(null);
                              }}
                              className="flex-1 bg-black/50 border border-accent px-1.5 py-0.5 text-text-primary text-[11px] rounded-none outline-none font-mono"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                handleRestoreQuickStock(stk);
                                setIsQuickStockDrawerOpen(false);
                              }}
                              className={cn(
                                "flex-1 text-left font-bold truncate cursor-pointer transition-colors flex items-center gap-1.5 font-mono",
                                isActive ? "text-accent" : "text-text-primary hover:text-accent"
                              )}
                              title={t("Click to jump to this position", "クリックしてこの位置へジャンプ")}
                            >
                              {isActive && (
                                <span className="text-accent font-black text-[10px] leading-none shrink-0 select-none">■</span>
                              )}
                              <span className="truncate">{stk.name}</span>
                            </button>
                          )}
                          <span
                            className={cn(
                              "shrink-0 text-[10px] px-2 py-0.5 rounded-none font-bold uppercase font-mono",
                              isActive
                                ? "bg-accent text-accent-text border border-accent"
                                : pct <= 5
                                ? "bg-panel-border/50 text-text-secondary border border-panel-border"
                                : pct >= 95
                                ? "bg-panel-border/50 text-text-secondary border border-panel-border"
                                : "bg-panel-border/40 text-text-secondary border border-panel-border"
                            )}
                          >
                            {pct <= 5 ? "TOP" : pct >= 95 ? "BTM" : `${pct}%`}
                          </span>
                        </div>

                        {/* BOTTOM ROW: META & ACTIONS */}
                        <div className="flex items-center justify-between text-text-muted text-[10px] pt-0.5">
                          <div className="flex items-center gap-2 truncate">
                            <span className="truncate text-text-secondary font-bold">
                              {stk.datasetName || stk.categoryName || "ALL"}
                            </span>
                            <span className="opacity-40">•</span>
                            <span className="uppercase">{stk.viewMode.replace("grid-", "")}</span>
                            <span className="opacity-40">•</span>
                            <span>{new Date(stk.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {/* MOVE UP */}
                            <button
                              type="button"
                              onClick={(e) => handleMoveQuickStock(stk.id, "up", e)}
                              disabled={idx === 0}
                              className="p-1 hover:text-text-primary disabled:opacity-20 transition-colors cursor-pointer"
                              title={t("Move up in list", "上へ並び替え")}
                            >
                              <ArrowUp size={12} />
                            </button>
                            {/* MOVE DOWN */}
                            <button
                              type="button"
                              onClick={(e) => handleMoveQuickStock(stk.id, "down", e)}
                              disabled={idx === quickStocks.length - 1}
                              className="p-1 hover:text-text-primary disabled:opacity-20 transition-colors cursor-pointer"
                              title={t("Move down in list", "下へ並び替え")}
                            >
                              <ArrowDown size={12} />
                            </button>
                            {/* OVERWRITE */}
                            <button
                              type="button"
                              onClick={(e) => handleUpdateQuickStock(stk.id, e)}
                              className={cn(
                                "p-1 transition-all cursor-pointer rounded-none",
                                isActive
                                  ? "text-accent bg-accent/25 hover:bg-accent hover:text-accent-text border border-accent font-bold"
                                  : "text-text-muted hover:text-accent border border-transparent"
                              )}
                              title={t("Overwrite with current scroll position", "現在の位置で上書き更新")}
                            >
                              <RefreshCw size={12} />
                            </button>
                            {/* RENAME */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingStockId(stk.id);
                                setEditingStockName(stk.name);
                              }}
                              className="p-1 hover:text-text-primary transition-colors cursor-pointer"
                              title={t("Rename stock", "名前を変更")}
                            >
                              <Edit2 size={12} />
                            </button>
                            {/* DELETE */}
                            <button
                              type="button"
                              onClick={(e) => handleDeleteQuickStock(stk.id, e)}
                              className="p-1 hover:text-red-400 transition-colors cursor-pointer"
                              title={t("Delete stock", "削除")}
                            >
                              <X size={12} />
                            </button>
                            {/* JUMP BUTTON */}
                            <button
                              type="button"
                              onClick={() => {
                                handleRestoreQuickStock(stk);
                                setIsQuickStockDrawerOpen(false);
                              }}
                              className={cn(
                                "px-2.5 py-0.5 rounded-none font-bold text-[10px] transition-colors ml-1 cursor-pointer",
                                isActive
                                  ? "bg-accent text-accent-text border border-accent shadow-xs"
                                  : "bg-accent/20 hover:bg-accent text-accent hover:text-accent-text border border-accent/40"
                              )}
                              title={t("Restore this view and jump to scroll position", "この位置へ復元ジャンプ")}
                            >
                              JUMP
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  </div>
                )}
              </div>

              {/* DRAWER FOOTER */}
              <div className="px-4 py-2.5 border-t border-panel-border/80 bg-root-bg/40 flex items-center justify-between text-[10px] text-text-muted shrink-0">
                <span>{t("QUICK STOCK ENGINE", "クイックストック機能")}</span>
                <SolidButton
                  onClick={() => setIsQuickStockDrawerOpen(false)}
                  className="px-3 py-1 text-[10px] bg-transparent border-panel-border text-text-secondary hover:text-text-primary"
                >
                  {t("CLOSE", "閉じる")}
                </SolidButton>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <footer
        className={cn(
          "flex justify-between items-center text-[10px] font-mono text-text-muted uppercase tracking-widest shrink-0 transition-all duration-300",
          isHeaderVisible ? "mt-4 opacity-100" : "h-0 opacity-0 overflow-hidden pointer-events-none mt-0"
        )}
      >
        <span>SYSTEM_READY_</span>
        <div className="flex items-center gap-2">
          <span>ENGINE IDLE</span>
          <button
            type="button"
            onClick={() => window.open(window.location.href, "_blank")}
            className="p-0.5 text-text-muted hover:text-accent transition-colors cursor-pointer flex items-center justify-center"
            title={t("Open in New Tab", "新しいタブで開く")}
          >
            <ExternalLink size={12} />
          </button>
        </div>
      </footer>
    </div>
  );
}
