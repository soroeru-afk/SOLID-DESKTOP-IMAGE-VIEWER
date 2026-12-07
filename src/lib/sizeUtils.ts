export type SizeFilterMode = "ratio" | "pixel";

export interface SizeDimensionMeta {
  width?: number;
  height?: number;
  hasDimensions?: boolean;
}

export interface SizeBucket {
  key: string;
  label: string;
  subLabel: string;
  count: number;
  sampleWidth: number;
  sampleHeight: number;
  aspect: number;
  isUnknown: boolean;
}

const gcd = (a: number, b: number): number => {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
};

// Stable Diffusion / SDXL presets & common standard aspect ratios
const STANDARD_RATIOS: Array<{ rw: number; rh: number; label: string }> = [
  { rw: 1, rh: 1, label: "1:1" },
  { rw: 12, rh: 5, label: "12:5" },
  { rw: 5, rh: 12, label: "5:12" },
  { rw: 21, rh: 9, label: "21:9" },
  { rw: 9, rh: 21, label: "9:21" },
  { rw: 16, rh: 9, label: "16:9" },
  { rw: 9, rh: 16, label: "9:16" },
  { rw: 7, rh: 4, label: "7:4" },
  { rw: 4, rh: 7, label: "4:7" },
  { rw: 3, rh: 2, label: "3:2" },
  { rw: 2, rh: 3, label: "2:3" },
  { rw: 19, rh: 13, label: "19:13" },
  { rw: 13, rh: 19, label: "13:19" },
  { rw: 4, rh: 3, label: "4:3" },
  { rw: 3, rh: 4, label: "3:4" },
  { rw: 9, rh: 7, label: "9:7" },
  { rw: 7, rh: 9, label: "7:9" },
  { rw: 5, rh: 4, label: "5:4" },
  { rw: 4, rh: 5, label: "4:5" },
];

export function getRatioInfo(width: number, height: number): { key: string; label: string; aspect: number } {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const aspect = w / h;

  const divisor = gcd(w, h);
  const rw = w / divisor;
  const rh = h / divisor;

  // Exact simplified ratio for SDXL / clean integer ratios (e.g. 19:13, 16:9, 12:5, 9:7, 7:4, 1:1)
  if (rw <= 24 && rh <= 24) {
    const label = `${rw}:${rh}`;
    return { key: label, label, aspect };
  }

  // Snap nearly-identical aspect ratios (within 1.5%) so arbitrary crops group cleanly without jaggedness
  let bestMatch: { label: string; diff: number } | null = null;
  for (const r of STANDARD_RATIOS) {
    const target = r.rw / r.rh;
    const diff = Math.abs(aspect - target) / target;
    if (diff <= 0.015 && (!bestMatch || diff < bestMatch.diff)) {
      bestMatch = { label: r.label, diff };
    }
  }

  if (bestMatch) {
    return { key: bestMatch.label, label: bestMatch.label, aspect };
  }

  const approx = `${aspect.toFixed(2)}:1`;
  return { key: approx, label: approx, aspect };
}

export function getSizeBucketKey(
  item: SizeDimensionMeta,
  mode: SizeFilterMode
): string {
  const w = item.width;
  const h = item.height;
  const verified = item.hasDimensions !== undefined ? item.hasDimensions : Boolean(w && h);
  if (!verified || !w || !h || w <= 0 || h <= 0) {
    return "unknown";
  }
  if (mode === "pixel") {
    return `${Math.round(w)}x${Math.round(h)}`;
  }
  return getRatioInfo(w, h).key;
}

export function buildSizeBuckets<T extends SizeDimensionMeta>(
  items: T[],
  mode: SizeFilterMode
): SizeBucket[] {
  const map = new Map<
    string,
    {
      key: string;
      label: string;
      count: number;
      sampleWidth: number;
      sampleHeight: number;
      aspect: number;
      isUnknown: boolean;
      pixelCounts: Map<string, number>;
    }
  >();

  for (const item of items) {
    const key = getSizeBucketKey(item, mode);
    const isUnknown = key === "unknown";
    const w = Math.max(1, Math.round(item.width || 1));
    const h = Math.max(1, Math.round(item.height || 1));

    let entry = map.get(key);
    if (!entry) {
      let label = key;
      let aspect = w / h;
      if (isUnknown) {
        label = "UNMEASURED";
        aspect = 0;
      } else if (mode === "pixel") {
        label = `${w}×${h}`;
      } else {
        const info = getRatioInfo(w, h);
        label = info.label;
        aspect = info.aspect;
      }
      entry = {
        key,
        label,
        count: 0,
        sampleWidth: w,
        sampleHeight: h,
        aspect,
        isUnknown,
        pixelCounts: new Map(),
      };
      map.set(key, entry);
    }

    entry.count += 1;
    if (!isUnknown) {
      const pxKey = `${w}×${h}`;
      entry.pixelCounts.set(pxKey, (entry.pixelCounts.get(pxKey) || 0) + 1);
    }
  }

  const buckets: SizeBucket[] = Array.from(map.values()).map((entry) => {
    let subLabel = "";
    if (!entry.isUnknown) {
      if (mode === "ratio") {
        const topPixels = Array.from(entry.pixelCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 2)
          .map(([px]) => px);
        subLabel = topPixels.join(" / ");
        if (entry.pixelCounts.size > 2) {
          subLabel += " ...";
        }
      } else {
        subLabel = getRatioInfo(entry.sampleWidth, entry.sampleHeight).label;
      }
    }

    return {
      key: entry.key,
      label: entry.label,
      subLabel,
      count: entry.count,
      sampleWidth: entry.sampleWidth,
      sampleHeight: entry.sampleHeight,
      aspect: entry.aspect,
      isUnknown: entry.isUnknown,
    };
  });

  // Sort: known buckets first by count descending, then pixel area descending; unknown at end
  buckets.sort((a, b) => {
    if (a.isUnknown && !b.isUnknown) return 1;
    if (!a.isUnknown && b.isUnknown) return -1;
    if (b.count !== a.count) return b.count - a.count;
    return b.sampleWidth * b.sampleHeight - a.sampleWidth * a.sampleHeight;
  });

  return buckets;
}
