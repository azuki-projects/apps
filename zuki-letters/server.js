const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
});

app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "40kb" }));
app.use("/api", rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: "draft-7", legacyHeaders: false }));

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS letters (
      id VARCHAR(16) PRIMARY KEY,
      title VARCHAR(100) NOT NULL,
      recipient VARCHAR(100) NOT NULL DEFAULT '',
      sender VARCHAR(100) NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      theme VARCHAR(24) NOT NULL DEFAULT 'rose',
      passcode_hash TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}
function clean(v, max) { return String(v ?? "").trim().slice(0, max); }
function validId(id) { return /^[a-f0-9]{10}$/.test(id); }

app.get("/health", (_req, res) => res.json({ ok: true }));

app.post("/api/letters", async (req, res) => {
  try {
    const title = clean(req.body.title, 100);
    const recipient = clean(req.body.recipient, 100);
    const sender = clean(req.body.sender, 100);
    const message = clean(req.body.message, 12000);
    const theme = ["rose", "ocean", "midnight", "sunshine"].includes(req.body.theme) ? req.body.theme : "rose";
    const passcode = clean(req.body.passcode, 64);
    if (!title || !message) return res.status(400).json({ error: "A title and message are required." });
    if (passcode && passcode.length < 4) return res.status(400).json({ error: "Passcodes must be at least 4 characters." });
    const id = crypto.randomBytes(5).toString("hex");
    const hash = passcode ? await bcrypt.hash(passcode, 12) : null;
    await pool.query(
      "INSERT INTO letters (id,title,recipient,sender,message,theme,passcode_hash) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [id, title, recipient, sender, message, theme, hash]
    );
    res.status(201).json({ id, url: `/L/${id}`, title, createdAt: new Date().toISOString(), locked: !!hash });
  } catch (err) {
    console.error("Create letter failed:", err);
    res.status(500).json({ error: "Could not create your letter. Please try again." });
  }
});

app.get("/api/letters/:id", async (req, res) => {
  const id = req.params.id;
  if (!validId(id)) return res.status(404).json({ error: "Letter not found." });
  try {
    const result = await pool.query(
      "SELECT id,title,recipient,sender,message,theme,passcode_hash,created_at FROM letters WHERE id=$1",
      [id]
    );
    if (!result.rowCount) return res.status(404).json({ error: "Letter not found." });
    const row = result.rows[0];
    if (row.passcode_hash) return res.json({ id: row.id, title: row.title, locked: true, theme: row.theme });
    res.json(publicLetter(row));
  } catch (err) {
    console.error(err); res.status(500).json({ error: "Could not load letter." });
  }
});

app.post("/api/letters/:id/unlock", async (req, res) => {
  const id = req.params.id, passcode = clean(req.body.passcode, 64);
  if (!validId(id)) return res.status(404).json({ error: "Letter not found." });
  try {
    const result = await pool.query("SELECT * FROM letters WHERE id=$1", [id]);
    if (!result.rowCount) return res.status(404).json({ error: "Letter not found." });
    const row = result.rows[0];
    if (!row.passcode_hash) return res.json(publicLetter(row));
    if (!(await bcrypt.compare(passcode, row.passcode_hash))) return res.status(401).json({ error: "That passcode is not correct." });
    res.json(publicLetter(row));
  } catch (err) {
    console.error(err); res.status(500).json({ error: "Could not unlock letter." });
  }
});

function publicLetter(row) {
  return { id: row.id, title: row.title, recipient: row.recipient, sender: row.sender, message: row.message,
    theme: row.theme, locked: false, createdAt: row.created_at };
}

// Share previews: crawler-friendly metadata while the actual letter remains protected.
app.get("/L/:id", async (req, res, next) => {
  if (!validId(req.params.id)) return next();
  try {
    const result = await pool.query("SELECT title,recipient,sender,passcode_hash FROM letters WHERE id=$1", [req.params.id]);
    if (!result.rowCount) return next();
    const row = result.rows[0];
    const title = escapeHtml(row.title);
    const desc = row.passcode_hash ? "A private letter is waiting for you. Open it with your passcode." :
      `A letter${row.recipient ? ` for ${escapeHtml(row.recipient)}` : ""} is waiting to be opened.`;
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>${title} · Zuki Letters</title><meta name="description" content="${desc}">
      <meta property="og:type" content="website"><meta property="og:title" content="${title} · Zuki Letters">
      <meta property="og:description" content="${desc}"><meta property="og:image" content="/preview.svg">
      <meta name="theme-color" content="#f6e8e8"><link rel="stylesheet" href="/style.css"></head>
      <body><div id="app"></div><script>window.LETTER_ID=${JSON.stringify(req.params.id)}</script><script src="/app.js"></script></body></html>`;
    res.type("html").send(html);
  } catch (err) { next(err); }
});
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }

app.use(express.static(path.join(__dirname, "public")));
app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.use((err, _req, res, _next) => { console.error(err); res.status(500).send("Something went wrong."); });

initDb().then(() => app.listen(PORT, () => console.log(`Zuki Letters listening on ${PORT}`)))
  .catch(err => { console.error("Database initialization failed:", err); process.exit(1); });
