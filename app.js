// Haiku web beta: the whole app (Welcome, My maps, the map screen, the user's own
// waypoints, About Haiku and the User's Manual). Plain JavaScript with no build step: edit
// this file and reload.
//
// How it fits together:
//   - Screens are the <section class="view"> blocks in index.html. The address after # says
//     which one shows: #welcome, #maps, #map/<map id>, #about, #share (About with the QR
//     code, for showing someone in person) or #manual.
//   - Maps are PMTiles files. Opening one keeps a copy on the phone (store.js), so it opens
//     again with no signal. The page itself is kept by the service worker (sw.js).
//   - The user's waypoints are stored by coordinates, so each one shows on every map that
//     covers its spot.
//   - Nothing is sent anywhere. "Check alignment" and links in waypoints need a signal.

"use strict";

const APP_VERSION = "0.9.0";

// The Map Store shows in the Haiku menu once the website exists: put its address here.
const MAP_STORE_URL = "";

// ---------------------------------------------------------------- small helpers

const $ = (selector) => document.querySelector(selector);

function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function newId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

// 42.66244, −108.99816 (with a real minus sign, as on the designs)
function fmtCoords(lat, lon) {
  const f = (n) => (n < 0 ? "−" : "") + Math.abs(n).toFixed(5);
  return `${f(lat)}, ${f(lon)}`;
}

function fmtSize(bytes) {
  if (!bytes) return "";
  return bytes >= 1e9 ? (bytes / 1e9).toFixed(1) + " GB" : Math.round(bytes / 1048576) + " MB";
}

function fmtFeet(metres) { return Math.round(metres * 3.28084) + " ft"; }

function fmtDistance(metres) {
  const miles = metres / 1609.344;
  if (miles < 0.1) return Math.max(10, Math.round(metres * 3.28084 / 10) * 10) + " ft";
  return miles < 10 ? miles.toFixed(1) + " mi" : Math.round(miles) + " mi";
}

// Distance in metres between two points (haversine).
function distanceM(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin((lat2 - lat1) * r / 2) ** 2 +
    Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(a));
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

let toastTimer = null;
function toast(message, ms = 3500) {
  const box = $("#toast");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, ms);
}

function isStandalone() {
  return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
}

const ICONS = {
  close: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg>',
  chevron: '<svg class="chev" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  camera: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  link: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  external: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  pencil: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
  trash: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>',
  flag: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 21V4"/><path d="M6 4h11l-2.5 4 2.5 4H6"/></svg>',
  layers: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
  info: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01"/></svg>',
  remove: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/></svg>',
  warning: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5"/><path d="M12 18h.01"/></svg>',
  noLocation: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M4 4l16 16"/></svg>',
  store: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  mark: '<svg width="24" height="24" viewBox="-1 -3 30 30" fill="currentColor" aria-hidden="true"><use href="#mark"/></svg>',
  book: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/><path d="M9 7.5h6"/></svg>',
  location: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="currentColor"/><path d="M12 2v3"/><path d="M12 19v3"/><path d="M2 12h3"/><path d="M19 12h3"/></svg>',
  share: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="M7.5 7.5L12 3l4.5 4.5"/><path d="M8 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2"/></svg>',
  searching: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5"/></svg>'
};

// ---------------------------------------------------------------- app state

const state = {
  maps: [],          // map records: saved on the phone, plus any opened this session
  waypoints: [],     // the user's own waypoints (all maps)
  current: null,     // the map record on screen
  fix: null,         // last GPS position { lat, lon, accuracy }
  gps: "idle",       // idle | waiting | ok | denied (blocked in Settings) | off (turned off in ⋯)
  locationOff: Settings.get("locationOff") === "1",  // item 20: stays off until turned on
  watchId: null,
  following: false,
  compass: false,    // the map turns with the phone's compass
  aligning: false,
  sheet: null,       // what the bottom sheet shows: add | waypoint | more | list | info | confirm
  draft: null,       // the waypoint being added or edited
  draftStart: null,  // the form as it opened, to tell whether closing it loses anything (item 39)
  selectedId: null,  // waypoint whose popup is open
  storageOk: true
};

// ---------------------------------------------------------------- screens and the address bar

function showView(name) {
  document.body.dataset.view = name;     // the message box sits higher on the map screen
  for (const view of document.querySelectorAll(".view")) {
    view.classList.toggle("is-active", view.id === "view-" + name);
  }
  if (name !== "map") { stopGps(); closeSheet(); if (state.compass) setCompass(false, "left the map screen"); }
  if (name !== "maps") closeAppMenu();
}

function go(hash, replace = false) {
  if (replace) { history.replaceState(null, "", hash); route(); }
  else if (location.hash === hash) route();
  else location.hash = hash;
}

// Whether the map screen was opened from My maps (one step back in the history). Then the
// app's back arrow steps back too, so it agrees with the phone's own back button and swipe
// instead of piling up screens to go round in circles through.
let lastHash = null;
let backIsHistory = false;

function route() {
  const hash = location.hash;
  const from = lastHash;
  lastHash = hash;
  if (hash.startsWith("#map/")) {
    const id = decodeURIComponent(hash.slice(5));
    const rec = state.maps.find((m) => m.id === id);
    backIsHistory = from === "#maps";
    if (rec) return openMap(rec);
    return go("#maps", true);
  }
  if (hash === "#welcome") {
    // Welcome shows by itself on first open; opened again from the Haiku menu, it shows
    // How to use Haiku instead of the first-open buttons (its wordmark goes home, item 40).
    const again = Settings.get("welcomed") === "1";
    for (const el of document.querySelectorAll("[data-revisit]")) el.hidden = !again;
    for (const el of document.querySelectorAll("[data-first-open]")) el.hidden = again;
    backIsHistory = again && from === "#maps";
    return showView("welcome");
  }
  if (hash === "#about" || hash === "#share") {
    // About Haiku. #share is the same page with the QR code on top, for showing someone in
    // person; it replaces Welcome in the history (the hidden tap), so back still goes one step.
    $("#view-about").classList.toggle("is-share", hash === "#share");
    $("#about-version").textContent = `Haiku beta ${APP_VERSION}`;
    if (!(hash === "#share" && from === "#welcome")) backIsHistory = from === "#maps";
    return showPage("about");
  }
  if (hash === "#manual") {
    $("#manual-version").textContent = `Beta ${APP_VERSION} · by MountainPrana Map Works`;
    backIsHistory = from === "#maps";
    return showPage("manual");
  }
  if (hash === "#maps") { renderMaps(); return showView("maps"); }
  return go(Settings.get("welcomed") ? "#maps" : "#welcome", true);
}

window.addEventListener("hashchange", route);

// About and the manual always open at the top.
function showPage(name) {
  showView(name);
  $(`#view-${name} .page-scroll`).scrollTop = 0;
  $(`#view-${name}`).classList.remove("is-scrolled");
}

function backToMaps() {
  if (backIsHistory) { backIsHistory = false; history.back(); }
  else go("#maps", true);
}

// ---------------------------------------------------------------- My maps

let thumbUrls = [];

function renderMaps() {
  thumbUrls.forEach((u) => URL.revokeObjectURL(u));
  thumbUrls = [];
  // One card per map, and one per map set (its sheets, item 46).
  const card = ({ m, title, sheets }) => {
    let thumb = '<span class="map-thumb" aria-hidden="true"></span>';
    if (m.thumb) {
      const url = URL.createObjectURL(m.thumb);
      thumbUrls.push(url);
      thumb = `<img class="map-thumb" src="${url}" alt="">`;
    }
    const size = sheets.reduce((sum, x) => sum + (x.size || 0), 0);
    const count = m.set ? Math.max(m.set.count, sheets.length) : 1;
    const meta = [m.region, m.set && `${count} sheets`, fmtSize(size)].filter(Boolean).join(" · ");
    const badge = sheets.some((x) => x.url) ? '<span class="badge badge-warn">Test file</span>'
      : !sheets.every((x) => x.saved) ? '<span class="badge badge-warn">Not saved on this phone</span>'
      : sheets.length < count ? `<span class="badge badge-warn">${sheets.length} of ${count} sheets on this phone</span>`
      : '<span class="badge badge-offline">Offline ready</span>';
    return `<button type="button" class="map-card" data-action="open-map" data-id="${esc(m.id)}">
      ${thumb}
      <span class="map-card-text">
        <span class="map-card-title">${esc(title)}</span>
        ${meta ? `<span class="map-card-meta">${esc(meta)}</span>` : ""}
        ${badge}
      </span>${ICONS.chevron}</button>`;
  };
  const entries = [];
  const sets = new Map();
  for (const m of state.maps) {
    if (!m.set) { entries.push({ m, title: m.title, sheets: [m] }); continue; }
    if (!sets.has(m.set.id)) sets.set(m.set.id, []);
    sets.get(m.set.id).push(m);
  }
  for (const sheets of sets.values()) {
    sheets.sort((a, b) => a.set.sheet - b.set.sheet);
    entries.push({ m: sheets[0], title: mapTitle(sheets[0]), sheets });
  }
  const sorted = entries.sort((a, b) => a.title.localeCompare(b.title));
  const mpmw = sorted.filter((x) => x.m.publisher === "mpmw");
  const own = sorted.filter((x) => x.m.publisher !== "mpmw");
  $("#mpmw-section").hidden = mpmw.length === 0;
  $("#mpmw-list").innerHTML = mpmw.map(card).join("");
  $("#own-list").innerHTML = own.map(card).join("");
  $("#maps-sub-text").textContent = state.maps.length
    ? "Every map here works with no signal"
    : "Open a map once and it works with no signal";
  $("#install-hint").hidden = isStandalone() || Settings.get("installHintHidden") === "1" ||
    !/iPhone|iPad|iPod/.test(navigator.userAgent);
  $("#app-version").textContent = `Haiku beta ${APP_VERSION} · by MountainPrana Map Works`;
}

// ---------------------------------------------------------------- opening a map file

// A blob (a map file kept on the phone) as a PMTiles source. The key must be unique,
// because MapLibre finds the file by it.
function blobSource(blob, key) {
  return {
    getKey: () => key,
    getBytes: async (offset, length) => ({ data: await blob.slice(offset, offset + length).arrayBuffer() })
  };
}

function archiveFor(rec) {
  if (rec.url) return new pmtiles.PMTiles(rec.url);
  return new pmtiles.PMTiles(blobSource(rec.file, "map-" + rec.id));
}

// Title, region and maker, from the info written into the file by tools/set-map-info.py.
function readMapInfo(meta, fileName) {
  const base = fileName.replace(/\.[^.]+$/, "");
  const m = meta && typeof meta.mpmw === "object" ? meta.mpmw : null;
  const name = meta && typeof meta.name === "string" && meta.name !== "map" ? meta.name : "";
  if (m && m.id) {
    return { id: "mpmw-" + m.id, title: m.title || name || base, region: m.region || "",
      version: m.version || "", publisher: "mpmw", printed: readPrinted(m),
      set: readSet(m), frame: readFrame(m) };
  }
  return { id: null, title: name || base, region: "", version: "", publisher: null, printed: [],
    set: null, frame: null };
}

// A sheet of a map set (item 46): which set, and which sheet of how many.
function readSet(m) {
  const s = m.set;
  if (!s || typeof s !== "object" || !s.id || !(Number(s.sheet) >= 1)) return null;
  const sheet = Number(s.sheet), count = Number(s.count);
  return { id: String(s.id), title: String(s.title || ""), sheet, count: count >= sheet ? count : sheet };
}

// The corners of the map frame on the printed page, as [lon, lat] pairs (the page around it
// holds the legend and the profile).
function readFrame(m) {
  const f = m.frame;
  if (!Array.isArray(f) || f.length < 3) return null;
  const pts = f.map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [NaN, NaN]));
  return pts.every(([x, y]) => isFinite(x) && isFinite(y)) ? pts : null;
}

// Reads a map file into a map record, or explains (in a toast) why it can't. quiet: no
// "Opening map…" toast, for several files at once.
async function readMapFile(file, quiet = false) {
  if (/\.(tiff?|pdf)$/i.test(file.name)) {
    toast("Haiku can't convert GeoTIFF or GeoPDF files on the phone yet. For the beta, the map needs to be a .pmtiles file.", 6000);
    return null;
  }
  if (!quiet) toast("Opening map…", 20000);
  let archive, header, meta;
  try {
    archive = new pmtiles.PMTiles(blobSource(file, "check-" + newId()));
    header = await archive.getHeader();
    meta = await archive.getMetadata().catch(() => ({}));
  } catch {
    toast("That file isn't a map Haiku can open. Choose a .pmtiles map file.", 5000);
    return null;
  }
  if (![2, 3, 4, 5].includes(header.tileType)) {
    toast("This .pmtiles file holds vector tiles. Haiku shows printed (image) maps only.", 5000);
    return null;
  }
  const info = readMapInfo(meta, file.name);
  const rec = {
    id: info.id || "file-" + newId(),
    title: info.title, region: info.region, version: info.version, publisher: info.publisher,
    printed: info.printed, set: info.set, frame: info.frame, fileName: file.name, size: file.size,
    bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
    minZoom: header.minZoom, maxZoom: header.maxZoom,
    addedAt: Date.now(), file, thumb: null, saved: false
  };
  // The same imported file opened twice replaces the first copy.
  const same = state.maps.find((m) => (info.id ? m.id === info.id
    : m.fileName === file.name && m.size === file.size && !m.publisher));
  if (same) rec.id = same.id;
  rec.thumb = await makeThumbnail(archive, header).catch(() => null);
  return rec;
}

