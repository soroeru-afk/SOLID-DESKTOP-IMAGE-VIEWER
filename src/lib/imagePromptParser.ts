export interface ParsedParamItem {
  key: string;
  value: string;
}

export interface ParsedImagePromptData {
  hasPromptData: boolean;
  engine: string; // e.g. "A1111 / Forge", "ComfyUI", "SwarmUI", "NovelAI", "Metadata", "None"
  format: string; // e.g. "PNG", "JPEG", "WEBP", "GIF", etc.
  colorInfo?: string; // e.g. "8-bit RGBA"
  width?: number;
  height?: number;
  positivePrompt: string;
  negativePrompt: string;
  rawParameters: string;
  model?: string;
  sampler?: string;
  scheduleType?: string;
  steps?: string;
  cfgScale?: string;
  seed?: string;
  clipSkip?: string;
  vae?: string;
  size?: string;
  params: ParsedParamItem[];
  rawChunks?: Record<string, string>;
}

function formatImageType(mimeType: string, bytes?: Uint8Array): string {
  if (bytes && bytes.length >= 12) {
    if (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      return "PNG";
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      return "JPEG";
    }
    if (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    ) {
      return "WEBP";
    }
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
      return "GIF";
    }
  }
  const lower = (mimeType || "").toLowerCase();
  if (lower.includes("png")) return "PNG";
  if (lower.includes("jpeg") || lower.includes("jpg")) return "JPEG";
  if (lower.includes("webp")) return "WEBP";
  if (lower.includes("gif")) return "GIF";
  if (lower.includes("avif")) return "AVIF";
  if (lower.includes("svg")) return "SVG";
  return mimeType ? mimeType.replace(/^image\//i, "").toUpperCase() : "IMAGE";
}

function decodeSmartText(bytes: Uint8Array): string {
  try {
    const utf8 = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return utf8;
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}

async function inflateZlib(compressed: Uint8Array): Promise<string> {
  if (typeof DecompressionStream === "undefined") {
    return "";
  }
  const tryDecompress = async (format: "deflate" | "deflate-raw"): Promise<string> => {
    const copy = new Uint8Array(compressed.byteLength);
    copy.set(compressed);
    const ds = new DecompressionStream(format);
    const stream = new Blob([copy]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return decodeSmartText(new Uint8Array(buf));
  };
  try {
    return await tryDecompress("deflate");
  } catch {
    try {
      return await tryDecompress("deflate-raw");
    } catch {
      return "";
    }
  }
}

async function extractPngChunks(bytes: Uint8Array): Promise<{
  chunks: Record<string, string>;
  width?: number;
  height?: number;
  colorInfo?: string;
}> {
  const chunks: Record<string, string> = {};
  let width: number | undefined;
  let height: number | undefined;
  let colorInfo: string | undefined;

  if (
    bytes.length < 24 ||
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47
  ) {
    return { chunks };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;

  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7]
    );
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > bytes.length) break;

    if (type === "IHDR" && length >= 13) {
      width = view.getUint32(dataStart, false);
      height = view.getUint32(dataStart + 4, false);
      const bitDepth = bytes[dataStart + 8];
      const colorType = bytes[dataStart + 9];
      const colorMap: Record<number, string> = {
        0: "Grayscale",
        2: "RGB",
        3: "Indexed",
        4: "Gray+Alpha",
        6: "RGBA",
      };
      colorInfo = `${bitDepth}-bit ${colorMap[colorType] ?? "Unknown"}`;
    } else if (type === "tEXt") {
      const payload = bytes.subarray(dataStart, dataEnd);
      const sep = payload.indexOf(0);
      if (sep !== -1) {
        const key = decodeSmartText(payload.subarray(0, sep));
        const val = decodeSmartText(payload.subarray(sep + 1));
        if (key && val) chunks[key] = val;
      }
    } else if (type === "zTXt") {
      const payload = bytes.subarray(dataStart, dataEnd);
      const sep = payload.indexOf(0);
      if (sep !== -1 && sep + 2 <= payload.length) {
        const key = decodeSmartText(payload.subarray(0, sep));
        const compressionMethod = payload[sep + 1];
        if (compressionMethod === 0) {
          const val = await inflateZlib(payload.subarray(sep + 2));
          if (key && val) chunks[key] = val;
        }
      }
    } else if (type === "iTXt") {
      const payload = bytes.subarray(dataStart, dataEnd);
      const sep1 = payload.indexOf(0);
      if (sep1 !== -1 && sep1 + 3 <= payload.length) {
        const key = decodeSmartText(payload.subarray(0, sep1));
        const compFlag = payload[sep1 + 1];
        const compMethod = payload[sep1 + 2];
        // skip language tag (null-terminated) & translated keyword (null-terminated)
        const sep2 = payload.indexOf(0, sep1 + 3);
        const sep3 = sep2 !== -1 ? payload.indexOf(0, sep2 + 1) : -1;
        const textStart = sep3 !== -1 ? sep3 + 1 : sep1 + 3;
        if (textStart <= payload.length) {
          const rawText = payload.subarray(textStart);
          const val =
            compFlag === 1 && compMethod === 0
              ? await inflateZlib(rawText)
              : decodeSmartText(rawText);
          if (key && val) chunks[key] = val;
        }
      }
    } else if (type === "IEND") {
      break;
    }

    offset = dataEnd + 4; // skip 4-byte CRC
  }

  return { chunks, width, height, colorInfo };
}

