import {
  listMedia,
  getMedia,
  getFile,
  removeMedia,
  storageSummary,
  requestPersistence,
  listPosts,
  savePost,
  removePost,
  newId,
  exportDatabase,
  replaceDatabase,
  getMeta,
  setMeta,
} from "./db.js";
import { saveIncomingFiles } from "./media.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  tab: "feed",
  cal: null,
  selectedDay: null,
  media: [],
  posts: [],
  libraryUrls: [],
  feedUrls: [],
  mediaView: null,
  importing: false,
  arranging: false,
  swapPick: null,
  selecting: false,
  selectedMedia: new Set(),
  editingPost: null,
  editorMediaIds: [],
  editorSelectedId: null,
  editorStatus: "draft",
  editorCover: null,
  editorCoverTime: 0,
  editorStageUrl: null,
  editorStripUrls: [],
  editorPickerUrls: [],
  editorCoverThumbUrl: null,
  coverVideoUrl: null,
  pickerSelected: new Set(),
  swappingMedia: false,
  swapMediaPick: null,
  calendarUrls: [],
  dayUrls: [],
  todayUrls: [],
  exportUrls: [],
  exportPost: null,
  exportFiles: [],
  pendingDate: null,
  viewerPost: null,
  viewerUrls: [],
  viewerIndex: 0,
  viewerToken: 0,
};

const today = new Date();
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthLabel = (d) =>
  new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(d);
const longDay = (d) =>
  new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long" }).format(d);
const longDate = (d) =>
  new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(d);

function formatBytes(bytes) {
  if (!bytes) return "0 MB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function formatDuration(seconds) {
  const total = Math.round(seconds || 0);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function shortDate(timestamp) {
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(timestamp));
}

/* ---------- Tabs ---------- */

function switchTab(name, { updateHash = true } = {}) {
  const target = $(`[data-screen="${name}"]`);
  if (!target) return;

  if (state.selecting && name !== "library") exitSelection();
  if (name !== "calendar") state.pendingDate = null;
  state.tab = name;
  $$(".screen").forEach((screen) => {
    const active = screen === target;
    screen.hidden = !active;
    screen.classList.toggle("is-active", active);
  });
  $$(".tab[data-tab]").forEach((tab) => {
    const active = tab.dataset.tab === name;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-current", active ? "page" : "false");
  });

  if (updateHash) history.replaceState(null, "", `#${name}`);
  $("#main").scrollTop = 0;
}

$$(".tab[data-tab]").forEach((tab) => {
  tab.addEventListener("click", () => switchTab(tab.dataset.tab));
});

window.addEventListener("hashchange", () => {
  const name = location.hash.slice(1);
  if (name && name !== state.tab && $(`[data-screen="${name}"]`)) switchTab(name, { updateHash: false });
});

/* ---------- Calendar (structure only until posts exist) ---------- */

function setupCalendar() {
  const now = new Date();
  state.cal = { year: now.getFullYear(), month: now.getMonth() };
  state.selectedDay = dayKey(now);
  renderCalendar();
}

function revokeCalendarUrls() {
  state.calendarUrls.forEach((url) => URL.revokeObjectURL(url));
  state.calendarUrls = [];
}

function revokeDayUrls() {
  state.dayUrls.forEach((url) => URL.revokeObjectURL(url));
  state.dayUrls = [];
}

function postsForDay(key) {
  return state.posts
    .filter((post) => {
      if (post.status === "draft") return false;
      const timestamp = Date.parse(post.scheduledAt) || post.postedAt;
      return !!timestamp && dayKey(new Date(timestamp)) === key;
    })
    .sort(
      (a, b) =>
        (Date.parse(a.scheduledAt) || a.postedAt || 0) -
        (Date.parse(b.scheduledAt) || b.postedAt || 0)
    );
}

function renderCalendar() {
  if (!state.cal) return;
  const { year, month } = state.cal;
  const monthDate = new Date(year, month, 1);
  $("#calTitle").textContent = monthLabel(monthDate);

  const firstWeekday = monthDate.getDay();
  const start = new Date(year, month, 1 - firstWeekday);
  const todayKey = dayKey(new Date());
  const grid = $("#calGrid");
  grid.innerHTML = "";
  revokeCalendarUrls();

  const grouped = new Map();
  for (const post of state.posts) {
    if (post.status === "draft") continue;
    const timestamp = Date.parse(post.scheduledAt) || post.postedAt;
    if (!timestamp) continue;
    const key = dayKey(new Date(timestamp));
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(post);
  }

  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    const key = dayKey(d);
    const dayPosts = grouped.get(key) || [];
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cal-day";
    btn.dataset.day = key;
    btn.setAttribute("role", "gridcell");
    btn.innerHTML = `<span class="num">${d.getDate()}</span>`;
    if (d.getMonth() !== month) btn.classList.add("is-out");
    if (key === todayKey) btn.classList.add("is-today");
    if (key === state.selectedDay) btn.classList.add("is-selected");
    btn.setAttribute("aria-label", `${longDay(d)}${dayPosts.length ? `, ${dayPosts.length} post${dayPosts.length === 1 ? "" : "s"}` : ""}`);

    let shown = 0;
    const thumbs = document.createElement("span");
    thumbs.className = "thumbs";
    for (const post of dayPosts) {
      if (shown >= 3) break;
      const blob = postThumbBlob(post);
      if (!blob) continue;
      const url = URL.createObjectURL(blob);
      state.calendarUrls.push(url);
      const img = new Image();
      img.src = url;
      img.alt = "";
      thumbs.append(img);
      shown++;
    }
    if (shown) btn.append(thumbs);
    else if (dayPosts.length) {
      const dot = document.createElement("i");
      dot.className = "dot";
      btn.append(dot);
    }

    btn.addEventListener("click", () => {
      state.selectedDay = key;
      renderCalendar();
    });
    grid.append(btn);
  }

  renderDayPanel();
}

function dayRow(post) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "day-row";

  const thumbWrap = document.createElement("span");
  thumbWrap.className = "day-thumb";
  const blob = postThumbBlob(post);
  if (blob) {
    const url = URL.createObjectURL(blob);
    state.dayUrls.push(url);
    const img = new Image();
    img.src = url;
    img.alt = "";
    thumbWrap.append(img);
  } else {
    thumbWrap.innerHTML = `<span class="thumb-fallback">${IMAGE_ICON}</span>`;
  }

  const info = document.createElement("span");
  info.className = "day-info";
  const timestamp = Date.parse(post.scheduledAt) || post.postedAt;
  const past = timestamp && timestamp < Date.now() && post.status === "scheduled";
  const label = past ? "Overdue" : post.status === "posted" ? "Posted" : "Scheduled";
  const when = document.createElement("span");
  when.className = "day-when";
  when.textContent = `${label} · ${timeOnly.format(new Date(timestamp))}`;
  const caption = document.createElement("span");
  caption.className = "day-cap";
  caption.textContent = (post.caption || "").trim() || "(No caption)";
  info.append(when, caption);
  btn.append(thumbWrap, info);
  btn.setAttribute("aria-label", `${label} ${postTypeLabel(post)}. Open.`);
  btn.addEventListener("click", () => openEditor(post));
  return btn;
}

function renderDayPanel() {
  if (!state.selectedDay) return;
  const [y, m, d] = state.selectedDay.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  $("#dayTitle").textContent = longDate(date);
  revokeDayUrls();
  const list = $("#dayList");
  list.innerHTML = "";

  const posts = postsForDay(state.selectedDay);
  if (!posts.length) {
    const empty = document.createElement("p");
    empty.className = "day-empty";
    empty.textContent = "Nothing planned yet.";
    list.append(empty);
  } else {
    for (const post of posts) list.append(dayRow(post));
  }

  const add = document.createElement("button");
  add.type = "button";
  add.className = "textbtn day-add";
  add.textContent = "Add a post for this day";
  add.addEventListener("click", () => launchPicker({ date: state.selectedDay }));
  list.append(add);
}

function moveCalendarMonth(delta) {
  state.cal.month += delta;
  if (state.cal.month < 0) { state.cal.month = 11; state.cal.year -= 1; }
  if (state.cal.month > 11) { state.cal.month = 0; state.cal.year += 1; }
  const now = new Date();
  state.selectedDay =
    state.cal.year === now.getFullYear() && state.cal.month === now.getMonth()
      ? dayKey(now)
      : dayKey(new Date(state.cal.year, state.cal.month, 1));
  renderCalendar();
}

$("#calPrev").addEventListener("click", () => moveCalendarMonth(-1));
$("#calNext").addEventListener("click", () => moveCalendarMonth(1));

/* ---------- Today ---------- */

const COPY_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>`;
const SAVE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M8 11l4 4 4-4"/><path d="M5 19h14"/></svg>`;
const IG_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.5"/><circle cx="17" cy="7.2" r="0.8"/></svg>`;
const DONE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M8.2 12.2l2.5 2.5 5.1-5.2"/></svg>`;

function revokeTodayUrls() {
  state.todayUrls.forEach((url) => URL.revokeObjectURL(url));
  state.todayUrls = [];
}

function queuePosts() {
  const end = Date.now() + 7 * 24 * 60 * 60 * 1000;
  return state.posts
    .filter((post) => post.status === "scheduled" && post.scheduledAt)
    .filter((post) => {
      const time = Date.parse(post.scheduledAt);
      return !!time && time <= end;
    })
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
}