function addMapRecord(rec) {
  state.maps = state.maps.filter((m) => m.id !== rec.id).concat(rec);
  if (state.current && state.current.id === rec.id) state.current = null; // reload it
}

async function openMapFile(file) {
  if (!file) return;
  const rec = await readMapFile(file);
  if (!rec) return;
  addMapRecord(rec);
  Settings.set("welcomed", "1");
  go("#map/" + encodeURIComponent(rec.id));
  saveMap(rec);
}

// Several files at once: a map set's sheets (item 46), or a few maps. Each is opened and
// saved in turn; then the first one (a set's lowest sheet) opens.
async function openMapFiles(files) {
  if (files.length < 2) return openMapFile(files[0]);
  let first = null, saved = 0, skipped = 0;
  for (const [i, file] of files.entries()) {
    toast(`Opening map ${i + 1} of ${files.length}…`, 60000);
    const rec = await readMapFile(file, true);
    if (!rec) { skipped++; continue; }
    addMapRecord(rec);
    if (!first || (rec.set && first.set && rec.set.id === first.set.id && rec.set.sheet < first.set.sheet)) first = rec;
    if (await saveMap(rec, true)) saved++;
  }
  if (!first) return;
  Settings.set("welcomed", "1");
  if (first.set) Settings.set("sheet:" + first.set.id, first.id);
  go("#map/" + encodeURIComponent(first.id));
  const opened = files.length - skipped;
  toast(saved === opened
    ? `Saved ${saved} maps on this phone. They work with no signal.` + (skipped ? ` ${skipped} files weren't maps Haiku can open.` : "")
    : `Saved ${saved} of ${opened} maps on this phone (not enough space?). The others work until you close Haiku.`, 6000);
}

// Keeps the map on the phone. quiet: no toasts (several files at once). True if saved.
async function saveMap(rec, quiet = false) {
  if (!state.storageOk) {
    toast("This browser can't save maps (private browsing?). The map works until you close Haiku.", 6000);
    return false;
  }
  if (!quiet) toast("Saving the map on this phone…", 30000);
  try {
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    const { saved, ...record } = rec;
    await Store.put("maps", record);
    rec.saved = true;
    if (!quiet) toast("Saved on this phone. It works with no signal.");
    if ($("#view-maps").classList.contains("is-active")) renderMaps();
    return true;
  } catch (err) {
    console.error(err);
    if (!quiet) toast("Couldn't save the map on this phone (not enough space?). It works until you close Haiku.", 6000);
    return false;
  }
}

// For testing on a computer: index.html?map=../maps/worthy-weekend/map.pmtiles opens a file
// from the test server without saving it. Repeat map= to open a map set's sheets.
async function openMapUrls(urls) {
  let first = null;
  for (const url of urls) {
    try {
      const archive = new pmtiles.PMTiles(url);
      const header = await archive.getHeader();
      const meta = await archive.getMetadata().catch(() => ({}));
      const info = readMapInfo(meta, url.split("/").pop());
      const rec = {
        id: "url-" + url, url, title: info.title, region: info.region, version: info.version,
        publisher: info.publisher, printed: info.printed, set: info.set, frame: info.frame,
        fileName: url.split("/").pop(), size: 0,
        bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
        minZoom: header.minZoom, maxZoom: header.maxZoom, addedAt: Date.now(), saved: false,
        thumb: await makeThumbnail(archive, header).catch(() => null)
      };
      addMapRecord(rec);
      first = first || rec;
    } catch (err) {
      console.error(err);
      toast("Couldn't open " + url, 5000);
    }
  }
  if (!first) return route();
  Settings.set("welcomed", "1");
  go("#map/" + encodeURIComponent(first.id), true);
}

// A small picture of the whole page for the My maps list, drawn from the map's own tiles.
async function makeThumbnail(archive, header) {
  const worldX = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
  const worldY = (lat, z) => {
    const s = Math.sin(lat * Math.PI / 180);
    return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z;
  };
  let z = header.maxZoom;
  for (; z > header.minZoom; z--) {
    const w = Math.floor(worldX(header.maxLon, z) / 256) - Math.floor(worldX(header.minLon, z) / 256) + 1;
    const h = Math.floor(worldY(header.minLat, z) / 256) - Math.floor(worldY(header.maxLat, z) / 256) + 1;
    if (w * h <= 9) break;
  }
  const x0 = worldX(header.minLon, z), x1 = worldX(header.maxLon, z);
  const y0 = worldY(header.maxLat, z), y1 = worldY(header.minLat, z);
  const scale = Math.min(1, 320 / (x1 - x0));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round((x1 - x0) * scale);
  canvas.height = Math.round((y1 - y0) * scale);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const mime = { 2: "image/png", 3: "image/jpeg", 4: "image/webp", 5: "image/avif" }[header.tileType];
  for (let tx = Math.floor(x0 / 256); tx <= Math.floor(x1 / 256); tx++) {
    for (let ty = Math.floor(y0 / 256); ty <= Math.floor(y1 / 256); ty++) {
      const tile = await archive.getZxy(z, tx, ty);
      if (!tile || !tile.data) continue;
      const bitmap = await createImageBitmap(new Blob([tile.data], { type: mime }));
      ctx.drawImage(bitmap, (tx * 256 - x0) * scale, (ty * 256 - y0) * scale, 256 * scale, 256 * scale);
    }
  }
  return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
}

// ---------------------------------------------------------------- map sets (item 46)
//
// A map set is an atlas: printed pages ("sheets") that cover a long route between them,
// one .pmtiles file per sheet. Each file carries the set's id, its sheet number and the
// corners of its map frame (tools/make-map-set.py). My maps lists the set once. The map
// screen shows one sheet at a time, as printed, and steps to the neighboring sheet when you
// pan or walk off the edge of the map frame, with no trip back to My maps.

// Leave a sheet only once this far past its frame's edge (a share of the frame's size), so
// walking along the edge doesn't flip back and forth between two sheets.
const SHEET_EDGE_SHARE = 0.02;

function mapTitle(rec) {
  return (rec.set && rec.set.title) || rec.title;
}

// The sheets of rec's set that are on this phone, in order (just rec for a single map).
function sheetsOf(rec) {
  if (!rec) return [];
  if (!rec.set) return [rec];
  return state.maps.filter((m) => m.set && m.set.id === rec.set.id)
    .sort((a, b) => a.set.sheet - b.set.sheet);
}

function frameOf(rec) {
  if (rec.frame) return rec.frame;
  const [w, s, e, n] = rec.bounds;
  return [[w, n], [e, n], [e, s], [w, s]];
}

function frameCenter(rec) {
  const f = frameOf(rec);
  return [f.reduce((a, p) => a + p[0], 0) / f.length, f.reduce((a, p) => a + p[1], 0) / f.length];
}

// Whether a spot is inside the sheet's map frame (grown by `grow`, a share of its size).
function inFrame(rec, lat, lon, grow = 0) {
  const [cx, cy] = frameCenter(rec);
  const k = 1 + 2 * grow;
  const poly = frameOf(rec).map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k]);
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// The sheet whose map frame holds a spot: the one showing if it does, else the nearest
// other sheet of the set that does. Null if none on this phone does.
function sheetAt(lat, lon) {
  const cur = state.current;
  if (!cur) return null;
  if (inFrame(cur, lat, lon)) return cur;
  const near = (m) => { const [x, y] = frameCenter(m); return (x - lon) ** 2 + (y - lat) ** 2; };
  return sheetsOf(cur).filter((m) => m !== cur && inFrame(m, lat, lon))
    .sort((a, b) => near(a) - near(b))[0] || null;
}

// Which sheet to open from My maps: the one you're standing on, else the one you last had
// open, else the first.
function sheetToOpen(rec) {
  if (!rec.set) return rec;
  const sheets = sheetsOf(rec);
  if (state.fix) {
    const here = sheets.find((m) => inFrame(m, state.fix.lat, state.fix.lon));
    if (here) return here;
  }
  return sheets.find((m) => m.id === Settings.get("sheet:" + rec.set.id)) || sheets[0];
}

// After the map moves: if the spot in the middle of the screen (or, while following, where
// you are) has gone past this sheet's frame and onto another sheet's, show that sheet.
function stepSheetIfNeeded() {
  const cur = state.current;
  if (!cur || !cur.set) return;
  const c = map.getCenter();
  const [lat, lon] = state.following && state.fix ? [state.fix.lat, state.fix.lon] : [c.lat, c.lng];
  if (inFrame(cur, lat, lon, SHEET_EDGE_SHARE)) return;
  const next = sheetAt(lat, lon);
  if (next && next !== cur) showSheet(next, false);
}

// Show another sheet of the set on screen. fit: show the whole page (the arrows); otherwise
// the map stays where it is (panning or walking onto the next sheet).
function showSheet(rec, fit) {
  if (!rec || rec === state.current) return;
  showPrinted(rec, true);
  state.current = rec;
  Settings.set("sheet:" + rec.set.id, rec.id);
  const hash = "#map/" + encodeURIComponent(rec.id);
  history.replaceState(null, "", hash);
  lastHash = hash;
  if (fit) {
    setFollowing(false);
    if (state.compass) setCompass(false, "changed sheet");
    fitWhole();
  }
  renderWaypointMarkers();
  renderPrintedSpots();
  renderSetNav();
  renderGpsCard();
  if (state.sheet === "info") openInfo();
}

function stepSheet(dir) {
  const cur = state.current;
  if (!cur || !cur.set) return;
  const sheets = sheetsOf(cur);
  const i = sheets.indexOf(cur);
  showSheet(sheets[i + dir], true);
}

function renderSetNav() {
  const cur = state.current;
  const nav = $("#set-nav");
  nav.hidden = !(cur && cur.set);
  $("#view-map").classList.toggle("has-set-nav", !nav.hidden);
  if (nav.hidden) return;
  const sheets = sheetsOf(cur);
  const i = sheets.indexOf(cur);
  $("#set-nav-label").textContent = `Sheet ${cur.set.sheet} of ${cur.set.count}`;
  nav.querySelector('[data-action="sheet-prev"]').disabled = i <= 0;
  nav.querySelector('[data-action="sheet-next"]').disabled = i >= sheets.length - 1;
}

// ---------------------------------------------------------------- the map screen

let map = null;
let mapReady = null;
let protocol = null;
let gpsMarker = null;
let draftMarker = null;
const waypointMarkers = new Map(); // waypoint id -> MapLibre marker

// The printed page is a raster layer with its own source, both named printedLayer. Stepping
// to another sheet of a set adds the new page on top and removes the old one once the new
// one has drawn, so the map doesn't flash empty in between.
let printedLayer = null;
let printedCount = 0;
const stalePrinted = new Set();

function showPrinted(rec, smooth) {
  const archive = archiveFor(rec);
  protocol.add(archive);
  const id = "printed-" + (++printedCount);
  map.addSource(id, {
    type: "raster", tileSize: 256, bounds: rec.bounds,
    url: "pmtiles://" + archive.source.getKey()
  });
  map.addLayer({ id, type: "raster", source: id,
    paint: { "raster-resampling": "linear", "raster-fade-duration": 0,
      "raster-opacity": state.aligning ? 0.55 : 1 } },
    map.getLayer("printed-spots") ? "printed-spots" : undefined);
  if (printedLayer) {
    if (smooth) stalePrinted.add(printedLayer);
    else removePrinted(printedLayer);
  }
  printedLayer = id;
  if (smooth) map.once("idle", clearStalePrinted);
}

function removePrinted(id) {
  if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(id)) map.removeSource(id);
}

function clearStalePrinted() {
  for (const id of stalePrinted) removePrinted(id);
  stalePrinted.clear();
}