function decodeExifUserComment(raw: Uint8Array, tiffLittleEndian: boolean): string {
  if (raw.length === 0) return "";
  if (raw.length >= 8) {
    const prefix = String.fromCharCode(
      raw[0],
      raw[1],
      raw[2],
      raw[3],
      raw[4],
      raw[5],
      raw[6],
      raw[7]
    );
    const body = raw.subarray(8);
    if (prefix.startsWith("ASCII\0")) {
      return decodeSmartText(body).replace(/\0+$/, "");
    }
    if (prefix.startsWith("UNICODE\0")) {
      // Heuristic: count zero bytes at even vs odd offsets to detect UTF-16BE vs UTF-16LE reliably
      let evenNulls = 0;
      let oddNulls = 0;
      const sampleLen = Math.min(body.length - (body.length % 2), 64);
      for (let i = 0; i < sampleLen; i += 2) {
        if (body[i] === 0) evenNulls++;
        if (body[i + 1] === 0) oddNulls++;
      }
      const encoding =
        evenNulls > oddNulls
          ? "utf-16be"
          : oddNulls > evenNulls
          ? "utf-16le"
          : tiffLittleEndian
          ? "utf-16le"
          : "utf-16be";
      try {
        return new TextDecoder(encoding).decode(body).replace(/\0+$/, "");
      } catch {
        return decodeSmartText(body).replace(/\0+$/, "");
      }
    }
    if (prefix.startsWith("JIS\0")) {
      try {
        return new TextDecoder("shift_jis").decode(body).replace(/\0+$/, "");
      } catch {
        return decodeSmartText(body).replace(/\0+$/, "");
      }
    }
  }
  return decodeSmartText(raw).replace(/\0+$/, "");
}

