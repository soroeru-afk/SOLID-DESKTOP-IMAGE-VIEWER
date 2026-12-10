/**
 * Utility functions for formatting Stable Diffusion prompts
 * (vertical list conversion & weight/parenthesis emphasis adjustments).
 */

/**
 * Splits a prompt string by top-level commas (outside (), [], <>)
 * and formats it as one item per line with trailing commas, matching Prompt Mixer style.
 */
export function convertPromptToVerticalList(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";

  const hadTrailingComma = /,\s*$/.test(trimmed);
  const items: string[] = [];

  let current = "";
  let parenDepth = 0;
  let bracketDepth = 0;
  let angleDepth = 0;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const prev = i > 0 ? trimmed[i - 1] : "";

    if (ch === "\n") {
      // Treat existing line breaks as separators too when converting
      if (parenDepth === 0 && bracketDepth === 0 && angleDepth === 0) {
        const piece = current.trim().replace(/,+$/, "").trim();
        if (piece) items.push(piece);
        current = "";
        continue;
      }
    }

    if (prev !== "\\") {
      if (ch === "(") parenDepth++;
      else if (ch === ")") parenDepth = Math.max(0, parenDepth - 1);
      else if (ch === "[") bracketDepth++;
      else if (ch === "]") bracketDepth = Math.max(0, bracketDepth - 1);
      else if (ch === "<") angleDepth++;
      else if (ch === ">") angleDepth = Math.max(0, angleDepth - 1);
    }

    if (
      ch === "," &&
      parenDepth === 0 &&
      bracketDepth === 0 &&
      angleDepth === 0
    ) {
      const piece = current.trim();
      if (piece) items.push(piece);
      current = "";
    } else {
      current += ch;
    }
  }

  const tail = current.trim().replace(/,+$/, "").trim();
  if (tail) items.push(tail);

  if (items.length === 0) return "";

  return items
    .map((item, idx) => {
      const clean = item.replace(/,+$/, "").trim();
      if (idx < items.length - 1 || hadTrailingComma) {
        return `${clean},`;
      }
      return clean;
    })
    .join("\n");
}

/**
 * Joins a vertical prompt list back into a clean single-paragraph horizontal prompt.
 */
export function convertPromptToHorizontal(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return "";

  const lastEndsWithComma = /,\s*$/.test(lines[lines.length - 1]);

  return lines
    .map((line, idx) => {
      const clean = line.replace(/,+$/, "").trim();
      if (idx < lines.length - 1 || lastEndsWithComma) {
        return `${clean},`;
      }
      return clean;
    })
    .join(" ");
}

/**
 * Detects whether a prompt text looks like a multi-line vertical tag list.
 */
export function isPromptVerticalList(text: string): boolean {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  return lines.length > 1;
}

export type EmphasisAction =
  | "weight_up"
  | "weight_down"
  | "paren_add"
  | "paren_remove"
  | "paren_clear";

