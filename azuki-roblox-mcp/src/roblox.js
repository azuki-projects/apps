"use strict";
const { randomUUID } = require("node:crypto");
const projects = new Map();
function xml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function clean(value) {
  return String(value).replace(/[^a-zA-Z0-9 _-]/g, "").trim().slice(0, 80) || "AzukiProject";
}
function createProject({ name, description = "" }) {
  const id = randomUUID();
  const project = { id, name: clean(name), description, scripts: [], createdAt: new Date().toISOString() };
  projects.set(id, project);
  return { id, name: project.name, description, createdAt: project.createdAt };
}
function writeScript({ projectId, path, source, scriptType = "Script" }) {
  const project = projects.get(projectId);
  if (!project) throw new Error("Project not found. Create a project first.");
  const normalized = String(path).replace(/\\/g, "/").replace(/^\/+/, "");
  if (normalized.split("/").some(part => !part || part === "." || part === "..")) throw new Error("Invalid script path.");
  const entry = { path: normalized, name: normalized.split("/").pop().replace(/\.lua$/i, ""), source, scriptType };
  const index = project.scripts.findIndex(item => item.path === normalized);
  if (index >= 0) project.scripts[index] = entry; else project.scripts.push(entry);
  return { projectId, path: normalized, scriptType, characters: source.length, scriptCount: project.scripts.length };
}
function scriptItem(script, ref) {
  return '<Item class="' + script.scriptType + '" referent="' + ref + '"><Properties><string name="Name">' + xml(script.name) + '</string><ProtectedString name="Source">' + xml(script.source) + '</ProtectedString><bool name="Disabled">false</bool></Properties></Item>';
}
function buildPlace(projectId) {
  const project = projects.get(projectId);
  if (!project) throw new Error("Project not found.");
  const services = ["Workspace", "Players", "Lighting", "ReplicatedStorage", "ServerScriptService", "ServerStorage", "StarterGui", "StarterPack", "StarterPlayer"];
  let n = 0;
  const serviceXml = services.map(name => '<Item class="' + name + '" referent="RBX' + (++n) + '"><Properties><string name="Name">' + name + '</string></Properties></Item>').join("");
  const scripts = project.scripts.map(item => scriptItem(item, "RBX" + (++n))).join("");
  const content = '<?xml version="1.0" encoding="utf-8"?>\n<roblox version="4"><Meta name="ExplicitAutoJoints">true</Meta><External>null</External><External>nil</External>' + serviceXml +
    '<Item class="Folder" referent="RBX' + (++n) + '"><Properties><string name="Name">' + xml(project.name) + '</string></Properties>' + scripts + '</Item></roblox>';
  return { projectId, fileName: clean(project.name) + ".rbxlx", format: "rbxlx", characters: content.length, scriptCount: project.scripts.length, xml: content };
}
function buildModel({ name, scripts = [] }) {
  const items = scripts.map((item, i) => scriptItem({ name: clean(item.name), source: item.source, scriptType: item.className }, "RBX" + (i + 2))).join("");
  const content = '<?xml version="1.0" encoding="utf-8"?>\n<roblox version="4"><Item class="Model" referent="RBX1"><Properties><string name="Name">' + xml(clean(name)) + '</string></Properties>' + items + '</Item></roblox>';
  return { fileName: clean(name) + ".rbxmx", format: "rbxmx", characters: content.length, xml: content };
}
function validateXml(content, format) {
  const errors = [];
  if (!content.startsWith("<?xml")) errors.push("Missing XML declaration.");
  if (!content.includes("<roblox") || !content.includes("</roblox>")) errors.push("Missing Roblox root element.");
  if (format === "rbxlx" && !content.includes('class="Workspace"')) errors.push("Missing Workspace service.");
  if (format === "rbxmx" && !content.includes('class="Model"')) errors.push("Missing Model instance.");
  if ((content.match(/</g) || []).length !== (content.match(/>/g) || []).length) errors.push("Unbalanced XML delimiters.");
  return { valid: errors.length === 0, format, errors, note: "Basic structural check only; this is not equivalent to Roblox Studio validation." };
}
function config() {
  const { UID, PID, KEY } = process.env;
  if (!UID || !PID || !KEY) throw new Error("Set UID, PID, and KEY in Render environment variables.");
  return { UID, PID, KEY };
}
async function getGameInfo() {
  const { UID, PID, KEY } = config();
  const response = await fetch("https://apis.roblox.com/universes/v1/" + encodeURIComponent(UID) + "/places/" + encodeURIComponent(PID), { headers: { "x-api-key": KEY } });
  const body = await response.text();
  if (!response.ok) throw new Error("Roblox API " + response.status + ": " + body.slice(0, 500));
  return JSON.parse(body);
}
async function publishPlace({ fileContent, encoding = "utf8", fileName = "place.rbxlx" }) {
  const { UID, PID, KEY } = config();
  const buffer = encoding === "base64" ? Buffer.from(fileContent, "base64") : Buffer.from(fileContent, "utf8");
  if (buffer.length > 10 * 1024 * 1024) throw new Error("File exceeds the 10 MiB upload limit.");
  const form = new FormData();
  form.append("file", new Blob([buffer], { type: fileName.endsWith(".rbxl") ? "application/octet-stream" : "application/xml" }), fileName);
  const endpoint = "https://apis.roblox.com/universes/v1/" + encodeURIComponent(UID) + "/places/" + encodeURIComponent(PID) + "/versions?versionType=Published";
  const response = await fetch(endpoint, { method: "POST", headers: { "x-api-key": KEY }, body: form });
  const body = await response.text();
  if (!response.ok) throw new Error("Roblox publish failed (" + response.status + "): " + body.slice(0, 1000));
  let data = {};
  try { data = body ? JSON.parse(body) : {}; } catch { data = { raw: body }; }
  return { submitted: true, universeId: UID, placeId: PID, response: data, message: "Roblox accepted the publish request. Verify the new version in Creator Dashboard." };
}
function checkPublish(operationId) {
  return { operationId, note: "The place publish endpoint may return a version number instead of an operation ID. Verify completion in the Creator Dashboard place version history." };
}
module.exports = { createProject, writeScript, buildPlace, buildModel, validateXml, getGameInfo, publishPlace, checkPublish };