function parseTiffExif(tiffBytes: Uint8Array): Record<string, string> {
  const result: Record<string, string> = {};
  if (tiffBytes.length < 8) return result;

  const byteOrder = String.fromCharCode(tiffBytes[0], tiffBytes[1]);
  const littleEndian = byteOrder === "II";
  if (!littleEndian && byteOrder !== "MM") return result;

  const view = new DataView(
    tiffBytes.buffer,
    tiffBytes.byteOffset,
    tiffBytes.byteLength
  );
  const magic = view.getUint16(2, littleEndian);
  if (magic !== 42) return result;

  const firstIfdOffset = view.getUint32(4, littleEndian);

  const readIfd = (ifdOffset: number) => {
    if (ifdOffset <= 0 || ifdOffset + 2 > tiffBytes.length) return;
    const count = view.getUint16(ifdOffset, littleEndian);
    let exifIfdPointer: number | null = null;

    for (let i = 0; i < count; i++) {
      const entryOffset = ifdOffset + 2 + i * 12;
      if (entryOffset + 12 > tiffBytes.length) break;
      const tag = view.getUint16(entryOffset, littleEndian);
      const fieldType = view.getUint16(entryOffset + 2, littleEndian);
      const valueCount = view.getUint32(entryOffset + 4, littleEndian);

      const typeSizes: Record<number, number> = {
        1: 1,
        2: 1,
        3: 2,
        4: 4,
        5: 8,
        7: 1,
        9: 4,
        10: 8,
      };
      const unitSize = typeSizes[fieldType] || 1;
      const totalBytes = valueCount * unitSize;

      let valueBytes: Uint8Array | null = null;
      if (totalBytes <= 4) {
        valueBytes = tiffBytes.subarray(entryOffset + 8, entryOffset + 8 + totalBytes);
      } else {
        const valueOffset = view.getUint32(entryOffset + 8, littleEndian);
        if (valueOffset + totalBytes <= tiffBytes.length) {
          valueBytes = tiffBytes.subarray(valueOffset, valueOffset + totalBytes);
        }
      }

      if (tag === 0x8769 && (fieldType === 4 || totalBytes >= 4)) {
        exifIfdPointer = view.getUint32(entryOffset + 8, littleEndian);
      } else if (tag === 0x9286 && valueBytes) {
        const text = decodeExifUserComment(valueBytes, littleEndian).trim();
        if (text) result["UserComment"] = text;
      } else if (tag === 0x010e && valueBytes) {
        const text = decodeSmartText(valueBytes).replace(/\0+$/, "").trim();
        if (text) result["ImageDescription"] = text;
      } else if (tag === 0x0131 && valueBytes) {
        const text = decodeSmartText(valueBytes).replace(/\0+$/, "").trim();
        if (text) result["Software"] = text;
      }
    }

    if (exifIfdPointer !== null) {
      readIfd(exifIfdPointer);
    }
  };

  readIfd(firstIfdOffset);
  return result;
}

function extractXmpUserFields(xmpXml: string): Record<string, string> {
  const out: Record<string, string> = {};
  const descMatch = xmpXml.match(/<dc:description[^>]*>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/i);
  if (descMatch?.[1]) {
    out["XmpDescription"] = descMatch[1]
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .trim();
  }
  const userCommentMatch = xmpXml.match(/<exif:UserComment[^>]*>[\s\S]*?<rdf:li[^>]*>([\s\S]*?)<\/rdf:li>/i);
  if (userCommentMatch?.[1]) {
    out["UserComment"] = userCommentMatch[1]
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .trim();
  }
  return out;
}

function extractJpegMetadata(bytes: Uint8Array): {
  chunks: Record<string, string>;
  width?: number;
  height?: number;
} {
  const chunks: Record<string, string> = {};
  let width: number | undefined;
  let height: number | undefined;
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { chunks };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;

  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }
    const marker = bytes[offset + 1];
    if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }

    const segLength = view.getUint16(offset + 2, false);
    const segStart = offset + 4;
    const segEnd = offset + 2 + segLength;
    if (segLength < 2 || segEnd > bytes.length) break;

    if (marker === 0xe1) {
      const seg = bytes.subarray(segStart, segEnd);
      if (
        seg.length > 6 &&
        seg[0] === 0x45 &&
        seg[1] === 0x78 &&
        seg[2] === 0x69 &&
        seg[3] === 0x66 &&
        seg[4] === 0x00 &&
        seg[5] === 0x00
      ) {
        const exifData = parseTiffExif(seg.subarray(6));
        Object.assign(chunks, exifData);
      } else {
        const headerStr = decodeSmartText(seg.subarray(0, Math.min(32, seg.length)));
        if (headerStr.startsWith("http://ns.adobe.com/xap/1.0/\0")) {
          const xmp = decodeSmartText(seg.subarray(29));
          chunks["XMP"] = xmp;
          Object.assign(chunks, extractXmpUserFields(xmp));
        }
      }
    } else if (marker === 0xfe) {
      const com = decodeSmartText(bytes.subarray(segStart, segEnd)).replace(/\0+$/, "").trim();
      if (com) chunks["Comment"] = com;
    } else if (
      (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) &&
      segEnd - segStart >= 5
    ) {
      height = view.getUint16(segStart + 1, false);
      width = view.getUint16(segStart + 3, false);
    }

    offset = segEnd;
  }

  return { chunks, width, height };
}

