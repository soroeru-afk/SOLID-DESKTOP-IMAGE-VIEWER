import React, { useEffect, useLayoutEffect, useState, useRef, useCallback, useMemo } from "react";
import {
  FileText,
  Copy,
  Check,
  X,
  GripHorizontal,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  Cpu,
  Image as ImageIcon,
  List,
  AlignLeft,
  Undo2,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import {
  ParsedImagePromptData,
  parseImagePromptMetadata,
} from "../../lib/imagePromptParser";
import {
  EmphasisAction,
  applyEmphasisAction,
  convertPromptToHorizontal,
  convertPromptToVerticalList,
  isPromptVerticalList,
  splitEmphasisSegments,
  clearAllEmphasis,
} from "../../lib/promptFormatUtils";
import { cn } from "../../lib/utils";

interface PromptInspectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  image: {
    id: string;
    name: string;
    size: number;
    type: string;
    width?: number;
    height?: number;
    data: Blob;
  } | null;
  portraitMode?: "off" | "left" | "right";
  formatBytes: (bytes: number) => string;
  t: (en: string, ja: string) => string;
}

type CopyTarget = "positive" | "negative" | "all" | "raw" | null;

const WHITEBOARD_STORAGE_KEY = "promptInspectorWhiteboardMode";
const MODAL_SIZE_STORAGE_KEY = "promptInspectorModalSize";

interface PromptHistoryEntry {
  pos: string;
  neg: string;
}

interface HighlightedPromptTextareaProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (val: string) => void;
  onActivate: () => void;
  onEscape: () => void;
  placeholder: string;
  isWhiteboard: boolean;
  isNegative?: boolean;
}

const HighlightedPromptTextarea: React.FC<HighlightedPromptTextareaProps> = ({
  textareaRef,
  value,
  onChange,
  onActivate,
  onEscape,
  placeholder,
  isWhiteboard,
  isNegative = false,
}) => {
  const backdropRef = useRef<HTMLDivElement>(null);
  const segments = useMemo(() => splitEmphasisSegments(value), [value]);

  const syncScroll = useCallback(() => {
    const ta = textareaRef.current;
    const bd = backdropRef.current;
    if (ta && bd) {
      bd.scrollTop = ta.scrollTop;
      bd.scrollLeft = ta.scrollLeft;
    }
  }, [textareaRef]);

  useEffect(() => {
    syncScroll();
  }, [value, syncScroll]);

  return (
    <div
      className={cn(
        "relative flex-1 min-h-0 overflow-hidden transition-colors",
        isWhiteboard ? "bg-white" : "bg-transparent"
      )}
    >
      {/* Syntax-highlighted backdrop layer (exact same typography/padding/scrollbar gutter) */}
      <div
        ref={backdropRef}
        aria-hidden="true"
        className={cn(
          "absolute inset-0 p-3 overflow-y-auto scrollbar-dark [&::-webkit-scrollbar-thumb]:bg-transparent [&::-webkit-scrollbar-track]:bg-transparent pointer-events-none select-none text-xs leading-relaxed whitespace-pre-wrap break-words font-sans",
          isWhiteboard
            ? "text-[#111111]"
            : isNegative
            ? "text-text-secondary"
            : "text-text-primary"
        )}
      >
        {value ? (
          <>
            {segments.map((seg, idx) =>
              seg.isEmphasized ? (
                <span
                  key={idx}
                  className={isWhiteboard ? "text-[#059669]" : "text-emerald-400"}
                >
                  {seg.text}
                </span>
              ) : (
                <React.Fragment key={idx}>{seg.text}</React.Fragment>
              )
            )}
            {value.endsWith("\n") ? "\u200B" : null}
          </>
        ) : (
          <span
            className={cn(
              "font-mono text-[11px]",
              isWhiteboard ? "text-[#71717a]" : "text-text-muted"
            )}
          >
            {placeholder}
          </span>
        )}
      </div>

      {/* Transparent interactive textarea sitting cleanly on top */}
      <textarea
        ref={textareaRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={syncScroll}
        onFocus={onActivate}
        onPointerDown={onActivate}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onEscape();
          }
        }}
        spellCheck={false}
        style={{
          caretColor: isWhiteboard ? "#111111" : "var(--color-text-primary)",
        }}
        className={cn(
          "relative z-10 w-full h-full p-3 overflow-y-auto scrollbar-dark resize-none outline-none border-0 bg-transparent text-transparent text-xs leading-relaxed font-sans select-text whitespace-pre-wrap break-words",
          isWhiteboard
            ? "selection:bg-sky-500/25"
            : "selection:bg-accent/35"
        )}
      />
    </div>
  );
};

