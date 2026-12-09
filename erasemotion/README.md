# EraseMotion

EraseMotion is a mobile-friendly browser video editor built with Node.js, Express, FFmpeg, HTML, CSS, and JavaScript. It has no AI services, API keys, or paid AI dependencies.

## Features

- Upload MP4, MOV, WebM, and MKV video files (up to 500 MB).
- Draw removal regions on the video preview.
- Use FFmpeg's non-AI \`delogo\` filter to estimate a patch from nearby pixels.
- Add solid cover regions.
- Add multiple text layers with color, size, outline, position, and start/end times.
- Move text layers by selecting and dragging them.
- Preview edits and export an MP4.
- Responsive layout for phones and desktop.

## Important limitations

This is a manual editor, not an AI inpainting tool. The removal filter is approximate and cannot reliably recreate complex backgrounds or moving objects. The current draw gesture is converted to a rectangular region for export. Cleanup mode uses the same non-AI FFmpeg delogo filter. Use it only on videos you own or have permission to edit.

## Run locally

Requires Node.js 20+.

\`\`\`sh
cd erasemotion
npm install
npm start
\`\`\`

Open \`http://localhost:3000\`.

## Deploy to Render

Create a new **Web Service** from this repository and set:

- Root Directory: \`erasemotion\`
- Build Command: \`npm install\`
- Start Command: \`npm start\`
- Health Check Path: \`/api/health\`

The included \`render.yaml\` contains the same configuration. Render's free instances have limited CPU, memory, and ephemeral disk, so larger videos may take a long time or exceed available resources. Uploaded and rendered files are temporary and are deleted after export.

## Privacy

The video remains in the browser until export. During export it is uploaded to the configured server for processing, then temporary files are deleted when the response completes. Do not upload private or sensitive videos to a public deployment.