function extractWebpMetadata(bytes: Uint8Array): {
  chunks: Record<string, string>;
  width?: number;
  height?: number;
} {
  const chunks: Record<string, string> = {};
  let width: number | undefined;
  let height: number | undefined;
  if (bytes.length < 12) return { chunks };

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;

  while (offset + 8 <= bytes.length) {
    const fourCC = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = dataStart + chunkSize;
    if (dataEnd > bytes.length) break;

    if (fourCC === "EXIF") {
      const payload = bytes.subarray(dataStart, dataEnd);
      const hasExifHeader =
        payload.length > 6 &&
        payload[0] === 0x45 &&
        payload[1] === 0x78 &&
        payload[2] === 0x69 &&
        payload[3] === 0x66 &&
        payload[4] === 0x00 &&
        payload[5] === 0x00;
      const tiffPayload = hasExifHeader ? payload.subarray(6) : payload;
      Object.assign(chunks, parseTiffExif(tiffPayload));
    } else if (fourCC === "XMP ") {
      const xmp = decodeSmartText(bytes.subarray(dataStart, dataEnd));
      chunks["XMP"] = xmp;
      Object.assign(chunks, extractXmpUserFields(xmp));
    } else if (fourCC === "VP8X" && chunkSize >= 10) {
      width =
        1 +
        (bytes[dataStart + 4] |
          (bytes[dataStart + 5] << 8) |
          (bytes[dataStart + 6] << 16));
      height =
        1 +
        (bytes[dataStart + 7] |
          (bytes[dataStart + 8] << 8) |
          (bytes[dataStart + 9] << 16));
    }

    offset = dataEnd + (chunkSize % 2); // RIFF chunks are padded to even length
  }

  return { chunks, width, height };
}

function splitParamPairs(paramBlock: string): ParsedParamItem[] {
  const items: ParsedParamItem[] = [];
  let current = "";
  let inQuotes = false;
  let braceDepth = 0;

  for (let i = 0; i < paramBlock.length; i++) {
    const ch = paramBlock[i];
    if (ch === '"' && paramBlock[i - 1] !== "\\") {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && (ch === "{" || ch === "[")) {
      braceDepth++;
      current += ch;
    } else if (!inQuotes && (ch === "}" || ch === "]")) {
      braceDepth = Math.max(0, braceDepth - 1);
      current += ch;
    } else if (!inQuotes && braceDepth === 0 && (ch === "," || ch === "\n")) {
      const trimmed = current.trim();
      if (trimmed) {
        const colonIdx = trimmed.indexOf(":");
        if (colonIdx !== -1) {
          const key = trimmed.slice(0, colonIdx).trim();
          const val = trimmed
            .slice(colonIdx + 1)
            .trim()
            .replace(/^"(.*)"$/, "$1");
          if (key) items.push({ key, value: val });
        }
      }
      current = "";
    } else {
      current += ch;
    }
  }

  const tail = current.trim();
  if (tail) {
    const colonIdx = tail.indexOf(":");
    if (colonIdx !== -1) {
      const key = tail.slice(0, colonIdx).trim();
      const val = tail
        .slice(colonIdx + 1)
        .trim()
        .replace(/^"(.*)"$/, "$1");
      if (key) items.push({ key, value: val });
    }
  }

  return items;
}

