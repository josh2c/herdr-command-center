// Zero-dependency local session telemetry collector for Claude Code & Codex JSONL logs.
// Usage: node collect.mjs <jsonArrayOfCwds>

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const homeDir = os.homedir();
let cwds = [];
try {
  cwds = JSON.parse(process.argv[2] || "[]");
} catch {}

function normalizePath(p) {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

function encodeClaudeDir(cwd) {
  return (cwd ?? "").replace(/[:\\/]/g, "-");
}

function contextLimitFor(model) {
  const m = (model ?? "").toLowerCase();
  if (m.includes("1m") || m.includes("gemini")) return 1_000_000;
  if (m.includes("codex") || m.includes("gpt-5") || m.includes("o3")) return 272_000;
  return 200_000;
}

function newestFiles(dir, ext, maxCount = 12) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  const walk = (d, depth) => {
    if (depth > 3) return;
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.isFile() && e.name.endsWith(ext)) {
        try {
          const st = fs.statSync(full);
          results.push({ full, mtime: st.mtimeMs, size: st.size });
        } catch {}
      }
    }
  };
  walk(dir, 0);
  return results.sort((a, b) => b.mtime - a.mtime).slice(0, maxCount);
}

function parseClaudeJsonl(filePath) {
  let raw;
  try {
    const st = fs.statSync(filePath);
    // Read up to last 512 KiB for speed
    const readSize = Math.min(st.size, 512 * 1024);
    const fd = fs.openSync(filePath, "r");
    const buf = Buffer.alloc(readSize);
    fs.readSync(fd, buf, 0, readSize, st.size - readSize);
    fs.closeSync(fd);
    raw = buf.toString("utf8");
  } catch {
    return null;
  }

  let model = null;
  let sessIn = 0;
  let sessOut = 0;
  let sessCacheRead = 0;
  let sessCacheCreate = 0;
  let turns = 0;
  let lastTurn = null;
  const now = Date.now();
  let tokens5h = 0;
  let tokens24h = 0;

  for (const line of raw.split(/\r?\n/)) {
    if (!line || line[0] !== "{") continue;
    let obj;
    try { obj = JSON.parse(line); } catch { continue; }
    const u = obj?.message?.usage ?? obj?.usage;
    if (!u) continue;
    const inp = Number(u.input_tokens) || 0;
    const out = Number(u.output_tokens) || 0;
    const cr = Number(u.cache_read_input_tokens) || 0;
    const cc = Number(u.cache_creation_input_tokens) || 0;
    if (inp + out + cr + cc <= 0) continue;

    model = obj?.message?.model ?? obj?.model ?? model;
    sessIn += inp;
    sessOut += out;
    sessCacheRead += cr;
    sessCacheCreate += cc;
    turns++;

    const ts = obj?.timestamp ? Date.parse(obj.timestamp) : NaN;
    const turnTotal = inp + out + cr + cc;
    if (!Number.isNaN(ts)) {
      if (now - ts <= 5 * 3600_000) tokens5h += turnTotal;
      if (now - ts <= 24 * 3600_000) tokens24h += turnTotal;
    }

    const ctxUsed = inp + cr + cc;
    const ctxLimit = contextLimitFor(model);
    const denom = inp + cr + cc;
    lastTurn = {
      input: inp,
      output: out,
      cacheRead: cr,
      cacheCreate: cc,
      contextUsed: ctxUsed,
      contextLimit: ctxLimit,
      contextPct: Math.min(100, Math.round((ctxUsed / ctxLimit) * 100)),
      cacheHitPct: denom > 0 ? Math.round((cr / denom) * 100) : 0,
    };
  }

  if (!lastTurn) return null;
  const sDenom = sessIn + sessCacheRead + sessCacheCreate;
  return {
    provider: "claude",
    model,
    session: {
      input: sessIn,
      output: sessOut,
      cacheRead: sessCacheRead,
      cacheCreate: sessCacheCreate,
      turns,
      cacheHitPct: sDenom > 0 ? Math.round((sessCacheRead / sDenom) * 100) : 0,
    },
    lastTurn,
    tokens5h,
    tokens24h,
  };
}

