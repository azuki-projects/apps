"use strict";

const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { spawn } = require("child_process");
const ffmpegPath = require("ffmpeg-static");

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_UPLOAD = 500 * 1024 * 1024;
const tempDir = path.join(os.tmpdir(), "erasemotion");
fs.mkdirSync(tempDir, { recursive: true });

const upload = multer({
  dest: tempDir,
  limits: { fileSize: MAX_UPLOAD, files: 1 }
});

app.disable("x-powered-by");
app.use(express.static(path.join(__dirname, "public"), {
  maxAge: process.env.NODE_ENV === "production" ? "1h" : 0
}));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, app: "EraseMotion", ffmpeg: Boolean(ffmpegPath) });
});

app.post("/api/export", upload.single("video"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Upload a video to export." });

  const input = req.file.path;
  const output = path.join(tempDir, "erasemotion-" + Date.now() + "-" + Math.random().toString(36).slice(2) + ".mp4");

  if (!ffmpegPath) {
    fs.rm(input, { force: true }, () => {});
    return res.status(500).json({ error: "FFmpeg is unavailable on this server." });
  }

  const args = [
    "-y", "-i", input,
    "-map", "0:v:0", "-map", "0:a?",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "22",
    "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
    "-movflags", "+faststart", output
  ];

  const child = spawn(ffmpegPath, args);
  let errorText = "";
  child.stderr.on("data", chunk => { errorText += chunk.toString(); });

  child.on("error", err => {
    fs.rm(input, { force: true }, () => {});
    res.status(500).json({ error: "Could not start FFmpeg: " + err.message });
  });

  child.on("close", code => {
    fs.rm(input, { force: true }, () => {});
    if (code !== 0) {
      fs.rm(output, { force: true }, () => {});
      if (!res.headersSent) res.status(500).json({ error: "Video conversion failed. " + errorText.slice(-700) });
      return;
    }

    res.download(output, "erasemotion-export.mp4", err => {
      fs.rm(output, { force: true }, () => {});
      if (err && !res.headersSent) res.status(500).end();
    });
  });
});

app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "The video is larger than the 500 MB upload limit." });
  }
  console.error(err);
  res.status(400).json({ error: err.message || "Request failed." });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("EraseMotion listening on port " + PORT);
});