function parseA1111Parameters(
  rawText: string,
  base: Omit<ParsedImagePromptData, "hasPromptData" | "engine" | "positivePrompt" | "negativePrompt" | "rawParameters" | "params">
): ParsedImagePromptData {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  const lines = normalized.split("\n");

  // Find parameter line (usually starts with "Steps: " near the bottom)
  let paramLineIndex = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^\s*Steps:\s*/i.test(lines[i])) {
      paramLineIndex = i;
      break;
    }
  }

  // Fallback check: sometimes lines after Steps: belong to parameters (e.g. Lora hashes or TI hashes wrapped)
  const promptLines = paramLineIndex !== -1 ? lines.slice(0, paramLineIndex) : lines;
  const paramLines = paramLineIndex !== -1 ? lines.slice(paramLineIndex) : [];

  const promptBlock = promptLines.join("\n");
  let positivePrompt = "";
  let negativePrompt = "";

  const negMatch = promptBlock.match(/\n?Negative prompt:\s*/i);
  if (negMatch && negMatch.index !== undefined) {
    positivePrompt = promptBlock.slice(0, negMatch.index).trim();
    negativePrompt = promptBlock
      .slice(negMatch.index + negMatch[0].length)
      .trim();
  } else {
    positivePrompt = promptBlock.trim();
  }

  const paramBlock = paramLines.join("\n").trim();
  const params = paramBlock ? splitParamPairs(paramBlock) : [];

  const findParam = (pattern: RegExp) =>
    params.find((p) => pattern.test(p.key))?.value;

  return {
    ...base,
    hasPromptData: Boolean(positivePrompt || negativePrompt || params.length > 0),
    engine: "A1111 / Forge",
    positivePrompt,
    negativePrompt,
    rawParameters: normalized,
    model: findParam(/^Model$/i),
    sampler: findParam(/^Sampler$/i),
    scheduleType: findParam(/^Schedule type$/i),
    steps: findParam(/^Steps$/i),
    cfgScale: findParam(/^CFG scale$/i),
    seed: findParam(/^Seed$/i),
    clipSkip: findParam(/^Clip skip$/i),
    vae: findParam(/^VAE$/i),
    size: findParam(/^Size$/i),
    params,
  };
}