function ensureMap() {
  if (map) return;
  protocol = new pmtiles.Protocol();
  maplibregl.addProtocol("pmtiles", protocol.tile);
  map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      sources: {
        // Reference map for "Check alignment" only. Needs a signal.
        osm: { type: "raster", tileSize: 256, maxzoom: 19,
          tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"] }
      },
      layers: [
        { id: "surround", type: "background", paint: { "background-color": cssVar("--map-surround") } },
        { id: "osm", type: "raster", source: "osm", layout: { visibility: "none" } }
      ]
    },
    center: [-108.97, 42.67], zoom: 12,
    maxZoom: 19,              // tiles stop at 17; 18 and 19 just enlarge them
    // Two fingers can twist the map (except in compass mode, where the compass turns it).
    // Right-click stays "add a waypoint" on a computer, so the mouse can't turn the map.
    dragRotate: false, pitchWithRotate: false, touchPitch: false, boxZoom: false,
    attributionControl: false
  });
  map.addControl(new maplibregl.ScaleControl({ unit: "imperial", maxWidth: 90 }), "bottom-left");
  mapReady = new Promise((resolve) => map.once("load", resolve));

  // Dragging the map stops following you. In compass mode a resting or shifting thumb is
  // ignored: only a drag of COMPASS_DRAG_EXIT_PX (about 1/4 inch) leaves compass mode, and
  // a smaller one is undone when the finger lifts (item 19). Pinching to zoom doesn't count.
  let dragFrom = null;
  map.on("dragstart", (e) => {
    const touches = e.originalEvent && e.originalEvent.touches;
    if (touches && touches.length > 1) return;
    if (state.compass) { dragFrom = pointOf(e.originalEvent); return; }
    setFollowing(false);
  });
  map.on("drag", (e) => {
    if (!state.compass || !dragFrom) return;
    const p = pointOf(e.originalEvent);
    if (p && Math.hypot(p.x - dragFrom.x, p.y - dragFrom.y) > COMPASS_DRAG_EXIT_PX) {
      dragFrom = null;
      setFollowing(false);
      setCompass(false, "dragged the map");
    }
  });
  map.on("dragend", () => { dragFrom = null; });
  map.on("rotate", onRotate);
  map.on("moveend", stepSheetIfNeeded);
  map.on("zoom", () => { sizeAccuracyCircle(); sizeWaypointsForZoom(); });
  sizeWaypointsForZoom();
  map.on("click", (e) => {
    if (e.originalEvent && e.originalEvent.target.closest(".wp-marker")) return;
    const hit = printedAt(e.point);
    if (hit) return openPrinted(hit.id);
    if (["waypoint", "more", "list", "info", "printed"].includes(state.sheet)) closeSheet();
  });
  map.on("contextmenu", (e) => { e.preventDefault(); startAdd(e.lngLat, "pressed"); });
  setupLongPress();

  // Day/Night: only the area around the printed page changes; the map itself never does.
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (map.getLayer("surround")) map.setPaintProperty("surround", "background-color", cssVar("--map-surround"));
  });
}

async function openMap(rec) {
  showView("map");
  ensureMap();
  map.resize();
  await mapReady;
  if (!state.current || state.current.id !== rec.id) {
    closeSheet();
    try {
      clearStalePrinted();
      showPrinted(rec, false);
    } catch (err) {
      console.error(err);
      toast("Couldn't open this map. Try opening its file again.", 5000);
      return go("#maps", true);
    }
    state.current = rec;
    renderSetNav();
    if (rec.set) Settings.set("sheet:" + rec.set.id, rec.id);
    // Room to move around the page (all the pages of a set), but not to lose it. Generous,
    // because a wide page on a tall phone screen (or the other way round) needs room above
    // and below.
    const all = sheetsOf(rec).map((m) => m.bounds);
    const w = Math.min(...all.map((b) => b[0])), s = Math.min(...all.map((b) => b[1]));
    const e = Math.max(...all.map((b) => b[2])), n = Math.max(...all.map((b) => b[3]));
    const padX = (rec.bounds[2] - rec.bounds[0]) * 3, padY = (rec.bounds[3] - rec.bounds[1]) * 3;
    map.setMaxBounds([[w - padX, s - padY], [e + padX, n + padY]]);
    map.setMinZoom(Math.max(0, rec.minZoom - 1));
    setAlignment(false);
    setFollowing(false);
    if (state.compass) setCompass(false, "opened a map");
    fitWhole(false);
    renderWaypointMarkers();
    renderPrintedSpots();
  }
  $("#map-title").textContent = mapTitle(rec);
  renderSetNav();
  renderGpsCard();
  showTipIfNeeded();
  startGps();
}

function fitWhole(animate = true) {
  if (!state.current) return;
  const [w, s, e, n] = state.current.bounds;
  // Fit the page between the top bar and the location card.
  const viewH = map.getContainer().offsetHeight;
  // Below the sheet chip of a map set, when it shows.
  const nav = $("#set-nav");
  let top = (nav.hidden ? $(".topbar") : nav).getBoundingClientRect().bottom + 8;
  let bottom = viewH - $("#gps-card").getBoundingClientRect().top + 8;
  if (top + bottom > viewH - 120) { top = 12; bottom = 12; }
  // The whole page is shown north up, the way it was printed.
  map.fitBounds([[w, s], [e, n]], { padding: { top, bottom, left: 12, right: 12 }, bearing: 0, animate });
}

function onCurrentMap(lat, lon) {
  if (!state.current) return false;
  const [w, s, e, n] = state.current.bounds;
  return lon >= w && lon <= e && lat >= s && lat <= n;
}

function showTipIfNeeded() {
  if (Settings.get("tipSeen") === "1") { $("#tip").hidden = true; return; }
  // Maps that carry their waypoints (item 36) have tappable printed symbols.
  $("#tip-text").textContent = printedOnMap().length
    ? "Tap a number or symbol printed on the map for its details. Press and hold anywhere to add your own waypoint."
    : "Press and hold anywhere on the map to add your own waypoint.";
  $("#tip").hidden = false;
}

function setAlignment(on) {
  state.aligning = on;
  if (!map || !map.getLayer("osm")) return;
  map.setLayoutProperty("osm", "visibility", on ? "visible" : "none");
  if (printedLayer && map.getLayer(printedLayer)) map.setPaintProperty(printedLayer, "raster-opacity", on ? 0.55 : 1);
  $("#osm-credit").hidden = !on;
}

// Keep the spot of interest visible in the strip of map between the top bar and the bottom
// sheet. (Measured, not guessed: the strip depends on the phone and on the sheet. Tall
// sheets are kept short enough in app.css that there is always a strip.)
function revealAboveSheet(lngLat) {
  const sheet = $("#sheet");
  const box = map.getContainer().getBoundingClientRect();
  const top = $(".topbar").getBoundingClientRect().bottom - box.top + 24;
  const bottom = box.height - (sheet.hidden ? 0 : sheet.offsetHeight) - 24;
  const y = map.project(lngLat).y;
  if (y >= top && y <= bottom) return;
  const targetY = bottom > top ? (top + bottom) / 2 : top;
  map.panBy([0, y - targetY], { duration: 300 });
}

// Press and hold on the map adds a waypoint there. (Phones don't all send a "long press"
// event, so it is timed here: one finger down for 0.55 s without moving.)
let lastAddAt = 0;
let swallowClickUntil = 0;
let fingersDown = 0;         // fingers on the map; following and the compass wait while > 0   // the click a browser sends when the long-pressing finger lifts
function setupLongPress() {
  const box = map.getCanvasContainer();
  let timer = null, start = null;
  let fired = false;
  const cancel = () => { clearTimeout(timer); timer = null; };
  const begin = (x, y, target) => {
    cancel();
    // Every new press starts fresh. If the lift after the last long press was missed (the
    // sheet opened under the mouse, or the finger was on a marker that got redrawn), a
    // leftover "fired" would swallow this tap, and tapping a waypoint would do nothing.
    fired = false;
    if (target && target.closest && target.closest(".wp-marker")) return;
    start = { x, y };
    timer = setTimeout(() => {
      timer = null;
      fired = true;
      const rect = box.getBoundingClientRect();
      if (navigator.vibrate) navigator.vibrate(15);
      startAdd(map.unproject([start.x - rect.left, start.y - rect.top]), "pressed");
    }, 550);
  };
  const moved = (x, y) => { if (timer && Math.hypot(x - start.x, y - start.y) > 10) cancel(); };
  // Fingers on the map are counted from every touch on the page. Counting only touches that
  // ended on the map missed a finger lifted over a marker that was redrawn meanwhile: its
  // "touchend" never reached the map, the count stayed at one, and the compass waited for
  // good (item 19). A touch whose element is gone no longer counts.
  const countFingers = (e) => {
    fingersDown = [...e.touches].filter((t) => t.target instanceof Node && box.contains(t.target)).length;
  };
  for (const type of ["touchstart", "touchend", "touchcancel"]) {
    document.addEventListener(type, countFingers, { passive: true, capture: true });
  }
  box.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) return cancel();
    begin(e.touches[0].clientX, e.touches[0].clientY, e.target);
  }, { passive: true });
  box.addEventListener("touchmove", (e) => moved(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  // Lifting the finger after a long press must not also "tap" the sheet that just opened.
  const lifted = (e) => {
    cancel();
    if (!fired) return;
    fired = false;
    swallowClickUntil = Date.now() + 400;
    if (e.cancelable) e.preventDefault();
  };
  box.addEventListener("touchend", lifted);
  box.addEventListener("touchcancel", cancel);
  box.addEventListener("mousedown", (e) => { if (e.button === 0) begin(e.clientX, e.clientY, e.target); });
  box.addEventListener("mousemove", (e) => { if (timer) moved(e.clientX, e.clientY); });
  // On the whole window: the sheet that opens can end up under the mouse, so the button
  // is often released over the sheet, not the map.
  window.addEventListener("mouseup", lifted);
  map.on("zoomstart", cancel);
}

// ---------------------------------------------------------------- GPS

function startGps() {
  if (state.locationOff) { state.gps = "off"; renderGpsCard(); return; }
  if (state.watchId !== null) return;
  if (!("geolocation" in navigator)) { state.gps = "denied"; renderGpsCard(); return; }
  if (state.gps !== "ok") { state.gps = "waiting"; renderGpsCard(); }
  state.watchId = navigator.geolocation.watchPosition(onFix, onGpsError,
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
}

function stopGps() {
  if (state.watchId !== null) navigator.geolocation.clearWatch(state.watchId);
  state.watchId = null;
}

function onFix(pos) {
  const { latitude: lat, longitude: lon, accuracy } = pos.coords;
  state.fix = { lat, lon, accuracy };
  state.gps = "ok";
  if (!gpsMarker) {
    const el = document.createElement("div");
    el.className = "gps-marker";
    // The cone shows which way the phone points (compass mode only).
    el.innerHTML = '<div class="gps-accuracy"></div>' +
      '<div class="gps-heading" hidden><svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true">' +
      '<defs><linearGradient id="heading-fade" x1="0" y1="1" x2="0" y2="0">' +
      '<stop offset="0" stop-opacity="0.75"/><stop offset="1" stop-opacity="0"/></linearGradient></defs>' +
      '<path d="M24 48L4 9a44 44 0 0 1 40 0z" fill="url(#heading-fade)"/></svg></div>' +
      '<div class="gps-dot"></div>';
    gpsMarker = new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map);
  } else {
    gpsMarker.setLngLat([lon, lat]);
  }
  sizeAccuracyCircle();
  updateHeadingCone();
  if (state.following && !state.compass && !fingersDown) map.easeTo({ center: [lon, lat], duration: 600 });
  renderGpsCard();
}

function onGpsError(err) {
  if (err.code === 1) {            // permission denied
    state.gps = "denied";
    stopGps();
    if (gpsMarker) { gpsMarker.remove(); gpsMarker = null; }
    state.fix = null;
    if (state.compass) setCompass(false, "location blocked");
    setFollowing(false);
  } else if (state.gps !== "ok") {  // no fix yet; the phone keeps trying
    state.gps = "waiting";
  }
  renderGpsCard();
}

// The accuracy circle is drawn to scale: its radius is the phone's accuracy estimate.
function sizeAccuracyCircle() {
  if (!gpsMarker || !state.fix) return;
  const metresPerPixel = 78271.517 * Math.cos(state.fix.lat * Math.PI / 180) / 2 ** map.getZoom();
  const d = Math.min(4000, 2 * state.fix.accuracy / metresPerPixel);
  const circle = gpsMarker.getElement().firstChild;
  circle.style.width = circle.style.height = d + "px";
}

function renderGpsCard() {
  const card = $("#gps-card");
  updateGpsButton();
  // Location turned off in ⋯ (item 20): no card; the location button shows it's off.
  card.hidden = state.gps === "off";
  if (card.hidden) return;
  let icon, main, sub, warn = false;
  if (state.gps === "ok" && state.fix) {
    const { lat, lon, accuracy } = state.fix;
    // On a map set, where you are can be on another of its sheets (item 46).
    const isSet = Boolean(state.current && state.current.set);
    const sheet = isSet ? sheetAt(lat, lon) : null;
    const where = !sheet ? "On this map"
      : sheet === state.current ? "On this sheet" : `On sheet ${sheet.set.sheet}`;
    if (sheet || (!isSet && onCurrentMap(lat, lon))) {
      icon = '<span class="dot"></span>';
      main = fmtCoords(lat, lon);
      // In compass mode the second line shows which way you face instead (for checking
      // against a real compass); the compass's own accuracy shows when the phone gives it.
      sub = state.compass && compass.smooth !== null
        ? `±${fmtFeet(accuracy)} · Facing ${Math.round(compass.smooth) % 360}° true` +
          (compass.accuracy > 0 ? ` · compass ±${Math.round(compass.accuracy)}°` : "")
        : `Accuracy ±${fmtFeet(accuracy)} · ${where}`;
    } else {
      warn = true;
      icon = ICONS.warning;
      main = isSet ? "You're outside this map set" : "You're outside this map";
      sub = `${fmtCoords(lat, lon)} · ±${fmtFeet(accuracy)}`;
    }
  } else if (state.gps === "denied") {
    icon = ICONS.noLocation;
    main = "Location unavailable";
    sub = "Allow location in your phone's Settings.";
  } else {
    icon = ICONS.searching;
    main = "Finding your location…";
    sub = "Allow location when your phone asks.";
  }
  card.classList.toggle("is-warning", warn);
  $("#gps-icon").innerHTML = icon;
  $("#gps-main").textContent = main;
  $("#gps-sub").textContent = sub;
}

function setFollowing(on) {
  state.following = on;
  const btn = $('[data-action="follow"]');
  btn.setAttribute("aria-pressed", String(on));
  btn.setAttribute("aria-label", state.gps === "off" ? "Location is off: tap to turn it on"
    : state.gps === "denied" ? "Location is blocked: tap for how to allow it"
    : state.compass ? "Compass on: tap for north up"
    : on ? "Following you: tap to turn the map with the compass" : "Follow my location");
}

// The location button shows when location is off: a grey slashed target when you turned
// it off in ⋯ (item 20), the same slash in the warning color when the phone's Settings
// block it (item 21).
function updateGpsButton() {
  const btn = $('[data-action="follow"]');
  btn.classList.toggle("is-off", state.gps === "off" || state.gps === "denied");
  btn.classList.toggle("is-blocked", state.gps === "denied");
  setFollowing(state.following);   // updates the button's label
}

// Item 20: turning location off stops GPS (saves battery) and takes away the blue dot, its
// card and compass mode. It stays off, across maps and app opens, until turned on in ⋯ or
// with a tap on the location button.
function setLocationOff(off) {
  state.locationOff = off;
  Settings.set("locationOff", off ? "1" : "0");
  if (off) {
    if (state.compass) setCompass(false, "location off");
    setFollowing(false);
    stopGps();
    if (gpsMarker) { gpsMarker.remove(); gpsMarker = null; }
    state.fix = null;
    state.gps = "off";
    renderGpsCard();
  } else {
    state.gps = "idle";
    startGps();
  }
}

// The location button: first tap follows you (north up), second tap also turns the map
// with the compass, third tap goes back to north up. Dragging the map stops both.
function onFollow() {
  if (state.locationOff) {
    setLocationOff(false);
    setFollowing(true);
    toast("Location is on. Finding your location…");
    return;
  }
  if (state.following && !state.compass) return startCompassMode();
  if (state.compass) {
    setCompass(false, "location button");
    map.easeTo({ bearing: 0, duration: 400 });
    return;
  }
  if (state.gps === "denied") {
    toast("Location is blocked. Allow location for this page in your phone's Settings.", 5000);
    return;
  }
  setFollowing(true);
  if (state.fix) {
    map.easeTo({ center: [state.fix.lon, state.fix.lat], zoom: Math.max(map.getZoom(), 15), duration: 700 });
  } else {
    toast("Finding your location…");
    startGps();
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) { stopGps(); stopCompassSensor(); fingersDown = 0; }
  else if ($("#view-map").classList.contains("is-active")) {
    startGps();
    if (state.compass) startCompassSensor();
  }
});

