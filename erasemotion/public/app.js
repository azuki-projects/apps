const $ = (id) => document.getElementById(id);
const video = $("video");
const canvas = $("overlay");
const ctx = canvas.getContext("2d");
let sourceFile = null;
let sourceUrl = null;
let tool = "remove";
let edits = [];
let drawing = false;
let stroke = [];
let selectedText = -1;
let dragText = false;
let dragOffset = { x: 0, y: 0 };
let videoW = 1280;
let videoH = 720;

function showStatus(message, type) {
  const el = $("status");
  el.textContent = message;
  el.className = "status " + (type || "");
  el.classList.remove("hidden");
  clearTimeout(showStatus.timer);
  showStatus.timer = setTimeout(() => el.classList.add("hidden"), 5000);
}
function timeLabel(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}
function currentRange() {
  return {
    start: Math.max(0, Number($("startTime").value) || 0),
    end: Math.max(0, Number($("endTime").value) || 9999)
  };
}
function setTool(next) {
  tool = next;
  document.querySelectorAll(".tool").forEach(button => button.classList.toggle("active", button.dataset.tool === next));
  $("toolProperties").classList.toggle("hidden", next === "text");
  $("textProperties").classList.toggle("hidden", next !== "text");
  const hints = {
    remove: "Draw over the area you want to remove",
    blur: "Draw over an area for non-AI cleanup",
    cover: "Draw an area to cover with a solid color",
    text: "Set your text, then add it to the video",
    select: "Tap and drag a text layer to reposition it"
  };
  $("previewHint").textContent = hints[next];
}
document.querySelectorAll(".tool").forEach(button => button.addEventListener("click", () => setTool(button.dataset.tool)));

function loadVideo(file) {
  if (!file) return;
  if (!file.type.startsWith("video/")) {
    showStatus("Please choose a supported video file.", "error");
    return;
  }
  sourceFile = file;
  if (sourceUrl) URL.revokeObjectURL(sourceUrl);
  sourceUrl = URL.createObjectURL(file);
  video.src = sourceUrl;
  $("fileName").textContent = file.name;
  $("welcome").classList.add("hidden");
  $("editor").classList.remove("hidden");
  $("exportBtn").disabled = false;
  edits = [];
  renderLayers();
}
$("videoInput").addEventListener("change", event => loadVideo(event.target.files[0]));
$("replaceBtn").addEventListener("click", () => $("videoInput").click());

video.addEventListener("loadedmetadata", () => {
  videoW = video.videoWidth || 1280;
  videoH = video.videoHeight || 720;
  canvas.width = videoW;
  canvas.height = videoH;
  $("duration").textContent = timeLabel(video.duration);
  $("seek").value = 0;
  redraw();
});
video.addEventListener("timeupdate", () => {
  $("currentTime").textContent = timeLabel(video.currentTime);
  if (!video.seeking && video.duration) $("seek").value = Math.round(video.currentTime / video.duration * 1000);
  redraw();
});
$("playBtn").addEventListener("click", () => {
  if (video.paused) video.play().catch(() => {});
  else video.pause();
});
video.addEventListener("play", () => $("playBtn").textContent = "Ⅱ");
video.addEventListener("pause", () => $("playBtn").textContent = "▶");
$("seek").addEventListener("input", () => {
  if (video.duration) video.currentTime = Number($("seek").value) / 1000 * video.duration;
});
$("brushSize").addEventListener("input", () => $("brushValue").textContent = $("brushSize").value + " px");
$("textSize").addEventListener("input", () => {
  $("textSizeValue").textContent = $("textSize").value + " px";
  redraw();
});