export const PromptInspectorModal: React.FC<PromptInspectorModalProps> = ({
  isOpen,
  onClose,
  image,
  portraitMode = "off",
  formatBytes,
  t,
}) => {
  const [parsed, setParsed] = useState<ParsedImagePromptData | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [copiedTarget, setCopiedTarget] = useState<CopyTarget>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isSidebarHidden, setIsSidebarHidden] = useState(false);

  // Custom resized dimensions (null = default 980x650, persisted across images & sessions)
  const [modalSize, setModalSize] = useState<{ width: number; height: number } | null>(() => {
    try {
      const saved = localStorage.getItem(MODAL_SIZE_STORAGE_KEY);
      if (!saved) return null;
      const parsedSize = JSON.parse(saved);
      if (
        parsedSize &&
        typeof parsedSize.width === "number" &&
        typeof parsedSize.height === "number" &&
        Number.isFinite(parsedSize.width) &&
        Number.isFinite(parsedSize.height) &&
        parsedSize.width >= 320 &&
        parsedSize.height >= 240
      ) {
        return { width: Math.round(parsedSize.width), height: Math.round(parsedSize.height) };
      }
    } catch {
      // ignore storage errors
    }
    return null;
  });

  useEffect(() => {
    try {
      if (modalSize) {
        localStorage.setItem(MODAL_SIZE_STORAGE_KEY, JSON.stringify(modalSize));
      } else {
        localStorage.removeItem(MODAL_SIZE_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }, [modalSize]);

  // Editable/formattable prompt values (synced from parsed metadata per image)
  const [posValue, setPosValue] = useState("");
  const [negValue, setNegValue] = useState("");
  const [history, setHistory] = useState<PromptHistoryEntry[]>([]);
  const [activeField, setActiveField] = useState<"positive" | "negative">("positive");

  const posTextareaRef = useRef<HTMLTextAreaElement>(null);
  const negTextareaRef = useRef<HTMLTextAreaElement>(null);

  const [isWhiteboard, setIsWhiteboard] = useState<boolean>(() => {
    try {
      return localStorage.getItem(WHITEBOARD_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });

  const handleToggleWhiteboard = () => {
    setIsWhiteboard((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(WHITEBOARD_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const wrapperRef = useRef<HTMLDivElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  // Drag position offset from initial center
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const dragOffsetRef = useRef(dragOffset);
  dragOffsetRef.current = dragOffset;

  const isSidebarHiddenRef = useRef(isSidebarHidden);
  isSidebarHiddenRef.current = isSidebarHidden;

  const prevBoxRef = useRef<{ h: number; collapsed: boolean } | null>(null);
  const wasOpenRef = useRef(false);

  const clampOffset = useCallback((x: number, y: number) => {
    const wrapper = wrapperRef.current;
    const modal = modalRef.current;
    if (!wrapper || !modal) return { x, y };
    const wrapW = wrapper.clientWidth;
    const wrapH = wrapper.clientHeight;
    const modalW = modal.offsetWidth;
    const modalH = modal.offsetHeight;
    if (!wrapW || !wrapH || !modalW || !modalH) return { x, y };
    const margin = 12;
    const maxX = Math.max(0, (wrapW - modalW) / 2 - margin);
    const maxY = Math.max(0, (wrapH - modalH) / 2 - margin);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);

  const dragStateRef = useRef<{
    isDragging: boolean;
    didDrag: boolean;
    startClientX: number;
    startClientY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);

  const resizeStateRef = useRef<{
    isResizing: boolean;
    startClientX: number;
    startClientY: number;
    startWidth: number;
    startHeight: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);

  // Reset copied indicator after delay
  const copyTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Re-parse metadata on demand only when open & image changes
  useEffect(() => {
    if (!isOpen || !image) {
      return;
    }
    let cancelled = false;
    setIsParsing(true);
    setCopiedTarget(null);

    parseImagePromptMetadata(image.data, image.width, image.height)
      .then((res) => {
        if (!cancelled) {
          setParsed(res);
          setPosValue(res.positivePrompt || "");
          setNegValue(res.negativePrompt || "");
          setHistory([]);
          setIsParsing(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setParsed({
            hasPromptData: false,
            engine: "None",
            format: image.type?.replace(/^image\//i, "").toUpperCase() || "IMAGE",
            width: image.width,
            height: image.height,
            positivePrompt: "",
            negativePrompt: "",
            rawParameters: "",
            params: [],
          });
          setPosValue("");
          setNegValue("");
          setHistory([]);
          setIsParsing(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, image]);

  // Global pointer listeners for header drag & bottom-right corner resize
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      // 1. Handle bottom-right resize
      const rs = resizeStateRef.current;
      if (rs && rs.isResizing) {
        const rawDx = e.clientX - rs.startClientX;
        const rawDy = e.clientY - rs.startClientY;

        let dx = rawDx;
        let dy = rawDy;
        if (portraitMode === "left") {
          dx = -rawDy;
          dy = rawDx;
        } else if (portraitMode === "right") {
          dx = rawDy;
          dy = -rawDx;
        }

        const wrapper = wrapperRef.current;
        if (!wrapper) return;
        const wrapW = wrapper.clientWidth;
        const wrapH = wrapper.clientHeight;
        const margin = 12;

        // Top-left edge stays pinned while resizing from bottom-right
        const fixedLeft = (wrapW - rs.startWidth) / 2 + rs.startOffsetX;
        const fixedTop = (wrapH - rs.startHeight) / 2 + rs.startOffsetY;

        const minW = Math.min(isSidebarHiddenRef.current ? 460 : 660, wrapW - margin * 2);
        const minH = Math.min(360, wrapH - margin * 2);
        const maxW = Math.max(minW, wrapW - margin - fixedLeft);
        const maxH = Math.max(minH, wrapH - margin - fixedTop);

        const nextW = Math.max(minW, Math.min(maxW, Math.round(rs.startWidth + dx)));
        const nextH = Math.max(minH, Math.min(maxH, Math.round(rs.startHeight + dy)));

        const nextOffsetX = rs.startOffsetX + (nextW - rs.startWidth) / 2;
        const nextOffsetY = rs.startOffsetY + (nextH - rs.startHeight) / 2;

        setModalSize({ width: nextW, height: nextH });
        setDragOffset({ x: nextOffsetX, y: nextOffsetY });
        return;
      }

      // 2. Handle header drag
      const ds = dragStateRef.current;
      if (!ds || !ds.isDragging) return;

      const rawDx = e.clientX - ds.startClientX;
      const rawDy = e.clientY - ds.startClientY;
      if (!ds.didDrag && Math.hypot(rawDx, rawDy) >= 4) {
        ds.didDrag = true;
      }

      if (!ds.didDrag) return;

      let dx = rawDx;
      let dy = rawDy;
      if (portraitMode === "left") {
        dx = -rawDy;
        dy = rawDx;
      } else if (portraitMode === "right") {
        dx = rawDy;
        dy = -rawDx;
      }

      setDragOffset(clampOffset(ds.startOffsetX + dx, ds.startOffsetY + dy));
    };

    const handlePointerUp = () => {
      if (resizeStateRef.current) {
        resizeStateRef.current.isResizing = false;
        resizeStateRef.current = null;
      }
      const ds = dragStateRef.current;
      if (!ds) return;
      const wasClick = !ds.didDrag;
      ds.isDragging = false;
      dragStateRef.current = null;
      if (wasClick) {
        setIsCollapsed((prev) => !prev);
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [portraitMode, clampOffset]);

  // Reset position, sidebar & collapse state when modal closes/opens (preserve resized size), and anchor top edge on collapse/expand
  useLayoutEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      prevBoxRef.current = null;
      setIsCollapsed((c) => (c ? false : c));
      setIsSidebarHidden((s) => (s ? false : s));
      setDragOffset((d) => (d.x === 0 && d.y === 0 ? d : { x: 0, y: 0 }));
      return;
    }

    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      const wrapper = wrapperRef.current;
      if (wrapper) {
        const margin = 24;
        const maxW = Math.max(320, wrapper.clientWidth - margin);
        const maxH = Math.max(240, wrapper.clientHeight - margin);
        setModalSize((prev) => {
          if (!prev) return prev;
          const nw = Math.min(prev.width, maxW);
          const nh = Math.min(prev.height, maxH);
          if (nw === prev.width && nh === prev.height) return prev;
          return { width: nw, height: nh };
        });
      }
      const modal = modalRef.current;
      if (modal) {
        prevBoxRef.current = { h: modal.offsetHeight, collapsed: isCollapsed };
      }
      return;
    }

    const modal = modalRef.current;
    if (!modal) return;
    const newH = modal.offsetHeight;
    const prev = prevBoxRef.current;
    const cur = dragOffsetRef.current;

    if (prev && prev.collapsed !== isCollapsed) {
      const targetY = cur.y + (newH - prev.h) / 2;
      const clamped = clampOffset(cur.x, targetY);
      setDragOffset(clamped);
    } else {
      const clamped = clampOffset(cur.x, cur.y);
      if (clamped.x !== cur.x || clamped.y !== cur.y) {
        setDragOffset(clamped);
      }
    }

    prevBoxRef.current = { h: newH, collapsed: isCollapsed };
  }, [isOpen, isCollapsed, clampOffset]);

  // Re-clamp size & offset on window resize
  useEffect(() => {
    if (!isOpen) return;
    const handleResize = () => {
      const wrapper = wrapperRef.current;
      if (wrapper) {
        const margin = 24;
        const maxW = Math.max(320, wrapper.clientWidth - margin);
        const maxH = Math.max(240, wrapper.clientHeight - margin);
        setModalSize((prev) => {
          if (!prev) return prev;
          const nw = Math.min(prev.width, maxW);
          const nh = Math.min(prev.height, maxH);
          if (nw === prev.width && nh === prev.height) return prev;
          return { width: nw, height: nh };
        });
      }
      setDragOffset((prev) => clampOffset(prev.x, prev.y));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [isOpen, clampOffset]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragStateRef.current = {
      isDragging: true,
      didDrag: false,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startOffsetX: dragOffset.x,
      startOffsetY: dragOffset.y,
    };
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isCollapsed) return;
    const modal = modalRef.current;
    if (!modal) return;
    e.preventDefault();
    e.stopPropagation();
    resizeStateRef.current = {
      isResizing: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startWidth: modal.offsetWidth,
      startHeight: modal.offsetHeight,
      startOffsetX: dragOffsetRef.current.x,
      startOffsetY: dragOffsetRef.current.y,
    };
  };

  const handleCopy = async (text: string, target: CopyTarget) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedTarget(target);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedTarget(null);
    }, 1600);
  };

  const pushHistory = (prevPos: string, prevNeg: string) => {
    setHistory((h) => [...h.slice(-29), { pos: prevPos, neg: prevNeg }]);
  };

  const handleToggleVerticalList = (target: "positive" | "negative") => {
    if (target === "positive") {
      if (!posValue.trim()) return;
      pushHistory(posValue, negValue);
      const next = isPromptVerticalList(posValue)
        ? convertPromptToHorizontal(posValue)
        : convertPromptToVerticalList(posValue);
      setPosValue(next);
    } else {
      if (!negValue.trim()) return;
      pushHistory(posValue, negValue);
      const next = isPromptVerticalList(negValue)
        ? convertPromptToHorizontal(negValue)
        : convertPromptToVerticalList(negValue);
      setNegValue(next);
    }
  };

  const handleEmphasis = (action: EmphasisAction) => {
    const isPos = activeField === "positive";
    const ta = isPos ? posTextareaRef.current : negTextareaRef.current;
    const currentText = isPos ? posValue : negValue;
    if (!currentText.trim()) return;

    const selStart = ta ? ta.selectionStart : 0;
    const selEnd = ta ? ta.selectionEnd : 0;

    const { nextText, nextSelStart, nextSelEnd } = applyEmphasisAction(
      currentText,
      selStart,
      selEnd,
      action
    );

    if (nextText === currentText) return;

    pushHistory(posValue, negValue);
    if (isPos) {
      setPosValue(nextText);
    } else {
      setNegValue(nextText);
    }

    if (ta) {
      requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(nextSelStart, nextSelEnd);
      });
    }
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setPosValue(last.pos);
    setNegValue(last.neg);
  };

  const handleResetPrompts = () => {
    if (!parsed) return;
    const origPos = parsed.positivePrompt || "";
    const origNeg = parsed.negativePrompt || "";
    if (posValue === origPos && negValue === origNeg) return;
    pushHistory(posValue, negValue);
    setPosValue(origPos);
    setNegValue(origNeg);
  };

  const handleClearAllEmphasis = () => {
    const isPos = activeField === "positive";
    const currentText = isPos ? posValue : negValue;
    if (!currentText.trim()) return;
    const cleared = clearAllEmphasis(currentText);
    if (cleared === currentText) return;
    pushHistory(posValue, negValue);
    if (isPos) {
      setPosValue(cleared);
    } else {
      setNegValue(cleared);
    }
  };

  if (!isOpen || !image) return null;

  const isMoved = dragOffset.x !== 0 || dragOffset.y !== 0;
  const origPos = parsed?.positivePrompt || "";
  const origNeg = parsed?.negativePrompt || "";
  const rawText = parsed?.rawParameters || "";
  const isModified = posValue !== origPos || negValue !== origNeg;

  const posIsVertical = isPromptVerticalList(posValue);
  const negIsVertical = isPromptVerticalList(negValue);

  const rawStepsTail = (() => {
    if (!rawText) return "";
    const lines = rawText.split(/\r?\n/);
    const idx = lines.findIndex((l) => /^(?:Steps|Model|Sampler):\s*/i.test(l.trim()));
    if (idx !== -1) {
      return lines.slice(idx).join("\n").trim();
    }
    return "";
  })();

  const allCopyText = (() => {
    if (!posValue && !negValue && !rawText) return "";
    if (posValue || negValue) {
      let out = "";
      if (posValue) out += posValue.trim();
      if (negValue) {
        if (out) out += "\n\n----------------------------------------\n";
        out += `Negative prompt: ${negValue.trim()}`;
      }
      if (rawStepsTail) {
        if (out) out += "\n";
        out += rawStepsTail;
      }
      if (out) return out;
    }
    return rawText;
  })();

  const displayW = parsed?.width || image.width;
  const displayH = parsed?.height || image.height;
  const resolutionText = displayW && displayH ? `${displayW} × ${displayH}` : "-";

  const primarySpecs: Array<{ label: string; value: string }> = [];
  if (parsed?.model) primarySpecs.push({ label: "MODEL", value: parsed.model });
  if (parsed?.sampler) primarySpecs.push({ label: "SAMPLER", value: parsed.sampler });
  if (parsed?.scheduleType) primarySpecs.push({ label: "SCHEDULE", value: parsed.scheduleType });
  if (parsed?.steps) primarySpecs.push({ label: "STEPS", value: parsed.steps });
  if (parsed?.cfgScale) primarySpecs.push({ label: "CFG SCALE", value: parsed.cfgScale });
  if (parsed?.seed) primarySpecs.push({ label: "SEED", value: parsed.seed });
  if (parsed?.clipSkip) primarySpecs.push({ label: "CLIP SKIP", value: parsed.clipSkip });
  if (parsed?.vae) primarySpecs.push({ label: "VAE", value: parsed.vae });

  const shownKeys = new Set([
    "model",
    "sampler",
    "schedule type",
    "scheduler",
    "steps",
    "cfg scale",
    "cfgscale",
    "seed",
    "clip skip",
    "vae",
    "size",
  ]);
  const extraParams = (parsed?.params || []).filter(
    (p) => !shownKeys.has(p.key.toLowerCase())
  );

  return (
    <div
      ref={wrapperRef}
      className="absolute inset-0 z-[80] pointer-events-none flex items-center justify-center p-4"
      aria-modal="true"
      role="dialog"
    >
      <div
        ref={modalRef}
        style={{
          transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
          ...(!isCollapsed && modalSize
            ? { width: `${modalSize.width}px`, height: `${modalSize.height}px` }
            : {}),
        }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className={cn(
          "relative pointer-events-auto flex flex-col bg-panel-bg/95 backdrop-blur-md border border-panel-border shadow-[0_18px_50px_rgba(0,0,0,0.75)] font-mono text-text-primary select-none",
          isCollapsed
            ? "w-[460px] max-w-[92%] h-auto"
            : !modalSize
            ? "w-[980px] max-w-[94%] h-[650px] max-h-[86%]"
            : "max-w-[calc(100%-24px)] max-h-[calc(100%-24px)]"
        )}
      >
        {/* Draggable & One-Click Collapsible Modal Header */}
        <div
          onPointerDown={handleHeaderPointerDown}
          title={t(
            "Click to fold/unfold / Drag to move",
            "クリックで折りたたみ切替 / ドラッグで移動"
          )}
          className={cn(
            "flex items-center justify-between px-3 py-2 bg-panel-header cursor-pointer shrink-0",
            !isCollapsed && "border-b border-panel-border"
          )}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 bg-accent shrink-0" />
            <FileText size={14} className="text-text-secondary shrink-0" />
            <span className="text-xs font-bold tracking-wider uppercase truncate">
              PROMPT INSPECTOR
            </span>
            {parsed && (
              <span
                className={cn(
                  "px-1.5 py-0.5 text-[10px] font-bold border uppercase tracking-wider shrink-0",
                  parsed.hasPromptData
                    ? "bg-accent/15 border-accent/40 text-accent"
                    : "bg-root-bg/60 border-panel-border text-text-muted"
                )}
              >
                {parsed.hasPromptData ? parsed.engine : t("NO PROMPT", "プロンプト無し")}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isCollapsed && (
              <>
                <button
                  type="button"
                  onClick={() => setIsSidebarHidden((h) => !h)}
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold border transition-colors cursor-pointer uppercase tracking-wider",
                    isSidebarHidden
                      ? "bg-accent text-accent-text border-accent"
                      : "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text"
                  )}
                  title={
                    isSidebarHidden
                      ? t("Show Model & Details sidebar", "詳細サイドバーを表示")
                      : t("Hide Model & Details sidebar to widen text area", "詳細サイドバーを隠してテキストを広げる")
                  }
                >
                  {isSidebarHidden ? <PanelRightOpen size={11} /> : <PanelRightClose size={11} />}
                  <span>{t("DETAILS", "詳細")}</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleWhiteboard}
                  className={cn(
                    "px-2 py-0.5 text-[10px] font-bold border transition-colors cursor-pointer uppercase tracking-wider",
                    isWhiteboard
                      ? "bg-white text-[#111111] border-[#737373] shadow-xs"
                      : "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text"
                  )}
                  title={t(
                    "Toggle Whiteboard Mode (White background & black text for prompt areas, persists across themes)",
                    "ホワイトボードモード切替（テキスト領域を白背景・黒文字に固定／テーマ切替時も維持）"
                  )}
                >
                  {t("WHITEBOARD", "白背景")}
                </button>
              </>
            )}
            <span className="hidden sm:inline-flex items-center gap-1 text-[10px] text-text-muted mx-0.5">
              <GripHorizontal size={13} />
              <span>DRAG</span>
            </span>
            {(isMoved || modalSize !== null) && (
              <button
                type="button"
                onClick={() => {
                  setModalSize(null);
                  setDragOffset({ x: 0, y: 0 });
                }}
                className="p-1 text-text-muted hover:text-text-primary border border-transparent hover:border-panel-border transition-colors cursor-pointer"
                title={t("Reset position & size to default", "初期サイズ・中央位置に戻す")}
              >
                <RotateCcw size={13} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsCollapsed((c) => !c)}
              className="p-1 text-text-muted hover:text-text-primary border border-transparent hover:border-panel-border transition-colors cursor-pointer"
              title={
                isCollapsed
                  ? t("Expand panel", "展開する")
                  : t("Collapse to header", "ヘッダーのみに折りたたむ")
              }
            >
              {isCollapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-text-muted hover:text-text-primary border border-transparent hover:border-panel-border transition-colors cursor-pointer"
              title={t("Close (Esc)", "閉じる (Esc)")}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Collapsible Body */}
        {!isCollapsed && (
          <>
            {/* Sub-Toolbar: File Summary + Quick Copy Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-root-bg/70 border-b border-panel-border shrink-0">
              <div className="flex items-center gap-2 text-[11px] text-text-secondary min-w-0 truncate">
                <ImageIcon size={13} className="text-text-muted shrink-0" />
                <span className="font-bold text-text-primary truncate max-w-[260px]" title={image.name}>
                  {image.name}
                </span>
                <span className="text-text-muted">|</span>
                <span className="tabular-nums font-bold">{parsed?.format || "-"}</span>
                <span className="tabular-nums text-text-muted">{resolutionText}</span>
                <span className="tabular-nums text-text-muted">{formatBytes(image.size)}</span>
              </div>

              {/* Quick Copy Group */}
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-[10px] text-text-muted tracking-wider flex items-center gap-1 mr-0.5">
                  <Copy size={11} />
                  COPY
                </span>
                <button
                  type="button"
                  disabled={!posValue}
                  onClick={() => handleCopy(posValue, "positive")}
                  className={cn(
                    "px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer",
                    copiedTarget === "positive"
                      ? "bg-accent text-accent-text border-accent"
                      : posValue
                      ? "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text"
                      : "bg-panel-bg border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                  )}
                  title={t("Copy Main / Positive Prompt", "メインプロンプトをコピー")}
                >
                  {copiedTarget === "positive" ? (
                    <span className="inline-flex items-center gap-1">
                      <Check size={11} /> {t("COPIED", "コピー済")}
                    </span>
                  ) : (
                    t("POSITIVE", "メイン")
                  )}
                </button>
                <button
                  type="button"
                  disabled={!negValue}
                  onClick={() => handleCopy(negValue, "negative")}
                  className={cn(
                    "px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer",
                    copiedTarget === "negative"
                      ? "bg-accent text-accent-text border-accent"
                      : negValue
                      ? "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text"
                      : "bg-panel-bg border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                  )}
                  title={t("Copy Negative Prompt", "ネガティブプロンプトをコピー")}
                >
                  {copiedTarget === "negative" ? (
                    <span className="inline-flex items-center gap-1">
                      <Check size={11} /> {t("COPIED", "コピー済")}
                    </span>
                  ) : (
                    t("NEGATIVE", "ネガティブ")
                  )}
                </button>
                <button
                  type="button"
                  disabled={!allCopyText}
                  onClick={() => handleCopy(allCopyText, "all")}
                  className={cn(
                    "px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer",
                    copiedTarget === "all"
                      ? "bg-accent text-accent-text border-accent"
                      : allCopyText
                      ? "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text"
                      : "bg-panel-bg border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                  )}
                  title={t(
                    "Copy all prompts & parameters (with dashed divider above Negative prompt)",
                    "全プロンプト・パラメータをコピー（Negative prompt の上に破線区切り付き）"
                  )}
                >
                  {copiedTarget === "all" ? (
                    <span className="inline-flex items-center gap-1">
                      <Check size={11} /> {t("COPIED", "コピー済")}
                    </span>
                  ) : (
                    t("ALL", "全て")
                  )}
                </button>
              </div>
            </div>

            {/* Main Content Body: Left Expanded Prompts + Optional Right Details Sidebar */}
            <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden">
              {isParsing ? (
                <div className="flex-1 flex items-center justify-center py-10 text-xs text-text-muted">
                  {t("Reading image metadata...", "画像メタデータを解析中...")}
                </div>
              ) : (
                <>
                  {/* LEFT COLUMN: Mixer Mini-Toolbar + Positive & Negative Prompt Areas */}
                  <div className="flex-1 min-w-0 min-h-0 flex flex-col p-3 gap-2.5 md:overflow-hidden">
                    {/* Compact Emphasis & Weight Bar (Prompt Mixer Lite) */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 py-1.5 border border-panel-border bg-panel-header/70 shrink-0">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] text-text-muted font-bold mr-1">
                          {t("EMPHASIS:", "強調倍率:")}
                        </span>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleEmphasis("weight_up")}
                          className="px-2 py-0.5 text-[10px] font-bold border border-btn-border bg-btn-bg text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text transition-colors cursor-pointer tabular-nums"
                          title={t(
                            "Increase weight +0.1 on selected text or tag at cursor",
                            "選択範囲（未選択時はカーソル位置のタグ）の強調倍率を +0.1"
                          )}
                        >
                          +0.1
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleEmphasis("weight_down")}
                          className="px-2 py-0.5 text-[10px] font-bold border border-btn-border bg-btn-bg text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text transition-colors cursor-pointer tabular-nums"
                          title={t(
                            "Decrease weight -0.1 on selected text or tag at cursor",
                            "選択範囲（未選択時はカーソル位置のタグ）の強調倍率を -0.1"
                          )}
                        >
                          -0.1
                        </button>

                        <div className="w-px h-3.5 bg-panel-border mx-1" />

                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleEmphasis("paren_add")}
                          className="px-2 py-0.5 text-[10px] font-bold border border-btn-border bg-btn-bg text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text transition-colors cursor-pointer"
                          title={t("Wrap selection with ( )", "選択範囲を ( ) で囲む")}
                        >
                          +( )
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleEmphasis("paren_remove")}
                          className="px-2 py-0.5 text-[10px] font-bold border border-btn-border bg-btn-bg text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text transition-colors cursor-pointer"
                          title={t("Remove one ( ) layer", "( ) を1段階解除")}
                        >
                          -( )
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => handleEmphasis("paren_clear")}
                          className="px-2 py-0.5 text-[10px] font-bold border border-btn-border bg-btn-bg text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text transition-colors cursor-pointer"
                          title={t("Strip ( ) and weight values from selected line/tag", "選択範囲（またはカーソル行）の ( ) と倍率指定を消去")}
                        >
                          {t("CLEAR ( )", "( ) 消去")}
                        </button>
                        <button
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={handleClearAllEmphasis}
                          className="px-2 py-0.5 text-[10px] font-bold border border-btn-border bg-btn-bg text-btn-text hover:border-red-500/60 hover:text-red-400 transition-colors cursor-pointer"
                          title={t("Strip ALL ( ) and weight values across the entire prompt", "プロンプト全体の ( ) と強調倍率をすべて一括消去")}
                        >
                          {t("ALL CLEAR", "( ) 全消去")}
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <span className="text-[9px] text-text-muted uppercase hidden sm:inline mr-1">
                          {activeField === "positive" ? "TARGET: MAIN" : "TARGET: NEG"}
                        </span>
                        <button
                          type="button"
                          disabled={history.length === 0}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={handleUndo}
                          className={cn(
                            "inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold border transition-colors",
                            history.length > 0
                              ? "border-btn-border bg-btn-bg text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text cursor-pointer"
                              : "border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                          )}
                          title={t("Undo last prompt edit", "直前の編集を元に戻す")}
                        >
                          <Undo2 size={11} />
                          <span>{t("UNDO", "戻す")}</span>
                        </button>
                        {isModified && (
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={handleResetPrompts}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold border border-accent/50 bg-accent/10 text-accent hover:bg-accent/20 transition-colors cursor-pointer"
                            title={t("Restore original image prompt", "元のプロンプトに戻す")}
                          >
                            <RotateCcw size={10} />
                            <span>{t("RESET", "初期値")}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* MAIN / POSITIVE PROMPT */}
                    <div className="flex-[3] min-h-[160px] md:min-h-0 flex flex-col border border-panel-border bg-root-bg/50">
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-panel-header border-b border-panel-border shrink-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-bold tracking-wider uppercase text-text-primary truncate">
                            {t("PROMPT (POSITIVE)", "メインプロンプト (POSITIVE)")}
                          </span>
                          <span className="text-[10px] text-text-muted tabular-nums shrink-0">
                            {posValue.length} CHARS
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!posValue.trim()}
                            onClick={() => handleToggleVerticalList("positive")}
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold border transition-colors",
                              !posValue.trim()
                                ? "border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                                : posIsVertical
                                ? "bg-accent/15 border-accent/50 text-accent hover:bg-accent/25 cursor-pointer"
                                : "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text cursor-pointer"
                            )}
                            title={
                              posIsVertical
                                ? t("Convert back to horizontal text", "横並びに戻す")
                                : t("Split by commas into vertical list", "カンマ区切りで縦リストに変換")
                            }
                          >
                            {posIsVertical ? <AlignLeft size={11} /> : <List size={11} />}
                            <span>
                              {posIsVertical
                                ? t("HORIZONTAL", "横並びに戻す")
                                : t("VERTICAL", "縦リスト")}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={!posValue}
                            onClick={() => handleCopy(posValue, "positive")}
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold border transition-colors cursor-pointer",
                              copiedTarget === "positive"
                                ? "bg-accent text-accent-text border-accent"
                                : posValue
                                ? "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text"
                                : "border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                            )}
                          >
                            {copiedTarget === "positive" ? (
                              <>
                                <Check size={11} />
                                <span>COPIED</span>
                              </>
                            ) : (
                              <>
                                <Copy size={11} />
                                <span>COPY</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                      <HighlightedPromptTextarea
                        textareaRef={posTextareaRef}
                        value={posValue}
                        onChange={setPosValue}
                        onActivate={() => setActiveField("positive")}
                        onEscape={onClose}
                        placeholder={t(
                          "No positive prompt metadata found.",
                          "メインプロンプト情報は見つかりませんでした。"
                        )}
                        isWhiteboard={isWhiteboard}
                      />
                    </div>

                    {/* NEGATIVE PROMPT */}
                    <div className="flex-[2] min-h-[115px] md:min-h-0 flex flex-col border border-panel-border bg-root-bg/50">
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-panel-header border-b border-panel-border shrink-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-bold tracking-wider uppercase text-text-secondary truncate">
                            {t("NEGATIVE PROMPT", "ネガティブプロンプト")}
                          </span>
                          <span className="text-[10px] text-text-muted tabular-nums shrink-0">
                            {negValue.length} CHARS
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!negValue.trim()}
                            onClick={() => handleToggleVerticalList("negative")}
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold border transition-colors",
                              !negValue.trim()
                                ? "border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                                : negIsVertical
                                ? "bg-accent/15 border-accent/50 text-accent hover:bg-accent/25 cursor-pointer"
                                : "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text cursor-pointer"
                            )}
                            title={
                              negIsVertical
                                ? t("Convert back to horizontal text", "横並びに戻す")
                                : t("Split by commas into vertical list", "カンマ区切りで縦リストに変換")
                            }
                          >
                            {negIsVertical ? <AlignLeft size={11} /> : <List size={11} />}
                            <span>
                              {negIsVertical
                                ? t("HORIZONTAL", "横並びに戻す")
                                : t("VERTICAL", "縦リスト")}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={!negValue}
                            onClick={() => handleCopy(negValue, "negative")}
                            className={cn(
                              "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold border transition-colors cursor-pointer",
                              copiedTarget === "negative"
                                ? "bg-accent text-accent-text border-accent"
                                : negValue
                                ? "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text"
                                : "border-panel-border text-text-muted opacity-40 cursor-not-allowed"
                            )}
                          >
                            {copiedTarget === "negative" ? (
                              <>
                                <Check size={11} />
                                <span>COPIED</span>
                              </>
                            ) : (
                              <>
                                <Copy size={11} />
                                <span>COPY</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                      <HighlightedPromptTextarea
                        textareaRef={negTextareaRef}
                        value={negValue}
                        onChange={setNegValue}
                        onActivate={() => setActiveField("negative")}
                        onEscape={onClose}
                        placeholder={t(
                          "No negative prompt metadata.",
                          "ネガティブプロンプトはありません。"
                        )}
                        isWhiteboard={isWhiteboard}
                        isNegative
                      />
                    </div>
                  </div>

                  {/* RIGHT COLUMN: Fixed-width Model, Format, Generation Specs & Raw Data (toggleable) */}
                  {!isSidebarHidden && (
                    <div className="w-full md:w-[320px] lg:w-[340px] shrink-0 min-h-0 border-t md:border-t-0 md:border-l border-panel-border bg-root-bg/35 flex flex-col md:overflow-hidden">
                      <div className="flex items-center justify-between px-3 py-1.5 bg-panel-header border-b border-panel-border shrink-0">
                        <div className="flex items-center gap-1.5">
                          <Cpu size={12} className="text-text-muted" />
                          <span className="text-[11px] font-bold tracking-wider uppercase text-text-secondary">
                            {t("MODEL & IMAGE DETAILS", "モデル・詳細情報")}
                          </span>
                        </div>
                        <span className="text-[10px] text-text-muted truncate max-w-[120px]">
                          {parsed?.format}
                          {parsed?.colorInfo ? ` / ${parsed.colorInfo}` : ""}
                        </span>
                      </div>

                      <div className="flex-1 min-h-0 md:overflow-y-auto scrollbar-dark p-2.5 space-y-2.5">
                        {/* Base File & Image Format Grid */}
                        <div className="grid grid-cols-2 gap-1.5">
                          <div className="px-2 py-1.5 border border-panel-border/70 bg-panel-bg/60">
                            <div className="text-[9px] text-text-muted uppercase">FORMAT</div>
                            <div className="text-[11px] font-bold text-text-primary truncate">
                              {parsed?.format || "-"}
                            </div>
                          </div>
                          <div className="px-2 py-1.5 border border-panel-border/70 bg-panel-bg/60">
                            <div className="text-[9px] text-text-muted uppercase">SIZE (PX)</div>
                            <div className="text-[11px] font-bold text-text-primary tabular-nums truncate">
                              {resolutionText}
                            </div>
                          </div>
                          <div className="px-2 py-1.5 border border-panel-border/70 bg-panel-bg/60">
                            <div className="text-[9px] text-text-muted uppercase">FILE SIZE</div>
                            <div className="text-[11px] font-bold text-text-primary tabular-nums truncate">
                              {formatBytes(image.size)}
                            </div>
                          </div>
                          <div className="px-2 py-1.5 border border-panel-border/70 bg-panel-bg/60">
                            <div className="text-[9px] text-text-muted uppercase">ENGINE</div>
                            <div className="text-[11px] font-bold text-text-primary truncate">
                              {parsed?.hasPromptData ? parsed.engine : "-"}
                            </div>
                          </div>
                        </div>

                        {/* Highlighted Generation Specs */}
                        {primarySpecs.length > 0 && (
                          <div className="grid grid-cols-2 gap-1.5">
                            {primarySpecs.map((spec) => (
                              <div
                                key={spec.label}
                                className={cn(
                                  "px-2 py-1.5 border bg-panel-bg/80 select-text",
                                  spec.label === "MODEL"
                                    ? "col-span-2 border-accent/40"
                                    : "border-panel-border/70"
                                )}
                              >
                                <div className="text-[9px] text-text-muted uppercase">
                                  {spec.label}
                                </div>
                                <div className="text-[11px] font-bold text-text-primary break-all">
                                  {spec.value}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Additional Generation Parameters */}
                        {extraParams.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {extraParams.map((item, idx) => (
                              <div
                                key={`${item.key}-${idx}`}
                                className="px-2 py-1 border border-panel-border/60 bg-panel-bg/50 text-[10px] select-text max-w-full"
                              >
                                <span className="text-text-muted mr-1">{item.key}:</span>
                                <span className="text-text-primary font-medium break-all">
                                  {item.value}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Collapsible Raw Metadata Text */}
                        {rawText && (
                          <div className="border border-panel-border/80 bg-root-bg/40">
                            <div className="flex items-center justify-between px-2 py-1.5 bg-panel-header/60">
                              <button
                                type="button"
                                onClick={() => setShowRaw((s) => !s)}
                                className="flex items-center gap-1 text-[10px] font-bold text-text-secondary hover:text-text-primary cursor-pointer"
                              >
                                {showRaw ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                <span>{t("RAW DATA", "生データ")}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopy(rawText, "raw")}
                                className={cn(
                                  "inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold border transition-colors cursor-pointer",
                                  copiedTarget === "raw"
                                    ? "bg-accent text-accent-text border-accent"
                                    : "bg-btn-bg border-btn-border text-btn-text hover:bg-btn-hover-bg hover:text-btn-hover-text"
                                )}
                              >
                                {copiedTarget === "raw" ? (
                                  <>
                                    <Check size={10} />
                                    <span>COPIED</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={10} />
                                    <span>COPY RAW</span>
                                  </>
                                )}
                              </button>
                            </div>
                            {showRaw && (
                              <pre
                                className={cn(
                                  "p-2 max-h-[160px] overflow-y-auto scrollbar-dark border-t border-panel-border/60 text-[10px] leading-relaxed whitespace-pre-wrap break-all select-text transition-colors",
                                  isWhiteboard
                                    ? "bg-white text-[#18181b]"
                                    : "text-text-muted"
                                )}
                              >
                                {rawText}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Bottom-Right Corner Resize Handle */}
            <div
              onPointerDown={handleResizePointerDown}
              title={t(
                "Drag to resize modal (sidebar width stays fixed)",
                "ドラッグしてサイズ変更（詳細サイドバー幅は固定）"
              )}
              className="absolute bottom-0 right-0 w-4 h-4 z-30 cursor-nwse-resize flex items-end justify-end p-[3px] text-text-muted hover:text-text-primary transition-colors"
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <path d="M9 1L1 9" stroke="currentColor" strokeWidth="1.2" />
                <path d="M9 5L5 9" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