// ---------------------------------------------------------------- compass: the map turns with the phone
//
// iPhone: Safari asks once for "Motion & Orientation" access (it must be asked from a tap),
// then gives webkitCompassHeading. Android: the deviceorientationabsolute event, no asking.
// Both point to magnetic north, so the declination from NOAA's World Magnetic Model
// (lib/magvar.js, works offline) is added to get true north, which is up on the map.

const COMPASS_LAG = 0.33;        // seconds the map's turn trails the compass: steadier, still live (item 25)
const COMPASS_GLIDE = 0.5;       // seconds to glide to each new GPS fix in compass mode, instead of jumping (item 25)
const COMPASS_DRAG_EXIT_PX = 36; // a drag this far (about 1/4 inch) leaves compass mode; less is a resting thumb
const compass = {
  listening: false, raw: null, smooth: null, accuracy: -1,
  gotReading: false, frame: null, timer: null, cardAt: 0,
  decl: 0, declAt: null,          // declination in degrees east, and where it was worked out
  lastFrame: 0, center: null,      // last frame's time, and the map center gliding toward the GPS fix
  events: 0, eventsAt: 0, rate: 0, // compass readings counted for the test readout
  stopReason: "", stopAt: 0        // why compass mode last stopped (test readout)
};

// Where a mouse or the first finger is, on the screen.
function pointOf(ev) {
  if (!ev) return null;
  const t = ev.touches && ev.touches[0];
  if (t) return { x: t.clientX, y: t.clientY };
  return typeof ev.clientX === "number" ? { x: ev.clientX, y: ev.clientY } : null;
}

function startCompassMode() {
  // On iPhone the permission has to be asked right here, in the tap. (Newer Chrome has the
  // same call; on Android it answers without asking.)
  if (typeof DeviceOrientationEvent !== "undefined" &&
      typeof DeviceOrientationEvent.requestPermission === "function") {
    DeviceOrientationEvent.requestPermission().then((answer) => {
      if (answer === "granted") setCompass(true);
      else if (isIPhone()) toast("Turning the map needs Motion & Orientation access. Close Haiku completely and open it again to be asked again.", 7000);
      else toast("This phone didn't let Haiku use its compass, so the map stays north up.", 5000);
    }).catch(() => toast("Couldn't start the compass on this phone.", 4000));
    return;
  }
  setCompass(true);
}

function isIPhone() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);   // iPad asks to be a Mac
}

function setCompass(on, reason = "") {
  if (!on && state.compass) { compass.stopReason = reason || "turned off"; compass.stopAt = Date.now(); }
  state.compass = on;
  $('[data-action="follow"]').classList.toggle("is-compass", on);
  if (on) {
    setFollowing(true);
    map.touchZoomRotate.disableRotation();
    compass.raw = compass.smooth = null;
    compass.center = null;
    startCompassSensor();
  } else {
    if (map) map.touchZoomRotate.enableRotation();
    stopCompassSensor();
    compass.raw = compass.smooth = null;
  }
  setFollowing(state.following);   // updates the button's label
  onRotate();
  updateHeadingCone();
  renderGpsCard();
}

// Both events are heard: iPhone sends "deviceorientation" with webkitCompassHeading;
// Android sends "deviceorientationabsolute". Readings that aren't tied to north are ignored.
const ORIENTATION_EVENTS = ["deviceorientationabsolute", "deviceorientation"];

function startCompassSensor() {
  if (compass.listening) return;
  for (const type of ORIENTATION_EVENTS) window.addEventListener(type, onOrientation);
  compass.listening = true;
  compass.gotReading = false;
  clearTimeout(compass.timer);
  compass.timer = setTimeout(() => {
    if (state.compass && !compass.gotReading) {
      toast("This device has no compass Haiku can use, so the map stays north up.", 5000);
      setCompass(false, "no compass readings");
      map.easeTo({ bearing: 0, duration: 400 });
    }
  }, 3000);
  cancelAnimationFrame(compass.frame);
  compass.frame = requestAnimationFrame(compassFrame);
}

function stopCompassSensor() {
  if (compass.listening) for (const type of ORIENTATION_EVENTS) window.removeEventListener(type, onOrientation);
  compass.listening = false;
  clearTimeout(compass.timer);
  cancelAnimationFrame(compass.frame);
}

function onOrientation(e) {
  compass.events++;
  let magnetic = null;
  if (typeof e.webkitCompassHeading === "number" && e.webkitCompassHeading >= 0) {
    magnetic = e.webkitCompassHeading;                       // iPhone
    compass.accuracy = typeof e.webkitCompassAccuracy === "number" ? e.webkitCompassAccuracy : -1;
  } else if (e.absolute && typeof e.alpha === "number") {
    magnetic = headingFromAngles(e.alpha, e.beta, e.gamma);  // Android
    compass.accuracy = -1;
  }
  if (magnetic === null || !Number.isFinite(magnetic)) return;
  compass.gotReading = true;
  // If the phone is turned sideways, the top of the screen is a side of the phone.
  const screenAngle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  compass.raw = norm360(magnetic + screenAngle + declinationHere());
}

// Which way the phone points, from the Android angles: the top edge (best when the phone
// is flat) plus the back (best when it's upright), both laid flat on the ground.
function headingFromAngles(alpha, beta, gamma) {
  const d = Math.PI / 180;
  const sa = Math.sin(alpha * d), ca = Math.cos(alpha * d);
  const sb = Math.sin((beta || 0) * d), cb = Math.cos((beta || 0) * d);
  const sg = Math.sin((gamma || 0) * d), cg = Math.cos((gamma || 0) * d);
  const east = -sa * cb - ca * sg - sa * sb * cg;
  const north = ca * cb - sa * sg + ca * sb * cg;
  return norm360(Math.atan2(east, north) / d);
}

// Declination where you are (or at the map's center), worked out again after ~10 km.
function declinationHere() {
  const p = state.fix ? { lat: state.fix.lat, lon: state.fix.lon }
    : map ? { lat: map.getCenter().lat, lon: map.getCenter().lng } : null;
  if (!p || !window.magvar) return compass.decl;
  if (!compass.declAt || Math.abs(p.lat - compass.declAt.lat) > 0.1 || Math.abs(p.lon - compass.declAt.lon) > 0.1) {
    try { compass.decl = magvar.magvar(p.lat, p.lon); compass.declAt = p; } catch { /* keep the last value */ }
  }
  return compass.decl;
}

function norm360(deg) { return ((deg % 360) + 360) % 360; }
function angleDiff(a, b) { return ((a - b + 540) % 360) - 180; }   // shortest turn from b to a

// Each frame: ease toward the newest compass reading (so the map doesn't shiver), turn the
// map to it, and keep your position in the middle. Waits while fingers are on the map.
function compassFrame(t) {
  compass.frame = requestAnimationFrame(compassFrame);
  const dt = compass.lastFrame ? Math.min(0.1, (t - compass.lastFrame) / 1000) : 1 / 60;
  compass.lastFrame = t;
  if (!state.compass || compass.raw === null) return;
  // Ease toward the newest reading, the same at any frame rate: the map trails the compass
  // by about COMPASS_LAG seconds, which hides the jitter in the phone's readings (item 25).
  compass.smooth = compass.smooth === null ? compass.raw
    : norm360(compass.smooth + angleDiff(compass.raw, compass.smooth) * (1 - Math.exp(-dt / COMPASS_LAG)));
  if (fingersDown) { compass.center = null; return; }
  const camera = {};
  if (Math.abs(angleDiff(compass.smooth, map.getBearing())) > 0.3) camera.bearing = compass.smooth;
  if (state.fix) {
    // Glide to each new GPS fix (they come about once a second) instead of jumping to it.
    if (!compass.center) { const c = map.getCenter(); compass.center = { lon: c.lng, lat: c.lat }; }
    const k = 1 - Math.exp(-dt / COMPASS_GLIDE);
    compass.center.lon += (state.fix.lon - compass.center.lon) * k;
    compass.center.lat += (state.fix.lat - compass.center.lat) * k;
    const c = map.getCenter();
    if (Math.abs(c.lng - compass.center.lon) > 1e-7 || Math.abs(c.lat - compass.center.lat) > 1e-7) {
      camera.center = [compass.center.lon, compass.center.lat];
    }
  }
  if (camera.bearing !== undefined || camera.center) map.jumpTo(camera);
  updateHeadingCone();
  const now = Date.now();
  if (now - compass.cardAt > 500) { compass.cardAt = now; renderGpsCard(); }
}