function pointFromEvent(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width * canvas.width,
    y: (event.clientY - rect.top) / rect.height * canvas.height
  };
}
function drawStroke(points, width, color) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (points.length === 1) ctx.lineTo(points[0].x + 0.1, points[0].y + 0.1);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}
function redraw() {
  if (!canvas.width || !canvas.height) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const now = video.currentTime || 0;
  edits.forEach((edit, index) => {
    if (now < edit.start || now > edit.end) return;
    if (edit.type === "mask") {
      ctx.save();
      ctx.globalAlpha = 0.34;
      const color = edit.mode === "cover" ? "#ffb45f" : edit.mode === "blur" ? "#5dbbff" : "#b69cff";
      drawStroke(edit.points, edit.brush, color);
      ctx.restore();
      if (selectedText === index) {
        ctx.strokeStyle = "#fff";
        ctx.setLineDash([7, 5]);
        ctx.strokeRect(edit.x, edit.y, edit.w, edit.h);
        ctx.setLineDash([]);
      }
    } else if (edit.type === "text") {
      ctx.save();
      ctx.font = (edit.size * videoW / canvas.width) + "px Arial";
      ctx.textBaseline = "top";
      ctx.lineWidth = Math.max(2, edit.size / 12);
      ctx.strokeStyle = "black";
      ctx.fillStyle = edit.color;
      if (edit.outline) ctx.strokeText(edit.text, edit.x, edit.y);
      ctx.fillText(edit.text, edit.x, edit.y);
      if (selectedText === index) {
        const width = ctx.measureText(edit.text).width;
        ctx.strokeStyle = "#b9a9ff";
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(edit.x - 4, edit.y - 4, width + 8, edit.size + 10);
        ctx.setLineDash([]);
      }
      ctx.restore();
    }
  });
  if (drawing && stroke.length) {
    ctx.save();
    ctx.globalAlpha = 0.5;
    drawStroke(stroke, Number($("brushSize").value) * videoW / canvas.width, "#b9a9ff");
    ctx.restore();
  }
}
canvas.addEventListener("pointerdown", event => {
  if (!sourceFile) return;
  const p = pointFromEvent(event);
  if (tool === "select") {
    selectedText = -1;
    for (let i = edits.length - 1; i >= 0; i--) {
      const e = edits[i];
      if (e.type !== "text") continue;
      ctx.font = e.size + "px Arial";
      const w = ctx.measureText(e.text).width;
      if (p.x >= e.x - 8 && p.x <= e.x + w + 8 && p.y >= e.y - 8 && p.y <= e.y + e.size + 8) {
        selectedText = i;
        dragText = true;
        dragOffset = { x: p.x - e.x, y: p.y - e.y };
        break;
      }
    }
    redraw();
    return;
  }
  if (tool === "text") return;
  drawing = true;
  stroke = [p];
  canvas.setPointerCapture(event.pointerId);
  redraw();
});
canvas.addEventListener("pointermove", event => {
  if (dragText && selectedText >= 0) {
    const p = pointFromEvent(event);
    edits[selectedText].x = Math.max(0, p.x - dragOffset.x);
    edits[selectedText].y = Math.max(0, p.y - dragOffset.y);
    redraw();
    return;
  }
  if (!drawing) return;
  stroke.push(pointFromEvent(event));
  redraw();
});
function finishStroke() {
  if (dragText) {
    dragText = false;
    renderLayers();
    return;
  }
  if (!drawing) return;
  drawing = false;
  if (stroke.length) {
    const brush = Number($("brushSize").value) * videoW / canvas.width;
    const xs = stroke.map(p => p.x), ys = stroke.map(p => p.y);
    const pad = brush / 2;
    const minX = Math.max(0, Math.min(...xs) - pad);
    const minY = Math.max(0, Math.min(...ys) - pad);
    const maxX = Math.min(videoW, Math.max(...xs) + pad);
    const maxY = Math.min(videoH, Math.max(...ys) + pad);
    const range = currentRange();
    edits.push({
      type: "mask", mode: tool, points: stroke.slice(), brush,
      x: minX, y: minY, w: Math.max(3, maxX - minX), h: Math.max(3, maxY - minY),
      start: range.start, end: Math.max(range.start, range.end),
      color: "171717"
    });
    stroke = [];
    renderLayers();
  }
  redraw();
}
canvas.addEventListener("pointerup", finishStroke);
canvas.addEventListener("pointercancel", finishStroke);