function queueWhenLabel(post) {
  const when = new Date(post.scheduledAt);
  const now = new Date();
  if (when.getTime() < now.getTime()) return `Overdue · ${badgeDate.format(when)}`;
  if (dayKey(when) === dayKey(now)) return `Today · ${timeOnly.format(when)}`;
  if (dayKey(when) === dayKey(new Date(now.getTime() + 86400000))) return `Tomorrow · ${timeOnly.format(when)}`;
  return `${dayMonth.format(when)} · ${timeOnly.format(when)}`;
}

function actionButton(action, label, icon, postId, accent = false) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `today-action${accent ? " accent" : ""}`;
  btn.dataset.action = action;
  btn.dataset.id = postId;
  btn.innerHTML = `${icon}<span>${label}</span>`;
  return btn;
}

function renderToday() {
  revokeTodayUrls();
  const list = $("#todayList");
  list.innerHTML = "";
  const posts = queuePosts();

  for (const post of posts) {
    const overdue = new Date(post.scheduledAt).getTime() < Date.now();
    const card = document.createElement("div");
    card.className = `today-row${overdue ? " is-overdue" : ""}`;

    const main = document.createElement("button");
    main.type = "button";
    main.className = "today-main";
    main.dataset.open = post.id;
    main.setAttribute("aria-label", `Preview ${postTypeLabel(post)}${post.caption ? ": " + post.caption.slice(0, 60) : ""}`);

    const thumbWrap = document.createElement("span");
    thumbWrap.className = "today-thumb";
    const blob = postThumbBlob(post);
    if (blob) {
      const url = URL.createObjectURL(blob);
      state.todayUrls.push(url);
      const img = new Image();
      img.src = url;
      img.alt = "";
      thumbWrap.append(img);
    } else {
      thumbWrap.innerHTML = `<span class="thumb-fallback">${IMAGE_ICON}</span>`;
    }

    const info = document.createElement("span");
    info.className = "today-info";
    const when = document.createElement("span");
    when.className = "today-when";
    when.textContent = queueWhenLabel(post);
    const caption = document.createElement("span");
    caption.className = "today-cap";
    caption.textContent = (post.caption || "").trim() || "(No caption)";
    const type = document.createElement("span");
    type.className = "today-type";
    type.textContent = postTypeLabel(post);
    info.append(when, caption, type);
    main.append(thumbWrap, info);

    const actions = document.createElement("div");
    actions.className = "today-actions";
    actions.append(
      actionButton("copy", "Copy caption", COPY_ICON, post.id),
      actionButton("save", "Save media", SAVE_ICON, post.id),
      actionButton("instagram", "Instagram", IG_ICON, post.id),
      actionButton("posted", "Mark posted", DONE_ICON, post.id, true)
    );

    card.append(main, actions);
    list.append(card);
  }

  $("#todayEmpty").hidden = posts.length > 0;
}

async function copyCaption(post) {
  const text = (post.caption || "").trim();
  if (!text) {
    toast("This post has no caption yet.");
    return;
  }

  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      toast("Caption copied.");
      return;
    }
  } catch {
    // Fall through to the older method.
  }

  const area = document.createElement("textarea");
  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  toast(ok ? "Caption copied." : "Copy the caption from the editor.");
}

async function markPosted(post) {
  try {
    await savePost({ ...post, status: "posted", postedAt: Date.now(), updatedAt: Date.now() });
    await refreshAll();
    switchTab("feed");
    toast("Marked as posted.");
  } catch (error) {
    console.error(error);
    toast("That post could not be updated.");
  }
}

$("#todayList").addEventListener("click", async (event) => {
  const open = event.target.closest("[data-open]");
  if (open) {
    openPostViewer(open.dataset.open);
    return;
  }

  const action = event.target.closest("[data-action]");
  if (!action) return;
  const post = state.posts.find((entry) => entry.id === action.dataset.id);
  if (!post) return;

  if (action.dataset.action === "copy") await copyCaption(post);
  else if (action.dataset.action === "save") await openExport(post);
  else if (action.dataset.action === "instagram") window.open("https://www.instagram.com/", "_blank", "noopener");
  else if (action.dataset.action === "posted") await markPosted(post);
});

/* ---------- Export sheet ---------- */

function revokeExportUrls() {
  state.exportUrls.forEach((url) => URL.revokeObjectURL(url));
  state.exportUrls = [];
}

function closeExport() {
  revokeExportUrls();
  state.exportPost = null;
  state.exportFiles = [];
  $("#exportGrid").innerHTML = "";
  $("#exportMeta").textContent = "";
  $("#shareMediaBtn").disabled = true;
  $("#shareMediaBtn").textContent = "Preparing…";
}

async function openExport(post) {
  closeExport();
  state.exportPost = post;

  const media = post.mediaIds
    .map((id) => state.media.find((item) => item.id === id))
    .filter(Boolean);
  if (!media.length) {
    toast("That post has no media to save.");
    return;
  }

  $("#exportTitle").textContent =
    post.type === "reel" ? "Save reel" : media.length > 1 ? "Save carousel" : "Save photo";
  $("#exportMeta").textContent = `${media.length} ${media.length === 1 ? "item" : "items"} · preparing…`;
  const shareBtn = $("#shareMediaBtn");
  shareBtn.disabled = true;
  shareBtn.textContent = "Preparing…";
  openSheet($("#exportSheet"));

  try {
    const files = [];
    const grid = $("#exportGrid");
    grid.innerHTML = "";
    let totalBytes = 0;

    for (const item of media) {
      const blob = await getFile(item.id);
      if (!blob) continue;
      totalBytes += blob.size;
      const fileName =
        item.name ||
        `feedplan-${files.length + 1}${item.kind === "video" ? ".mp4" : ".jpg"}`;
      files.push(new File([blob], fileName, { type: item.type || blob.type }));

      const tile = document.createElement("div");
      tile.className = "export-thumb";
      const previewBlob = item.thumb || blob;
      const url = URL.createObjectURL(previewBlob);
      state.exportUrls.push(url);
      const img = new Image();
      img.src = url;
      img.alt = "";
      tile.append(img);
      if (item.kind === "video") {
        const kind = document.createElement("span");
        kind.className = "kind";
        kind.innerHTML = PLAY_ICON;
        tile.append(kind);
      }
      grid.append(tile);
    }

    state.exportFiles = files;
    let canShare = false;
    try {
      canShare = !!(navigator.share && navigator.canShare && navigator.canShare({ files }));
    } catch {
      canShare = false;
    }

    $("#exportMeta").textContent = `${media.length} ${media.length === 1 ? "item" : "items"} · ${formatBytes(totalBytes)}`;
    shareBtn.disabled = files.length === 0;
    shareBtn.textContent = files.length
      ? canShare
        ? "Share / Save to Photos"
        : "Download files"
      : "Nothing to save";
  } catch (error) {
    console.error(error);
    toast("Those files could not be prepared.");
    closeSheets();
  }
}

function downloadExportFiles(files) {
  for (const file of files) {
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 6000);
  }
  toast("Downloading into Files.");
}

$("#shareMediaBtn").addEventListener("click", async () => {
  const files = state.exportFiles;
  if (!files.length) return;

  let canShare = false;
  try {
    canShare = !!(navigator.share && navigator.canShare && navigator.canShare({ files }));
  } catch {
    canShare = false;
  }

  if (canShare) {
    try {
      await navigator.share({ files });
      return;
    } catch (error) {
      if (error && error.name === "AbortError") return;
      console.warn("Share failed, downloading instead.", error);
    }
  }
  downloadExportFiles(files);
});

/* ---------- Calendar reminders ---------- */

function calendarSignature(post) {
  return JSON.stringify({
    at: post.scheduledAt || "",
    caption: post.caption || "",
    media: post.mediaIds || [],
    cover: post.coverTime || 0,
  });
}

function icsEscape(text) {
  return String(text || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function icsLocal(date) {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `T${pad(date.getHours())}${pad(date.getMinutes())}00`
  );
}

function icsUtc(date) {
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function foldIcs(line) {
  const chunks = [];
  let rest = line;
  while (rest.length > 73) {
    chunks.push(rest.slice(0, 73));
    rest = rest.slice(73);
  }
  chunks.push(rest);
  return chunks.join("\r\n ");
}

function eventIcs(post) {
  const start = new Date(post.scheduledAt);
  if (Number.isNaN(start.getTime())) return [];
  const end = new Date(start.getTime() + 15 * 60 * 1000);
  const caption = (post.caption || "").trim();
  const mediaNames = post.mediaIds
    .map((id) => state.media.find((item) => item.id === id))
    .filter(Boolean)
    .map((item) => item.name);
  const summary = `Instagram post${caption ? ": " + caption.split("\n")[0].slice(0, 60) : ""}`;
  const kindLine =
    post.type === "carousel"
      ? `Carousel order:\n${mediaNames.map((name, index) => `${index + 1}. ${name}`).join("\n")}`
      : post.type === "reel"
        ? `Reel video${post.cover ? " · custom cover" : ""}`
        : "Single photo";
  const description = [
    caption || "(No caption yet)",
    "",
    kindLine,
    "",
    "Open Feedplan on your iPhone Home Screen.",
    "If this event changed, delete the older copy in Calendar.",
  ].join("\n");

  return [
    "BEGIN:VEVENT",
    `UID:feedplan-${post.id}@local`,
    `DTSTAMP:${icsUtc(new Date())}`,
    `DTSTART:${icsLocal(start)}`,
    `DTEND:${icsLocal(end)}`,
    `SUMMARY:${icsEscape(summary)}`,
    `DESCRIPTION:${icsEscape(description)}`,
    "STATUS:CONFIRMED",
    "TRANSP:OPAQUE",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape("Time to post")}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
  ];
}

function buildIcs(posts) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Feedplan//Social planner//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Feedplan",
  ];
  for (const post of posts) lines.push(...eventIcs(post));
  lines.push("END:VCALENDAR");
  return lines.map(foldIcs).join("\r\n") + "\r\n";
}