function updateHeadingCone() {
  if (!gpsMarker) return;
  const cone = gpsMarker.getElement().querySelector(".gps-heading");
  const show = state.compass && compass.smooth !== null;
  cone.hidden = !show;
  if (show) cone.style.transform = `translate(-50%, -100%) rotate(${angleDiff(compass.smooth, map.getBearing())}deg)`;
}

// The north arrow shows whenever the map is turned; its needle points to north on the map.
function onRotate() {
  if (!map) return;
  const bearing = map.getBearing();
  $(".north-btn").hidden = !(state.compass || Math.abs(bearing) > 0.5);
  $(".north-needle").style.transform = `rotate(${-bearing}deg)`;
}

// ---------------------------------------------------------------- the user's waypoints on the map

// The user's waypoints on the map showing: on all its sheets, for a map set (item 46).
function waypointsOnCurrentMap() {
  if (!state.current) return [];
  const pages = sheetsOf(state.current).map((m) => m.bounds);
  return state.waypoints.filter((w) => pages.some(([we, s, e, n]) =>
    w.lon >= we && w.lon <= e && w.lat >= s && w.lat <= n));
}

function renderWaypointMarkers() {
  for (const marker of waypointMarkers.values()) marker.remove();
  waypointMarkers.clear();
  if (!map || !state.current) return;
  for (const w of state.waypoints.filter((x) => onCurrentMap(x.lat, x.lon))) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "wp-marker" + (w.type === "existing" ? " is-halo" : "") +
      (w.id === state.selectedId ? " is-selected" : "");
    el.dataset.id = w.id;
    // Only the symbol shows on the map (Tim, 0.2.1); the name is in its popup and the list.
    el.innerHTML = w.type === "existing" ? '<span class="halo"></span>'
      : symbolSvg(w.type, { size: 24, fill: cssVar("--map-yours"), edge: cssVar("--map-edge") });
    el.addEventListener("click", (e) => { e.stopPropagation(); openWaypoint(w.id); });
    waypointMarkers.set(w.id, new maplibregl.Marker({ element: el }).setLngLat([w.lon, w.lat]).addTo(map));
    // Set after addTo: MapLibre names every marker "Map marker" otherwise.
    el.setAttribute("aria-label", w.type === "existing"
      ? `${w.name || "Printed symbol"}, has your note` : `${w.name}, your waypoint`);
  }
}

// Sizes by zoom, so a zoomed-out map with many waypoints isn't cluttered. (MapLibre zoom
// levels: Worthy Weekend's whole page fits at about 11; tiles are sharpest at 16.)
//   - The user's symbols are full size from fullZoom in, shrink as you zoom out, and stop
//     shrinking at `floor` (a share of full size) from floorZoom out.
//   - The ring on a printed symbol (Existing waypoint) grows and shrinks with the map, so it
//     stays around the printed symbol: its 38 px fits Worthy Weekend's symbols at
//     haloFitZoom. It never gets smaller than haloMin or bigger than haloMax.
const WP_SIZE = {
  fullZoom: 14, floorZoom: 11.5, floor: 0.5,
  haloFitZoom: 15, haloMin: 0.45, haloMax: 8
};

function sizeWaypointsForZoom() {
  if (!map) return;
  const z = map.getZoom();
  const t = Math.min(1, Math.max(0, (z - WP_SIZE.floorZoom) / (WP_SIZE.fullZoom - WP_SIZE.floorZoom)));
  const halo = Math.min(WP_SIZE.haloMax, Math.max(WP_SIZE.haloMin, 2 ** (z - WP_SIZE.haloFitZoom)));
  const box = map.getContainer();
  box.style.setProperty("--wp-scale", (WP_SIZE.floor + (1 - WP_SIZE.floor) * t).toFixed(3));
  box.style.setProperty("--halo-scale", halo.toFixed(3));
}

function markSelected(id) {
  state.selectedId = id;
  for (const [wid, marker] of waypointMarkers) {
    marker.getElement().classList.toggle("is-selected", wid === id);
  }
}

// ---------------------------------------------------------------- bottom sheet

function openSheet(kind, html) {
  const sheet = $("#sheet");
  state.sheet = kind;
  sheet.dataset.kind = kind;
  sheet.innerHTML = html;
  sheet.hidden = false;
  $("#view-map").classList.add("has-sheet");   // map buttons hide behind the sheet
  sheet.scrollTop = 0;
  sheet.setAttribute("aria-label", {
    add: "New waypoint", waypoint: "Waypoint details", more: "More", list: "Your waypoints",
    info: "Map info", confirm: "Please confirm", printed: "Printed waypoint"
  }[kind] || "");
}

function closeSheet() {
  const sheet = $("#sheet");
  if (!sheet) return;
  sheet.hidden = true;
  sheet.innerHTML = "";
  state.sheet = null;
  $("#view-map").classList.remove("has-sheet");
  revokePhotoUrls();
  if (draftMarker) { draftMarker.remove(); draftMarker = null; }
  state.draft = null;
  state.draftStart = null;
  if (state.selectedId) markSelected(null);
  if (printedRing) markPrinted(null);
}

let photoUrls = [];
function photoUrl(blob) { const u = URL.createObjectURL(blob); photoUrls.push(u); return u; }
function revokePhotoUrls() { photoUrls.forEach((u) => URL.revokeObjectURL(u)); photoUrls = []; }

function sheetHead(title, sub, { icon = "", closeAction = "close-sheet", closeLabel = "Close", closeId = "" } = {}) {
  return `<div class="sheet-grip" aria-hidden="true"></div>
    <div class="sheet-head">
      ${icon}
      <div class="sheet-titles">
        <h2 class="sheet-title">${esc(title)}</h2>
        ${sub ? `<p class="sheet-sub">${esc(sub)}</p>` : ""}
      </div>
      <button type="button" class="icon-btn" data-action="${closeAction}"${closeId ? ` data-id="${esc(closeId)}"` : ""} aria-label="${closeLabel}">${ICONS.close}</button>
    </div>`;
}

// ---------------------------------------------------------------- adding and editing a waypoint

function startAdd(lngLat, source) {
  if (!state.current) return;
  const now = Date.now();
  if (now - lastAddAt < 800) return;   // a long press can arrive twice on some phones
  lastAddAt = now;
  const lat = lngLat.lat, lon = lngLat.lng;
  // Waypoints show only on maps that cover their spot, so one pressed beside the printed
  // page would vanish once saved. (The orange + adds one where you are, even off the map.)
  if (source === "pressed" && !onCurrentMap(lat, lon)) {
    toast("Press and hold on the map itself to add a waypoint there.");
    return;
  }
  $("#tip").hidden = true;
  // Pressing again while adding moves the new waypoint to the new spot.
  if (state.sheet === "add" && state.draft && !state.draft.id) {
    syncDraftFromForm();
    revokePhotoUrls();
    Object.assign(state.draft, { lat, lon, source });
    if (state.draft.type === "existing") snapToPrinted(state.draft);
  } else {
    closeSheet();
    const lastType = Settings.get("lastType");
    state.draft = {
      id: null, type: SYMBOLS.some((s) => s.type === lastType) ? lastType : "campsite",
      name: "", description: "", link: "", showLink: false, photos: [], lat, lon, source
    };
    state.draftStart = draftKey(state.draft);
  }
  renderAddSheet();
  drawDraftMarker();
  revealAboveSheet([lon, lat]);
}

function startEdit(id) {
  const w = state.waypoints.find((x) => x.id === id);
  if (!w) return;
  closeSheet();
  state.draft = { ...w, photos: [...(w.photos || [])], showLink: !!w.link, source: "saved" };
  state.draftStart = draftKey(state.draft);
  renderAddSheet();
  revealAboveSheet([w.lon, w.lat]);
}

function drawDraftMarker() {
  const d = state.draft;
  if (!d || d.id) return;
  const el = document.createElement("div");
  el.className = "draft-marker" + (d.type === "existing" ? " is-halo" : "");
  el.innerHTML = d.type === "existing" ? '<span class="halo"></span>'
    : symbolSvg(d.type, { size: 28, fill: cssVar("--map-yours"), edge: cssVar("--map-edge") });
  if (draftMarker) draftMarker.remove();
  draftMarker = new maplibregl.Marker({ element: el }).setLngLat([d.lon, d.lat]).addTo(map);
}

// What the form holds, to tell whether closing it would throw something away (item 39).
// Moving a new waypoint's spot doesn't count; the symbol, the words and the photos do.
function draftKey(d) {
  return JSON.stringify([d.type, d.name.trim(), d.description.trim(), (d.link || "").trim(),
    d.photos.map((p) => p.size || 0)]);
}

function isDraftDirty() {
  syncDraftFromForm();
  return !!state.draft && draftKey(state.draft) !== state.draftStart;
}

// The form's X (and swiping it down): closes at once if nothing changed, otherwise asks.
function cancelDraft() {
  const d = state.draft;
  if (!d || !isDraftDirty()) return closeSheet();
  const what = d.type === "existing" ? "note" : "waypoint";
  confirmSheet(d.id ? "Discard your changes?" : `Discard this ${what}?`,
    d.id ? `Your changes to this ${what} won't be saved.` : "What you've entered here won't be saved.",
    "Discard", "discard-draft", "", "keep-editing", "Keep editing");
}

function syncDraftFromForm() {
  const d = state.draft;
  if (!d || state.sheet !== "add") return;
  d.name = $("#f-name").value;
  d.description = $("#f-desc").value;
  d.link = $("#f-link").value;
}

function renderAddSheet() {
  const d = state.draft;
  const existing = d.type === "existing";
  const where = { gps: "At your location", pressed: "Where you pressed", saved: "Saved spot",
    printed: "On a printed waypoint" }[d.source] +
    (onCurrentMap(d.lat, d.lon) ? "" : ", outside this map");
  const title = d.id ? (existing ? "Edit your note" : "Edit waypoint")
    : existing ? "Add to a printed symbol" : "New waypoint";
  const sub = existing && !d.id
    ? "Your note shows as an orange ring around the symbol"
    : `${where} · ${fmtCoords(d.lat, d.lon)}`;
  const picks = [EXISTING, ...SYMBOLS].map((s) =>
    `<button type="button" class="symbol-btn" role="radio" aria-checked="${s.type === d.type}"
      data-action="pick-symbol" data-type="${s.type}">
      ${symbolSvg(s.type, { size: 26, fill: "currentColor", detail: s.type === "existing" ? cssVar("--ink") : "#FFFFFF" })}
      <span>${esc(s.name)}</span></button>`).join("");
  const photos = d.photos.map((p, i) =>
    `<div class="photo-thumb"><img src="${photoUrl(p)}" alt="Photo ${i + 1}">
      <button type="button" data-action="remove-photo" data-index="${i}" aria-label="Remove photo ${i + 1}">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12"/><path d="M18 6L6 18"/></svg></button></div>`).join("");
  openSheet("add", `
    ${sheetHead(title, sub, { closeAction: "cancel-add", closeLabel: "Cancel" })}
    <div class="field" role="radiogroup" aria-label="Symbol">
      <span class="stamp muted">Symbol</span>
      <div class="symbol-grid">${picks}</div>
    </div>
    <label class="field">${existing ? "What's printed here" : "Name"}
      <input id="f-name" type="text" maxlength="80" autocomplete="off" value="${esc(d.name)}"
        placeholder="${existing ? "Optional, for example Campsite 1" : esc(symbolFor(d.type).name)}">
    </label>
    <label class="field">${existing ? "Your note" : "Description"}
      <textarea id="f-desc" rows="2" maxlength="2000"
        placeholder="${existing ? "What do you want to remember here?" : "Optional"}">${esc(d.description)}</textarea>
    </label>
    <div class="photo-row">${photos}</div>
    <label class="field" ${d.showLink ? "" : "hidden"}>Link
      <input id="f-link" type="url" inputmode="url" autocomplete="off" placeholder="https://" value="${esc(d.link)}">
    </label>
    <div class="btn-row">
      <button type="button" class="btn btn-outline" data-action="add-photo">${ICONS.camera} Add photo</button>
      <button type="button" class="btn btn-outline" data-action="add-link" ${d.showLink ? "hidden" : ""}>${ICONS.link} Add link</button>
    </div>
    <button type="button" class="btn btn-primary btn-block" data-action="save-waypoint">
      ${existing ? "Save note" : d.id ? "Save changes" : "Save waypoint"}</button>`);
}

// Photos are shrunk to at most 1600 px before saving, to keep the phone's storage small.
async function shrinkPhoto(file) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    return blob || file;
  } catch {
    return file;
  }
}

