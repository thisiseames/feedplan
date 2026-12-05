import { addMedia, newId } from "./db.js";

const THUMB_MAX = 900;
const QUOTA_HEADROOM = 1.12;

function canvasBlob(canvas, quality = 0.82) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
  });
}

function sizeThumb(width, height) {
  const scale = Math.min(1, THUMB_MAX / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("This image could not be opened."));
    };
    img.src = url;
  });
}

async function imageDetails(file) {
  const { img, url } = await loadImage(file);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const target = sizeThumb(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = target.width;
  canvas.height = target.height;
  canvas.getContext("2d").drawImage(img, 0, 0, target.width, target.height);
  const thumb = await canvasBlob(canvas);
  URL.revokeObjectURL(url);

  return { kind: "image", width, height, duration: 0, thumb };
}

async function videoDetails(file, onNote) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "auto";
  video.muted = true;
  video.playsInline = true;

  try {
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("This video could not be opened."));
      video.src = url;
    });

    const width = video.videoWidth;
    const height = video.videoHeight;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const target = sizeThumb(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = target.width;
    canvas.height = target.height;
    const ctx = canvas.getContext("2d");

    let thumb = null;
    for (const time of [Math.min(0.2, Math.max(0, duration / 2)), 0, 0.1]) {
      try {
        if (time > 0) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("Seek timed out")), 4000);
            video.onseeked = () => { clearTimeout(timer); resolve(); };
            video.onerror = () => { clearTimeout(timer); reject(new Error("Video seek failed")); };
            video.currentTime = time;
          });
        }
        await new Promise((resolve) => setTimeout(resolve, 120));
        ctx.drawImage(video, 0, 0, target.width, target.height);
        thumb = await canvasBlob(canvas);
        if (thumb) break;
      } catch {
        if (onNote) onNote("Cover frame unavailable; using a placeholder.");
      }
    }

    return { kind: "video", width, height, duration, thumb };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function processFile(file, onNote) {
  const type = file.type || "";
  const name = (file.name || "").toLowerCase();
  const isImage = type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp|gif|avif)$/.test(name);
  const isVideo = type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/.test(name);

  if (!isImage && !isVideo) throw new Error("That file is not a photo or video.");

  const details = isVideo ? await videoDetails(file, onNote) : await imageDetails(file);
  return {
    id: newId(),
    name: file.name || (isVideo ? "Video" : "Photo"),
    type: file.type || (isVideo ? "video/mp4" : "image/jpeg"),
    size: file.size,
    addedAt: Date.now(),
    ...details,
  };
}

export async function saveIncomingFiles(files, { onProgress } = {}) {
  const list = [...files];
  const result = { added: [], failed: [], skipped: [] };
  let available = Infinity;

  try {
    if (navigator.storage && navigator.storage.estimate) {
      const estimate = await navigator.storage.estimate();
      if (estimate.quota) available = Math.max(0, estimate.quota - (estimate.usage || 0));
    }
  } catch {
    // No estimate available; let the browser refuse if it must.
  }

  for (let index = 0; index < list.length; index++) {
    const file = list[index];
    if (onProgress) {
      onProgress({
        index,
        total: list.length,
        fileName: file.name,
        added: result.added.length,
        failed: result.failed.length,
        skipped: result.skipped.length,
      });
    }

    if (available !== Infinity && file.size * QUOTA_HEADROOM > available) {
      result.skipped.push({ name: file.name, reason: "Not enough space on this phone." });
      continue;
    }

    try {
      const record = await processFile(file, (note) => {
        if (onProgress) onProgress({ index, total: list.length, fileName: file.name, note, added: result.added.length });
      });
      await addMedia(record, file);
      result.added.push(record);
      if (available !== Infinity) available -= file.size;
    } catch (error) {
      result.failed.push({ name: file.name, reason: error.message || "Could not add this file." });
    }
  }

  if (onProgress) {
    onProgress({
      index: list.length,
      total: list.length,
      added: result.added.length,
      failed: result.failed.length,
      skipped: result.skipped.length,
      done: true,
    });
  }

  return result;
}
