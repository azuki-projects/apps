const app = document.getElementById("app");
const themes = { rose:"Rose", ocean:"Ocean", midnight:"Midnight", sunshine:"Sunshine" };
const $ = (s, root=document) => root.querySelector(s);
const escapeHTML = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function toast(msg){let t=$(".toast");if(!t){t=document.createElement("div");t.className="toast";document.body.append(t)}t.textContent=msg;t.classList.add("show");setTimeout(()=>t.classList.remove("show"),2300)}
function historyItems(){try{return JSON.parse(localStorage.getItem("zukiLetters")||"[]")}catch{return []}}
function saveHistory(item){const all=historyItems().filter(x=>x.id!==item.id);all.unshift(item);localStorage.setItem("zukiLetters",JSON.stringify(all.slice(0,60)))}
function shell(content){app.innerHTML=`<div class="shell"><header class="topbar"><div class="brand">zuki<span>.</span>letters</div><div class="tag">little things, kept forever</div></header>${content}<footer>Made with a little love · Zuki Letters</footer></div>`}
function home(){
 shell(`<section class="hero"><div class="eyebrow">A little moment, beautifully kept</div><h1>Some words deserve<br>their own envelope.</h1><p>Create a personal letter, seal it with a passcode, and send someone a small moment they can open anywhere.</p><div class="actions"><button class="btn primary" id="create">✦ Create a letter</button><button class="btn ghost" id="how">How it works</button></div></section>
 <section class="section"><div class="section-head"><h2>Your letters</h2><small>Saved on this device</small></div><div class="letter-grid" id="letters"></div></section>`);
 $("#create").onclick=compose;$("#how").onclick=()=>toast("Write · Seal · Share · Open ✉");
 const items=historyItems(),grid=$("#letters");
 if(!items.length)grid.innerHTML=`<div class="empty">✉<br><br>No letters here yet.<br>Create your first one and it will appear here.</div>`;
 else grid.innerHTML=items.map(x=>`<article class="letter-card" data-id="${escapeHTML(x.id)}"><div class="mini-envelope">✉</div><strong>${escapeHTML(x.title)}</strong><small>${x.locked?"🔒 Passcode protected · ":""}${new Date(x.createdAt).toLocaleDateString()}</small></article>`).join("");
 grid.querySelectorAll(".letter-card").forEach(el=>el.onclick=()=>openLetter(el.dataset.id));
}
function compose(){
 shell(`<section class="panel"><div class="eyebrow">Create something meaningful</div><h2>Write your letter</h2><p class="sub">A title, a few honest words, and a little envelope magic.</p>
 <form id="letterForm"><div class="field"><label for="title">LETTER TITLE *</label><input id="title" maxlength="100" required placeholder="A little note for you"></div>
 <div class="two"><div class="field"><label for="recipient">TO</label><input id="recipient" maxlength="100" placeholder="Their name"></div><div class="field"><label for="sender">FROM</label><input id="sender" maxlength="100" placeholder="Your name"></div></div>
 <div class="field"><label for="message">YOUR MESSAGE *</label><textarea id="message" maxlength="12000" required placeholder="Write from the heart..."></textarea></div>
 <div class="field"><label for="theme">ENVELOPE STYLE</label><select id="theme"><option value="rose">Rose — soft & sweet</option><option value="ocean">Ocean — calm & thoughtful</option><option value="midnight">Midnight — deep & dreamy</option><option value="sunshine">Sunshine — warm & bright</option></select></div>
 <label class="toggle"><input type="checkbox" id="usePass"> Protect this letter with a passcode</label><div class="field" id="passWrap" hidden><label for="passcode">PASSCODE (minimum 4 characters)</label><input id="passcode" type="password" minlength="4" maxlength="64" placeholder="Create a passcode"></div>
 <p class="note">Your letter is stored online so its share link works on other devices. Passcodes are securely hashed.</p>
 <div class="form-actions"><button class="btn primary" type="submit">Create & seal letter ✦</button><button class="btn" type="button" id="cancel">Cancel</button></div><div id="formError" class="error"></div></form></section>`);
 $("#cancel").onclick=home;$("#usePass").onchange=e=>{$("#passWrap").hidden=!e.target.checked;$("#passcode").required=e.target.checked};
 $("#letterForm").onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;btn.textContent="Sealing your letter…";
 const body={title:$("#title").value,recipient:$("#recipient").value,sender:$("#sender").value,message:$("#message").value,theme:$("#theme").value,passcode:$("#usePass").checked?$("#passcode").value:""};
 try{const r=await fetch("/api/letters",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw Error(data.error||"Could not create letter");
 saveHistory({id:data.id,title:data.title,createdAt:data.createdAt,locked:data.locked});created(data);
 }catch(err){$("#formError").textContent=err.message;btn.disabled=false;btn.textContent="Create & seal letter ✦"}
 };
}
function created(data){
 const url=location.origin+data.url;
 shell(`<section class="panel" style="text-align:center"><div class="eyebrow">Your letter is sealed</div><h2>Ready to be shared.</h2><p class="sub">Your little moment now has its own link. Send it to the person it was written for.</p><div class="mini-envelope" style="font-size:48px">✉</div><div class="field"><input id="shareUrl" readonly value="${escapeHTML(url)}"></div><div class="form-actions" style="justify-content:center"><button class="btn primary" id="copy">Copy share link</button><button class="btn" id="share">Share</button></div><p class="note">Keep this link safe. ${data.locked?"The recipient will need your passcode.":"Anyone with the link can open this letter."}</p><button class="btn ghost" id="home">Back to my letters</button></section>`);
 $("#copy").onclick=async()=>{try{await navigator.clipboard.writeText(url);toast("Link copied")}catch{$("#shareUrl").select();document.execCommand("copy");toast("Link copied")}};
 $("#share").onclick=async()=>{if(navigator.share){try{await navigator.share({title:data.title,url})}catch{}}else $("#copy").click()};
 $("#home").onclick=home;
}
async function openLetter(id){
 shell(`<section class="open-stage"><div class="envelope-wrap"><div class="eyebrow">A letter, just for you</div><h2 style="font-size:34px">Someone sent you a little something.</h2><div class="envelope" id="envelope"><div class="letter-paper"><span style="font-family:'Playfair Display';font-size:22px">For you ♡</span><small style="color:#aa8c96;margin-top:8px">A message is waiting</small></div><div class="env-body"></div><div class="flap"></div><div class="seal">♡</div></div><div id="letterArea"></div></div></section>`);
 try{const r=await fetch(`/api/letters/${id}`);const data=await r.json();if(!r.ok)throw Error(data.error);
 if(data.locked){$("#letterArea").innerHTML=`<div class="lockbox"><strong>This letter is sealed.</strong><p class="note">Enter the passcode from the sender to open it.</p><div class="field"><input id="unlockCode" type="password" placeholder="Enter passcode"></div><button class="btn primary" id="unlock">Unlock letter</button><div id="unlockError" class="error"></div></div>`;$("#unlock").onclick=async()=>{const rr=await fetch(`/api/letters/${id}/unlock`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({passcode:$("#unlockCode").value})});const dd=await rr.json();if(!rr.ok){$("#unlockError").textContent=dd.error;return}reveal(dd)};$("#unlockCode").onkeydown=e=>{if(e.key==="Enter")$("#unlock").click()};}
 else reveal(data);
 }catch(err){$("#letterArea").innerHTML=`<p class="error">${escapeHTML(err.message)}</p><button class="btn" id="home">Go home</button>`;$("#home").onclick=home}
}
function reveal(data){
 $("#envelope").classList.add("open");
 setTimeout(()=>{$("#letterArea").innerHTML=`<article class="letter-content show"><div class="to">${data.recipient?`To ${escapeHTML(data.recipient)}`:"A little something for you"}</div><h2>${escapeHTML(data.title)}</h2><div class="message">${escapeHTML(data.message)}</div><div style="color:#a87888;font-family:'Playfair Display';font-size:18px">${data.sender?`With love, ${escapeHTML(data.sender)}`:"With love ♡"}</div></article><div class="actions"><button class="btn" id="home">Back to Zuki Letters</button></div>`;$("#home").onclick=home;},950);
}
if(window.LETTER_ID)openLetter(window.LETTER_ID);else if(location.pathname.startsWith("/L/"))openLetter(location.pathname.split("/")[2]);else home();
