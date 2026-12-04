export const WIDE_WORKSPACE_WIDTH = 1100;
export const DEFAULT_SIDEBAR_WIDTH = 224;
export const MIN_SIDEBAR_WIDTH = 192;
const MAX_SIDEBAR_WIDTH = 512;
export const SIDEBAR_STEP = 16;
const MIN_WORKSPACE_WIDTH = 740;

export function clampWidth(width: number): number {
  return Math.round(Math.min(Math.max(width, MIN_SIDEBAR_WIDTH), MAX_SIDEBAR_WIDTH));
}

export function parseWidth(raw: string | null): number {
  const width = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
  return Number.isFinite(width) ? clampWidth(width) : DEFAULT_SIDEBAR_WIDTH;
}

export function widthCap(viewport: number): number {
  return clampWidth(viewport - MIN_WORKSPACE_WIDTH);
}

export function shownWidth(width: number, viewport: number): number {
  return Math.min(width, widthCap(viewport));
}