function parseComfyUiPrompt(
  promptJsonStr: string,
  base: Omit<ParsedImagePromptData, "hasPromptData" | "engine" | "positivePrompt" | "negativePrompt" | "rawParameters" | "params">
): ParsedImagePromptData | null {
  try {
    const graph = JSON.parse(promptJsonStr);
    if (!graph || typeof graph !== "object") return null;

    const nodes = Object.entries(graph) as Array<
      [string, { class_type?: string; inputs?: Record<string, unknown> }]
    >;

    const visited = new Set<string>();
    const collectTextsFromRef = (ref: unknown, depth = 0): string[] => {
      if (depth > 8) return [];
      if (typeof ref === "string") return [ref];
      if (!Array.isArray(ref) || ref.length === 0) return [];
      const nodeId = String(ref[0]);
      if (visited.has(`${nodeId}-${depth}`)) return [];
      visited.add(`${nodeId}-${depth}`);
      const node = graph[nodeId];
      if (!node || typeof node !== "object") return [];
      const inputs = node.inputs || {};
      const cType = String(node.class_type || "");

      const found: string[] = [];
      if (typeof inputs.text === "string" && inputs.text.trim()) {
        found.push(inputs.text.trim());
      } else if (typeof inputs.text_g === "string" || typeof inputs.text_l === "string") {
        const combined = [inputs.text_g, inputs.text_l]
          .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
          .join("\n");
        if (combined) found.push(combined);
      } else if (typeof inputs.string === "string" && inputs.string.trim()) {
        found.push(inputs.string.trim());
      }

      if (found.length === 0) {
        // Follow common conditioning/text chaining inputs
        for (const key of [
          "text",
          "conditioning",
          "conditioning_1",
          "conditioning_2",
          "conditioning_to",
          "conditioning_from",
          "positive",
          "negative",
          "clip_l",
          "t5xxl",
          "string",
        ]) {
          if (inputs[key] !== undefined && Array.isArray(inputs[key])) {
            found.push(...collectTextsFromRef(inputs[key], depth + 1));
          }
        }
      } else if (cType.includes("Concat") || cType.includes("Combine")) {
        for (const key of ["conditioning_1", "conditioning_2", "conditioning_to", "conditioning_from"]) {
          if (Array.isArray(inputs[key])) {
            found.push(...collectTextsFromRef(inputs[key], depth + 1));
          }
        }
      }

      return found;
    };

    const posCandidates: string[] = [];
    const negCandidates: string[] = [];
    let model: string | undefined;
    let sampler: string | undefined;
    let scheduleType: string | undefined;
    let steps: string | undefined;
    let cfgScale: string | undefined;
    let seed: string | undefined;
    const params: ParsedParamItem[] = [];

    for (const [, node] of nodes) {
      const cType = String(node?.class_type || "");
      const inputs = node?.inputs || {};

      if (
        cType.includes("CheckpointLoader") ||
        cType.includes("UNETLoader") ||
        cType === "CheckpointLoaderSimple"
      ) {
        const m = inputs.ckpt_name || inputs.unet_name || inputs.model_name;
        if (typeof m === "string" && !model) {
          model = m;
          params.push({ key: "Model", value: m });
        }
      }

      if (cType.includes("KSampler") || cType === "SamplerCustom") {
        if (inputs.positive !== undefined) {
          posCandidates.push(...collectTextsFromRef(inputs.positive));
        }
        if (inputs.negative !== undefined) {
          negCandidates.push(...collectTextsFromRef(inputs.negative));
        }
        if (inputs.steps !== undefined && !steps) {
          steps = String(inputs.steps);
          params.push({ key: "Steps", value: steps });
        }
        if (inputs.cfg !== undefined && !cfgScale) {
          cfgScale = String(inputs.cfg);
          params.push({ key: "CFG scale", value: cfgScale });
        }
        if (inputs.sampler_name !== undefined && !sampler) {
          sampler = String(inputs.sampler_name);
          params.push({ key: "Sampler", value: sampler });
        }
        if (inputs.scheduler !== undefined && !scheduleType) {
          scheduleType = String(inputs.scheduler);
          params.push({ key: "Scheduler", value: scheduleType });
        }
        const sVal = inputs.seed ?? inputs.noise_seed;
        if (sVal !== undefined && !seed && !Array.isArray(sVal)) {
          seed = String(sVal);
          params.push({ key: "Seed", value: seed });
        }
        if (inputs.denoise !== undefined) {
          params.push({ key: "Denoise", value: String(inputs.denoise) });
        }
      }
    }

    // Fallback: if no KSampler links were matched, gather all CLIPTextEncode text nodes
    if (posCandidates.length === 0 && negCandidates.length === 0) {
      for (const [, node] of nodes) {
        const cType = String(node?.class_type || "");
        const inputs = node?.inputs || {};
        if (cType.includes("CLIPTextEncode") || cType.includes("Text")) {
          if (typeof inputs.text === "string" && inputs.text.trim()) {
            posCandidates.push(inputs.text.trim());
          }
        }
      }
    }

    const uniquePos = Array.from(new Set(posCandidates)).join("\n\n");
    const uniqueNeg = Array.from(new Set(negCandidates)).join("\n\n");

    const combinedRaw = [
      uniquePos,
      uniqueNeg ? `Negative prompt: ${uniqueNeg}` : "",
      params.length > 0 ? params.map((p) => `${p.key}: ${p.value}`).join(", ") : "",
    ]
      .filter(Boolean)
      .join("\n");

    return {
      ...base,
      hasPromptData: Boolean(uniquePos || uniqueNeg || params.length > 0),
      engine: "ComfyUI",
      positivePrompt: uniquePos,
      negativePrompt: uniqueNeg,
      rawParameters: combinedRaw || promptJsonStr,
      model,
      sampler,
      scheduleType,
      steps,
      cfgScale,
      seed,
      params,
    };
  } catch {
    return null;
  }
}