async function saveWaypoint() {
  syncDraftFromForm();
  const d = state.draft;
  let link = d.link.trim();
  if (link && !/^https?:\/\//i.test(link)) link = "https://" + link;
  const record = {
    id: d.id || newId(),
    type: d.type,                       // the symbol type, as in QGIS; "existing" = halo
    name: d.name.trim() || (d.type === "existing" ? "" : symbolFor(d.type).name),
    description: d.description.trim(),
    link,
    photos: d.photos,
    lat: d.lat, lon: d.lon,             // stored by coordinates: shows on every map here
    mpmwId: d.mpmwId || null,           // printed waypoint id, once waypoints.geojson exists
    mapId: d.mapId || (state.current ? state.current.id : null),
    createdAt: d.createdAt || Date.now(),
    updatedAt: Date.now()
  };
  try {
    await Store.put("waypoints", record);
  } catch (err) {
    console.error(err);
    toast("Couldn't save on this phone. Is the phone's storage full?", 5000);
    return;
  }
  state.waypoints = state.waypoints.filter((w) => w.id !== record.id).concat(record);
  if (d.type !== "existing") Settings.set("lastType", d.type);
  Settings.set("tipSeen", "1");     // they've found press and hold
  closeSheet();
  renderWaypointMarkers();
  if (!onCurrentMap(record.lat, record.lon)) {
    toast("Saved on this phone. It's outside this map, so it shows on maps that cover that spot.", 5000);
  } else {
    toast(record.type === "existing" ? "Note saved on this phone" : "Waypoint saved on this phone", 2500);
  }
}

// ---------------------------------------------------------------- waypoint popup

function openWaypoint(id) {
  const w = state.waypoints.find((x) => x.id === id);
  if (!w) return;
  if (state.sheet === "add") return;     // finish or cancel the new waypoint first
  revokePhotoUrls();
  markSelected(id);
  const existing = w.type === "existing";
  const dist = state.fix ? fmtDistance(distanceM(state.fix.lat, state.fix.lon, w.lat, w.lon)) + " from you" : "";
  const sub = [existing ? "Your note on a printed symbol" : "Your waypoint", dist].filter(Boolean).join(" · ");
  const icon = `<span class="sheet-icon">${symbolSvg(w.type, { size: 26, fill: cssVar("--yours"), detail: existing ? cssVar("--ink") : "#FFFFFF" })}</span>`;
  const photos = (w.photos || []).length ? `
    <div class="photos">
      <div class="photos-strip" id="photos-strip">${w.photos.map((p, i) => `<img src="${photoUrl(p)}" alt="Photo ${i + 1} of ${w.photos.length}">`).join("")}</div>
      ${w.photos.length > 1 ? `<span class="photos-count" id="photos-count">1 of ${w.photos.length}</span>` : ""}
    </div>` : "";
  openSheet("waypoint", `
    ${sheetHead(w.name || (existing ? "Your note" : "Waypoint"), sub, { icon })}
    ${photos}
    ${w.description ? `<p class="sheet-text">${esc(w.description)}</p>` : ""}
    ${w.link ? `<a class="btn btn-outline btn-block" href="${esc(w.link)}" target="_blank" rel="noopener">${ICONS.external} Open link <span class="muted">· needs a signal</span></a>` : ""}
    <div class="sheet-divider"></div>
    <div class="sheet-foot">
      <div class="sheet-foot-text"><b>${existing ? "Your note" : "Yours"}</b><span>Saved on this phone</span></div>
      <button type="button" class="btn btn-outline" data-action="edit-waypoint" data-id="${esc(w.id)}">${ICONS.pencil} Edit</button>
      <button type="button" class="btn btn-outline btn-danger" data-action="delete-waypoint" data-id="${esc(w.id)}" aria-label="Delete">${ICONS.trash}</button>
    </div>`);
  const strip = $("#photos-strip");
  if (strip && $("#photos-count")) {
    strip.addEventListener("scroll", () => {
      const i = Math.round(strip.scrollLeft / strip.clientWidth) + 1;
      $("#photos-count").textContent = `${i} of ${w.photos.length}`;
    }, { passive: true });
  }
  revealAboveSheet([w.lon, w.lat]);
}

// "Keep it" goes back to where the question came from (noAction), not all the way out.
// The X, and swiping the sheet down, do what the Keep button does (item 39).
function confirmSheet(title, text, yesLabel, yesAction, id = "", noAction = "close-sheet", noLabel = "Keep it") {
  openSheet("confirm", `
    ${sheetHead(title, "", { closeAction: noAction, closeLabel: noLabel, closeId: id })}
    <p class="sheet-text">${esc(text)}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-outline" data-action="${noAction}" data-id="${esc(id)}">${esc(noLabel)}</button>
      <button type="button" class="btn btn-danger-fill" data-action="${yesAction}" data-id="${esc(id)}">${esc(yesLabel)}</button>
    </div>`);
}

async function deleteWaypoint(id) {
  try { await Store.remove("waypoints", id); } catch (err) { console.error(err); }
  state.waypoints = state.waypoints.filter((w) => w.id !== id);
  closeSheet();
  renderWaypointMarkers();
  toast("Deleted", 2000);
}

// ---------------------------------------------------------------- printed waypoints: tap spots (item 36)
//
// A map file can carry its own waypoints (tools/make-town-map.py writes them into the
// PMTiles metadata, under mpmw.waypoints). They're already printed on the map, so nothing is
// drawn: each is an invisible tap spot 44 px across. Tapping one rings it (dashed Deep Ridge,
// map-select) and opens its details; Add your note attaches an Existing waypoint to its id.

const PRINTED_TAP_RADIUS = 22;   // px: a 44 px tap target
const PRINTED_SNAP_PX = 36;      // an Existing waypoint this close to a printed one snaps onto it
let printedRing = null;

function readPrinted(m) {
  const fc = m && m.waypoints;
  if (!fc || !Array.isArray(fc.features)) return [];
  return fc.features.map((f) => {
    const p = (f && f.properties) || {};
    const c = f && f.geometry && f.geometry.coordinates;
    if (!c || !isFinite(c[0]) || !isFinite(c[1]) || p.id === undefined || p.id === null) return null;
    return {
      id: String(p.id), num: p.num === undefined || p.num === null ? "" : String(p.num),
      type: String(p.type || ""), name: String(p.name || ""), group: String(p.group || ""),
      description: String(p.description || ""), link: String(p.link || ""),
      lon: Number(c[0]), lat: Number(c[1])
    };
  }).filter(Boolean);
}

function printedOnMap() {
  return (state.current && state.current.printed) || [];
}

function renderPrintedSpots() {
  if (!map) return;
  const data = { type: "FeatureCollection", features: printedOnMap().map((w) => ({
    type: "Feature", properties: { id: w.id }, geometry: { type: "Point", coordinates: [w.lon, w.lat] }
  })) };
  if (map.getSource("printed-spots")) {
    map.getSource("printed-spots").setData(data);
    map.moveLayer("printed-spots");
  } else {
    map.addSource("printed-spots", { type: "geojson", data });
    map.addLayer({ id: "printed-spots", type: "circle", source: "printed-spots",
      paint: { "circle-radius": PRINTED_TAP_RADIUS, "circle-opacity": 0, "circle-stroke-width": 0 } });
  }
  markPrinted(null);
}

// The printed waypoint under a tap, nearest first; none while adding a waypoint.
function printedAt(point) {
  if (!map || !map.getLayer("printed-spots") || state.sheet === "add") return null;
  let best = null, bestD = Infinity;
  for (const f of map.queryRenderedFeatures(point, { layers: ["printed-spots"] })) {
    const w = printedOnMap().find((x) => x.id === String(f.properties.id));
    if (!w) continue;
    const p = map.project([w.lon, w.lat]);
    const d = Math.hypot(p.x - point.x, p.y - point.y);
    if (d < bestD) { best = w; bestD = d; }
  }
  return best;
}

function markPrinted(w) {
  if (printedRing) { printedRing.remove(); printedRing = null; }
  if (!w || !map) return;
  const el = document.createElement("div");
  el.className = "printed-ring";
  printedRing = new maplibregl.Marker({ element: el }).setLngLat([w.lon, w.lat]).addTo(map);
}

function openPrinted(id) {
  const w = printedOnMap().find((x) => x.id === id);
  if (!w || state.sheet === "add") return;
  revokePhotoUrls();
  markSelected(null);
  const dist = state.fix ? fmtDistance(distanceM(state.fix.lat, state.fix.lon, w.lat, w.lon)) + " from you" : "";
  const sub = [w.num ? `No. ${w.num}` : "", w.group, dist].filter(Boolean).join(" · ");
  const icon = w.num ? `<span class="sheet-icon printed-num" aria-hidden="true">${esc(w.num)}</span>` : "";
  const notes = state.waypoints.filter((x) => x.mpmwId === w.id && x.mapId === state.current.id);
  const noteRows = notes.map((n) => `
    <button type="button" class="menu-item" data-action="goto-waypoint" data-id="${esc(n.id)}">
      <span class="wp-row-icon">${symbolSvg("existing", { size: 22, fill: cssVar("--yours"), detail: cssVar("--ink") })}</span>
      <span class="menu-item-text"><b>Your note</b><span>${esc(n.description || "Tap to see or edit it")}</span></span>
      ${ICONS.chevron}
    </button>`).join("");
  openSheet("printed", `
    ${sheetHead(w.name || (w.num ? `No. ${w.num}` : "Waypoint"), sub, { icon })}
    ${w.description ? `<p class="sheet-text">${esc(w.description)}</p>` : ""}
    ${w.link ? `<a class="btn btn-outline btn-block" href="${esc(w.link)}" target="_blank" rel="noopener">${ICONS.external} Open link <span class="muted">· needs a signal</span></a>` : ""}
    ${notes.length ? `<div class="menu printed-notes">${noteRows}</div>` : ""}
    <div class="sheet-divider"></div>
    <div class="sheet-foot">
      <div class="sheet-foot-text"><b>On the printed map</b><span>${esc(state.current.title)}</span></div>
      <button type="button" class="btn btn-yours" data-action="add-note" data-id="${esc(w.id)}">Add your note</button>
    </div>`);
  markPrinted(w);
  revealAboveSheet([w.lon, w.lat]);
}

// Add your note: an Existing waypoint on this printed one, attached to its id.
function startNote(id) {
  const w = printedOnMap().find((x) => x.id === id);
  if (!w) return;
  closeSheet();
  $("#tip").hidden = true;
  state.draft = {
    id: null, type: "existing", name: w.name, description: "", link: "", showLink: false,
    photos: [], lat: w.lat, lon: w.lon, source: "printed", mpmwId: w.id
  };
  renderAddSheet();
  drawDraftMarker();
  revealAboveSheet([w.lon, w.lat]);
}

// Existing waypoint snaps onto the printed waypoint it was dropped on, so the note sits
// exactly around the printed symbol and keeps its id through map updates.
function snapToPrinted(d) {
  d.mpmwId = null;
  if (!map) return;
  const at = map.project([d.lon, d.lat]);
  let best = null, bestD = PRINTED_SNAP_PX;
  for (const w of printedOnMap()) {
    const p = map.project([w.lon, w.lat]);
    const dist = Math.hypot(p.x - at.x, p.y - at.y);
    if (dist < bestD) { best = w; bestD = dist; }
  }
  if (!best) return;
  d.lat = best.lat; d.lon = best.lon; d.mpmwId = best.id;
  if (!d.name) d.name = best.name;
}

// ---------------------------------------------------------------- export your waypoints (item 18)
//
// GPX 1.1, the standard waypoint file: Gaia, CalTopo, Google Earth, QGIS and most GPS apps
// open it. Each waypoint keeps its name, description, symbol, link and date; Haiku's own
// fields (id, map, printed waypoint) ride in <extensions> so an import (item 34) could bring
// them back. Photos stay on the phone: GPX can't hold them (Tim, 2026-11-30).

const GPX_NS_HAIKU = "https://mountainprana.github.io/mpmw-prototype/gpx/1";

function localDate(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function waypointsGpx(list, title) {
  const iso = (t) => new Date(t).toISOString();
  const wpts = list.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)).map((w) => {
    const sym = symbolFor(w.type).name;
    const name = w.name || (w.type === "existing" ? "Your note" : sym);
    const haiku = [
      `<haiku:id>${esc(w.id)}</haiku:id>`,
      w.mapId ? `<haiku:map>${esc(w.mapId)}</haiku:map>` : "",
      w.mpmwId ? `<haiku:printed>${esc(w.mpmwId)}</haiku:printed>` : "",
      w.updatedAt ? `<haiku:updated>${iso(w.updatedAt)}</haiku:updated>` : "",
      w.photos && w.photos.length ? `<haiku:photos>${w.photos.length}</haiku:photos>` : ""
    ].filter(Boolean).join("");
    return `  <wpt lat="${Number(w.lat).toFixed(7)}" lon="${Number(w.lon).toFixed(7)}">\n` +
      (w.createdAt ? `    <time>${iso(w.createdAt)}</time>\n` : "") +
      `    <name>${esc(name)}</name>\n` +
      (w.description ? `    <desc>${esc(w.description)}</desc>\n` : "") +
      (w.link ? `    <link href="${esc(w.link)}"><text>${esc(w.link)}</text></link>\n` : "") +
      `    <sym>${esc(sym)}</sym>\n` +
      `    <type>${esc(w.type)}</type>\n` +
      `    <extensions><haiku:waypoint>${haiku}</haiku:waypoint></extensions>\n` +
      `  </wpt>\n`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="Haiku beta ${APP_VERSION} by MountainPrana Map Works"\n` +
    `  xmlns="http://www.topografix.com/GPX/1/1" xmlns:haiku="${GPX_NS_HAIKU}"\n` +
    `  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"\n` +
    `  xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n` +
    `  <metadata><name>${esc(title)}</name><time>${iso(Date.now())}</time></metadata>\n` +
    wpts + `</gpx>\n`;
}

// Hands the file to the phone's share sheet (AirDrop, Mail, Messages, Save to Files) where
// the browser allows it; otherwise saves it as a download. Called straight from the tap,
// because the share sheet only opens from one.
function exportWaypoints(list, title, fileName) {
  if (!list.length) { toast("No waypoints to export yet."); return; }
  const n = list.length;
  const photos = list.reduce((sum, w) => sum + (w.photos ? w.photos.length : 0), 0);
  const done = `Exported ${n} waypoint${n === 1 ? "" : "s"}` +
    (photos ? `. Photos stay on this phone.` : ".");
  const file = new File([waypointsGpx(list, title)], fileName, { type: "application/gpx+xml" });
  let canShare = false;
  try { canShare = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch { /* old browser */ }
  if (canShare) {
    navigator.share({ files: [file], title: fileName })
      .then(() => toast(done))
      .catch((err) => { if (err && err.name !== "AbortError") downloadFile(file, done); });
    return;
  }
  downloadFile(file, done);
}

function downloadFile(file, done) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast(done);
}

function exportAllWaypoints() {
  closeAppMenu();
  exportWaypoints(state.waypoints, "Haiku waypoints", `Haiku waypoints ${localDate()}.gpx`);
}

function exportMapWaypoints() {
  const title = state.current ? mapTitle(state.current) : "This map";
  const safe = title.replace(/[\\/:*?"<>|]+/g, "-").trim();
  exportWaypoints(waypointsOnCurrentMap(), `Haiku waypoints: ${title}`, `Haiku waypoints ${safe} ${localDate()}.gpx`);
}

// ---------------------------------------------------------------- More menu, list, map info

function openMore() {
  const count = waypointsOnCurrentMap().length;
  const canRemove = state.current && !state.current.url;
  const set = state.current.set;
  openSheet("more", `
    ${sheetHead(mapTitle(state.current), set ? `Sheet ${set.sheet} of ${set.count}` : "")}
    <div class="menu">
      <button type="button" class="menu-item" data-action="list-waypoints">
        ${ICONS.flag}<span class="menu-item-text"><b>Your waypoints</b><span>On this ${set ? "map set" : "map"}, saved on this phone</span></span>
        <span class="menu-count">${count}</span>
      </button>
      <button type="button" class="menu-item" role="switch" aria-checked="${!state.locationOff}" data-action="toggle-location">
        ${ICONS.location}<span class="menu-item-text"><b>Location</b><span>Your blue dot. Off stops GPS to save battery.</span></span>
        <span class="switch" aria-hidden="true"></span>
      </button>
      <button type="button" class="menu-item" role="switch" aria-checked="${state.aligning}" data-action="toggle-align">
        ${ICONS.layers}<span class="menu-item-text"><b>Check alignment</b><span>Lays OpenStreetMap under the map to check it lines up. Needs a signal.</span></span>
        <span class="switch" aria-hidden="true"></span>
      </button>
      <button type="button" class="menu-item" data-action="map-info">
        ${ICONS.info}<span class="menu-item-text"><b>Map info</b><span>Size, zoom range, where it's saved</span></span>
      </button>
      ${canRemove ? `<button type="button" class="menu-item is-danger" data-action="remove-map">
        ${ICONS.remove}<span class="menu-item-text"><b>Remove from this phone</b><span>${set ? "All its sheets. " : ""}Your waypoints stay</span></span>
      </button>` : ""}
    </div>`);
}

function openList() {
  const list = waypointsOnCurrentMap().map((w) => ({
    w, d: state.fix ? distanceM(state.fix.lat, state.fix.lon, w.lat, w.lon) : null
  }));
  list.sort((a, b) => (a.d !== null && b.d !== null ? a.d - b.d : (a.w.name || "").localeCompare(b.w.name || "")));
  const rows = list.map(({ w, d }) => `
    <button type="button" class="menu-item" data-action="goto-waypoint" data-id="${esc(w.id)}">
      <span class="wp-row-icon">${symbolSvg(w.type, { size: 22, fill: cssVar("--yours"), detail: w.type === "existing" ? cssVar("--ink") : "#FFFFFF" })}</span>
      <span class="menu-item-text"><b>${esc(w.name || "Your note")}</b><span>${esc([
        w.type === "existing" ? "Note on a printed symbol" : symbolFor(w.type).name,
        d !== null ? fmtDistance(d) + " from you" : ""].filter(Boolean).join(" · "))}</span></span>
      ${ICONS.chevron}
    </button>`).join("");
  openSheet("list", `
    ${sheetHead("Your waypoints", mapTitle(state.current))}
    ${rows ? `<div class="menu">${rows}</div>
      <button type="button" class="btn btn-outline btn-block list-export" data-action="export-map-waypoints">${ICONS.share} Export these as GPX</button>
      <p class="list-export-note">A GPX file for a backup or another app. Photos stay on this phone.</p>`
      : `<p class="empty-note">No waypoints on this ${state.current.set ? "map set" : "map"} yet. Press and hold the map to add one, or tap the orange + to add one where you are.</p>`}`);
}

function openInfo() {
  const m = state.current;
  const [w, s, e, n] = m.bounds;
  const sheets = sheetsOf(m);
  const rows = [
    ["Map", mapTitle(m)],
    m.set && ["Sheet", `${m.set.sheet} of ${m.set.count}`],
    m.set && ["Sheets on this phone", [`${sheets.length} of ${m.set.count}`,
      sheets.length > 1 && fmtSize(sheets.reduce((sum, x) => sum + (x.size || 0), 0))].filter(Boolean).join(" · ")],
    m.region && ["Area", m.region],
    ["Made by", m.publisher === "mpmw" ? "MountainPrana Map Works" : "Imported by you"],
    m.version && ["Version", m.version],
    ["File", m.fileName],
    m.size && [m.set ? "This sheet's size" : "Size", fmtSize(m.size)],
    ["Zoom levels", `${m.minZoom} to ${m.maxZoom}`],
    ["Covers", `${fmtCoords(s, w)} to ${fmtCoords(n, e)}`],
    (m.printed || []).length && ["Printed waypoints", `${m.printed.length}, tap one for its details`],
    window.magvar && ["Compass correction", fmtDeclination(magvar.magvar((s + n) / 2, (w + e) / 2))],
    ["Saved", m.saved ? "On this phone: works with no signal" : m.url ? "Test file on the computer" : "Not saved on this phone"],
    ["App", `Haiku beta ${APP_VERSION}`]
  ].filter(Boolean);
  openSheet("info", `
    ${sheetHead("Map info", "")}
    <dl class="info-list">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>`);
}

// 9.75 -> "9.8° east of true north (NOAA World Magnetic Model 2025)"
function fmtDeclination(deg) {
  return `${Math.abs(deg).toFixed(1)}° ${deg >= 0 ? "east" : "west"} of true north (NOAA World Magnetic Model 2025)`;
}

// Removes the map showing, or every sheet of a map set.
async function removeCurrentMap() {
  const m = state.current;
  const gone = sheetsOf(m);
  for (const x of gone) {
    try { await Store.remove("maps", x.id); } catch (err) { console.error(err); }
  }
  state.maps = state.maps.filter((x) => !gone.includes(x));
  state.current = null;
  clearStalePrinted();
  if (printedLayer) removePrinted(printedLayer);
  printedLayer = null;
  renderWaypointMarkers();
  toast(`Removed ${mapTitle(m)} from this phone`);
  backToMaps();
}

// ---------------------------------------------------------------- Haiku menu (My maps)

function openAppMenu() {
  const item = (action, icon, title, sub) => `<button type="button" class="menu-item" data-action="${action}">
      ${icon}<span class="menu-item-text"><b>${title}</b><span>${sub}</span></span>${ICONS.chevron}
    </button>`;
  const items = [
    item("welcome", ICONS.mark, "Welcome", "The first screen: what Haiku is"),
    item("about", ICONS.info, "About Haiku", "The trail names, what's in the beta, version"),
    item("manual", ICONS.book, "User's Manual", "How to use Haiku · works with no signal"),
    item("export-all-waypoints", ICONS.share, "Export your waypoints",
      `${state.waypoints.length} on this phone, all maps · a GPX file for a backup or another app`)
  ];
  if (MAP_STORE_URL) {
    items.push(`<a class="menu-item" href="${esc(MAP_STORE_URL)}" target="_blank" rel="noopener">
      ${ICONS.store}<span class="menu-item-text"><b>Map Store</b><span>MountainPrana maps · needs a signal</span></span>${ICONS.external}
    </a>`);
  }
  const sheet = $("#app-sheet");
  sheet.innerHTML = sheetHead("Haiku", `Beta ${APP_VERSION}`, { closeAction: "close-app-menu" }) +
    `<div class="menu">${items.join("")}</div>`;
  sheet.hidden = false;
  $("#app-scrim").hidden = false;
}

function closeAppMenu() {
  const sheet = $("#app-sheet");
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  sheet.innerHTML = "";
  $("#app-scrim").hidden = true;
}

// ---------------------------------------------------------------- buttons

const actions = {
  // Welcome shows once, so My maps replaces it (back doesn't return to it).
  "welcome-done": () => { Settings.set("welcomed", "1"); go("#maps", true); },
  // Welcome's wordmark is the home button (item 40): on first open it does what Open my maps does.
  "welcome-home": () => (Settings.get("welcomed") === "1" ? backToMaps() : actions["welcome-done"]()),
  "welcome-import": () => { Settings.set("welcomed", "1"); go("#maps", true); $("#file-map").click(); },
  "import": () => $("#file-map").click(),
  "hide-install-hint": () => { Settings.set("installHintHidden", "1"); $("#install-hint").hidden = true; },
  "open-map": (el) => {
    const rec = state.maps.find((m) => m.id === el.dataset.id);
    if (rec) go("#map/" + encodeURIComponent(sheetToOpen(rec).id));
  },
  "sheet-prev": () => stepSheet(-1),
  "sheet-next": () => stepSheet(1),
  "back": backToMaps,
  "app-menu": openAppMenu,
  "close-app-menu": closeAppMenu,
  "welcome": () => { closeAppMenu(); go("#welcome"); },
  "about": () => { closeAppMenu(); go("#about"); },
  "manual": () => { closeAppMenu(); go("#manual"); },
  "export-all-waypoints": exportAllWaypoints,
  "export-map-waypoints": exportMapWaypoints,
  "add-note": (el) => startNote(el.dataset.id),
  "page-back": backToMaps,
  "manual-jump": (el) => $("#" + el.dataset.target).scrollIntoView({ behavior: "smooth", block: "start" }),
  "north-up": () => {
    if (state.compass) setCompass(false, "north arrow");
    map.easeTo({ bearing: 0, duration: 400 });
  },
  // Showing the whole map stops following you, so the next GPS fix doesn't pull it away.
  "fit": () => { setFollowing(false); if (state.compass) setCompass(false, "show whole map"); fitWhole(); },
  "follow": onFollow,
  "add-here": () => {
    if (state.fix) return startAdd({ lat: state.fix.lat, lng: state.fix.lon }, "gps");
    toast(state.gps === "denied" || state.gps === "off"
      ? "Location is off. Press and hold the map to add a waypoint anywhere."
      : "Still finding your location. You can also press and hold the map to add a waypoint anywhere.", 5000);
  },
  "tip-ok": () => { Settings.set("tipSeen", "1"); $("#tip").hidden = true; },
  "more": () => (state.sheet === "more" ? closeSheet() : openMore()),
  "close-sheet": closeSheet,
  "cancel-add": cancelDraft,
  "discard-draft": closeSheet,
  "keep-editing": () => { revokePhotoUrls(); renderAddSheet(); },
  "pick-symbol": (el) => {
    syncDraftFromForm();
    state.draft.type = el.dataset.type;
    if (state.draft.type !== "existing") state.draft.mpmwId = null;
    else if (!state.draft.id) snapToPrinted(state.draft);
    revokePhotoUrls();
    renderAddSheet();
    drawDraftMarker();
  },
  "add-photo": () => $("#file-photo").click(),
  "remove-photo": (el) => {
    syncDraftFromForm();
    state.draft.photos.splice(Number(el.dataset.index), 1);
    revokePhotoUrls();
    renderAddSheet();
  },
  "add-link": () => {
    syncDraftFromForm();
    state.draft.showLink = true;
    revokePhotoUrls();
    renderAddSheet();
    $("#f-link").focus();
  },
  "save-waypoint": saveWaypoint,
  "edit-waypoint": (el) => startEdit(el.dataset.id),
  "delete-waypoint": (el) => {
    const w = state.waypoints.find((x) => x.id === el.dataset.id);
    confirmSheet(`Delete ${w.name ? "“" + w.name + "”" : "this note"}?`,
      "This removes it from this phone. It can't be undone.", "Delete", "confirm-delete-waypoint", w.id,
      "open-waypoint");
  },
  "open-waypoint": (el) => openWaypoint(el.dataset.id),
  "confirm-delete-waypoint": (el) => deleteWaypoint(el.dataset.id),
  "list-waypoints": openList,
  "goto-waypoint": (el) => {
    const w = state.waypoints.find((x) => x.id === el.dataset.id);
    closeSheet();
    setFollowing(false);
    map.jumpTo({ center: [w.lon, w.lat], zoom: Math.max(map.getZoom(), 15) });
    openWaypoint(w.id);
  },
  "toggle-location": (el) => {
    setLocationOff(!state.locationOff);
    el.setAttribute("aria-checked", String(!state.locationOff));
    toast(state.locationOff ? "Location is off. Tap the location button to turn it back on." : "Location is on.");
  },
  "toggle-align": (el) => {
    setAlignment(!state.aligning);
    el.setAttribute("aria-checked", String(state.aligning));
  },
  "map-info": openInfo,
  "remove-map": () => confirmSheet(`Remove ${mapTitle(state.current)}?`,
    state.current.set
      ? `All ${sheetsOf(state.current).length} of its sheets come off this phone; your waypoints stay. To use the map set again, open its files again.`
      : "The map file comes off this phone; your waypoints stay. To use the map again, open its file again.",
    "Remove", "confirm-remove-map", "", "more"),
  "confirm-remove-map": removeCurrentMap
};

// Ignore the click that comes from lifting the finger after a long press, so it doesn't
// also press a button in the sheet that just opened under it.
document.addEventListener("click", (e) => {
  if (Date.now() < swallowClickUntil) { e.preventDefault(); e.stopPropagation(); }
}, true);

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el || !actions[el.dataset.action]) return;
  e.preventDefault();
  actions[el.dataset.action](el, e);
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (state.sheet) pressSheetClose($("#sheet"));
  closeAppMenu();
});

// ---------------------------------------------------------------- swipe a sheet down to close it (item 39)
//
// Drag a sheet down by its grabber or title, or from anywhere once its contents are scrolled
// to the top. Let go past about a third of its height, or with a quick flick, and it slides
// away and presses its own close control, so every way out behaves alike (an unsaved waypoint
// asks first; a confirm sheet goes back like Keep it). Otherwise it springs back. Sideways
// drags, text fields and scrolling inside the sheet are left alone.

const SWIPE_CLOSE_SHARE = 0.3;   // share of the sheet's height to drag past
const SWIPE_FLICK_SPEED = 0.5;   // px per ms: a flick this quick closes from a short drag
const SWIPE_FLICK_MIN_PX = 24;
const SWIPE_DECIDE_PX = 8;       // movement before telling a drag down from a tap or a scroll
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

// The sheet's own way out: the X in its head (a confirm sheet's X goes back like Keep it).
function pressSheetClose(sheet) {
  const el = sheet.querySelector(".sheet-head [data-action]");
  if (el && actions[el.dataset.action]) actions[el.dataset.action](el);
  else if (sheet.id === "app-sheet") closeAppMenu();
  else closeSheet();
}

function slideSheet(sheet, close) {
  const reset = () => {
    sheet.classList.remove("is-dragging");
    sheet.style.transition = "";
    sheet.style.transform = "";
  };
  if (!close) {
    if (reduceMotion.matches) return reset();
    sheet.style.transition = "transform 0.2s ease-out";
    sheet.style.transform = "";
    return setTimeout(reset, 220);
  }
  const finish = () => {
    reset();
    pressSheetClose(sheet);
    // Still open (it asked first, or went back a step): let the new content slide in.
    if (!sheet.hidden) { sheet.style.animation = "none"; void sheet.offsetWidth; sheet.style.animation = ""; }
  };
  if (reduceMotion.matches) return finish();
  sheet.style.transition = "transform 0.16s ease-in";
  sheet.style.transform = `translateY(${sheet.offsetHeight + 40}px)`;
  setTimeout(finish, 170);
}

function setupSwipeToClose(sheet) {
  let g = null;   // the gesture under way: start, whether it's a drag yet, speed
  function begin(x, y, target) {
    if (sheet.hidden || g) return;
    if (target.closest("input, textarea, select")) return;
    const onHead = !!target.closest(".sheet-grip, .sheet-head");
    if (!onHead && sheet.scrollTop > 0) return;   // mid-scroll: the drag scrolls the sheet
    g = { x, y, dragging: false, lastY: y, lastT: performance.now(), speed: 0 };
  }
  function move(x, y, e) {
    if (!g) return;
    const dx = x - g.x, dy = y - g.y;
    if (!g.dragging) {
      if (Math.abs(dx) < SWIPE_DECIDE_PX && Math.abs(dy) < SWIPE_DECIDE_PX) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) { g = null; return; }   // up or sideways
      g.dragging = true;
      sheet.classList.add("is-dragging");
    }
    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    g.speed = (y - g.lastY) / Math.max(1, now - g.lastT);
    g.lastY = y; g.lastT = now;
    sheet.style.transform = `translateY(${Math.max(0, dy)}px)`;
  }
  function end(y) {
    if (!g) return;
    const { dragging } = g, dy = y - g.y;
    // A finger that paused before lifting isn't a flick, however fast it moved before.
    const speed = performance.now() - g.lastT > 80 ? 0 : g.speed;
    g = null;
    if (!dragging) return;
    swallowClickUntil = Date.now() + 350;   // lifting the finger doesn't press a button
    slideSheet(sheet, dy > sheet.offsetHeight * SWIPE_CLOSE_SHARE ||
      (speed > SWIPE_FLICK_SPEED && dy > SWIPE_FLICK_MIN_PX));
  }
  sheet.addEventListener("touchstart", (e) => {
    if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY, e.target);
    else if (g && g.dragging) { g = null; slideSheet(sheet, false); }
    else g = null;
  }, { passive: true });
  sheet.addEventListener("touchmove", (e) => {
    if (e.touches.length === 1) move(e.touches[0].clientX, e.touches[0].clientY, e);
  }, { passive: false });
  sheet.addEventListener("touchend", (e) => end(e.changedTouches[0].clientY));
  sheet.addEventListener("touchcancel", () => { if (g && g.dragging) slideSheet(sheet, false); g = null; });
  // A mouse drag works too, for trying it on a computer.
  sheet.addEventListener("mousedown", (e) => { if (e.button === 0) begin(e.clientX, e.clientY, e.target); });
  window.addEventListener("mousemove", (e) => move(e.clientX, e.clientY, e));
  window.addEventListener("mouseup", (e) => end(e.clientY));
}

