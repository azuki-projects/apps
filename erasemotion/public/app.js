"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const video = $("sourceVideo");
  const canvas = $("previewCanvas");
  const ctx = canvas.getContext("2d");
  const offscreen = document.createElement("canvas");
  const offctx = offscreen.getContext("2d");
  const videoInput = $("videoInput");
  const state = { url:null, file:null, tool:"blur", strokes:[], activeStroke:null, texts:[], selectedText:null, drawing:false, exporting:false, raf:0, toastTimer:0 };

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
  }
  function setStatus(message) { $("statusText").textContent = message; }
  function timeLabel(seconds) {
    if (!Number.isFinite(seconds)) return "00:00";
    const s = Math.max(0, Math.floor(seconds));
    return String(Math.floor(s / 60)).padStart(2,"0") + ":" + String(s % 60).padStart(2,"0");
  }
  function updateTimeline() {
    const duration = video.duration || 0;
    $("videoTrack").innerHTML = duration ? '<span class="track-clip" style="left:0;width:100%"></span>' : '<span class="track-empty">Upload a video</span>';
    $("textTrack").innerHTML = "";
    if (!state.texts.length) $("textTrack").innerHTML = '<span class="track-empty">No text layers</span>';
    state.texts.forEach(t => {
      const clip = document.createElement("span");
      clip.className = "track-clip";
      clip.style.left = (duration ? Math.max(0,t.start)/duration*100 : 0) + "%";
      clip.style.width = (duration ? Math.max(1,(Math.min(duration,t.end)-t.start)/duration*100) : 100) + "%";
      clip.title = t.text;
      $("textTrack").appendChild(clip);
    });
    $("maskTrack").innerHTML = state.strokes.length ? '<span class="track-clip" style="left:0;width:100%"></span>' : '<span class="track-empty">Draw on the preview to add masks</span>';
    $("undoBtn").disabled = !state.strokes.length;
    $("clearBtn").disabled = !state.strokes.length && !state.texts.length;
    $("removeTextBtn").disabled = !state.selectedText;
  }
  function updateTime() {
    const d = video.duration || 0;
    $("currentTime").textContent = timeLabel(video.currentTime);
    $("duration").textContent = timeLabel(d);
    $("seekBar").value = d ? Math.round(video.currentTime / d * 1000) : 0;
  }
  function fitCanvas() {
    const w = video.videoWidth || 1280, h = video.videoHeight || 720;
    const scale = Math.min(1, 1280 / w, 720 / h);
    canvas.width = Math.max(2, Math.round(w * scale));
    canvas.height = Math.max(2, Math.round(h * scale));
    offscreen.width = canvas.width;
    offscreen.height = canvas.height;
    canvas.style.display = "block";
    $("emptyState").classList.add("hidden");
    draw();
  }
  function traceStroke(context, stroke) {
    if (!stroke.points.length) return;
    context.beginPath();
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = stroke.size * canvas.width;
    context.moveTo(stroke.points[0].x * canvas.width, stroke.points[0].y * canvas.height);
    for (let i=1;i<stroke.points.length;i++) context.lineTo(stroke.points[i].x * canvas.width, stroke.points[i].y * canvas.height);
    if (stroke.points.length === 1) context.lineTo(stroke.points[0].x * canvas.width + 0.1, stroke.points[0].y * canvas.height + 0.1);
    context.stroke();
  }
  function drawStroke(stroke) {
    if (stroke.tool === "cover") {
      ctx.save();
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      traceStroke(ctx, stroke);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = stroke.size * canvas.width;
    if (stroke.points.length) {
      ctx.moveTo(stroke.points[0].x * canvas.width, stroke.points[0].y * canvas.height);
      stroke.points.slice(1).forEach(p => ctx.lineTo(p.x * canvas.width,p.y * canvas.height));
      if (stroke.points.length === 1) ctx.lineTo(stroke.points[0].x * canvas.width + .1,stroke.points[0].y * canvas.height + .1);
    }
    ctx.clip();
    if (stroke.tool === "blur") {
      offctx.clearRect(0,0,offscreen.width,offscreen.height);
      offctx.filter = "blur(" + stroke.strength + "px)";
      offctx.drawImage(canvas,0,0);
      offctx.filter = "none";
      ctx.drawImage(offscreen,0,0);
    } else {
      const small = document.createElement("canvas");
      small.width = Math.max(1,Math.round(canvas.width / stroke.strength));
      small.height = Math.max(1,Math.round(canvas.height / stroke.strength));
      const sm = small.getContext("2d");
      sm.drawImage(canvas,0,0,small.width,small.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small,0,0,canvas.width,canvas.height);
      ctx.imageSmoothingEnabled = true;
    }
    ctx.restore();
  }
  function drawText(t) {
    const now = video.currentTime || 0;
    if (now < t.start || now > t.end) return;
    const x = t.x * canvas.width, y = t.y * canvas.height;
    const size = t.size * canvas.width;
    ctx.save();
    ctx.font = "bold " + size + "px " + t.font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const width = ctx.measureText(t.text).width;
    const height = size * 1.35;
    if (t.background) {
      ctx.fillStyle = t.backgroundColor;
      ctx.fillRect(x-width/2-12,y-height/2,width+24,height);
    }
    if (t.outline > 0) {
      ctx.lineWidth = t.outline * Math.max(1,canvas.width/900);
      ctx.strokeStyle = "#000000";
      ctx.strokeText(t.text,x,y);
    }
    ctx.fillStyle = t.color;
    ctx.fillText(t.text,x,y);
    ctx.restore();
  }
  function draw() {
    if (!video.videoWidth) return;
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(video,0,0,canvas.width,canvas.height);
    state.strokes.forEach(drawStroke);
    if (state.activeStroke) drawStroke(state.activeStroke);
    state.texts.forEach(drawText);
    if (!video.paused && !video.ended) state.raf = requestAnimationFrame(draw);
  }
  function startLoop() { cancelAnimationFrame(state.raf); const loop=()=>{draw();if(!video.paused&&!video.ended)state.raf=requestAnimationFrame(loop)};loop(); }
  function loadVideo(file) {
    if (!file || !file.type.startsWith("video/")) return toast("Please choose a video file.");
    if (file.size > 500 * 1024 * 1024) return toast("Video must be smaller than 500 MB.");
    if (state.url) URL.revokeObjectURL(state.url);
    state.url = URL.createObjectURL(file);
    state.file = file;
    state.strokes = [];
    state.texts = [];
    state.selectedText = null;
    video.src = state.url;
    video.load();
    $("fileName").textContent = file.name;
    $("videoInfo").textContent = (file.size / 1024 / 1024).toFixed(1) + " MB · Loading preview…";
    $("playBtn").disabled = false;
    $("seekBar").disabled = false;
    $("exportBtn").disabled = false;
    setStatus("Video loaded");
    updateTimeline();
  }
  video.addEventListener("loadedmetadata", () => {
    $("videoInfo").textContent = video.videoWidth + " × " + video.videoHeight + " · " + timeLabel(video.duration);
    fitCanvas(); updateTime(); updateTimeline();
  });
  video.addEventListener("play", () => { $("playBtn").textContent="Ⅱ"; startLoop(); });
  video.addEventListener("pause", () => { $("playBtn").textContent="▶"; draw(); });
  video.addEventListener("timeupdate", updateTime);
  video.addEventListener("seeked", draw);
  video.addEventListener("ended", () => { $("playBtn").textContent="▶"; draw(); });

  videoInput.addEventListener("change", e => loadVideo(e.target.files[0]));
  $("playBtn").addEventListener("click", () => video.paused ? video.play().catch(()=>{}) : video.pause());
  $("seekBar").addEventListener("input", () => { if(video.duration) video.currentTime = Number($("seekBar").value)/1000*video.duration; });
  document.querySelectorAll(".tool").forEach(btn => btn.addEventListener("click", () => {
    state.tool = btn.dataset.tool;
    document.querySelectorAll(".tool").forEach(b => b.classList.toggle("active",b===btn));
    $("toolSettings").classList.toggle("hidden",state.tool==="text");
    $("textSettings").classList.toggle("hidden",state.tool!=="text");
  }));
  $("brushSize").addEventListener("input",()=> $("brushValue").value=$("brushSize").value);
  $("strength").addEventListener("input",()=> $("strengthValue").value=$("strength").value);
  $("fontSize").addEventListener("input",()=> $("fontValue").value=$("fontSize").value);

  function pointerPosition(e) {
    const r=canvas.getBoundingClientRect();
    return {x:Math.max(0,Math.min(1,(e.clientX-r.left)/r.width)),y:Math.max(0,Math.min(1,(e.clientY-r.top)/r.height))};
  }
  canvas.addEventListener("pointerdown", e => {
    if (!video.videoWidth) return;
    const p=pointerPosition(e);
    if (state.tool==="text") {
      if (state.selectedText) { state.selectedText.x=p.x; state.selectedText.y=p.y; draw(); }
      else toast("Add a text layer first.");
      return;
    }
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    state.drawing=true;
    state.activeStroke={tool:state.tool,size:Number($("brushSize").value)/canvas.width,strength:Number($("strength").value),color:$("coverColor").value,points:[p]};
    draw();
  });
  canvas.addEventListener("pointermove", e => {
    if (!state.drawing || !state.activeStroke) return;
    state.activeStroke.points.push(pointerPosition(e));
    draw();
  });
  function finishStroke() {
    if (!state.drawing) return;
    state.drawing=false;
    if (state.activeStroke) state.strokes.push(state.activeStroke);
    state.activeStroke=null;
    updateTimeline(); draw();
  }
  canvas.addEventListener("pointerup",finishStroke);
  canvas.addEventListener("pointercancel",finishStroke);
  $("undoBtn").addEventListener("click",()=>{state.strokes.pop();updateTimeline();draw();});
  $("clearBtn").addEventListener("click",()=>{state.strokes=[];state.texts=[];state.selectedText=null;renderTextLayers();updateTimeline();draw();});

  function renderTextLayers() {
    const list=$("textLayers");list.innerHTML="";
    state.texts.forEach((t,i)=>{
      const item=document.createElement("button");
      item.className="layer-item"+(state.selectedText===t?" selected":"");
      item.type="button";
      const label=document.createElement("span");label.textContent=t.text||"Text layer "+(i+1);
      const time=document.createElement("span");time.textContent=timeLabel(t.start)+"–"+timeLabel(t.end);
      item.append(label,time);
      item.addEventListener("click",()=>{state.selectedText=t;$("textContent").value=t.text;$("fontFamily").value=t.font;$("fontSize").value=Math.round(t.size*canvas.width);$("fontValue").value=$("fontSize").value;$("textColor").value=t.color;$("textBgEnabled").checked=t.background;$("textBg").value=t.backgroundColor;$("textOutline").value=t.outline;renderTextLayers();updateTimeline();});
      list.appendChild(item);
    });
    $("removeTextBtn").disabled=!state.selectedText;
  }
  function syncSelectedText() {
    const t=state.selectedText;if(!t)return;
    t.text=$("textContent").value;t.font=$("fontFamily").value;t.size=Number($("fontSize").value)/Math.max(1,canvas.width);
    t.color=$("textColor").value;t.background=$("textBgEnabled").checked;t.backgroundColor=$("textBg").value;t.outline=Number($("textOutline").value);
    t.start=Math.max(0,Number($("textStart").value)||0);
    t.end=Math.max(t.start,Number($("textEnd").value)||video.duration||9999);
    renderTextLayers();updateTimeline();draw();
  }
  $("addTextBtn").addEventListener("click",()=>{
    if(!video.videoWidth)return toast("Upload a video first.");
    const t={text:$("textContent").value||"Your text",font:$("fontFamily").value,size:Number($("fontSize").value)/canvas.width,color:$("textColor").value,background:$("textBgEnabled").checked,backgroundColor:$("textBg").value,outline:Number($("textOutline").value),start:Math.max(0,video.currentTime),end:video.duration||9999,x:.5,y:.5};
    state.texts.push(t);state.selectedText=t;$("textStart").value=t.start.toFixed(1);$("textEnd").value=t.end===9999?"9999":t.end.toFixed(1);
    renderTextLayers();updateTimeline();draw();toast("Text layer added. Tap the video to position it.");
  });
  $("removeTextBtn").addEventListener("click",()=>{state.texts=state.texts.filter(t=>t!==state.selectedText);state.selectedText=null;renderTextLayers();updateTimeline();draw();});
  ["textContent","fontFamily","fontSize","textColor","textBgEnabled","textBg","textOutline","textStart","textEnd"].forEach(id=>$(id).addEventListener("input",syncSelectedText));

  async function exportVideo() {
    if(!state.file||state.exporting)return;
    if(!canvas.captureStream||!window.MediaRecorder)return toast("Video export is not supported by this browser. Try a recent Chrome browser.");
    state.exporting=true;$("exportBtn").disabled=true;setStatus("Preparing export…");
    const wasPlaying=!video.paused;
    video.pause();
    const originalTime=video.currentTime;
    const stream=canvas.captureStream(30);
    let audioStream=null;
    try { if(video.captureStream) audioStream=video.captureStream(); else if(video.mozCaptureStream) audioStream=video.mozCaptureStream(); } catch(_){}
    if(audioStream) audioStream.getAudioTracks().forEach(t=>stream.addTrack(t));
    const mimeTypes=["video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"];
    const mime=mimeTypes.find(t=>MediaRecorder.isTypeSupported(t));
    if(!mime){state.exporting=false;$("exportBtn").disabled=false;return toast("This browser cannot record video in a supported format.");}
    const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:5000000});
    const chunks=[];
    recorder.ondataavailable=e=>{if(e.data&&e.data.size)chunks.push(e.data);};
    const stopped=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=()=>reject(new Error("Browser recording failed."));});
    try {
      if (video.currentTime !== 0) {
        await new Promise(resolve=>{ video.addEventListener("seeked",resolve,{once:true}); video.currentTime=0; });
      }
      if (video.readyState < 2) await new Promise(resolve=>video.addEventListener("loadeddata",resolve,{once:true}));
      draw();
      recorder.start(1000);
      const end=video.duration||0;
      await video.play();
      setStatus("Recording video…");
      await new Promise((resolve,reject)=>{
        const tick=()=>{draw();setStatus("Recording · "+timeLabel(video.currentTime)+" / "+timeLabel(end));if(video.ended||video.currentTime>=end){video.pause();resolve();}else requestAnimationFrame(tick);};
        video.addEventListener("error",()=>reject(new Error("Video playback failed during export.")),{once:true});
        tick();
      });
      recorder.stop();
      await stopped;
      setStatus("Converting to MP4…");
      const webm=new Blob(chunks,{type:mime});
      const form=new FormData();form.append("video",webm,"erasemotion.webm");
      const response=await fetch("/api/export",{method:"POST",body:form});
      if(!response.ok){let message="Server export failed.";try{message=(await response.json()).error||message;}catch(_){}throw new Error(message);}
      const mp4=await response.blob();
      const url=URL.createObjectURL(mp4);
      const a=document.createElement("a");a.href=url;a.download="erasemotion-export.mp4";document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
      setStatus("Export complete");toast("MP4 exported successfully.");
    } catch(err) {
      console.error(err);setStatus("Export failed");toast(err.message||"Export failed.");
      if(recorder.state!=="inactive")recorder.stop();
    } finally {
      stream.getTracks().forEach(t=>t.stop());
      video.currentTime=originalTime;
      if(wasPlaying)video.play().catch(()=>{});
      state.exporting=false;$("exportBtn").disabled=false;draw();
    }
  }
  $("exportBtn").addEventListener("click",exportVideo);
  updateTimeline();
})();
