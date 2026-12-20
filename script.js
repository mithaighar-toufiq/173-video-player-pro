"use strict";
/* #173 Video Player Pro - Advanced
   Custom HTML5 video player. User files play through local object URLs and
   never leave the device. The demo mode streams an animated canvas into the
   video element (labelled as generated). No external video URLs anywhere. */

var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
var MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
var SETTINGS_KEY = "videoPlayerPro173.settings.v1";
var BOOKMARKS_KEY = "videoPlayerPro173.bookmarks.v1";
var CAPTIONS_KEY = "videoPlayerPro173.captions.v1";

function clamp(v, lo, hi) {
  v = Number(v);
  if (!isFinite(v)) return lo;
  return Math.min(hi, Math.max(lo, v));
}
function escapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function formatTime(sec) {
  if (!isFinite(sec) || sec == null || sec < 0) return "0:00";
  sec = Math.floor(sec);
  var h = Math.floor(sec / 3600);
  var m = Math.floor((sec % 3600) / 60);
  var s = sec % 60;
  var ss = (s < 10 ? "0" : "") + s;
  if (h > 0) return h + ":" + (m < 10 ? "0" : "") + m + ":" + ss;
  return m + ":" + ss;
}
function formatBytes(bytes) {
  bytes = Math.max(0, Number(bytes) || 0);
  if (bytes < 1024) return Math.round(bytes) + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
}
function validateVideoFile(file) {
  if (!file) return { ok: false, error: "No file selected." };
  var type = String(file.type || "");
  var name = String(file.name || "");
  var looksVideo = type.indexOf("video/") === 0 ||
    /\.(mp4|webm|ogv|mov|m4v|mkv|avi)$/i.test(name);
  if (!looksVideo) return { ok: false, error: "\"" + name + "\" does not look like a video file." };
  if (typeof file.size === "number" && file.size === 0) return { ok: false, error: "\"" + name + "\" is empty." };
  if (typeof file.size === "number" && file.size > MAX_FILE_BYTES) {
    return { ok: false, error: "\"" + name + "\" is larger than 2 GB." };
  }
  return { ok: true, error: "" };
}
function nearestSpeed(v) {
  v = Number(v);
  if (!isFinite(v)) return 1;
  var best = SPEEDS[0];
  SPEEDS.forEach(function (s) { if (Math.abs(s - v) < Math.abs(best - v)) best = s; });
  return best;
}
function validateCaption(start, end, text) {
  var s = Number(start), e = Number(end);
  var t = String(text == null ? "" : text).trim();
  if (!isFinite(s) || s < 0) return { ok: false, error: "Caption start must be 0 or more seconds." };
  if (!isFinite(e) || e <= s) return { ok: false, error: "Caption end must be after its start." };
  if (!t) return { ok: false, error: "Type the caption text first." };
  if (t.length > 140) return { ok: false, error: "Caption text is too long (max 140 characters)." };
  return { ok: true, error: "", value: { start: s, end: e, text: t } };
}
function sortCaptions(list) {
  return (list || []).slice().sort(function (a, b) { return a.start - b.start || a.end - b.end; });
}
function activeCaption(list, time) {
  if (!list || !isFinite(time)) return null;
  var found = null;
  sortCaptions(list).forEach(function (c) {
    if (time >= c.start && time < c.end) found = c;
  });
  return found;
}
function srtTimestamp(sec) {
  sec = Math.max(0, Number(sec) || 0);
  var ms = Math.round((sec - Math.floor(sec)) * 1000);
  var total = Math.floor(sec);
  if (ms === 1000) { ms = 0; total += 1; }
  var h = Math.floor(total / 3600);
  var m = Math.floor((total % 3600) / 60);
  var s = total % 60;
  function pad(n, w) { var t = String(n); while (t.length < w) t = "0" + t; return t; }
  return pad(h, 2) + ":" + pad(m, 2) + ":" + pad(s, 2) + "," + pad(ms, 3);
}
function formatSrt(list) {
  return sortCaptions(list).map(function (c, i) {
    return (i + 1) + "\n" + srtTimestamp(c.start) + " --> " + srtTimestamp(c.end) + "\n" + c.text;
  }).join("\n\n") + (list && list.length ? "\n" : "");
}
function validateBookmark(label, time, sourceName) {
  var t = Number(time);
  if (!isFinite(t) || t < 0) return { ok: false, error: "Bookmark time is not valid yet. Load a video first." };
  var name = String(label == null ? "" : label).trim() || ("Bookmark at " + formatTime(t));
  if (name.length > 60) return { ok: false, error: "Bookmark label is too long (max 60 characters)." };
  return {
    ok: true, error: "",
    value: { label: name, time: t, source: String(sourceName || "Unknown video") }
  };
}