setupSwipeToClose($("#sheet"));
setupSwipeToClose($("#app-sheet"));

// ---------------------------------------------------------------- home bar on long pages (item 40)
//
// About Haiku and the User's Manual: once the header's home button scrolls away, a slim bar
// with the same button slides in at the top, so going home is always one tap.

const PAGE_BAR_AFTER_PX = 28;
for (const page of document.querySelectorAll(".view.page")) {
  const scroller = page.querySelector(".page-scroll");
  if (!scroller || !page.querySelector(".page-bar")) continue;
  scroller.addEventListener("scroll", () => {
    page.classList.toggle("is-scrolled", scroller.scrollTop > PAGE_BAR_AFTER_PX);
  }, { passive: true });
}

$("#file-map").addEventListener("change", (e) => {
  const files = [...e.target.files];
  e.target.value = "";            // so the same file can be picked again
  openMapFiles(files);
});

$("#file-photo").addEventListener("change", async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  if (!state.draft || !files.length) return;
  syncDraftFromForm();
  for (const f of files) state.draft.photos.push(await shrinkPhoto(f));
  revokePhotoUrls();
  renderAddSheet();
});

// ---------------------------------------------------------------- test mode (item 19)
//
// A small readout on the map screen for testing compass mode on a phone; off for normal use.
// Turn it on or off by tapping the version in About Haiku five times (or open the page with
// ?test). It shows whether compass mode is on, how many compass readings arrive each second,
// the heading, the map's bearing, fingers on the map, and why compass mode last stopped.