function parseSwarmUiJson(
  jsonStr: string,
  base: Omit<ParsedImagePromptData, "hasPromptData" | "engine" | "positivePrompt" | "negativePrompt" | "rawParameters" | "params">
): ParsedImagePromptData | null {
  try {
    const parsed = JSON.parse(jsonStr);
    const p = parsed?.sui_image_params || parsed;
    if (!p || typeof p !== "object") return null;

    const positivePrompt = typeof p.prompt === "string" ? p.prompt.trim() : "";
    const negativePrompt =
      typeof p.negativeprompt === "string"
        ? p.negativeprompt.trim()
        : typeof p.negative_prompt === "string"
        ? p.negative_prompt.trim()
        : "";

    const params: ParsedParamItem[] = [];
    for (const [k, v] of Object.entries(p)) {
      if (k === "prompt" || k === "negativeprompt" || k === "negative_prompt") continue;
      if (v === null || v === undefined) continue;
      params.push({
        key: k,
        value: typeof v === "object" ? JSON.stringify(v) : String(v),
      });
    }

    return {
      ...base,
      hasPromptData: Boolean(positivePrompt || negativePrompt || params.length > 0),
      engine: "SwarmUI",
      positivePrompt,
      negativePrompt,
      rawParameters: JSON.stringify(parsed, null, 2),
      model: p.model ? String(p.model) : undefined,
      sampler: p.sampler ? String(p.sampler) : undefined,
      scheduleType: p.scheduler ? String(p.scheduler) : undefined,
      steps: p.steps !== undefined ? String(p.steps) : undefined,
      cfgScale: p.cfgscale !== undefined ? String(p.cfgscale) : undefined,
      seed: p.seed !== undefined ? String(p.seed) : undefined,
      params,
    };
  } catch {
    return null;
  }
}

function parseNovelAiMetadata(
  chunks: Record<string, string>,
  base: Omit<ParsedImagePromptData, "hasPromptData" | "engine" | "positivePrompt" | "negativePrompt" | "rawParameters" | "params">
): ParsedImagePromptData | null {
  try {
    const commentJson = chunks["Comment"] ? JSON.parse(chunks["Comment"]) : null;
    if (!commentJson || typeof commentJson !== "object") return null;

    const positivePrompt =
      typeof commentJson.prompt === "string"
        ? commentJson.prompt.trim()
        : (chunks["Description"] || "").trim();
    const negativePrompt =
      typeof commentJson.uc === "string" ? commentJson.uc.trim() : "";

    const params: ParsedParamItem[] = [];
    for (const [k, v] of Object.entries(commentJson)) {
      if (k === "prompt" || k === "uc") continue;
      if (v === null || v === undefined) continue;
      params.push({
        key: k,
        value: typeof v === "object" ? JSON.stringify(v) : String(v),
      });
    }

    return {
      ...base,
      hasPromptData: Boolean(positivePrompt || negativePrompt),
      engine: "NovelAI",
      positivePrompt,
      negativePrompt,
      rawParameters: JSON.stringify(commentJson, null, 2),
      model: chunks["Source"] || chunks["Software"],
      sampler: commentJson.sampler ? String(commentJson.sampler) : undefined,
      steps: commentJson.steps !== undefined ? String(commentJson.steps) : undefined,
      cfgScale: commentJson.scale !== undefined ? String(commentJson.scale) : undefined,
      seed: commentJson.seed !== undefined ? String(commentJson.seed) : undefined,
      params,
    };
  } catch {
    return null;
  }
}

