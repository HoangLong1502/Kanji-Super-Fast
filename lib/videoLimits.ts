export const MAX_VIDEO_BYTES = 8 * 1024 * 1024 * 1024;
export const MAX_VIDEO_LABEL = "8GB";
export const MAX_VIDEO_TITLE = 120;
/** Keep under Next.js middleware body clone limit so large videos do not stall. */
export const VIDEO_CHUNK_BYTES = 4 * 1024 * 1024;

const UNITS = ["KB", "MB", "GB", "TB"];

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }

  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }

  const digits = value >= 10 || Number.isInteger(value) ? 0 : 1;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}

export function totalVideoChunks(byteSize: number, chunkSize = VIDEO_CHUNK_BYTES): number {
  if (!Number.isFinite(byteSize) || byteSize <= 0) {
    return 0;
  }
  return Math.ceil(byteSize / chunkSize);
}