function parseCodexRecent() {
  const dir = path.join(homeDir, ".codex", "sessions");
  const files = newestFiles(dir, ".jsonl", 6);
  const byCwd = {};
  let tokens5h = 0;
  let tokens24h = 0;
  const now = Date.now();

  for (const f of files) {
    let raw;
    try { raw = fs.readFileSync(f.full, "utf8"); } catch { continue; }
    let cwd = null;
    let model = "codex";
    let lastUsage = null;
    let totalUsage = null;
    let rateLimits = null;
    for (const line of raw.split(/\r?\n/)) {
      if (!line || line[0] !== "{") continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      if (obj?.payload?.cwd) cwd = normalizePath(obj.payload.cwd);
      if (obj?.payload?.model) model = obj.payload.model;
      if (obj?.payload?.type === "token_count") {
        const info = obj.payload.info;
        if (info?.last_token_usage) lastUsage = info.last_token_usage;
        if (info?.total_token_usage) totalUsage = info.total_token_usage;
        if (obj.payload.rate_limits) rateLimits = obj.payload.rate_limits;
      }
    }
    if (!cwd || (!lastUsage && !totalUsage)) continue;
    const u = lastUsage || totalUsage;
    const inp = Number(u.input_tokens) || 0;
    const out = Number(u.output_tokens) || 0;
    const cr = Number(u.cached_input_tokens) || 0;
    const limit = contextLimitFor(model);
    const pct = Math.min(100, Math.round((inp / limit) * 100));
    const tu = totalUsage || u;
    const tot = (Number(tu.input_tokens) || 0) + (Number(tu.output_tokens) || 0);
    if (now - f.mtime <= 5 * 3600_000) tokens5h += tot;
    if (now - f.mtime <= 24 * 3600_000) tokens24h += tot;

    if (!byCwd[cwd]) {
      byCwd[cwd] = {
        provider: "codex",
        model,
        rateLimits,
        session: {
          input: Number(tu.input_tokens) || 0,
          output: Number(tu.output_tokens) || 0,
          cacheRead: Number(tu.cached_input_tokens) || 0,
          cacheCreate: 0,
          turns: 1,
          cacheHitPct:
            Number(tu.input_tokens) > 0
              ? Math.round(((Number(tu.cached_input_tokens) || 0) / Number(tu.input_tokens)) * 100)
              : 0,
        },
        lastTurn: {
          input: inp,
          output: out,
          cacheRead: cr,
          cacheCreate: 0,
          contextUsed: inp,
          contextLimit: limit,
          contextPct: pct,
          cacheHitPct: inp > 0 ? Math.round((cr / inp) * 100) : 0,
        },
      };
    }
  }
  return { byCwd, tokens5h, tokens24h };
}

