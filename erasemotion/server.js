const express = require("express");
const multer = require("multer");
const ffmpegPath = require("ffmpeg-static");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const TEMP = path.join(os.tmpdir(), "erasemotion");
fs.mkdirSync(TEMP, { recursive: true });

const upload = multer({
  dest: TEMP,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ["video/mp4", "video/quicktime", "video/webm", "video/x-matroska"];
    cb(allowed.includes(file.mimetype) ? null : new Error("Unsupported video type. Use MP4, MOV, WebM, or MKV."), allowed.includes(file.mimetype));
  }
});

app.use(express.static(path.join(ROOT, "public")));
app.get("/api/health", (req, res) => res.json({ ok: true, ffmpeg: Boolean(ffmpegPath) }));

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args);
    let stderr = "";
    child.stderr.on("data", chunk => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve() : reject(new Error(stderr.slice(-5000) || "FFmpeg failed.")));
  });
}

function cleanText(value) {
  return String(value || "").replace(/[\r\n]+/g, " ").slice(0, 180);
}
function escDrawtext(value) {
  return cleanText(value).replace(/\\/g, "\\\\\\\\").replace(/:/g, "\\\\:").replace(/'/g, "'\\\\''").replace(/%/g, "\\\\%");
}
function num(value, fallback, min, max) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

app.post("/api/export", upload.single("video"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Please upload a video first." });
  let spec;
  try { spec = JSON.parse(req.body.edits || "{}"); }
  catch (_) { fs.unlink(req.file.path, () => {}); return res.status(400).json({ error: "Invalid edit data." }); }

  const id = crypto.randomBytes(8).toString("hex");
  const output = path.join(TEMP, id + ".mp4");
  const input = req.file.path;
  const filters = [];
  const width = num(spec.width, 1280, 1, 8192);
  const height = num(spec.height, 720, 1, 8192);

  (Array.isArray(spec.masks) ? spec.masks : []).slice(0, 80).forEach(mask => {
    const x = Math.round(num(mask.x, 0, 0, width - 1));
    const y = Math.round(num(mask.y, 0, 0, height - 1));
    const w = Math.round(num(mask.w, 20, 2, width - x));
    const h = Math.round(num(mask.h, 20, 2, height - y));
    const start = num(mask.start, 0, 0, 86400);
    const end = num(mask.end, 86400, start, 86400);
    const enable = ":enable='between(t," + start + "," + end + ")'";
    if (mask.mode === "cover") {
      const color = /^[0-9a-fA-F]{6}$/.test(mask.color || "") ? "#" + mask.color : "black";
      filters.push("drawbox=x=" + x + ":y=" + y + ":w=" + w + ":h=" + h + ":color=" + color + ":t=fill" + enable);
    } else if (mask.mode === "blur") {
      // Delogo performs non-AI interpolation from nearby pixels, without calling a cloud service.
      filters.push("delogo=x=" + x + ":y=" + y + ":w=" + w + ":h=" + h + ":show=0" + enable);
    } else {
      filters.push("delogo=x=" + x + ":y=" + y + ":w=" + w + ":h=" + h + ":show=0" + enable);
    }
  });

  (Array.isArray(spec.texts) ? spec.texts : []).slice(0, 40).forEach(item => {
    const value = escDrawtext(item.text);
    if (!value) return;
    const x = Math.round(num(item.x, 20, 0, width));
    const y = Math.round(num(item.y, 20, 0, height));
    const size = Math.round(num(item.size, 36, 8, 160));
    const start = num(item.start, 0, 0, 86400);
    const end = num(item.end, 86400, start, 86400);
    const color = /^[0-9a-fA-F]{6}$/.test(item.color || "") ? "#" + item.color : "white";
    const border = item.outline ? ":borderw=2:bordercolor=black" : "";
    filters.push("drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf:text='" + value + "':x=" + x + ":y=" + y + ":fontsize=" + size + ":fontcolor=" + color + border + ":enable='between(t," + start + "," + end + ")'");
  });

  const args = ["-y", "-i", input];
  if (filters.length) args.push("-vf", filters.join(","));
  args.push("-map", "0:v:0", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart", output);

  try {
    await runFfmpeg(args);
    res.download(output, "erasemotion-export.mp4", () => {
      fs.unlink(input, () => {});
      fs.unlink(output, () => {});
    });
  } catch (error) {
    fs.unlink(input, () => {});
    fs.unlink(output, () => {});
    res.status(500).json({ error: "Export failed. " + String(error.message || error).slice(-900) });
  }
});

app.use((err, req, res, next) => {
  if (req.file && req.file.path) fs.unlink(req.file.path, () => {});
  res.status(err instanceof multer.MulterError ? 413 : 400).json({
    error: err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE"
      ? "Video is too large. Maximum upload size is 500 MB."
      : err.message || "Request failed."
  });
});

app.listen(PORT, "0.0.0.0", () => console.log("EraseMotion listening on " + PORT));