function downloadIcs(posts, filename) {
  const blob = new Blob([buildIcs(posts)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 6000);
}

function scheduledForReminders() {
  const now = Date.now();
  const end = now + 14 * 24 * 60 * 60 * 1000;
  return state.posts
    .filter((post) => {
      if (post.status !== "scheduled" || !post.scheduledAt) return false;
      const time = Date.parse(post.scheduledAt);
      return time > now && time <= end;
    })
    .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt));
}

function updateCalendarExportStatus() {
  const posts = scheduledForReminders();
  const changed = posts.filter(
    (post) => post.calendarExport && post.calendarExport.signature !== calendarSignature(post)
  );
  const pending = posts.filter(
    (post) => !post.calendarExport || post.calendarExport.signature !== calendarSignature(post)
  );

  if (!posts.length) {
    $("#calendarStatus").textContent = "No posts scheduled in the next 14 days.";
    $("#settingsCalendarBtn").textContent = "Nothing to add";
    $("#settingsCalendarBtn").disabled = true;
    return;
  }

  const parts = [`${posts.length} post${posts.length === 1 ? "" : "s"} in the next 14 days.`];
  if (!pending.length) parts.push("All are in your Calendar.");
  else parts.push(`${pending.length} ready to add.`);
  if (changed.length) parts.push(`${changed.length} changed since you added ${changed.length === 1 ? "it" : "them"}.`);

  $("#calendarStatus").textContent = parts.join(" ");
  $("#settingsCalendarBtn").textContent = pending.length
    ? changed.length
      ? "Add updated events"
      : "Add to Calendar"
    : "Calendar is up to date";
  $("#settingsCalendarBtn").disabled = pending.length === 0;
}

async function exportNextFourteenDays() {
  const posts = scheduledForReminders();
  if (!posts.length) {
    toast("Nothing is scheduled in the next 14 days.");
    return;
  }

  const pending = posts.filter(
    (post) => !post.calendarExport || post.calendarExport.signature !== calendarSignature(post)
  );
  if (!pending.length) {
    toast("Your Calendar is already up to date.");
    return;
  }

  const changed = pending.filter((post) => post.calendarExport).length;
  downloadIcs(pending, "feedplan-next-14-days.ics");

  const stamp = Date.now();
  for (const post of pending) {
    const updated = { ...post, calendarExport: { signature: calendarSignature(post), exportedAt: stamp } };
    await savePost(updated);
    const index = state.posts.findIndex((entry) => entry.id === post.id);
    if (index >= 0) state.posts[index] = updated;
  }

  updateCalendarExportStatus();
  toast(
    `${pending.length} event${pending.length === 1 ? "" : "s"} downloaded.` +
      (changed ? " Delete the old copies for changed posts." : "")
  );
}

function editorDirty(post) {
  if (!post.scheduledAt) return true;
  const planned = new Date(post.scheduledAt);
  if ($("#postDate").value !== inputDate(planned)) return true;
  if ($("#postTime").value !== inputTime(planned)) return true;
  if ($("#postCaption").value !== (post.caption || "")) return true;
  if (state.editorStatus !== post.status) return true;
  if (JSON.stringify(state.editorMediaIds) !== JSON.stringify(post.mediaIds)) return true;
  return false;
}

function updateCalendarSyncUI() {
  const box = $("#calendarSync");
  const post = state.editingPost;
  if (!post || post.status !== "scheduled" || state.editorStatus !== "scheduled") {
    box.hidden = true;
    return;
  }

  const current = calendarSignature(post);
  const exported = post.calendarExport;
  const title = $("#calendarSyncTitle");
  const sub = $("#calendarSyncSub");
  const btn = $("#calendarSyncBtn");
  box.hidden = false;

  if (editorDirty(post)) {
    box.classList.remove("is-stale");
    title.textContent = "Unsaved changes";
    sub.textContent = "Save this post, then add or update the Calendar event.";
    btn.hidden = true;
    return;
  }

  box.classList.toggle("is-stale", !!exported && exported.signature !== current);

  if (!exported) {
    title.textContent = "Not in your Calendar";
    sub.textContent = "Adds an alarm at the post time, with the caption in the notes.";
    btn.textContent = "Add";
    btn.hidden = false;
  } else if (exported.signature === current) {
    title.textContent = "In your Calendar";
    sub.textContent = `Added ${shortDate(exported.exportedAt)}.`;
    btn.hidden = true;
  } else {
    title.textContent = "Calendar event out of date";
    sub.textContent = "Add the new event, then delete the old copy in Calendar.";
    btn.textContent = "Update";
    btn.hidden = false;
  }
}

$("#calendarSyncBtn").addEventListener("click", async () => {
  const post = state.editingPost;
  if (!post || post.status !== "scheduled") return;
  if (editorDirty(post)) {
    toast("Save this post first, then add it to your Calendar.");
    return;
  }

  const changed = post.calendarExport && post.calendarExport.signature !== calendarSignature(post);
  downloadIcs([post], "feedplan-post.ics");
  const updated = {
    ...post,
    calendarExport: { signature: calendarSignature(post), exportedAt: Date.now() },
  };
  try {
    await savePost(updated);
    const index = state.posts.findIndex((entry) => entry.id === post.id);
    if (index >= 0) state.posts[index] = updated;
    state.editingPost = updated;
    updateCalendarSyncUI();
    updateCalendarExportStatus();
    toast(changed ? "New event downloaded. Delete the old copy in Calendar." : "Event downloaded.");
  } catch (error) {
    console.error(error);
    toast("The Calendar event was downloaded but not marked as added.");
  }
});

$("#settingsCalendarBtn").addEventListener("click", exportNextFourteenDays);
$("#todayCalendarBtn").addEventListener("click", exportNextFourteenDays);

$("#postDate").addEventListener("input", updateCalendarSyncUI);
$("#postTime").addEventListener("input", updateCalendarSyncUI);
$("#postCaption").addEventListener("input", updateCalendarSyncUI);

/* ---------- Backup and restore ---------- */

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function updateBackupStatus(timestamp) {
  const element = $("#backupStatus");
  if (!element) return;
  if (!timestamp) {
    element.textContent = "Last backup: never.";
    return;
  }
  const diff = Date.now() - timestamp;
  if (diff < 60 * 1000) element.textContent = "Last backup: just now.";
  else if (diff < 60 * 60 * 1000) element.textContent = `Last backup: ${Math.round(diff / 60000)} min ago.`;
  else if (diff < 24 * 60 * 60 * 1000) element.textContent = `Last backup: ${Math.round(diff / 3600000)} h ago.`;
  else element.textContent = `Last backup: ${shortDate(timestamp)}.`;
}

async function refreshBackupStatus() {
  try {
    updateBackupStatus(await getMeta("lastBackupAt", null));
  } catch {
    updateBackupStatus(null);
  }
}

async function makeBackup() {
  if (!window.JSZip) {
    toast("Backup is not ready. Reopen Feedplan and try again.");
    return;
  }

  const backupBtn = $("#backupBtn");
  const restoreBtn = $("#restoreBtn");
  const label = backupBtn.textContent;
  backupBtn.disabled = true;
  restoreBtn.disabled = true;
  backupBtn.textContent = "Preparing…";
  showImport("Preparing backup…");

  try {
    const data = await exportDatabase();
    const createdAt = Date.now();
    const zip = new window.JSZip();
    const fileMap = new Map(data.files.map((file) => [file.id, file.blob]));
    const meta = {
      ...Object.fromEntries(data.meta.map((entry) => [entry.key, entry.value])),
      lastBackupAt: createdAt,
    };

    const media = data.media.map(({ thumb, ...record }) => {
      if (thumb) zip.file(`thumbs/${record.id}.jpg`, thumb, { compression: "STORE" });
      const file = fileMap.get(record.id);
      if (file) zip.file(`media/${record.id}`, file, { compression: "STORE" });
      return { ...record, thumbFile: thumb ? `thumbs/${record.id}.jpg` : null };
    });

    const posts = data.posts.map(({ cover, ...record }) => {
      if (cover) zip.file(`covers/${record.id}.jpg`, cover, { compression: "STORE" });
      return { ...record, coverFile: cover ? `covers/${record.id}.jpg` : null };
    });

    const payload = { app: "Feedplan", version: 1, createdAt, media, posts, meta };
    zip.file("feedplan.json", JSON.stringify(payload, null, 2), { compression: "DEFLATE" });

    const blob = await zip.generateAsync({ type: "blob" }, (progress) => {
      if (progress.percent) showImport(`Preparing backup… ${Math.round(progress.percent)}%`);
    });

    downloadBlob(blob, `feedplan-backup-${inputDate(new Date())}.zip`);
    await setMeta("lastBackupAt", createdAt);
    updateBackupStatus(createdAt);
    toast("Backup ready. Save it to Files or iCloud Drive.");
  } catch (error) {
    console.error(error);
    toast("The backup could not be made.");
  } finally {
    hideImport();
    backupBtn.disabled = false;
    restoreBtn.disabled = false;
    backupBtn.textContent = label;
  }
}

