import { randomUUID } from "node:crypto";
import { closeSync, openSync, renameSync, writeSync } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { LessonError } from "./errors.js";
import { displayFilename } from "./paths.js";
import { MAX_VIDEO_BYTES, MAX_VIDEO_LABEL, VIDEO_CHUNK_BYTES, totalVideoChunks } from "./videoLimits.js";
import {
  MIME_BY_EXT,
  ensureVideoUserDir,
  normalizeVideoTitle,
  videoExtension,
  videoFilePath,
  videoIncomingDir,
  type ParsedVideoUpload
} from "./videoStorage.js";

type UploadMeta = {
  uploadId: string;
  userId: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  chunkSize: number;
  totalChunks: number;
  received: boolean[];
  ext: string;
  createdAt: string;
};

function metaPath(dir: string): string {
  return join(dir, "meta.json");
}

function partPath(dir: string): string {
  return join(dir, "video.part");
}

async function readMeta(userId: string, uploadId: string): Promise<{ dir: string; meta: UploadMeta }> {
  const dir = videoIncomingDir(userId, uploadId);
  let raw: string;
  try {
    raw = await readFile(metaPath(dir), "utf8");
  } catch {
    throw new LessonError("Không tìm thấy phiên tải lên.", 404);
  }

  const meta = JSON.parse(raw) as UploadMeta;
  if (meta.userId !== userId || meta.uploadId !== uploadId) {
    throw new LessonError("Không tìm thấy phiên tải lên.", 404);
  }
  return { dir, meta };
}

async function writeMeta(dir: string, meta: UploadMeta): Promise<void> {
  await writeFile(metaPath(dir), JSON.stringify(meta), "utf8");
}

export async function startVideoUpload(
  userId: string,
  input: { title?: string; filename?: string; byteSize?: number }
) {
  const title = normalizeVideoTitle(input.title ?? "");
  const filename = displayFilename(input.filename ?? "");
  const ext = videoExtension(filename);
  if (!ext) {
    throw new LessonError("Chỉ nhận video MP4, WebM, MOV, M4V, MKV hoặc OGG.");
  }

  const byteSize = Number(input.byteSize);
  if (!Number.isSafeInteger(byteSize) || byteSize <= 0) {
    throw new LessonError("Dung lượng video không hợp lệ.");
  }
  if (byteSize > MAX_VIDEO_BYTES) {
    throw new LessonError(`Video lớn hơn ${MAX_VIDEO_LABEL}.`);
  }

  const uploadId = randomUUID();
  const chunkSize = VIDEO_CHUNK_BYTES;
  const totalChunks = totalVideoChunks(byteSize, chunkSize);
  await ensureVideoUserDir(userId);
  const dir = videoIncomingDir(userId, uploadId);
  await mkdir(dir, { recursive: true });

  const meta: UploadMeta = {
    uploadId,
    userId,
    title,
    originalFilename: filename,
    mimeType: MIME_BY_EXT[ext] ?? "application/octet-stream",
    byteSize,
    chunkSize,
    totalChunks,
    received: Array.from({ length: totalChunks }, () => false),
    ext,
    createdAt: new Date().toISOString()
  };

  // Empty temp file; each chunk is written at its absolute offset.
  await writeFile(partPath(dir), Buffer.alloc(0));
  await writeMeta(dir, meta);

  return {
    uploadId,
    chunkSize,
    totalChunks,
    byteSize
  };
}

export async function writeVideoChunk(
  userId: string,
  uploadId: string,
  chunkIndex: number,
  bytes: Buffer
): Promise<{ receivedChunks: number; totalChunks: number }> {
  const { dir, meta } = await readMeta(userId, uploadId);
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= meta.totalChunks) {
    throw new LessonError("Thứ tự phần tải không hợp lệ.");
  }

  const expected =
    chunkIndex === meta.totalChunks - 1
      ? meta.byteSize - meta.chunkSize * (meta.totalChunks - 1)
      : meta.chunkSize;

  if (bytes.length !== expected) {
    throw new LessonError(`Phần ${chunkIndex + 1} sai dung lượng (cần ${expected} byte).`);
  }

  const offset = chunkIndex * meta.chunkSize;
  const handle = openSync(partPath(dir), "r+");
  try {
    writeSync(handle, bytes, 0, bytes.length, offset);
  } finally {
    closeSync(handle);
  }

  meta.received[chunkIndex] = true;
  await writeMeta(dir, meta);

  return {
    receivedChunks: meta.received.filter(Boolean).length,
    totalChunks: meta.totalChunks
  };
}

export async function completeVideoUpload(userId: string, uploadId: string): Promise<ParsedVideoUpload> {
  const { dir, meta } = await readMeta(userId, uploadId);
  if (meta.received.some((ok) => !ok)) {
    const missing = meta.received.map((ok, index) => (ok ? -1 : index + 1)).filter((n) => n > 0);
    throw new LessonError(`Chưa đủ phần tải lên. Thiếu phần: ${missing.slice(0, 8).join(", ")}${missing.length > 8 ? "…" : ""}`);
  }

  const info = await stat(partPath(dir));
  if (info.size !== meta.byteSize) {
    throw new LessonError("File tải lên chưa đủ dung lượng.");
  }

  const storedName = `${randomUUID()}.${meta.ext}`;
  const absolutePath = videoFilePath(userId, storedName);
  renameSync(partPath(dir), absolutePath);
  await rm(dir, { recursive: true, force: true });

  return {
    title: meta.title,
    originalFilename: meta.originalFilename,
    mimeType: meta.mimeType,
    byteSize: BigInt(meta.byteSize),
    storedName,
    absolutePath
  };
}

export async function abortVideoUpload(userId: string, uploadId: string): Promise<void> {
  const dir = videoIncomingDir(userId, uploadId);
  await rm(dir, { recursive: true, force: true });
}