let testTimer = null;
let versionTaps = [];

function testMode() { return Settings.get("testMode") === "1"; }

function setTestMode(on) {
  Settings.set("testMode", on ? "1" : "0");
  toast(on ? "Test mode on: the map screen shows a compass readout." : "Test mode off.");
  updateTestReadout();
}

function updateTestReadout() {
  const on = testMode();
  $("#test-readout").hidden = !on;
  clearInterval(testTimer);
  testTimer = on ? setInterval(renderTestReadout, 250) : null;
  if (on) renderTestReadout();
}

function renderTestReadout() {
  if (document.hidden || !$("#view-map").classList.contains("is-active")) return;
  const now = Date.now();
  if (now - compass.eventsAt >= 1000) {
    compass.rate = compass.eventsAt ? Math.round(compass.events * 1000 / (now - compass.eventsAt)) : 0;
    compass.events = 0;
    compass.eventsAt = now;
  }
  const deg = (v) => (typeof v === "number" ? `${Math.round(norm360(v))}°` : "–");
  const ago = compass.stopAt ? ` (${Math.round((now - compass.stopAt) / 1000)} s ago)` : "";
  $("#test-readout").textContent = [
    `compass  ${state.compass ? "ON" : "off"}    follow ${state.following ? "on" : "off"}    gps ${state.gps}`,
    `readings ${compass.listening ? compass.rate + " a second" : "not listening"}`,
    `heading  ${deg(compass.raw)}   smooth ${deg(compass.smooth)}`,
    `map      ${map ? deg(map.getBearing()) : "–"}   fingers ${fingersDown}`,
    `stopped  ${compass.stopReason || "–"}${ago}`
  ].join("\n");
}

$("#about-version").addEventListener("click", () => {
  const now = Date.now();
  versionTaps = versionTaps.filter((t) => now - t < 2000).concat(now);
  if (versionTaps.length >= 5) { versionTaps = []; setTestMode(!testMode()); }
});

// ---------------------------------------------------------------- the hidden way to the beta flyer (item 31)
//
// On Welcome, tapping the big letters U, K, I, A, H (bottom to top) within 4 seconds opens
// About Haiku with the QR code (#share), so Tim can show it to someone in person and they
// scan it. Nothing shows while tapping, and a wrong letter starts over. (The code is public
// on GitHub, so this hides the page from casual tapping, not from a determined reader.)

const SHARE_CODE = "UKIAH";
const SHARE_CODE_MS = 4000;
let shareTaps = "";
let shareTapsAt = 0;

$(".acrostic").addEventListener("pointerdown", (e) => {
  const letter = e.target.closest("[data-letter]");
  if (!letter) return;
  const now = Date.now();
  if (now - shareTapsAt > SHARE_CODE_MS) shareTaps = "";
  shareTaps += letter.dataset.letter;
  if (!SHARE_CODE.startsWith(shareTaps)) shareTaps = letter.dataset.letter === SHARE_CODE[0] ? SHARE_CODE[0] : "";
  if (shareTaps.length === 1) shareTapsAt = now;      // the 4 seconds count from the first U
  if (shareTaps === SHARE_CODE) { shareTaps = ""; go("#share", true); }
});

// ---------------------------------------------------------------- start

async function start() {
  if (new URLSearchParams(location.search).has("test")) Settings.set("testMode", "1");
  updateTestReadout();
  try {
    state.maps = (await Store.all("maps")).map((m) => ({ ...m, saved: true }));
    state.waypoints = await Store.all("waypoints");
  } catch (err) {
    console.warn("Saving on this phone isn't available:", err);
    state.storageOk = false;
  }
  const testUrls = new URLSearchParams(location.search).getAll("map");
  if (testUrls.length) return openMapUrls(testUrls);
  route();
}

start();

// Keep a copy of the app on the phone so it opens with no signal (see sw.js).
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