async function restoreBackup(file) {
  if (!window.JSZip) {
    toast("Restore is not ready. Reopen Feedplan and try again.");
    return;
  }
  if (!confirm("Restore this backup? It replaces every post and photo currently in Feedplan.")) {
    return;
  }

  const backupBtn = $("#backupBtn");
  const restoreBtn = $("#restoreBtn");
  backupBtn.disabled = true;
  restoreBtn.disabled = true;
  showImport("Reading backup…");

  try {
    const zip = await window.JSZip.loadAsync(file);
    const entry = zip.file("feedplan.json");
    if (!entry) throw new Error("This zip is not a Feedplan backup.");
    const payload = JSON.parse(await entry.async("string"));
    if (payload.app !== "Feedplan" || payload.version !== 1) {
      throw new Error("This backup was made by a different version.");
    }

    const media = [];
    for (const item of payload.media || []) {
      const { thumbFile, ...record } = item;
      let thumb = null;
      if (thumbFile) {
        const thumbEntry = zip.file(thumbFile);
        if (thumbEntry) thumb = await thumbEntry.async("blob");
      }
      media.push({ ...record, thumb });
    }

    const posts = [];
    for (const item of payload.posts || []) {
      const { coverFile, ...record } = item;
      let cover = null;
      if (coverFile) {
        const coverEntry = zip.file(coverFile);
        if (coverEntry) cover = await coverEntry.async("blob");
      }
      posts.push({ ...record, cover });
    }

    const files = [];
    for (const item of media) {
      const fileEntry = zip.file(`media/${item.id}`);
      if (fileEntry) files.push({ id: item.id, blob: await fileEntry.async("blob") });
    }

    const meta = Object.entries(payload.meta || {}).map(([key, value]) => ({ key, value }));
    if (payload.createdAt && !meta.some((entry) => entry.key === "lastBackupAt")) {
      meta.push({ key: "lastBackupAt", value: payload.createdAt });
    }

    await replaceDatabase({ media, files, posts, meta });
    closeSheets();
    await refreshAll();
    updateBackupStatus(meta.find((entry) => entry.key === "lastBackupAt")?.value || null);
    switchTab("feed");
    toast("Backup restored.");
  } catch (error) {
    console.error(error);
    toast("That backup could not be restored.");
  } finally {
    hideImport();
    backupBtn.disabled = false;
    restoreBtn.disabled = false;
    $("#restoreInput").value = "";
  }
}

$("#backupBtn").addEventListener("click", makeBackup);
$("#restoreBtn").addEventListener("click", () => $("#restoreInput").click());
$("#restoreInput").addEventListener("change", () => {
  const file = $("#restoreInput").files[0];
  if (file) restoreBackup(file);
});

/* ---------- Sheets ---------- */

function openSheet(sheet) {
  $("#backdrop").hidden = false;
  sheet.hidden = false;
  document.body.classList.add("sheet-open");
}

function closeSheets() {
  closeMediaView();
  closeExport();
  if (!$("#editorSheet").hidden) {
    clearEditorMedia();
    state.editingPost = null;
    state.editorMediaIds = [];
    state.editorSelectedId = null;
    state.editorCover = null;
    state.editorCoverTime = 0;
  }
  $("#backdrop").hidden = true;
  $$(".sheet").forEach((s) => { s.hidden = true; });
  document.body.classList.remove("sheet-open");
}

$("#backdrop").addEventListener("click", closeSheets);
$$("[data-close-sheet]").forEach((btn) => btn.addEventListener("click", closeSheets));
window.addEventListener("keydown", (e) => {
  if (!$("#postViewer").hidden) {
    if (e.key === "Escape") {
      closePostViewer();
      return;
    }
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      const track = $("#viewerTrack");
      track.scrollBy({
        left: e.key === "ArrowRight" ? track.clientWidth : -track.clientWidth,
        behavior: "smooth",
      });
      e.preventDefault();
      return;
    }
  }
  if (e.key === "Escape") closeSheets();
});

$("#settingsBtn").addEventListener("click", () => {
  updateCalendarExportStatus();
  refreshBackupStatus();
  openSheet($("#settingsSheet"));
});

/* ---------- Toast ---------- */

let toastTimer = null;
function toast(message) {
  const el = $("#toast");
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}

/* ---------- Posts and feed ---------- */

const IMAGE_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l4.5-4.5 3.5 3.5 2.5-2.5 5.5 5"/></svg>`;
const PLAY_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke="none"/></svg>`;
const CAROUSEL_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="4.5" width="11" height="11" rx="1.6"/><path d="M5.2 8.2v8.6a2 2 0 0 0 2 2h8.6"/></svg>`;

const badgeDate = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const whenDate = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
});
const timeOnly = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dayMonth = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" });

function revokeFeedUrls() {
  state.feedUrls.forEach((url) => URL.revokeObjectURL(url));
  state.feedUrls = [];
}

function mediaForPost(post) {
  return state.media.find((item) => item.id === post.mediaIds[0]);
}

function postThumbBlob(post) {
  const media = mediaForPost(post);
  if (post.type === "reel" && post.cover && post.cover.size) return post.cover;
  return (media && media.thumb) || null;
}

function postTypeLabel(post) {
  if (post.type === "carousel") return `Carousel · ${post.mediaIds.length}`;
  if (post.type === "reel") return "Reel";
  return "Photo";
}

function orderedPosts() {
  const posted = state.posts
    .filter((post) => post.status === "posted")
    .sort((a, b) => (b.postedAt || 0) - (a.postedAt || 0));
  const scheduled = state.posts
    .filter((post) => post.status === "scheduled")
    .sort((a, b) => (Date.parse(a.scheduledAt) || 0) - (Date.parse(b.scheduledAt) || 0));
  const drafts = state.posts
    .filter((post) => post.status === "draft")
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return [...posted, ...scheduled, ...drafts];
}

function postBadge(post) {
  if (post.status !== "scheduled") return "";
  if (!post.scheduledAt) return "Scheduled";
  const when = new Date(post.scheduledAt);
  if (Number.isNaN(when.getTime())) return "Scheduled";
  if (when.getTime() < Date.now()) return "Due";
  return badgeDate.format(when);
}

function statusWord(post) {
  if (post.status === "scheduled") return "Scheduled";
  if (post.status === "draft") return "Draft";
  return "Posted";
}

function renderFeed() {
  revokeFeedUrls();
  const grid = $("#feedGrid");
  grid.innerHTML = "";

  const posts = orderedPosts();
  const canArrange = posts.length >= 2;
  if (!canArrange) {
    state.arranging = false;
    state.swapPick = null;
  }

  for (const post of posts) {
    const media = mediaForPost(post);
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "feed-tile";
    tile.dataset.id = post.id;
    tile.dataset.swap = "1";
    if (state.arranging && state.swapPick === post.id) tile.classList.add("is-picked");

    const caption = (post.caption || "").trim().replace(/\s+/g, " ");
    tile.setAttribute(
      "aria-label",
      state.arranging
        ? `${statusWord(post)} post${caption ? ": " + caption.slice(0, 60) : ""}. Tap another post with the same status to swap places.`
        : `${statusWord(post)} post${caption ? ": " + caption.slice(0, 60) : ""}. Open.`
    );

    const tileBlob = post.type === "reel" && post.cover && post.cover.size ? post.cover : media && media.thumb;
    if (tileBlob) {
      const url = URL.createObjectURL(tileBlob);
      state.feedUrls.push(url);
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      tile.append(img);
    } else {
      const fallback = document.createElement("span");
      fallback.className = "thumb-fallback";
      fallback.innerHTML = IMAGE_ICON;
      tile.append(fallback);
    }

    if (post.mediaIds.length > 1) {
      const kind = document.createElement("span");
      kind.className = "tile-kind";
      kind.innerHTML = CAROUSEL_ICON;
      tile.append(kind);
    } else if (media && media.kind === "video") {
      const kind = document.createElement("span");
      kind.className = "tile-kind";
      kind.innerHTML = PLAY_ICON;
      tile.append(kind);
    }

    const badge = postBadge(post);
    if (badge) {
      const badgeEl = document.createElement("span");
      badgeEl.className = "badge";
      badgeEl.textContent = badge;
      tile.append(badgeEl);
    }

    tile.addEventListener("click", () => {
      if (state.arranging) return;
      openPostViewer(post.id);
    });
    tile.addEventListener("pointerdown", (event) => beginArrangePress(event, post, tile));
    grid.append(tile);
  }

  $("#feedEmpty").hidden = posts.length > 0;
  $("#arrangeBtn").hidden = posts.length === 0;
  $("#arrangeLabel").textContent = state.arranging ? "Done" : "Swap";
  $("#arrangeHint").hidden = !state.arranging;
  grid.classList.toggle("is-arranging", state.arranging);
}

/* Arrange mode: tap-tap or drag one scheduled post onto another. */

let arrangePress = null;

function clearArrangeMarks() {
  $$(".feed-tile.is-target").forEach((tile) => tile.classList.remove("is-target"));
}

function beginArrangePress(event, post, tile) {
  if (!state.arranging) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  arrangePress = {
    id: post.id,
    tile,
    startX: event.clientX,
    startY: event.clientY,
    dragging: false,
    pointerId: event.pointerId,
    target: null,
  };
  try {
    tile.setPointerCapture?.(event.pointerId);
  } catch {
    // Some browsers refuse capture for synthetic or interrupted pointers.
  }
}

