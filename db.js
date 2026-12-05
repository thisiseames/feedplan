// Kept as "feedplan" so existing installs keep their posts after the app rename.
const DB_NAME = "feedplan";
const DB_VERSION = 1;

let dbPromise = null;

export function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const d = request.result;
      if (!d.objectStoreNames.contains("media")) {
        const media = d.createObjectStore("media", { keyPath: "id" });
        media.createIndex("addedAt", "addedAt");
      }
      if (!d.objectStoreNames.contains("files")) {
        d.createObjectStore("files", { keyPath: "id" });
      }
      if (!d.objectStoreNames.contains("posts")) {
        const posts = d.createObjectStore("posts", { keyPath: "id" });
        posts.createIndex("scheduledAt", "scheduledAt");
      }
      if (!d.objectStoreNames.contains("meta")) {
        d.createObjectStore("meta", { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("The planner is open in another tab."));
  });
  return dbPromise;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Save cancelled"));
  });
}

export async function addMedia(record, blob) {
  const d = await openDB();
  const tx = d.transaction(["media", "files"], "readwrite");
  tx.objectStore("media").put(record);
  tx.objectStore("files").put({ id: record.id, blob });
  await done(tx);
  return record;
}

export async function listMedia() {
  const d = await openDB();
  const tx = d.transaction("media", "readonly");
  const items = await new Promise((resolve, reject) => {
    const req = tx.objectStore("media").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return items.sort((a, b) => b.addedAt - a.addedAt);
}

export async function getMedia(id) {
  const d = await openDB();
  const tx = d.transaction("media", "readonly");
  return new Promise((resolve, reject) => {
    const req = tx.objectStore("media").get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function getFile(id) {
  const d = await openDB();
  const tx = d.transaction("files", "readonly");
  return new Promise((resolve, reject) => {
    const req = tx.objectStore("files").get(id);
    req.onsuccess = () => resolve(req.result ? req.result.blob : null);
    req.onerror = () => reject(req.error);
  });
}

export async function removeMedia(id) {
  const d = await openDB();
  const tx = d.transaction(["media", "files"], "readwrite");
  tx.objectStore("media").delete(id);
  tx.objectStore("files").delete(id);
  await done(tx);
}

export async function storageSummary() {
  const items = await listMedia();
  const bytes = items.reduce((sum, item) => sum + (item.size || 0), 0);
  let estimate = null;
  try {
    if (navigator.storage && navigator.storage.estimate) estimate = await navigator.storage.estimate();
  } catch {
    // Estimates are best effort only.
  }
  return {
    count: items.length,
    photos: items.filter((item) => item.kind === "image").length,
    videos: items.filter((item) => item.kind === "video").length,
    bytes,
    usage: estimate ? estimate.usage || 0 : bytes,
    quota: estimate ? estimate.quota || 0 : 0,
  };
}

export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch {
    // Not supported; nothing to do.
  }
  return false;
}

/* Posts and settings are used from step 3 onward. */

export async function listPosts() {
  const d = await openDB();
  const tx = d.transaction("posts", "readonly");
  const items = await new Promise((resolve, reject) => {
    const req = tx.objectStore("posts").getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return items;
}

export async function savePost(post) {
  const d = await openDB();
  const tx = d.transaction("posts", "readwrite");
  tx.objectStore("posts").put(post);
  await done(tx);
  return post;
}

export async function removePost(id) {
  const d = await openDB();
  const tx = d.transaction("posts", "readwrite");
  tx.objectStore("posts").delete(id);
  await done(tx);
}

export async function getMeta(key, fallback = null) {
  const d = await openDB();
  const tx = d.transaction("meta", "readonly");
  return new Promise((resolve, reject) => {
    const req = tx.objectStore("meta").get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
    req.onerror = () => reject(req.error);
  });
}

export async function setMeta(key, value) {
  const d = await openDB();
  const tx = d.transaction("meta", "readwrite");
  tx.objectStore("meta").put({ key, value });
  await done(tx);
}

export async function exportDatabase() {
  const d = await openDB();
  const tx = d.transaction(["media", "files", "posts", "meta"], "readonly");
  const readAll = (store) =>
    new Promise((resolve, reject) => {
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });

  const [media, files, posts, meta] = await Promise.all([
    readAll("media"),
    readAll("files"),
    readAll("posts"),
    readAll("meta"),
  ]);
  return { media, files, posts, meta };
}

export async function replaceDatabase({ media = [], files = [], posts = [], meta = [] }) {
  const d = await openDB();
  const tx = d.transaction(["media", "files", "posts", "meta"], "readwrite");
  for (const store of ["media", "files", "posts", "meta"]) {
    tx.objectStore(store).clear();
  }
  for (const item of media) tx.objectStore("media").put(item);
  for (const item of files) tx.objectStore("files").put(item);
  for (const item of posts) tx.objectStore("posts").put(item);
  for (const item of meta) tx.objectStore("meta").put(item);
  await done(tx);
}