$("addTextBtn").addEventListener("click", () => {
  const text = $("textValue").value.trim();
  if (!text) return showStatus("Type some text first.", "error");
  const start = Math.max(0, Number($("textStart").value) || 0);
  const end = Math.max(start, Number($("textEnd").value) || 9999);
  edits.push({
    type: "text", text, x: Math.round(videoW * 0.08), y: Math.round(videoH * 0.12),
    size: Number($("textSize").value), color: $("textColor").value.replace("#", ""),
    outline: $("textOutline").checked, start, end
  });
  setTool("select");
  selectedText = edits.length - 1;
  renderLayers();
  redraw();
  showStatus("Text layer added. Choose Select to move it.");
});

function renderLayers() {
  const holder = $("layers");
  $("layerCount").textContent = edits.length + (edits.length === 1 ? " item" : " items");
  holder.innerHTML = "";
  if (!edits.length) {
    const empty = document.createElement("div");
    empty.className = "empty-layers";
    empty.textContent = "Your edits will appear here.";
    holder.appendChild(empty);
    return;
  }
  edits.forEach((edit, index) => {
    const chip = document.createElement("div");
    chip.className = "layer-chip";
    const label = edit.type === "text" ? "T · " + edit.text : (edit.mode === "remove" ? "Remove" : edit.mode === "blur" ? "Cleanup" : "Cover") + " · " + timeLabel(edit.start);
    const span = document.createElement("span");
    span.textContent = label;
    const del = document.createElement("button");
    del.textContent = "×";
    del.title = "Delete layer";
    del.addEventListener("click", () => {
      edits.splice(index, 1);
      selectedText = -1;
      renderLayers();
      redraw();
    });
    chip.append(span, del);
    holder.appendChild(chip);
  });
}
$("undoBtn").addEventListener("click", () => {
  edits.pop();
  selectedText = -1;
  renderLayers();
  redraw();
});
$("clearBtn").addEventListener("click", () => {
  if (!edits.length || !confirm("Clear all edits?")) return;
  edits = [];
  selectedText = -1;
  renderLayers();
  redraw();
});

function exportSpec() {
  return {
    width: videoW, height: videoH,
    masks: edits.filter(e => e.type === "mask").map(e => ({
      x: e.x, y: e.y, w: e.w, h: e.h, mode: e.mode,
      color: e.color, start: e.start, end: e.end
    })),
    texts: edits.filter(e => e.type === "text").map(e => ({
      text: e.text, x: e.x, y: e.y, size: e.size, color: e.color,
      outline: e.outline, start: e.start, end: e.end
    }))
  };
}
$("exportBtn").addEventListener("click", async () => {
  if (!sourceFile) return;
  const button = $("exportBtn");
  const oldText = button.textContent;
  button.disabled = true;
  button.textContent = "Rendering…";
  showStatus("Uploading and rendering your video. Keep this page open.");
  const data = new FormData();
  data.append("video", sourceFile, sourceFile.name);
  data.append("edits", JSON.stringify(exportSpec()));
  try {
    const response = await fetch("/api/export", { method: "POST", body: data });
    if (!response.ok) {
      let message = "Export failed.";
      try { message = (await response.json()).error || message; } catch (_) {}
      throw new Error(message);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "erasemotion-export.mp4";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    showStatus("Export complete. Your MP4 download has started.", "success");
  } catch (error) {
    showStatus(error.message || "Export failed.", "error");
  } finally {
    button.disabled = false;
    button.innerHTML = 'Export MP4 <span>↗</span>';
  }
});

window.addEventListener("resize", redraw);