window.addEventListener("pointermove", (event) => {
  if (!arrangePress || event.pointerId !== arrangePress.pointerId) return;
  const dx = event.clientX - arrangePress.startX;
  const dy = event.clientY - arrangePress.startY;

  if (!arrangePress.dragging && Math.hypot(dx, dy) > 10) {
    arrangePress.dragging = true;
    arrangePress.tile.classList.add("is-dragging");
  }
  if (!arrangePress.dragging) return;

  event.preventDefault();
  const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest(".feed-tile[data-swap]");
  clearArrangeMarks();
  arrangePress.target = null;
  if (hit && hit !== arrangePress.tile) {
    hit.classList.add("is-target");
    arrangePress.target = hit.dataset.id;
  }
});

window.addEventListener("pointerup", async (event) => {
  if (!arrangePress || event.pointerId !== arrangePress.pointerId) return;
  const press = arrangePress;
  arrangePress = null;
  press.tile.classList.remove("is-dragging");
  clearArrangeMarks();

  if (press.dragging) {
    if (press.target && press.target !== press.id) await swapPlaces(press.id, press.target);
  } else {
    await handleArrangeTap(press.id);
  }
});

window.addEventListener("pointercancel", () => {
  if (!arrangePress) return;
  arrangePress.tile.classList.remove("is-dragging");
  arrangePress = null;
  clearArrangeMarks();
});

async function handleArrangeTap(id) {
  if (!state.swapPick) {
    state.swapPick = id;
    renderFeed();
    return;
  }
  if (state.swapPick === id) {
    state.swapPick = null;
    renderFeed();
    return;
  }
  const first = state.swapPick;
  state.swapPick = null;
  await swapPlaces(first, id);
}

async function swapPlaces(firstId, secondId) {
  const first = state.posts.find((post) => post.id === firstId);
  const second = state.posts.find((post) => post.id === secondId);
  if (!first || !second) return;

  if (first.status !== second.status) {
    state.swapPick = null;
    renderFeed();
    toast("Swap two posts with the same status.");
    return;
  }

  if (first.status === "scheduled") {
    [first.scheduledAt, second.scheduledAt] = [second.scheduledAt, first.scheduledAt];
  } else if (first.status === "posted") {
    [first.postedAt, second.postedAt] = [second.postedAt, first.postedAt];
  } else {
    [first.createdAt, second.createdAt] = [second.createdAt, first.createdAt];
  }

  try {
    await savePost(first);
    await savePost(second);
    await refreshAll();
    toast("Places swapped.");
  } catch (error) {
    console.error(error);
    toast("That swap could not be saved.");
    await refreshAll();
  }
}

$("#arrangeBtn").addEventListener("click", () => {
  if (state.posts.length < 2) {
    toast("Add at least two posts first, then you can swap their places.");
    return;
  }
  state.arranging = !state.arranging;
  state.swapPick = null;
  renderFeed();
});

/* ---------- Library and media import ---------- */

function revokeLibraryUrls() {
  state.libraryUrls.forEach((url) => URL.revokeObjectURL(url));
  state.libraryUrls = [];
}

