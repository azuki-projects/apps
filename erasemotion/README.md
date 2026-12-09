# EraseMotion

A browser-based video editor with manual blur, pixelation, solid covers, and timed text overlays. No AI services or API keys are used.

## Features

- Upload a local video for browser preview
- Draw blur, pixelation, or solid-color cover strokes over the video
- Undo the last mask or clear edits
- Add multiple text layers with font, size, color, background, outline, and timing
- Tap the preview to position the selected text layer
- Export the edited composition to MP4

## Run locally

Requires Node.js 20 or newer.

```sh
npm install
npm start
```

Open http://localhost:3000.

## Deploy on Render

Create a new **Web Service** from this repository and set:

- Root Directory: `erasemotion`
- Build Command: `npm install`
- Start Command: `npm start`

The included `render.yaml` provides these settings.

## Notes

- The editor renders effects in the browser canvas. The server uses FFmpeg only to convert the browser recording to MP4.
- Export requires a browser with Canvas captureStream and MediaRecorder support (recent Chrome is recommended).
- Upload limit is 500 MB. Free hosting instances may have lower practical memory, CPU, or request-duration limits.
- Render's local filesystem is temporary; uploaded and exported files are deleted after processing.
- Blur, pixelation, and cover effects obscure content. They do not reconstruct the original background behind an object.
- Use this editor only on videos you own or have permission to modify. It is not designed to remove ownership or attribution marks from someone else's work.