function parseAntigravityRecent() {
  const brainDir = path.join(homeDir, ".gemini", "antigravity-cli", "brain");
  if (!fs.existsSync(brainDir)) return { sessions: [], tokens5h: 0, tokens24h: 0 };

  const candidates = [];
  let dirs;
  try { dirs = fs.readdirSync(brainDir, { withFileTypes: true }); } catch { return { sessions: [], tokens5h: 0, tokens24h: 0 }; }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const logFile = path.join(brainDir, d.name, ".system_generated", "logs", "transcript.jsonl");
    if (!fs.existsSync(logFile)) continue;
    try {
      const st = fs.statSync(logFile);
      candidates.push({ id: d.name, full: logFile, mtime: st.mtimeMs, size: st.size });
    } catch {}
  }

  candidates.sort((a, b) => b.mtime - a.mtime);
  const now = Date.now();
  const sessions = [];
  let tokens5h = 0;
  let tokens24h = 0;

  for (const c of candidates.slice(0, 8)) {
    let raw;
    try {
      const readSize = Math.min(c.size, 512 * 1024);
      const fd = fs.openSync(c.full, "r");
      const buf = Buffer.alloc(readSize);
      fs.readSync(fd, buf, 0, readSize, c.size - readSize);
      fs.closeSync(fd);
      raw = buf.toString("utf8");
    } catch {
      continue;
    }

    let model = null;
    let sessIn = 0;
    let sessOut = 0;
    let sessCacheRead = 0;
    let turns = 0;
    let lastTurn = null;

    for (const line of raw.split(/\r?\n/)) {
      if (!line || line[0] !== "{") continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      const inp = Number(obj.input_tokens) || 0;
      const out = Number(obj.output_tokens) || 0;
      const cr = Number(obj.cache_read_tokens) || 0;
      if (inp + out + cr <= 0) continue;

      if (obj.model) model = obj.model;
      sessIn += inp;
      sessOut += out;
      sessCacheRead += cr;
      turns++;

      const ts = obj.created_at ? Date.parse(obj.created_at) : c.mtime;
      const tot = inp + out;
      if (!Number.isNaN(ts)) {
        if (now - ts <= 5 * 3600_000) tokens5h += tot;
        if (now - ts <= 24 * 3600_000) tokens24h += tot;
      }

      const ctxLimit = contextLimitFor(model || "gemini");
      const ctxUsed = inp + cr;
      lastTurn = {
        input: inp,
        output: out,
        cacheRead: cr,
        cacheCreate: 0,
        contextUsed: ctxUsed,
        contextLimit: ctxLimit,
        contextPct: Math.min(100, Math.round((ctxUsed / ctxLimit) * 100)),
        cacheHitPct: ctxUsed > 0 ? Math.min(100, Math.round((cr / ctxUsed) * 100)) : 0,
      };
    }

    if (!lastTurn) continue;
    const sDenom = sessIn + sessCacheRead;
    sessions.push({
      id: c.id,
      mtime: c.mtime,
      provider: "antigravity",
      model: model || "Gemini",
      session: {
        input: sessIn,
        output: sessOut,
        cacheRead: sessCacheRead,
        cacheCreate: 0,
        turns,
        cacheHitPct: sDenom > 0 ? Math.min(100, Math.round((sessCacheRead / sDenom) * 100)) : 0,
      },
      lastTurn,
    });
  }

  return { sessions, tokens5h, tokens24h };
}

function main() {
  const byCwd = {};
  let total5h = 0;
  let total24h = 0;

  // 1. Scan requested Claude Code cwds + recent global Claude files for quota pacing
  const claudeRoot = path.join(homeDir, ".claude", "projects");
  const seenFiles = new Set();
  for (const rawCwd of cwds) {
    const norm = normalizePath(rawCwd);
    if (!norm) continue;
    const projDir = path.join(claudeRoot, encodeClaudeDir(rawCwd));
    const files = newestFiles(projDir, ".jsonl", 1);
    if (files.length) {
      seenFiles.add(files[0].full);
      const parsed = parseClaudeJsonl(files[0].full);
      if (parsed) {
        byCwd[`claude:${norm}`] = parsed;
        total5h += parsed.tokens5h;
        total24h += parsed.tokens24h;
      }
    }
  }
  // Also include other recent Claude sessions (last 24h) in rolling quota totals
  const now = Date.now();
  for (const f of newestFiles(claudeRoot, ".jsonl", 10)) {
    if (seenFiles.has(f.full) || now - f.mtime > 24 * 3600_000) continue;
    const parsed = parseClaudeJsonl(f.full);
    if (parsed) {
      total5h += parsed.tokens5h;
      total24h += parsed.tokens24h;
    }
  }

  // 2. Scan Codex sessions
  const codex = parseCodexRecent();
  for (const [cwd, data] of Object.entries(codex.byCwd)) {
    byCwd[`codex:${cwd}`] = data;
  }
  total5h += codex.tokens5h;
  total24h += codex.tokens24h;

  // 3. Scan Antigravity / Gemini sessions
  const agy = parseAntigravityRecent();
  total5h += agy.tokens5h;
  total24h += agy.tokens24h;

  process.stdout.write(
    JSON.stringify({
      ok: true,
      byCwd,
      antigravity: agy.sessions,
      quota: {
        tokens5h: total5h,
        tokens24h: total24h,
      },
    })
  );
}

main();