function transformSingleToken(token: string, action: EmphasisAction): string {
  const trimmed = token.trim();
  if (!trimmed) return token;

  // Preserve leading/trailing whitespace & trailing comma outside emphasis syntax
  const leadingWs = token.match(/^\s*/)?.[0] ?? "";
  const trailingMatch = token.match(/(\s*,?\s*)$/);
  const trailing = trailingMatch?.[1] ?? "";
  const core = token.slice(leadingWs.length, token.length - trailing.length).trim();
  if (!core) return token;

  let nextCore = core;

  if (action === "paren_add") {
    nextCore = `(${core})`;
  } else if (action === "paren_remove") {
    if (core.startsWith("(") && core.endsWith(")")) {
      // Remove one outer (...) layer; if it had :weight and only 1 layer, unwrap weight too if plain
      const inner = core.slice(1, -1);
      // Check balanced parens inside
      let depth = 0;
      let balanced = true;
      for (let i = 0; i < inner.length; i++) {
        if (inner[i] === "(" && inner[i - 1] !== "\\") depth++;
        else if (inner[i] === ")" && inner[i - 1] !== "\\") {
          depth--;
          if (depth < 0) {
            balanced = false;
            break;
          }
        }
      }
      if (balanced && depth === 0) {
        nextCore = inner.trim();
      }
    }
  } else if (action === "paren_clear") {
    nextCore = stripAllEmphasis(core);
  } else if (action === "weight_up" || action === "weight_down") {
    const delta = action === "weight_up" ? 0.1 : -0.1;
    // Match (content:1.25)
    const weightedMatch = core.match(/^\(([\s\S]+):(\d+(?:\.\d+)?)\)$/);
    if (weightedMatch && isBalancedOuterParen(core)) {
      const inner = weightedMatch[1];
      const currentWeight = parseFloat(weightedMatch[2]);
      const nextWeight = Math.max(
        0.1,
        Math.round((currentWeight + delta) * 100) / 100
      );
      if (Math.abs(nextWeight - 1.0) < 0.001) {
        nextCore = inner;
      } else {
        nextCore = `(${inner}:${formatWeight(nextWeight)})`;
      }
    } else if (core.startsWith("(") && core.endsWith(")") && isBalancedOuterParen(core)) {
      // Implicit (content) in A1111 = 1.1
      const inner = core.slice(1, -1);
      const nextWeight = Math.max(
        0.1,
        Math.round((1.1 + delta) * 100) / 100
      );
      if (Math.abs(nextWeight - 1.0) < 0.001) {
        nextCore = inner;
      } else {
        nextCore = `(${inner}:${formatWeight(nextWeight)})`;
      }
    } else {
      const nextWeight = Math.max(
        0.1,
        Math.round((1.0 + delta) * 100) / 100
      );
      nextCore = `(${core}:${formatWeight(nextWeight)})`;
    }
  }

  return `${leadingWs}${nextCore}${trailing}`;
}

function isBalancedOuterParen(str: string): boolean {
  if (!str.startsWith("(") || !str.endsWith(")")) return false;
  let depth = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === "(" && str[i - 1] !== "\\") depth++;
    else if (str[i] === ")" && str[i - 1] !== "\\") {
      depth--;
      if (depth === 0 && i < str.length - 1) return false;
    }
  }
  return depth === 0;
}

function stripAllEmphasis(str: string): string {
  let current = str.trim();
  let changed = true;
  while (changed) {
    changed = false;
    const weightedMatch = current.match(/^\(([\s\S]+):(\d+(?:\.\d+)?)\)$/);
    if (weightedMatch && isBalancedOuterParen(current)) {
      current = weightedMatch[1].trim();
      changed = true;
      continue;
    }
    if (current.startsWith("(") && current.endsWith(")") && isBalancedOuterParen(current)) {
      current = current.slice(1, -1).trim();
      changed = true;
    }
  }
  return current;
}

function formatWeight(num: number): string {
  return Number(num.toFixed(2)).toString();
}

/**
 * Finds the segment range around `cursor` when no text is selected:
 * - If multi-line, uses the current line (or comma token inside it).
 * - Otherwise, finds the top-level comma-delimited tag containing `cursor`.
 */
function findTargetRangeAtCursor(
  text: string,
  cursor: number
): { start: number; end: number } {
  // Find comma or newline boundaries around cursor (ignoring commas inside (), [], <>)
  let start = 0;
  let end = text.length;

  // Scan from 0 to end tracking bracket depth to locate top-level separators
  const separators: number[] = [-1];
  let p = 0;
  let b = 0;
  let a = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const prev = i > 0 ? text[i - 1] : "";
    if (ch === "\n" && p === 0 && b === 0 && a === 0) {
      separators.push(i);
      continue;
    }
    if (prev !== "\\") {
      if (ch === "(") p++;
      else if (ch === ")") p = Math.max(0, p - 1);
      else if (ch === "[") b++;
      else if (ch === "]") b = Math.max(0, b - 1);
      else if (ch === "<") a++;
      else if (ch === ">") a = Math.max(0, a - 1);
    }
    if (ch === "," && p === 0 && b === 0 && a === 0) {
      separators.push(i);
    }
  }
  separators.push(text.length);

  for (let i = 0; i < separators.length - 1; i++) {
    const s = separators[i] + 1;
    const e = separators[i + 1];
    if (cursor >= s && cursor <= e + 1) {
      start = s;
      end = e;
      break;
    }
  }

  return { start, end };
}