function renderMediaGrid() {
  revokeLibraryUrls();
  const grid = $("#mediaGrid");
  grid.innerHTML = "";

  for (const item of state.media) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "media-cell";
    cell.dataset.id = item.id;
    const selected = state.selectedMedia.has(item.id);
    if (state.selecting && selected) cell.classList.add("is-selected");
    if (state.selecting) cell.setAttribute("aria-pressed", selected ? "true" : "false");
    cell.setAttribute(
      "aria-label",
      `${item.kind === "video" ? "Video" : "Photo"}: ${item.name}. ${state.selecting ? "Select." : "Open."}`
    );

    if (item.thumb) {
      const url = URL.createObjectURL(item.thumb);
      state.libraryUrls.push(url);
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      img.loading = "lazy";
      img.decoding = "async";
      cell.append(img);
    } else {
      const fallback = document.createElement("span");
      fallback.className = "thumb-fallback";
      fallback.innerHTML = IMAGE_ICON;
      cell.append(fallback);
    }

    if (item.kind === "video") {
      const kind = document.createElement("span");
      kind.className = "kind";
      kind.innerHTML = PLAY_ICON;
      cell.append(kind);
    }

    if (state.selecting) {
      const check = document.createElement("span");
      check.className = "select-check";
      check.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>`;
      cell.append(check);
    }

    cell.addEventListener("click", () => {
      if (state.selecting) {
        toggleMediaSelection(item.id, cell);
        return;
      }
      openMediaView(item.id);
    });
    grid.append(cell);
  }

  $("#selectMediaBtn").hidden = state.media.length === 0;
  updateSelectUI();
}

function updateSelectUI() {
  $("#selectMediaBtn").textContent = state.selecting ? "Cancel" : "Select";
  $("#selectBar").hidden = !state.selecting;
  const count = state.selectedMedia.size;
  $("#selectCount").textContent = count === 1 ? "1 selected" : `${count} selected`;
  const action = $("#selectActionBtn");
  action.disabled = count === 0;
  action.textContent = count > 1 ? "Make carousel" : count === 1 ? "Start post" : "Make carousel";
}

function enterSelection() {
  state.selecting = true;
  state.selectedMedia.clear();
  renderMediaGrid();
}

function exitSelection() {
  if (!state.selecting) return;
  state.selecting = false;
  state.selectedMedia.clear();
  renderMediaGrid();
}

function toggleMediaSelection(id, cell) {
  if (state.selectedMedia.has(id)) state.selectedMedia.delete(id);
  else state.selectedMedia.add(id);
  const selected = state.selectedMedia.has(id);
  cell.classList.toggle("is-selected", selected);
  cell.setAttribute("aria-pressed", selected ? "true" : "false");
  updateSelectUI();
}

$("#selectMediaBtn").addEventListener("click", () => {
  if (state.selecting) exitSelection();
  else enterSelection();
});

$("#selectActionBtn").addEventListener("click", () => {
  const ids = [...state.selectedMedia];
  if (!ids.length) return;
  exitSelection();
  openEditor(null, ids);
});

async function refreshAll() {
  try {
    const [media, posts] = await Promise.all([listMedia(), listPosts()]);
    state.media = media;
    state.posts = posts;
    renderMediaGrid();
    renderFeed();
    if (state.cal) renderCalendar();
    renderToday();
    updateCalendarExportStatus();
    $("#libraryEmpty").hidden = media.length > 0;

    const summary = await storageSummary();
    $("#storageText").textContent = summary.count
      ? `${formatBytes(summary.bytes)} · ${summary.count} ${summary.count === 1 ? "item" : "items"}`
      : "0 MB used";

    const percent = summary.quota ? (summary.usage / summary.quota) * 100 : 0;
    $("#storageFill").style.width = summary.count ? `${Math.max(1.5, Math.min(100, percent))}%` : "0%";
  } catch (error) {
    console.error(error);
    toast("The planner could not be read.");
  }
}

/* Import */

const importPill = $("#importPill");
const importText = $("#importText");

function showImport(message) {
  importText.textContent = message;
  importPill.hidden = false;
}

function hideImport() {
  importPill.hidden = true;
}

async function importFiles(files) {
  if (state.importing || !files.length) return;
  state.importing = true;
  const pendingDate = state.pendingDate;
  state.pendingDate = null;
  showImport(files.length === 1 ? "Adding 1 item…" : `Adding 1 of ${files.length}…`);

  try {
    await requestPersistence();
    const result = await saveIncomingFiles(files, {
      onProgress(progress) {
        if (progress.note) console.info(progress.note);
        if (!progress.done) {
          showImport(`Adding ${Math.min(progress.index + 1, progress.total)} of ${progress.total}…`);
        }
      },
    });

    await refreshAll();

    const pieces = [];
    if (result.added.length) {
      pieces.push(`Added ${result.added.length} ${result.added.length === 1 ? "item" : "items"}.`);
    }
    if (result.skipped.length) pieces.push(`${result.skipped.length} skipped — not enough space.`);
    if (result.failed.length) pieces.push(`${result.failed.length} could not be opened.`);
    if (!pieces.length) pieces.push("Nothing was added.");

    hideImport();
    toast(pieces.join(" "));
    if (result.added.length) {
      if (pendingDate) openEditor(null, result.added[0].id, { defaultDate: pendingDate });
      else switchTab("library");
    }
    if (result.failed.length) console.warn("Files that failed:", result.failed);
  } catch (error) {
    console.error(error);
    toast("Those files could not be added.");
  } finally {
    state.importing = false;
    hideImport();
  }
}

const filePicker = $("#filePicker");

function launchPicker({ date = null } = {}) {
  if (state.importing) {
    toast("Still adding the last files…");
    return;
  }
  state.pendingDate = date;
  filePicker.value = "";
  filePicker.click();
}

filePicker.addEventListener("change", () => {
  const files = [...filePicker.files];
  if (!files.length) return;
  importFiles(files);
});

$("#addBtn").addEventListener("click", () => launchPicker());
$$('[data-action="add-media"]').forEach((btn) => btn.addEventListener("click", () => launchPicker()));

/* Media viewer */

async function openMediaView(id) {
  const item = state.media.find((entry) => entry.id === id) || (await getMedia(id));
  if (!item) return;

  const blob = await getFile(id);
  if (!blob) {
    toast("That file is missing from this phone.");
    return;
  }

  closeMediaView();
  const url = URL.createObjectURL(blob);
  state.mediaView = { id, item, url };

  $("#mediaTitle").textContent = item.kind === "video" ? "Reel video" : "Photo";
  const view = $("#mediaView");
  view.innerHTML = "";

  if (item.kind === "video") {
    const video = document.createElement("video");
    video.src = url;
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    view.append(video);
  } else {
    const img = new Image();
    img.src = url;
    img.alt = item.name;
    view.append(img);
  }

  const meta = [
    item.name,
    item.width && item.height ? `${item.width} × ${item.height}` : "",
    item.kind === "video" && item.duration ? formatDuration(item.duration) : "",
    formatBytes(item.size),
    shortDate(item.addedAt),
  ].filter(Boolean);

  $("#mediaMeta").textContent = meta.join("  ·  ");
  openSheet($("#mediaSheet"));
}

function closeMediaView() {
  if (!state.mediaView) return;
  const video = $("#mediaView video");
  if (video) {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
  URL.revokeObjectURL(state.mediaView.url);
  state.mediaView = null;
  $("#mediaView").innerHTML = "";
  $("#mediaMeta").textContent = "";
}

$("#deleteMediaBtn").addEventListener("click", async () => {
  const current = state.mediaView;
  if (!current) return;
  const label = current.item.kind === "video" ? "video" : "photo";
  const usedBy = state.posts.filter((post) => post.mediaIds.includes(current.id));
  if (usedBy.length) {
    toast("This item is used in a post. Remove it from the post first.");
    return;
  }
  if (!confirm(`Delete this ${label}? This cannot be undone.`)) return;

  try {
    await removeMedia(current.id);
    closeMediaView();
    closeSheets();
    await refreshAll();
    toast(`${label[0].toUpperCase()}${label.slice(1)} deleted.`);
  } catch (error) {
    console.error(error);
    toast("That file could not be deleted.");
  }
});

$("#useMediaBtn").addEventListener("click", () => {
  const current = state.mediaView;
  if (!current) return;
  const id = current.id;
  closeSheets();
  openEditor(null, id);
});

window.addEventListener("pagehide", () => {
  revokeLibraryUrls();
  revokeFeedUrls();
  revokeCalendarUrls();
  revokeDayUrls();
  revokeTodayUrls();
  revokeExportUrls();
  closePostViewer();
});

/* ---------- Full-screen post viewer ---------- */

function viewerMetaText(post) {
  const parts = [];
  if (post.status === "posted") {
    parts.push("Posted");
    if (post.postedAt) parts.push(shortDate(post.postedAt));
  } else if (post.status === "scheduled") {
    parts.push("Scheduled");
    if (post.scheduledAt) parts.push(whenDate.format(new Date(post.scheduledAt)));
  } else {
    parts.push("Draft");
  }
  parts.push(postTypeLabel(post));
  return parts.join(" · ");
}

function updateViewerCounter() {
  if (!state.viewerPost) return;
  const track = $("#viewerTrack");
  const slides = track.children.length;
  if (!slides) return;
  const width = Math.max(1, track.clientWidth);
  const index = Math.max(0, Math.min(slides - 1, Math.round(track.scrollLeft / width)));
  state.viewerIndex = index;
  $("#viewerCount").textContent = slides > 1 ? `${index + 1} of ${slides}` : "";
  $$(".viewer-dot").forEach((dot, i) => dot.classList.toggle("is-active", i === index));
  $$("#viewerTrack video").forEach((video, i) => {
    if (i !== index) video.pause();
  });
}

function closePostViewer() {
  const viewer = $("#postViewer");
  if (viewer.hidden) return;
  state.viewerToken += 1;

  $$("#viewerTrack video").forEach((video) => {
    video.pause();
    video.removeAttribute("src");
    video.load();
  });
  state.viewerUrls.forEach((url) => URL.revokeObjectURL(url));
  state.viewerUrls = [];
  $("#viewerTrack").innerHTML = "";
  $("#viewerDots").innerHTML = "";
  $("#viewerCount").textContent = "";
  $("#viewerCaption").textContent = "";
  $("#viewerMeta").textContent = "";
  viewer.hidden = true;
  state.viewerPost = null;
}

async function openPostViewer(postOrId) {
  const id = typeof postOrId === "string" ? postOrId : postOrId && postOrId.id;
  const post = state.posts.find((entry) => entry.id === id);
  if (!post || !post.mediaIds.length) return;

  closePostViewer();
  state.viewerToken += 1;
  const token = state.viewerToken;
  state.viewerPost = post;
  state.viewerIndex = 0;

  const caption = (post.caption || "").trim();
  $("#viewerCaption").textContent = caption || "No caption";
  $("#viewerCaption").classList.toggle("is-empty", !caption);
  $("#viewerMeta").textContent = viewerMetaText(post);
  const multi = post.mediaIds.length > 1;
  $("#viewerCount").hidden = !multi;
  $("#viewerDots").hidden = !multi;

  const track = $("#viewerTrack");
  const dots = $("#viewerDots");
  track.innerHTML = "";
  dots.innerHTML = "";

  for (let index = 0; index < post.mediaIds.length; index++) {
    const slide = document.createElement("div");
    slide.className = "viewer-slide";
    slide.dataset.index = String(index);
    slide.innerHTML = `<span class="viewer-loading">Loading…</span>`;
    track.append(slide);

    if (multi) {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = `viewer-dot${index === 0 ? " is-active" : ""}`;
      dot.setAttribute("aria-label", `Go to item ${index + 1}`);
      dot.addEventListener("click", () => {
        track.scrollTo({ left: index * track.clientWidth, behavior: "smooth" });
      });
      dots.append(dot);
    }
  }

  $("#postViewer").hidden = false;
  track.scrollLeft = 0;
  updateViewerCounter();
  $("#viewerClose").focus({ preventScroll: true });

  const items = post.mediaIds.map((mediaId) => state.media.find((item) => item.id === mediaId) || null);
  const slides = [...track.children];

  // Thumbnail placeholders make the viewer feel instant while originals load.
  items.forEach((media, index) => {
    if (!media) return;
    const thumbBlob = post.type === "reel" && post.cover ? post.cover : media.thumb;
    if (!thumbBlob) return;
    const url = URL.createObjectURL(thumbBlob);
    state.viewerUrls.push(url);
    const slide = slides[index];
    if (!slide) return;
    const img = new Image();
    img.src = url;
    img.alt = "";
    img.className = "viewer-placeholder";
    slide.innerHTML = "";
    slide.append(img);
  });

  for (let index = 0; index < items.length; index++) {
    const media = items[index];
    const slide = slides[index];
    if (!slide) continue;
    if (!media) {
      slide.innerHTML = `<span class="viewer-loading">Media unavailable</span>`;
      continue;
    }

    try {
      const blob = await getFile(media.id);
      if (state.viewerToken !== token) return;
      if (!blob) {
        slide.innerHTML = `<span class="viewer-loading">Media unavailable</span>`;
        continue;
      }

      const url = URL.createObjectURL(blob);
      state.viewerUrls.push(url);

      if (media.kind === "video") {
        const video = document.createElement("video");
        video.src = url;
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";
        video.setAttribute("aria-label", caption || "Post video");
        const posterBlob = post.type === "reel" && post.cover ? post.cover : media.thumb;
        if (posterBlob) {
          const posterUrl = URL.createObjectURL(posterBlob);
          state.viewerUrls.push(posterUrl);
          video.poster = posterUrl;
        }
        slide.innerHTML = "";
        slide.append(video);
      } else {
        const img = new Image();
        img.src = url;
        img.alt = caption ? caption.slice(0, 100) : "Post photo";
        img.draggable = false;
        img.loading = index === 0 ? "eager" : "lazy";
        img.decoding = "async";
        slide.innerHTML = "";
        slide.append(img);
      }
    } catch (error) {
      console.error(error);
      slide.innerHTML = `<span class="viewer-loading">Media unavailable</span>`;
    }
  }
}

$("#viewerClose").addEventListener("click", closePostViewer);

$("#viewerEdit").addEventListener("click", () => {
  const post = state.viewerPost;
  if (!post) return;
  closePostViewer();
  openEditor(post);
});

let viewerScrollFrame = null;
$("#viewerTrack").addEventListener(
  "scroll",
  () => {
    if ($("#postViewer").hidden) return;
    if (viewerScrollFrame) return;
    viewerScrollFrame = requestAnimationFrame(() => {
      viewerScrollFrame = null;
      updateViewerCounter();
    });
  },
  { passive: true }
);

/* ---------- Post editor ---------- */

function defaultPlannedDate() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setSeconds(0, 0);
  date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5);
  return date;
}

const inputDate = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const inputTime = (date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

function setEditorStatus(status) {
  state.editorStatus = status;
  $$("#postStatus button").forEach((btn) => {
    btn.classList.toggle("is-active", btn.dataset.status === status);
    btn.setAttribute("aria-pressed", btn.dataset.status === status ? "true" : "false");
  });
  updateCalendarSyncUI();
}

/* URLs and cleanup */

function revokeEditorStage() {
  if (state.editorStageUrl) URL.revokeObjectURL(state.editorStageUrl);
  state.editorStageUrl = null;
}

function revokeEditorStrip() {
  state.editorStripUrls.forEach((url) => URL.revokeObjectURL(url));
  state.editorStripUrls = [];
}

function revokeEditorPicker() {
  state.editorPickerUrls.forEach((url) => URL.revokeObjectURL(url));
  state.editorPickerUrls = [];
}

function revokeCoverThumb() {
  if (state.editorCoverThumbUrl) URL.revokeObjectURL(state.editorCoverThumbUrl);
  state.editorCoverThumbUrl = null;
}

function revokeCoverVideo() {
  const video = $("#coverVideo");
  if (video) {
    video.pause();
    video.removeAttribute("src");
    video.load();
  }
  if (state.coverVideoUrl) URL.revokeObjectURL(state.coverVideoUrl);
  state.coverVideoUrl = null;
}

function clearEditorMedia() {
  revokeEditorStage();
  revokeEditorStrip();
  revokeEditorPicker();
  revokeCoverThumb();
  revokeCoverVideo();
  $("#editorPreview").innerHTML = "";
  $("#editorStrip").innerHTML = "";
  $("#pickerGrid").innerHTML = "";
  $("#coverThumb").innerHTML = "";
  $("#stageFlag").hidden = true;
  $("#mediaPicker").hidden = true;
  $("#coverPicker").hidden = true;
  $("#editorType").textContent = "";
  state.swappingMedia = false;
  state.swapMediaPick = null;
  state.pickerSelected.clear();
}

/* Editor media */

function currentEditorMedia() {
  return (
    state.media.find((item) => item.id === state.editorSelectedId) ||
    state.media.find((item) => item.id === state.editorMediaIds[0]) ||
    null
  );
}

function editorTypeLabel() {
  const ids = state.editorMediaIds;
  if (!ids.length) return "";
  if (ids.length > 1) return `Carousel · ${ids.length} items`;
  const media = state.media.find((item) => item.id === ids[0]);
  return media && media.kind === "video" ? "Reel" : "Photo";
}

function editorIsReel() {
  if (state.editorMediaIds.length !== 1) return false;
  const media = state.media.find((item) => item.id === state.editorMediaIds[0]);
  return !!media && media.kind === "video";
}

function updateMediaTools() {
  const ids = state.editorMediaIds;
  const index = ids.indexOf(state.editorSelectedId);
  const count = ids.length;
  $("#moveLeftBtn").disabled = state.swappingMedia || count < 2 || index <= 0;
  $("#moveRightBtn").disabled = state.swappingMedia || count < 2 || index < 0 || index >= count - 1;
  $("#swapMediaBtn").disabled = count < 2;
  $("#swapMediaBtn").classList.toggle("is-active", state.swappingMedia);
  $("#swapMediaBtn").setAttribute("aria-pressed", state.swappingMedia ? "true" : "false");
  $("#removeMediaBtn").disabled = state.swappingMedia || count < 2;
}

function renderEditorMedia() {
  const ids = state.editorMediaIds;
  if (!ids.includes(state.editorSelectedId)) state.editorSelectedId = ids[0] || null;

  revokeEditorStage();
  revokeEditorStrip();
  const selected = currentEditorMedia();
  const stage = $("#editorPreview");
  stage.innerHTML = "";

  if (selected) {
    const stageBlob = editorIsReel() && state.editorCover ? state.editorCover : selected.thumb;
    if (stageBlob) {
      const url = URL.createObjectURL(stageBlob);
      state.editorStageUrl = url;
      const img = new Image();
      img.src = url;
      img.alt = "";
      stage.append(img);
    } else {
      stage.innerHTML = `<span class="thumb-fallback">${IMAGE_ICON}</span>`;
    }
  }

  const selectedIndex = selected ? ids.indexOf(selected.id) : -1;
  $("#stageFlag").hidden = !(ids.length > 1 && selectedIndex === 0);
  $("#editorType").textContent = state.swappingMedia ? "Tap two items to swap" : editorTypeLabel();

  const strip = $("#editorStrip");
  strip.innerHTML = "";
  strip.classList.toggle("is-swapping", state.swappingMedia);

  ids.forEach((id, index) => {
    const media = state.media.find((item) => item.id === id);
    if (!media) return;
    const item = document.createElement("button");
    item.type = "button";
    item.className = "strip-item";
    item.dataset.id = id;
    if (id === state.editorSelectedId) item.classList.add("is-selected");
    if (state.swapMediaPick === id) item.classList.add("is-picked");
    item.setAttribute(
      "aria-label",
      `${index === 0 ? "Cover" : "Item " + (index + 1)}: ${media.name}. ${state.swappingMedia ? "Tap to swap." : "Select."}`
    );

    const blob = editorIsReel() && state.editorCover ? state.editorCover : media.thumb;
    if (blob) {
      const url = URL.createObjectURL(blob);
      state.editorStripUrls.push(url);
      const img = new Image();
      img.src = url;
      img.alt = "";
      item.append(img);
    } else {
      item.innerHTML = `<span class="thumb-fallback">${IMAGE_ICON}</span>`;
    }

    if (index === 0 && ids.length > 1) {
      const cover = document.createElement("span");
      cover.className = "cover-tag";
      cover.textContent = "Cover";
      item.append(cover);
    }

    if (media.kind === "video") {
      const kind = document.createElement("span");
      kind.className = "kind";
      kind.innerHTML = PLAY_ICON;
      item.append(kind);
    }

    item.addEventListener("click", () => onStripItemClick(id));
    strip.append(item);
  });

  const add = document.createElement("button");
  add.type = "button";
  add.className = "strip-item strip-add";
  add.setAttribute("aria-label", "Add media to this post");
  add.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>`;
  add.addEventListener("click", openPicker);
  strip.append(add);

  $("#stageFlag").textContent = "Cover";
  updateMediaTools();

  const hint = $("#mediaHint");
  if (ids.length < 2) {
    hint.hidden = false;
    hint.textContent = "Add a second photo or video to reorder or swap.";
    hint.classList.remove("is-active");
  } else {
    hint.hidden = false;
    hint.textContent = state.swappingMedia
      ? "Tap two items below to swap them."
      : "Use Left / Right to move the highlighted item, or tap Swap to trade two.";
    hint.classList.toggle("is-active", state.swappingMedia);
  }

  renderCoverField();
  if ($("#editorSheet") && !$("#editorSheet").hidden) updateCalendarSyncUI();
}

function onStripItemClick(id) {
  if (state.swappingMedia) {
    if (!state.swapMediaPick) {
      state.swapMediaPick = id;
      renderEditorMedia();
      return;
    }
    if (state.swapMediaPick === id) {
      state.swapMediaPick = null;
      renderEditorMedia();
      return;
    }
    const first = state.editorMediaIds.indexOf(state.swapMediaPick);
    const second = state.editorMediaIds.indexOf(id);
    if (first >= 0 && second >= 0) {
      [state.editorMediaIds[first], state.editorMediaIds[second]] = [
        state.editorMediaIds[second],
        state.editorMediaIds[first],
      ];
    }
    state.swappingMedia = false;
    state.swapMediaPick = null;
    state.editorSelectedId = id;
    renderEditorMedia();
    return;
  }

  state.editorSelectedId = id;
  renderEditorMedia();
}

function moveSelected(direction) {
  const ids = state.editorMediaIds;
  const index = ids.indexOf(state.editorSelectedId);
  const next = index + direction;
  if (index < 0 || next < 0 || next >= ids.length) return;
  [ids[index], ids[next]] = [ids[next], ids[index]];
  renderEditorMedia();
}

$("#moveLeftBtn").addEventListener("click", () => moveSelected(-1));
$("#moveRightBtn").addEventListener("click", () => moveSelected(1));

$("#swapMediaBtn").addEventListener("click", () => {
  if (state.editorMediaIds.length < 2) return;
  state.swappingMedia = !state.swappingMedia;
  state.swapMediaPick = null;
  renderEditorMedia();
});

$("#removeMediaBtn").addEventListener("click", () => {
  const ids = state.editorMediaIds;
  const index = ids.indexOf(state.editorSelectedId);
  if (ids.length < 2 || index < 0) return;
  ids.splice(index, 1);
  state.editorSelectedId = ids[Math.max(0, index - 1)];
  state.swappingMedia = false;
  state.swapMediaPick = null;
  renderEditorMedia();
});

/* Add from library */

function openPicker() {
  state.pickerSelected.clear();
  $("#mediaPicker").hidden = false;
  renderPickerGrid();
}

function closePicker() {
  $("#mediaPicker").hidden = true;
  state.pickerSelected.clear();
  revokeEditorPicker();
  $("#pickerGrid").innerHTML = "";
}

function updatePickedButton() {
  const count = state.pickerSelected.size;
  $("#addPickedBtn").disabled = count === 0;
  $("#addPickedBtn").textContent = count ? `Add ${count} ${count === 1 ? "item" : "items"}` : "Add";
}

function renderPickerGrid() {
  revokeEditorPicker();
  const grid = $("#pickerGrid");
  grid.innerHTML = "";
  const available = state.media.filter((item) => !state.editorMediaIds.includes(item.id));

  if (!available.length) {
    grid.innerHTML = `<p class="picker-empty">Every photo and video in your library is already in this post.</p>`;
    updatePickedButton();
    return;
  }

  for (const media of available) {
    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "picker-cell";
    cell.dataset.id = media.id;
    cell.setAttribute("aria-label", `Add ${media.name}`);
    if (state.pickerSelected.has(media.id)) cell.classList.add("is-picked");

    if (media.thumb) {
      const url = URL.createObjectURL(media.thumb);
      state.editorPickerUrls.push(url);
      const img = new Image();
      img.src = url;
      img.alt = "";
      cell.append(img);
    } else {
      cell.innerHTML = `<span class="thumb-fallback">${IMAGE_ICON}</span>`;
    }

    cell.addEventListener("click", () => {
      if (state.pickerSelected.has(media.id)) state.pickerSelected.delete(media.id);
      else state.pickerSelected.add(media.id);
      cell.classList.toggle("is-picked", state.pickerSelected.has(media.id));
      updatePickedButton();
    });
    grid.append(cell);
  }
  updatePickedButton();
}

$("#closePickerBtn").addEventListener("click", closePicker);

$("#addPickedBtn").addEventListener("click", () => {
  const additions = [...state.pickerSelected];
  if (!additions.length) return;
  state.editorMediaIds.push(...additions);
  state.editorSelectedId = additions[0];
  closePicker();
  renderEditorMedia();
});

/* Reel cover */

function renderCoverField() {
  const field = $("#coverField");
  const isReel = editorIsReel();
  field.hidden = !isReel;

  if (!isReel) {
    $("#coverPicker").hidden = true;
    revokeCoverVideo();
    revokeCoverThumb();
    $("#coverThumb").innerHTML = "";
    $("#coverState").textContent = "";
    $("#coverTimeLabel").textContent = "";
    return;
  }

  const media = state.media.find((item) => item.id === state.editorMediaIds[0]);
  const blob = state.editorCover || (media && media.thumb);
  revokeCoverThumb();
  const thumb = $("#coverThumb");
  thumb.innerHTML = "";
  if (blob) {
    const url = URL.createObjectURL(blob);
    state.editorCoverThumbUrl = url;
    const img = new Image();
    img.src = url;
    img.alt = "";
    thumb.append(img);
  }

  $("#coverState").textContent = state.editorCover ? "Custom frame" : "Default frame";
  $("#coverTimeLabel").textContent = state.editorCover
    ? `Chosen at ${formatDuration(state.editorCoverTime)}`
    : "Uses the video’s opening frame";
}

async function loadCoverVideo(media) {
  revokeCoverVideo();
  const blob = await getFile(media.id);
  if (!blob) {
    toast("That video is missing from this phone.");
    return;
  }

  const url = URL.createObjectURL(blob);
  state.coverVideoUrl = url;
  const video = $("#coverVideo");
  $("#coverScrubLabel").textContent = "Loading…";

  try {
    await new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error("The video could not be opened."));
      video.src = url;
    });

    const duration = Number.isFinite(video.duration) ? video.duration : media.duration || 1;
    const start = Math.min(state.editorCoverTime || 0, Math.max(0, duration - 0.05));
    video.currentTime = start;
    $("#coverRange").value = String(duration > 0 ? Math.round((start / duration) * 1000) : 0);
    $("#coverScrubLabel").textContent = formatDuration(start);
    $("#coverPicker").scrollIntoView({ block: "nearest", behavior: "smooth" });
  } catch (error) {
    console.error(error);
    toast("That video could not be previewed.");
    $("#coverPicker").hidden = true;
    revokeCoverVideo();
  }
}

