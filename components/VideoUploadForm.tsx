"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_VIDEO_BYTES, MAX_VIDEO_LABEL, VIDEO_CHUNK_BYTES, formatBytes } from "../lib/videoLimits";

export function VideoUploadForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError("Hãy ghi tiêu đề cho video.");
      return;
    }
    if (cleanTitle.length > 120) {
      setError("Tiêu đề tối đa 120 ký tự.");
      return;
    }
    if (!file) {
      setError("Hãy chọn một file video.");
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setError(`Video lớn hơn ${MAX_VIDEO_LABEL}.`);
      return;
    }

    setBusy(true);
    setError("");
    setProgress(0);
    setStatus("Đang chuẩn bị tải lên…");

    let uploadId = "";
    try {
      const session = await startSession({
        title: cleanTitle,
        filename: file.name,
        byteSize: file.size
      });
      uploadId = session.uploadId;
      const payload = await uploadFileInChunks(file, session, (next) => {
        setProgress(next.percent);
        setStatus(next.status);
      });
      setProgress(100);
      setStatus("Đã lưu. Đang mở trình phát…");
      router.push(`/videos/${payload.id}`);
      router.refresh();
    } catch (uploadError) {
      if (uploadId) {
        void fetch(`/api/videos/uploads/${uploadId}`, { method: "DELETE" }).catch(() => undefined);
      }
      setError(uploadError instanceof Error ? uploadError.message : "Tải video thất bại.");
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="rounded-3xl border border-line bg-paper p-5 shadow-card">
      <label className="block text-sm font-medium" htmlFor="video-title">
        Tiêu đề
      </label>
      <input
        id="video-title"
        name="title"
        value={title}
        maxLength={120}
        required
        disabled={busy}
        placeholder="Ví dụ: Bài 3 — hội thoại ở nhà ga"
        onChange={(event) => setTitle(event.target.value)}
        className="mt-2 w-full rounded-2xl border border-line bg-white px-4 py-3"
      />
      <label className="mt-4 block text-sm font-medium" htmlFor="video-file">
        File video
      </label>
      <input
        id="video-file"
        name="file"
        type="file"
        accept="video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.m4v,.mkv,.ogg"
        disabled={busy}
        onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        className="mt-2 block w-full text-sm text-stone-600 file:mr-3 file:rounded-full file:border-0 file:bg-brand file:px-4 file:py-2 file:font-medium file:text-white"
      />
      <p className="mt-2 text-sm text-stone-500">
        MP4 xem ổn định nhất. Tối đa {MAX_VIDEO_LABEL}. Video lớn được gửi từng phần {formatBytes(VIDEO_CHUNK_BYTES)} để không bị treo.
      </p>
      {file ? (
        <p className="mt-2 text-sm text-stone-600">
          {file.name} · {formatBytes(file.size)}
        </p>
      ) : null}
      {busy ? (
        <div className="mt-4" aria-live="polite">
          <div className="h-2 overflow-hidden rounded-full bg-stone-100">
            <div className="h-full bg-brand transition-all" style={{ width: `${Math.max(progress, 4)}%` }} />
          </div>
          <p className="mt-2 text-sm text-stone-600">
            {status} · {progress}%
          </p>
        </div>
      ) : null}
      {error ? (
        <p className="mt-4 text-sm text-brand" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={busy} className="mt-5 rounded-full bg-brand px-5 py-3 font-semibold text-white disabled:opacity-60">
        Tải lên và xem
      </button>
    </form>
  );
}

type UploadSession = {
  uploadId: string;
  chunkSize: number;
  totalChunks: number;
  byteSize: number;
};

async function startSession(input: { title: string; filename: string; byteSize: number }): Promise<UploadSession> {
  const response = await fetch("/api/videos/uploads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input)
  });
  const payload = (await response.json()) as UploadSession & { error?: string };
  if (!response.ok || !payload.uploadId) {
    throw new Error(payload.error ?? "Không tạo được phiên tải lên.");
  }
  return payload;
}

async function uploadFileInChunks(
  file: File,
  session: UploadSession,
  onProgress: (value: { percent: number; status: string }) => void
): Promise<{ id: string; title: string }> {
  const chunkSize = session.chunkSize || VIDEO_CHUNK_BYTES;
  const totalChunks = session.totalChunks || Math.ceil(file.size / chunkSize);

  for (let index = 0; index < totalChunks; index += 1) {
    const start = index * chunkSize;
    const end = Math.min(start + chunkSize, file.size);
    const blob = file.slice(start, end);
    await sendChunk(session.uploadId, index, blob, (loaded) => {
      const overall = start + loaded;
      const percent = Math.min(99, Math.round((overall / file.size) * 100));
      onProgress({
        percent,
        status: `Đang tải phần ${index + 1}/${totalChunks}…`
      });
    });
  }

  onProgress({ percent: 99, status: "Đang hoàn tất…" });
  const response = await fetch(`/api/videos/uploads/${session.uploadId}/complete`, { method: "POST" });
  const payload = (await response.json()) as { id?: string; title?: string; error?: string };
  if (!response.ok || !payload.id) {
    throw new Error(payload.error ?? "Không hoàn tất được video.");
  }
  return { id: payload.id, title: payload.title ?? "" };
}

function sendChunk(
  uploadId: string,
  index: number,
  blob: Blob,
  onProgress: (loaded: number) => void,
  attempt = 1
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", `/api/videos/uploads/${uploadId}/chunks/${index}`);
    request.timeout = 10 * 60 * 1000;
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded);
      }
    };
    request.onload = () => {
      let payload: { error?: string } = {};
      try {
        payload = JSON.parse(request.responseText || "{}") as { error?: string };
      } catch {
        payload = {};
      }
      if (request.status >= 400) {
        if (attempt < 3 && request.status >= 500) {
          void sendChunk(uploadId, index, blob, onProgress, attempt + 1).then(resolve, reject);
          return;
        }
        reject(new Error(payload.error ?? `Tải phần ${index + 1} thất bại.`));
        return;
      }
      onProgress(blob.size);
      resolve();
    };
    request.onerror = () => {
      if (attempt < 3) {
        void sendChunk(uploadId, index, blob, onProgress, attempt + 1).then(resolve, reject);
        return;
      }
      reject(new Error("Mất kết nối khi tải video."));
    };
    request.ontimeout = () => {
      if (attempt < 3) {
        void sendChunk(uploadId, index, blob, onProgress, attempt + 1).then(resolve, reject);
        return;
      }
      reject(new Error("Hết thời gian chờ khi tải video."));
    };
    request.send(blob);
  });
}