/* ---------------- State ---------------- */
var playlist = [];        /* {id,name,size,url} */
var currentIndex = -1;
var demoMode = false;
var demoStream = null;
var demoRaf = null;
var demoStartedAt = 0;
var settings = { volume: 0.8, muted: false, speed: 1, loop: false, captionsOn: true };
var bookmarks = [];       /* {id,label,time,source} */
var captions = [];        /* {id,start,end,text} */
var seq = 1;
var seeking = false;

var $ = function (id) { return document.getElementById(id); };
var video;
function setStatus(msg, isError) {
  var el = $("statusMsg");
  if (!el) return;
  el.textContent = msg;
  el.className = "status" + (isError ? " error" : "");
}
function saveJson(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) {}
}
function loadJson(key, fallback) {
  try {
    var raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) { return fallback; }
}
function currentName() {
  if (demoMode) return "Generated demo (canvas stream)";
  if (currentIndex >= 0 && playlist[currentIndex]) return playlist[currentIndex].name;
  return "Nothing playing";
}
function hasMedia() { return demoMode || currentIndex >= 0; }
function duration() {
  var d = video ? video.duration : NaN;
  return isFinite(d) && d > 0 ? d : 0;
}

/* ---------------- Playlist ---------------- */
function addFiles(fileList) {
  var files = Array.prototype.slice.call(fileList || []);
  if (!files.length) return { added: 0, errors: [] };
  var added = 0, errors = [];
  files.forEach(function (file) {
    var check = validateVideoFile(file);
    if (!check.ok) { errors.push(check.error); return; }
    var url = null;
    try { url = URL.createObjectURL(file); } catch (e) { url = null; }
    if (!url) { errors.push("Could not create a local URL for \"" + String(file.name || "file") + "\"."); return; }
    playlist.push({ id: seq++, name: String(file.name || "Video"), size: file.size || 0, url: url });
    added++;
  });
  renderPlaylist();
  if (added && currentIndex < 0 && !demoMode) playIndex(playlist.length - added);
  if (errors.length) setStatus(errors.join(" "), true);
  else if (added) setStatus("Added " + added + " video(s) to the playlist. Files stay on this device.");
  return { added: added, errors: errors };
}
function renderPlaylist() {
  var list = $("playlist");
  $("playlistCount").textContent = playlist.length ? "(" + playlist.length + ")" : "";
  if (!playlist.length) {
    list.innerHTML = "<li><span class=\"muted\">Playlist is empty. Add video files above.</span></li>";
    return;
  }
  list.innerHTML = playlist.map(function (item, i) {
    var active = i === currentIndex && !demoMode;
    return "<li class=\"" + (active ? "active" : "") + "\"><span>" + (i + 1) + ". " +
      escapeHtml(item.name) + " <span class=\"muted\">(" + formatBytes(item.size) + ")" +
      (active ? " - now playing" : "") + "</span></span>" +
      "<span class=\"actions\"><button type=\"button\" data-play-index=\"" + i + "\">Play</button>" +
      "<button type=\"button\" data-remove-index=\"" + i + "\">Remove</button></span></li>";
  }).join("");
}
function stopDemo() {
  if (demoRaf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(demoRaf);
  demoRaf = null;
  if (demoStream && demoStream.getTracks) {
    demoStream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
  }
  demoStream = null;
  demoMode = false;
  if (video) { try { video.srcObject = null; } catch (e) {} }
  $("demoBadge").hidden = true;
}
function playIndex(index) {
  if (index < 0 || index >= playlist.length) {
    setStatus("That playlist position does not exist.", true);
    return false;
  }
  stopDemo();
  currentIndex = index;
  var item = playlist[index];
  video.src = item.url;
  applySettings();
  $("screenPlaceholder").style.display = "none";
  $("nowTitle").textContent = item.name;
  $("nowMeta").textContent = "Track " + (index + 1) + " of " + playlist.length +
    " - " + formatBytes(item.size) + " - local file";
  renderPlaylist();
  safePlay();
  setStatus("Playing " + item.name + ".");
  return true;
}
function removeIndex(index) {
  if (index < 0 || index >= playlist.length) return false;
  var removed = playlist.splice(index, 1)[0];
  try { URL.revokeObjectURL(removed.url); } catch (e) {}
  if (index === currentIndex) {
    currentIndex = -1;
    try { video.pause(); } catch (e) {}
    video.removeAttribute("src");
    if (video.load) video.load();
    $("nowTitle").textContent = "Nothing playing";
    $("nowMeta").textContent = playlist.length ? "Pick a video from the playlist" : "Playlist is empty";
    $("screenPlaceholder").style.display = "";
    updatePlayButton();
  } else if (index < currentIndex) {
    currentIndex--;
  }
  renderPlaylist();
  setStatus("Removed \"" + removed.name + "\" from the playlist.");
  return true;
}
function clearPlaylist() {
  stopDemo();
  playlist.forEach(function (item) { try { URL.revokeObjectURL(item.url); } catch (e) {} });
  playlist = [];
  currentIndex = -1;
  try { video.pause(); } catch (e) {}
  video.removeAttribute("src");
  if (video.load) video.load();
  $("nowTitle").textContent = "Nothing playing";
  $("nowMeta").textContent = "Playlist is empty";
  $("screenPlaceholder").style.display = "";
  renderPlaylist();
  updatePlayButton(); updateTimeUi();
  setStatus("Playlist cleared. Local object URLs were released.");
  return true;
}
function next() {
  if (!playlist.length) { setStatus("Playlist is empty.", true); return false; }
  return playIndex((currentIndex + 1) % playlist.length);
}
function prev() {
  if (!playlist.length) { setStatus("Playlist is empty.", true); return false; }
  var i = currentIndex <= 0 ? playlist.length - 1 : currentIndex - 1;
  return playIndex(i);
}

/* ---------------- Generated demo (canvas captureStream) ---------------- */
function drawDemoFrame(c, w, h, tSec) {
  var grad = c.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#111827"); grad.addColorStop(1, "#450a0a");
  c.fillStyle = grad; c.fillRect(0, 0, w, h);
  /* moving rings */
  for (var i = 0; i < 5; i++) {
    var phase = (tSec * 0.35 + i * 0.2) % 1;
    c.strokeStyle = "rgba(239,68,68," + (0.85 - phase * 0.7).toFixed(3) + ")";
    c.lineWidth = 3;
    c.beginPath();
    c.arc(w / 2, h / 2, 20 + phase * Math.min(w, h) * 0.42, 0, Math.PI * 2);
    c.stroke();
  }
  /* bouncing ball */
  var bx = w * (0.5 + 0.36 * Math.sin(tSec * 1.4));
  var by = h * (0.5 + 0.3 * Math.sin(tSec * 2.3));
  c.fillStyle = "#fbbf24";
  c.beginPath(); c.arc(bx, by, 26, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#111827";
  c.beginPath(); c.arc(bx - 8, by - 6, 5, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.arc(bx + 9, by - 6, 5, 0, Math.PI * 2); c.fill();
  /* orbiting dots */
  for (var d = 0; d < 8; d++) {
    var a = tSec * 0.9 + d * Math.PI / 4;
    c.fillStyle = d % 2 ? "#fca5a5" : "#ffffff";
    c.beginPath();
    c.arc(w / 2 + Math.cos(a) * w * 0.34, h / 2 + Math.sin(a) * h * 0.34, 7, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = "#ffffff";
  c.textAlign = "center";
  c.font = "700 34px sans-serif";
  c.fillText("GENERATED DEMO", w / 2, 52);
  c.font = "20px sans-serif";
  c.fillStyle = "#fecaca";
  c.fillText("Animated canvas streamed live - not a video file", w / 2, 84);
  c.font = "700 26px monospace";
  c.fillStyle = "#ffffff";
  c.fillText("Demo time " + formatTime(tSec), w / 2, h - 36);
}
function startDemo() {
  var probe = document.createElement("canvas");
  if (typeof probe.captureStream !== "function") {
    setStatus("Generated demo is not available: this browser does not support canvas captureStream. Add your own video file instead.", true);
    return false;
  }
  stopDemo();
  currentIndex = -1;
  var canvas = document.createElement("canvas");
  canvas.width = 960; canvas.height = 540;
  var c = null;
  try { c = canvas.getContext("2d"); } catch (e) { c = null; }
  if (!c) {
    setStatus("Generated demo is not available: canvas 2D is not supported here. Add your own video file instead.", true);
    return false;
  }
  demoStartedAt = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  function frame() {
    var now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
    drawDemoFrame(c, canvas.width, canvas.height, (now - demoStartedAt) / 1000);
    if (demoMode && typeof requestAnimationFrame === "function") demoRaf = requestAnimationFrame(frame);
  }
  drawDemoFrame(c, canvas.width, canvas.height, 0);
  try {
    demoStream = canvas.captureStream(30);
  } catch (err) {
    setStatus("Generated demo could not start: " + (err && err.message ? err.message : err), true);
    return false;
  }
  demoMode = true;
  video.removeAttribute("src");
  try { video.srcObject = demoStream; } catch (e) {
    stopDemo();
    setStatus("This browser cannot play a canvas stream in the video element. Add your own video file instead.", true);
    return false;
  }
  $("screenPlaceholder").style.display = "none";
  $("demoBadge").hidden = false;
  $("nowTitle").textContent = "Generated demo (canvas stream)";
  $("nowMeta").textContent = "Live animated canvas, labelled demo. Seek and duration do not apply to a live stream.";
  renderPlaylist();
  applySettings();
  frame();
  safePlay();
  setStatus("Generated demo playing. This is a live canvas stream, not a video file.");
  return true;
}

/* ---------------- Transport ---------------- */
function safePlay() {
  try {
    var p = video.play();
    if (p && typeof p.catch === "function") {
      p.catch(function (err) {
        setStatus("Playback was blocked or failed: " + (err && err.message ? err.message : err) +
          ". Press Play to try again.", true);
        updatePlayButton();
      });
    }
  } catch (err) {
    setStatus("Playback failed: " + (err && err.message ? err.message : err), true);
  }
}
function togglePlay() {
  if (!hasMedia()) {
    setStatus("Nothing to play yet. Add a video file or start the generated demo.", true);
    return false;
  }
  if (video.paused) { safePlay(); setStatus("Playing " + currentName() + "."); }
  else { video.pause(); setStatus("Paused at " + formatTime(video.currentTime) + "."); }
  updatePlayButton();
  return true;
}
function seekTo(sec) {
  if (!hasMedia()) return false;
  if (demoMode) { setStatus("Seeking does not apply to the live generated demo stream.", true); return false; }
  var d = duration();
  var target = clamp(sec, 0, d > 0 ? d : Math.max(0, Number(sec) || 0));
  try { video.currentTime = target; } catch (e) { return false; }
  updateTimeUi();
  return true;
}
function seekBy(delta) {
  if (!hasMedia() || demoMode) return seekTo(0) && false;
  return seekTo((video.currentTime || 0) + delta);
}
function setVolume(v) {
  settings.volume = clamp(v, 0, 1);
  if (settings.volume > 0) settings.muted = false;
  applySettings(); saveSettings(); syncControls();
  return settings.volume;
}
function toggleMute() {
  settings.muted = !settings.muted;
  applySettings(); saveSettings(); syncControls();
  setStatus(settings.muted ? "Muted." : "Sound on, volume " + Math.round(settings.volume * 100) + "%.");
  return settings.muted;
}
function setSpeed(v) {
  settings.speed = nearestSpeed(v);
  applySettings(); saveSettings(); syncControls();
  setStatus("Speed " + settings.speed + "x.");
  return settings.speed;
}
function toggleLoop() {
  settings.loop = !settings.loop;
  applySettings(); saveSettings(); syncControls();
  setStatus(settings.loop ? "Loop on." : "Loop off.");
  return settings.loop;
}
function toggleCaptions() {
  settings.captionsOn = !settings.captionsOn;
  saveSettings(); syncControls(); updateCaptionOverlay();
  setStatus(settings.captionsOn ? "Captions on." : "Captions off.");
  return settings.captionsOn;
}
function applySettings() {
  if (!video) return;
  video.volume = settings.volume;
  video.muted = settings.muted;
  try { video.playbackRate = settings.speed; } catch (e) {}
  video.loop = settings.loop;
}
function saveSettings() { saveJson(SETTINGS_KEY, settings); }
function loadSettings() {
  var p = loadJson(SETTINGS_KEY, null);
  if (!p) return false;
  settings.volume = clamp(p.volume, 0, 1);
  settings.muted = !!p.muted;
  settings.speed = nearestSpeed(p.speed);
  settings.loop = !!p.loop;
  settings.captionsOn = p.captionsOn !== false;
  return true;
}
function syncControls() {
  $("volumeBar").value = Math.round(settings.volume * 100);
  $("muteBtn").textContent = settings.muted ? "Unmute" : "Mute";
  $("speedSelect").value = String(settings.speed);
  $("loopBtn").textContent = "Loop: " + (settings.loop ? "On" : "Off");
  $("loopBtn").setAttribute("aria-pressed", String(settings.loop));
  $("captionToggleBtn").textContent = "Captions: " + (settings.captionsOn ? "On" : "Off");
  $("captionToggleBtn").setAttribute("aria-pressed", String(settings.captionsOn));
}
function updatePlayButton() {
  $("playBtn").textContent = video && !video.paused && hasMedia() ? "Pause" : "Play";
}
function updateTimeUi() {
  var d = duration();
  var t = video && isFinite(video.currentTime) ? video.currentTime : 0;
  $("currentTime").textContent = formatTime(t);
  $("durationTime").textContent = demoMode ? "LIVE" : formatTime(d);
  if (!seeking) {
    $("seekBar").value = d > 0 ? Math.round(clamp(t / d, 0, 1) * 1000) : 0;
  }
  updateCaptionOverlay();
}
function updateCaptionOverlay() {
  var overlay = $("captionOverlay");
  if (!overlay) return;
  if (!settings.captionsOn || !hasMedia()) { overlay.hidden = true; overlay.textContent = ""; return; }
  var t = demoMode
    ? (((typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now()) - demoStartedAt) / 1000
    : (video && isFinite(video.currentTime) ? video.currentTime : 0);
  var cap = activeCaption(captions, t);
  if (cap) { overlay.hidden = false; overlay.textContent = cap.text; }
  else { overlay.hidden = true; overlay.textContent = ""; }
}
function toggleFullscreen() {
  var wrap = $("screenWrap");
  try {
    if (document.fullscreenElement) {
      var exit = document.exitFullscreen();
      if (exit && exit.catch) exit.catch(function () {});
      return true;
    }
    var target = wrap.requestFullscreen ? wrap : video;
    if (!target.requestFullscreen) {
      setStatus("Fullscreen is not supported in this browser.", true);
      return false;
    }
    var p = target.requestFullscreen();
    if (p && p.catch) p.catch(function (err) {
      setStatus("Fullscreen failed: " + (err && err.message ? err.message : err), true);
    });
    return true;
  } catch (err) {
    setStatus("Fullscreen failed: " + (err && err.message ? err.message : err), true);
    return false;
  }
}
function togglePip() {
  if (!document.pictureInPictureEnabled || !video.requestPictureInPicture) {
    setStatus("Picture-in-picture is not supported in this browser.", true);
    return false;
  }
  if (!hasMedia()) { setStatus("Load a video before using picture-in-picture.", true); return false; }
  try {
    if (document.pictureInPictureElement) {
      var exit = document.exitPictureInPicture();
      if (exit && exit.catch) exit.catch(function () {});
    } else {
      var p = video.requestPictureInPicture();
      if (p && p.catch) p.catch(function (err) {
        setStatus("Picture-in-picture failed: " + (err && err.message ? err.message : err), true);
      });
    }
    return true;
  } catch (err) {
    setStatus("Picture-in-picture failed: " + (err && err.message ? err.message : err), true);
    return false;
  }
}

/* ---------------- Bookmarks and captions ---------------- */
function renderBookmarks() {
  var list = $("bookmarkList");
  if (!bookmarks.length) {
    list.innerHTML = "<li><span class=\"muted\">No bookmarks yet.</span></li>";
    return;
  }
  list.innerHTML = bookmarks.map(function (b) {
    return "<li><span><b>" + formatTime(b.time) + "</b> " + escapeHtml(b.label) +
      " <span class=\"muted\">- " + escapeHtml(b.source) + "</span></span>" +
      "<span class=\"actions\"><button type=\"button\" data-jump-bookmark=\"" + b.id + "\">Jump</button>" +
      "<button type=\"button\" data-remove-bookmark=\"" + b.id + "\">Remove</button></span></li>";
  }).join("");
}
function addBookmark() {
  if (!hasMedia()) { setStatus("Load a video before adding a bookmark.", true); return false; }
  var t = demoMode ? 0 : (video.currentTime || 0);
  var check = validateBookmark($("bookmarkLabel").value, t, currentName());
  if (!check.ok) { setStatus(check.error, true); return false; }
  bookmarks.push({ id: seq++, label: check.value.label, time: check.value.time, source: check.value.source });
  bookmarks.sort(function (a, b) { return a.time - b.time; });
  saveJson(BOOKMARKS_KEY, bookmarks);
  $("bookmarkLabel").value = "";
  renderBookmarks();
  setStatus("Bookmark saved at " + formatTime(check.value.time) + ": " + check.value.label);
  return true;
}
function jumpBookmark(id) {
  var b = null;
  bookmarks.forEach(function (x) { if (x.id === id) b = x; });
  if (!b) return false;
  if (!hasMedia() || demoMode) {
    setStatus("Load the bookmarked video first, then jump. Bookmark: " + b.label +
      " at " + formatTime(b.time) + " in " + b.source + ".", true);
    return false;
  }
  seekTo(b.time);
  safePlay();
  setStatus("Jumped to bookmark \"" + b.label + "\" at " + formatTime(b.time) + ".");
  return true;
}
function removeBookmark(id) {
  var before = bookmarks.length;
  bookmarks = bookmarks.filter(function (b) { return b.id !== id; });
  if (bookmarks.length === before) return false;
  saveJson(BOOKMARKS_KEY, bookmarks);
  renderBookmarks();
  setStatus("Bookmark removed.");
  return true;
}
function renderCaptions() {
  var list = $("captionList");
  if (!captions.length) {
    list.innerHTML = "<li><span class=\"muted\">No caption lines yet. Add one above, then play the video or demo.</span></li>";
    return;
  }
  list.innerHTML = sortCaptions(captions).map(function (c) {
    return "<li><span><b>" + formatTime(c.start) + " - " + formatTime(c.end) + "</b> " +
      escapeHtml(c.text) + "</span>" +
      "<span class=\"actions\"><button type=\"button\" data-remove-caption=\"" + c.id + "\">Remove</button></span></li>";
  }).join("");
}
function addCaption() {
  var check = validateCaption($("capStart").value, $("capEnd").value, $("capText").value);
  if (!check.ok) { setStatus(check.error, true); return false; }
  captions.push({ id: seq++, start: check.value.start, end: check.value.end, text: check.value.text });
  captions = sortCaptions(captions);
  saveJson(CAPTIONS_KEY, captions);
  $("capText").value = "";
  renderCaptions(); updateCaptionOverlay();
  setStatus("Caption added for " + formatTime(check.value.start) + " to " + formatTime(check.value.end) + ".");
  return true;
}
function removeCaption(id) {
  var before = captions.length;
  captions = captions.filter(function (c) { return c.id !== id; });
  if (captions.length === before) return false;
  saveJson(CAPTIONS_KEY, captions);
  renderCaptions(); updateCaptionOverlay();
  setStatus("Caption line removed.");
  return true;
}
function exportSrt() {
  if (!captions.length) { setStatus("Add at least one caption line before exporting.", true); return false; }
  var blob = new Blob([formatSrt(captions)], { type: "text/plain" });
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url; a.download = "video-player-pro-173-captions.srt";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  setStatus("Captions exported as SRT (" + captions.length + " line(s)).");
  return true;
}
function loadPersisted() {
  var savedBookmarks = loadJson(BOOKMARKS_KEY, []);
  if (Array.isArray(savedBookmarks)) {
    bookmarks = savedBookmarks.filter(function (b) {
      return b && isFinite(b.time) && typeof b.label === "string";
    }).map(function (b) {
      return { id: seq++, label: b.label, time: Number(b.time), source: String(b.source || "Unknown video") };
    });
  }
  var savedCaptions = loadJson(CAPTIONS_KEY, []);
  if (Array.isArray(savedCaptions)) {
    captions = savedCaptions.filter(function (c) {
      return c && isFinite(c.start) && isFinite(c.end) && c.end > c.start && typeof c.text === "string";
    }).map(function (c) {
      return { id: seq++, start: Number(c.start), end: Number(c.end), text: c.text };
    });
    captions = sortCaptions(captions);
  }
}

/* ---------------- Wiring ---------------- */
function handleKey(ev) {
  var tag = ev.target && ev.target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  var key = String(ev.key || "").toLowerCase();
  if (key === " " || key === "k") { ev.preventDefault(); togglePlay(); }
  else if (key === "arrowleft") { ev.preventDefault(); seekBy(-10); }
  else if (key === "arrowright") { ev.preventDefault(); seekBy(10); }
  else if (key === "arrowup") { ev.preventDefault(); setVolume(settings.volume + 0.1); }
  else if (key === "arrowdown") { ev.preventDefault(); setVolume(settings.volume - 0.1); }
  else if (key === "m") toggleMute();
  else if (key === "f") toggleFullscreen();
  else if (key === "l") toggleLoop();
  else if (key === "n") next();
  else if (key === "p") prev();
}
function init() {
  video = $("videoEl");
  loadSettings();
  loadPersisted();
  applySettings();
  syncControls();
  renderPlaylist();
  renderBookmarks();
  renderCaptions();
  updatePlayButton();
  updateTimeUi();

  $("fileInput").addEventListener("change", function (ev) {
    addFiles(ev.target.files);
    ev.target.value = "";
  });
  $("demoBtn").addEventListener("click", startDemo);
  $("playBtn").addEventListener("click", togglePlay);
  $("prevBtn").addEventListener("click", prev);
  $("nextBtn").addEventListener("click", next);
  $("backBtn").addEventListener("click", function () { seekBy(-10); });
  $("fwdBtn").addEventListener("click", function () { seekBy(10); });
  $("seekBar").addEventListener("input", function (ev) {
    seeking = true;
    var d = duration();
    if (d > 0) $("currentTime").textContent = formatTime(Number(ev.target.value) / 1000 * d);
  });
  $("seekBar").addEventListener("change", function (ev) {
    seeking = false;
    var d = duration();
    if (demoMode) { setStatus("Seeking does not apply to the live generated demo stream.", true); updateTimeUi(); return; }
    if (d > 0) seekTo(Number(ev.target.value) / 1000 * d);
  });
  $("volumeBar").addEventListener("input", function (ev) { setVolume(Number(ev.target.value) / 100); });
  $("muteBtn").addEventListener("click", toggleMute);
  $("speedSelect").addEventListener("change", function (ev) { setSpeed(Number(ev.target.value)); });
  $("loopBtn").addEventListener("click", toggleLoop);
  $("captionToggleBtn").addEventListener("click", toggleCaptions);
  $("pipBtn").addEventListener("click", togglePip);
  $("fullscreenBtn").addEventListener("click", toggleFullscreen);
  $("clearPlaylistBtn").addEventListener("click", clearPlaylist);
  $("playlist").addEventListener("click", function (ev) {
    var play = ev.target.closest ? ev.target.closest("[data-play-index]") : null;
    var remove = ev.target.closest ? ev.target.closest("[data-remove-index]") : null;
    if (play) playIndex(Number(play.getAttribute("data-play-index")));
    else if (remove) removeIndex(Number(remove.getAttribute("data-remove-index")));
  });
  $("addBookmarkBtn").addEventListener("click", addBookmark);
  $("bookmarkLabel").addEventListener("keydown", function (ev) { if (ev.key === "Enter") addBookmark(); });
  $("bookmarkList").addEventListener("click", function (ev) {
    var jump = ev.target.closest ? ev.target.closest("[data-jump-bookmark]") : null;
    var remove = ev.target.closest ? ev.target.closest("[data-remove-bookmark]") : null;
    if (jump) jumpBookmark(Number(jump.getAttribute("data-jump-bookmark")));
    else if (remove) removeBookmark(Number(remove.getAttribute("data-remove-bookmark")));
  });
  $("capUseNowBtn").addEventListener("click", function () {
    var t = demoMode ? 0 : Math.round((video.currentTime || 0) * 10) / 10;
    $("capStart").value = t;
    $("capEnd").value = Math.round((t + 3) * 10) / 10;
    setStatus("Caption times set from the current position (" + formatTime(t) + ").");
  });
  $("addCaptionBtn").addEventListener("click", addCaption);
  $("capText").addEventListener("keydown", function (ev) { if (ev.key === "Enter") addCaption(); });
  $("captionList").addEventListener("click", function (ev) {
    var remove = ev.target.closest ? ev.target.closest("[data-remove-caption]") : null;
    if (remove) removeCaption(Number(remove.getAttribute("data-remove-caption")));
  });
  $("exportSrtBtn").addEventListener("click", exportSrt);
  $("clearCaptionsBtn").addEventListener("click", function () {
    if (!captions.length) { setStatus("There are no captions to clear.", true); return; }
    captions = [];
    saveJson(CAPTIONS_KEY, captions);
    renderCaptions(); updateCaptionOverlay();
    setStatus("All caption lines cleared.");
  });
  video.addEventListener("click", togglePlay);
  video.addEventListener("play", updatePlayButton);
  video.addEventListener("pause", updatePlayButton);
  video.addEventListener("timeupdate", updateTimeUi);
  video.addEventListener("loadedmetadata", function () {
    updateTimeUi();
    if (!demoMode && currentIndex >= 0) {
      $("nowMeta").textContent = "Track " + (currentIndex + 1) + " of " + playlist.length +
        " - duration " + formatTime(duration()) + " - local file";
    }
  });
  video.addEventListener("ended", function () {
    updatePlayButton();
    if (settings.loop) return;
    if (playlist.length > 1 && currentIndex < playlist.length - 1) {
      setStatus("Finished. Playing next in playlist.");
      playIndex(currentIndex + 1);
    } else {
      setStatus("Playback finished.");
    }
  });
  video.addEventListener("error", function () {
    if (!hasMedia()) return;
    setStatus("This video could not be played. The codec may be unsupported in this browser (MP4/WebM work best).", true);
    updatePlayButton();
  });
  document.addEventListener("keydown", handleKey);
  /* Keep demo captions/time fresh even though a live stream has no duration. */
  setInterval(function () { if (demoMode) updateTimeUi(); }, 500);
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
else init();

window.__app173 = {
  SPEEDS: SPEEDS, clamp: clamp, escapeHtml: escapeHtml,
  formatTime: formatTime, formatBytes: formatBytes,
  validateVideoFile: validateVideoFile, nearestSpeed: nearestSpeed,
  validateCaption: validateCaption, sortCaptions: sortCaptions,
  activeCaption: activeCaption, srtTimestamp: srtTimestamp, formatSrt: formatSrt,
  validateBookmark: validateBookmark, drawDemoFrame: drawDemoFrame,
  addFiles: addFiles, playIndex: playIndex, removeIndex: removeIndex,
  clearPlaylist: clearPlaylist, next: next, prev: prev,
  startDemo: startDemo, togglePlay: togglePlay, seekTo: seekTo, seekBy: seekBy,
  setVolume: setVolume, toggleMute: toggleMute, setSpeed: setSpeed,
  toggleLoop: toggleLoop, toggleCaptions: toggleCaptions,
  toggleFullscreen: toggleFullscreen, togglePip: togglePip,
  addBookmark: addBookmark, jumpBookmark: jumpBookmark, removeBookmark: removeBookmark,
  addCaption: addCaption, removeCaption: removeCaption, exportSrt: exportSrt,
  getPlaylist: function () { return playlist; },
  getCurrentIndex: function () { return currentIndex; },
  isDemoMode: function () { return demoMode; },
  getSettings: function () { return settings; },
  getBookmarks: function () { return bookmarks; },
  getCaptions: function () { return captions; }
};