$("#changeCoverBtn").addEventListener("click", async () => {
  const picker = $("#coverPicker");
  if (!picker.hidden) {
    picker.hidden = true;
    revokeCoverVideo();
    return;
  }

  const media = currentEditorMedia();
  if (!media || media.kind !== "video") return;
  picker.hidden = false;
  await loadCoverVideo(media);
});

$("#coverRange").addEventListener("input", () => {
  const video = $("#coverVideo");
  if (!video || !video.duration) return;
  const time = (Number($("#coverRange").value) / 1000) * video.duration;
  video.currentTime = time;
  $("#coverScrubLabel").textContent = formatDuration(time);
});

$("#useCoverBtn").addEventListener("click", async () => {
  const video = $("#coverVideo");
  if (!video || !video.videoWidth) {
    toast("Wait for the video to load, then try again.");
    return;
  }

  try {
    if (video.seeking) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 1600);
        video.addEventListener("seeked", () => { clearTimeout(timer); resolve(); }, { once: true });
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 120));

    const scale = Math.min(1, 720 / video.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) throw new Error("No frame was captured.");

    state.editorCover = blob;
    state.editorCoverTime = video.currentTime;
    $("#coverPicker").hidden = true;
    revokeCoverVideo();
    renderCoverField();
    toast("Cover chosen.");
  } catch (error) {
    console.error(error);
    toast("That frame could not be used.");
  }
});