/**
 * Applies an emphasis action to either the selected range in `text`,
 * or if collapsed (`selStart === selEnd`), to the tag/line at the cursor.
 * For `paren_clear` when no text is selected and cursor is at 0 with no tag weighted,
 * still applies to the tag at cursor (or full text if cursor isn't meaningful).
 */
export function applyEmphasisAction(
  text: string,
  selStart: number,
  selEnd: number,
  action: EmphasisAction
): { nextText: string; nextSelStart: number; nextSelEnd: number } {
  if (!text) {
    return { nextText: text, nextSelStart: 0, nextSelEnd: 0 };
  }

  let start = selStart;
  let end = selEnd;

  if (start === end) {
    const range = findTargetRangeAtCursor(text, start);
    start = range.start;
    end = range.end;
  }

  const targetSlice = text.slice(start, end);
  if (!targetSlice.trim()) {
    return { nextText: text, nextSelStart: selStart, nextSelEnd: selEnd };
  }

  const transformed = transformSingleToken(targetSlice, action);
  const nextText = text.slice(0, start) + transformed + text.slice(end);

  // Keep the transformed core selected so user can tap +0.1 / -0.1 repeatedly!
  const leadWsLen = transformed.match(/^\s*/)?.[0].length ?? 0;
  const trailLen = transformed.match(/(\s*,?\s*)$/)?.[1].length ?? 0;
  const nextSelStart = start + leadWsLen;
  const nextSelEnd = Math.max(nextSelStart, start + transformed.length - trailLen);

  return { nextText, nextSelStart, nextSelEnd };
}

export interface PromptTextSegment {
  text: string;
  isEmphasized: boolean;
}

/**
 * Splits prompt text into plain vs balanced `(...)` emphasized segments
 * (handling nested parentheses and skipping escaped `\(` / `\)`).
 */
export function splitEmphasisSegments(text: string): PromptTextSegment[] {
  if (!text) return [];
  const segments: PromptTextSegment[] = [];
  let plainStart = 0;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    const prev = i > 0 ? text[i - 1] : "";

    if (ch === "(" && prev !== "\\") {
      // Scan forward to find matching closing ')'
      let depth = 1;
      let j = i + 1;
      while (j < text.length && depth > 0) {
        const c = text[j];
        const p = text[j - 1];
        if (p !== "\\") {
          if (c === "(") depth++;
          else if (c === ")") depth--;
        }
        j++;
      }

      if (depth === 0) {
        if (i > plainStart) {
          segments.push({ text: text.slice(plainStart, i), isEmphasized: false });
        }
        segments.push({ text: text.slice(i, j), isEmphasized: true });
        i = j;
        plainStart = i;
        continue;
      }
    }
    i++;
  }

  if (plainStart < text.length) {
    segments.push({ text: text.slice(plainStart), isEmphasized: false });
  }

  return segments;
}

/**
 * Strips all unescaped balanced `(...)` emphasis wrappers and `:weight` values
 * across the entire prompt string.
 */
export function clearAllEmphasis(text: string): string {
  if (!text) return text;
  let result = "";
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    const prev = i > 0 ? text[i - 1] : "";

    if (ch === "(" && prev !== "\\") {
      let depth = 1;
      let j = i + 1;
      while (j < text.length && depth > 0) {
        const c = text[j];
        const p = text[j - 1];
        if (p !== "\\") {
          if (c === "(") depth++;
          else if (c === ")") depth--;
        }
        j++;
      }

      if (depth === 0) {
        let inner = text.slice(i + 1, j - 1);
        const weightMatch = inner.match(/^([\s\S]*[^\d]):(\d+(?:\.\d+)?)\s*$/);
        if (weightMatch) {
          inner = weightMatch[1];
        }
        result += clearAllEmphasis(inner).trim();
        i = j;
        continue;
      }
    }

    result += ch;
    i++;
  }

  return result;
}


