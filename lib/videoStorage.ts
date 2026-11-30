import { mkdir, rm } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { LessonError } from "./errors.js";
import { MAX_VIDEO_TITLE } from "./videoLimits.js";

const VIDEO_ROOT = resolve(process.cwd(), "data", "videos");
const EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "mkv", "ogg"]);

export const MIME_BY_EXT: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  ogg: "video/ogg"
};

export type ParsedVideoUpload = {
  title: string;
  originalFilename: string;
  mimeType: string;
  byteSize: bigint;
  storedName: string;
  absolutePath: string;
};

export type ByteRange = { start: number; end: number };

export function videoRoot(): string {
  return VIDEO_ROOT;
}

export function videoExtension(filename: string): string | null {
  const base = filename.replace(/\\/g, "/").split("/").pop() ?? "";
  const match = /\.([a-z0-9]+)$/i.exec(base);
  const ext = match?.[1]?.toLowerCase() ?? "";
  return EXTENSIONS.has(ext) ? ext : null;
}

export function normalizeVideoTitle(value: string): string {
  const title = value.trim().replace(/\s+/g, " ");
  if (!title) {
    throw new LessonError("Hãy ghi tiêu đề cho video.");
  }
  if (title.length > MAX_VIDEO_TITLE) {
    throw new LessonError(`Tiêu đề tối đa ${MAX_VIDEO_TITLE} ký tự.`);
  }
  return title;
}

/** Single byte range. Returns null when the range cannot be satisfied. */
export function parseByteRange(header: string, size: number): ByteRange | null {
  if (!Number.isFinite(size) || size <= 0) {
    return null;
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim());
  if (!match || (match[1] === "" && match[2] === "")) {
    return null;
  }

  let start: number;
  let end: number;
  if (match[1] === "") {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      return null;
    }
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] === "" ? size - 1 : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return null;
    }
    end = Math.min(end, size - 1);
  }

  if (start < 0 || start >= size || start > end) {
    return null;
  }

  return { start, end };
}

function assertInsideRoot(path: string): string {
  const rel = relative(VIDEO_ROOT, path);
  if (rel.startsWith(`..${sep}`) || rel === ".." || rel.startsWith("..")) {
    throw new LessonError("Đường dẫn video không hợp lệ.");
  }
  return path;
}

export function assertUserId(userId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(userId)) {
    throw new LessonError("Người dùng không hợp lệ.");
  }
  return userId;
}

export function videoFilePath(userId: string, storedName: string): string {
  assertUserId(userId);
  if (!/^[a-zA-Z0-9_-]{1,80}\.(mp4|webm|mov|m4v|mkv|ogg)$/.test(storedName)) {
    throw new LessonError("Tên file video không hợp lệ.");
  }
  return assertInsideRoot(resolve(VIDEO_ROOT, userId, storedName));
}

export function videoUserDir(userId: string): string {
  return assertInsideRoot(resolve(VIDEO_ROOT, assertUserId(userId)));
}

export function videoIncomingDir(userId: string, uploadId: string): string {
  if (!/^[a-zA-Z0-9_-]{1,80}$/.test(uploadId)) {
    throw new LessonError("Phiên tải lên không hợp lệ.");
  }
  return assertInsideRoot(resolve(VIDEO_ROOT, assertUserId(userId), "incoming", uploadId));
}

export async function ensureVideoUserDir(userId: string): Promise<string> {
  const dir = videoUserDir(userId);
  await mkdir(dir, { recursive: true });
  return dir;
}

export async function removeVideoFile(userId: string, storedName: string): Promise<void> {
  await rm(videoFilePath(userId, storedName), { force: true });
}