/* Open and save */

function openEditor(post = null, incoming = null, { defaultDate = null } = {}) {
  if (post) post = state.posts.find((entry) => entry.id === post.id) || post;
  let ids;
  if (post) ids = [...post.mediaIds];
  else if (Array.isArray(incoming)) ids = [...incoming];
  else if (incoming) ids = [incoming];
  else ids = [];

  ids = [...new Set(ids)].filter((id) => state.media.some((item) => item.id === id));
  if (!ids.length) {
    toast("That media is no longer in the library.");
    return;
  }

  clearEditorMedia();
  state.editingPost = post;
  state.editorMediaIds = ids;
  state.editorSelectedId = ids[0];
  state.editorStatus = post ? post.status : "draft";
  state.editorCover = post && post.cover && post.cover.size ? post.cover : null;
  state.editorCoverTime = (post && post.coverTime) || 0;

  $("#editorTitle").textContent = post ? "Edit post" : "New post";
  $("#deletePostBtn").hidden = !post;
  $("#savePostBtn").disabled = false;

  renderEditorMedia();

  let planned = defaultPlannedDate();
  if (post && post.scheduledAt) {
    planned = new Date(post.scheduledAt);
  } else if (defaultDate) {
    const [year, month, day] = defaultDate.split("-").map(Number);
    planned = new Date(year, month - 1, day, 9, 0, 0, 0);
  }
  $("#postDate").value = inputDate(planned);
  $("#postTime").value = inputTime(planned);

  $("#postCaption").value = post ? post.caption || "" : "";
  $("#captionCount").textContent = $("#postCaption").value.length;

  setEditorStatus(state.editorStatus);
  openSheet($("#editorSheet"));
}

async function saveEditor() {
  const ids = [...state.editorMediaIds];
  const first = state.media.find((item) => item.id === ids[0]);
  if (!ids.length || !first) {
    toast("A post needs at least one photo or video.");
    return;
  }

  const dateValue = $("#postDate").value;
  const timeValue = $("#postTime").value;
  let scheduledAt = null;
  if (dateValue && timeValue) {
    const [year, month, day] = dateValue.split("-").map(Number);
    const [hours, minutes] = timeValue.split(":").map(Number);
    const planned = new Date(year, month - 1, day, hours, minutes, 0, 0);
    if (!Number.isNaN(planned.getTime())) scheduledAt = planned.toISOString();
  }

  if (state.editorStatus === "scheduled" && !scheduledAt) {
    toast("Choose a date and time to schedule this post.");
    return;
  }

  const existing = state.editingPost;
  const post = existing
    ? { ...existing }
    : {
        id: newId(),
        mediaIds: ids,
        caption: "",
        scheduledAt: null,
        status: "draft",
        createdAt: Date.now(),
        postedAt: null,
      };

  post.mediaIds = ids;
  post.caption = $("#postCaption").value.slice(0, 2200);
  post.scheduledAt = scheduledAt;
  post.status = state.editorStatus;
  post.updatedAt = Date.now();
  post.type = ids.length > 1 ? "carousel" : first.kind === "video" ? "reel" : "photo";

  if (post.type === "reel") {
    post.cover = state.editorCover || null;
    post.coverTime = state.editorCoverTime || 0;
  } else {
    delete post.cover;
    delete post.coverTime;
  }

  if (post.status === "posted") {
    post.postedAt = post.postedAt || (scheduledAt ? new Date(scheduledAt).getTime() : Date.now());
  } else {
    post.postedAt = null;
  }

  try {
    await savePost(post);
    const message =
      post.status === "scheduled" && post.scheduledAt
        ? `Scheduled for ${whenDate.format(new Date(post.scheduledAt))}.`
        : post.status === "posted"
          ? "Marked as posted."
          : existing
            ? "Post updated."
            : "Draft saved.";
    closeSheets();
    state.editingPost = null;
    await refreshAll();
    switchTab("feed");
    toast(message);
  } catch (error) {
    console.error(error);
    toast("That post could not be saved.");
  }
}

$("#savePostBtn").addEventListener("click", saveEditor);

$("#deletePostBtn").addEventListener("click", async () => {
  if (!state.editingPost) return;
  if (!confirm("Delete this post? The photo stays in your library.")) return;
  try {
    await removePost(state.editingPost.id);
    state.editingPost = null;
    closeSheets();
    await refreshAll();
    switchTab("feed");
    toast("Post deleted.");
  } catch (error) {
    console.error(error);
    toast("That post could not be deleted.");
  }
});

$("#postStatus").addEventListener("click", (event) => {
  const btn = event.target.closest("button[data-status]");
  if (btn) setEditorStatus(btn.dataset.status);
});

$("#postCaption").addEventListener("input", () => {
  $("#captionCount").textContent = $("#postCaption").value.length;
});

/* ---------- Install banner ---------- */

const isStandalone =
  window.navigator.standalone === true ||
  window.matchMedia("(display-mode: standalone)").matches;
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const isSafari = isIOS && /Safari/.test(navigator.userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent);

if (isIOS && isSafari && !isStandalone && !localStorage.getItem("feedplan-install-dismissed")) {
  $("#installBanner").hidden = false;
}

$("#dismissInstall").addEventListener("click", () => {
  $("#installBanner").hidden = true;
  localStorage.setItem("feedplan-install-dismissed", "1");
});

/* ---------- Boot ---------- */

$("#todayDate").textContent = longDate(today);
setupCalendar();
refreshAll();
refreshBackupStatus();

const hashTab = location.hash.slice(1);
if (hashTab && $('[data-screen="' + hashTab + '"]')) switchTab(hashTab, { updateHash: false });

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Offline cache failed to start:", err);
    });
  });
}