export async function parseImagePromptMetadata(
  blob: Blob,
  knownWidth?: number,
  knownHeight?: number
): Promise<ParsedImagePromptData> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const format = formatImageType(blob.type, bytes);

  let chunks: Record<string, string> = {};
  let width = knownWidth;
  let height = knownHeight;
  let colorInfo: string | undefined;

  if (format === "PNG") {
    const pngRes = await extractPngChunks(bytes);
    chunks = pngRes.chunks;
    width = pngRes.width ?? width;
    height = pngRes.height ?? height;
    colorInfo = pngRes.colorInfo;
  } else if (format === "JPEG") {
    const jpgRes = extractJpegMetadata(bytes);
    chunks = jpgRes.chunks;
    width = jpgRes.width ?? width;
    height = jpgRes.height ?? height;
  } else if (format === "WEBP") {
    const webpRes = extractWebpMetadata(bytes);
    chunks = webpRes.chunks;
    width = webpRes.width ?? width;
    height = webpRes.height ?? height;
  }

  const base = {
    format,
    colorInfo,
    width,
    height,
    rawChunks: chunks,
  };

  // 1. A1111 / Forge / Stability Matrix Inference ("parameters" in PNG or UserComment/ImageDescription in JPEG/WEBP)
  const a1111Candidate =
    chunks["parameters"] ||
    chunks["UserComment"] ||
    chunks["ImageDescription"] ||
    chunks["XmpDescription"] ||
    chunks["Comment"];

  if (a1111Candidate) {
    // Check if it's SwarmUI JSON
    if (a1111Candidate.trim().startsWith("{")) {
      if (a1111Candidate.includes("sui_image_params")) {
        const swarm = parseSwarmUiJson(a1111Candidate, base);
        if (swarm) return swarm;
      }
      if (chunks["Software"]?.includes("NovelAI") || chunks["Source"]?.includes("Stable Diffusion") || chunks["Comment"]?.includes('"uc"')) {
        const nai = parseNovelAiMetadata(chunks, base);
        if (nai) return nai;
      }
      // Check if UserComment holds ComfyUI prompt JSON
      if (a1111Candidate.includes('"class_type"')) {
        const comfy = parseComfyUiPrompt(a1111Candidate, base);
        if (comfy) return comfy;
      }
    }

    // Standard A1111 parameters text
    if (
      chunks["parameters"] ||
      /Steps:\s*\d+/i.test(a1111Candidate) ||
      /Negative prompt:/i.test(a1111Candidate)
    ) {
      return parseA1111Parameters(a1111Candidate, base);
    }
  }

  // 2. SwarmUI explicit chunk
  if (chunks["sui_image_params"]) {
    const swarm = parseSwarmUiJson(chunks["sui_image_params"], base);
    if (swarm) return swarm;
  }

  // 3. NovelAI
  if (chunks["Software"]?.includes("NovelAI") || (chunks["Comment"] && chunks["Comment"].includes('"uc"'))) {
    const nai = parseNovelAiMetadata(chunks, base);
    if (nai) return nai;
  }

  // 4. ComfyUI PNG ("prompt" chunk)
  if (chunks["prompt"]) {
    const comfy = parseComfyUiPrompt(chunks["prompt"], base);
    if (comfy) return comfy;
  }

  // 5. Fallback: if any generic Description/Comment exists
  const fallbackText = chunks["Description"] || chunks["Comment"] || chunks["UserComment"] || "";
  if (fallbackText.trim()) {
    return {
      ...base,
      hasPromptData: true,
      engine: "Metadata",
      positivePrompt: fallbackText.trim(),
      negativePrompt: "",
      rawParameters: fallbackText.trim(),
      params: Object.entries(chunks)
        .filter(([k]) => k !== "XMP")
        .map(([key, value]) => ({ key, value })),
    };
  }

  return {
    ...base,
    hasPromptData: false,
    engine: "None",
    positivePrompt: "",
    negativePrompt: "",
    rawParameters: "",
    params: [],
  };
}
