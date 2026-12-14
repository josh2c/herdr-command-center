// Live Last Line & Context % telemetry collector for active agent terminals.
// Uses synchronous `terminalRows()` when attached, gentle `hc read` polling when detached,
// and local Claude Code JSONL transcript parsing for exact context window usage.

import {
  terminalRows,
  hc,
  exec,
  home,
  checking,
  window,
} from "herdr";

const NOISE_LINE =
  /^[\s─━═\-_=│┃┌┐└┘├┤┬┴┼╭╮╰╯•·>*$❯›%#]*$/;
const STATUS_FOOTER =
  /(?:^(?:esc to cancel|ctrl\+c|shift\+tab|press enter|press ctrl\+c|type your message|bypass permissions|accept edits|auto\s*[·•]|\?\s*for shortcuts|[└╰]?\s*Tip:|↑\/↓\s*Navigate|[❯›>\s]*\d+\.\s+(?:Yes|No|Allow|Deny|Cancel|Reject|Skip|Always|Once|Edit|Tell|Approve|Don't)\b)|auto mode on\s*\(shift\+tab|Press up to edit queued messages|Navigate\s*[·•]|tab\s+Amend|ctrl\+g\s+edit)/i;

function rowToText(row) {
  return (row?.cells ?? []).map((c) => c.text || " ").join("").trimEnd();
}

function readAttachedLines(address) {
  try {
    const probe = terminalRows(address, 0, 1);
    if (!probe || !probe.total) return null;
    const count = Math.min(20, probe.total);
    const from = Math.max(0, probe.total - count);
    const slice = terminalRows(address, from, count);
    if (!slice?.rows) return null;
    return slice.rows.map(rowToText);
  } catch {
    return null;
  }
}

function extractLastLine(lines) {
  if (!lines?.length) return "";
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line) continue;
    if (NOISE_LINE.test(line)) continue;
    if (STATUS_FOOTER.test(line)) continue;
    // Strip leading prompt glyphs if there's real text after them
    return line.length > 140 ? `${line.slice(0, 139)}…` : line;
  }
  return "";
}

function parseContextFromLines(lines) {
  if (!lines?.length) return null;
  // Scan bottom-up for common CLI context indicators
  const text = lines.slice(-10).join("\n");

  // e.g. "72% context left" / "65% left" / "40% remaining" -> convert to used %
  const leftMatch = /(\d{1,3})\s*%\s*(?:context\s*)?(?:left|remaining|free)/i.exec(text);
  if (leftMatch) {
    const left = Math.min(100, Math.max(0, Number(leftMatch[1])));
    return 100 - left;
  }

  // e.g. "ctx: 42%", "context 42%", "42% context", "42% ctx"
  const usedMatch =
    /(?:(?:ctx|context(?:\s+window)?)\s*[:=]?\s*(\d{1,3})\s*%|(\d{1,3})\s*%\s*(?:ctx|context|used))/i.exec(
      text
    );
  if (usedMatch) {
    const val = Number(usedMatch[1] ?? usedMatch[2]);
    if (Number.isFinite(val) && val >= 0 && val <= 100) return val;
  }

  // e.g. "45.2k / 200k" or "45k/200k"
  const ratioMatch = /(\d+(?:\.\d+)?)\s*([kKmM])\s*\/\s*(\d+(?:\.\d+)?)\s*([kKmM])/.exec(text);
  if (ratioMatch) {
    const mult = (u) => (u.toLowerCase() === "m" ? 1_000_000 : 1_000);
    const used = Number(ratioMatch[1]) * mult(ratioMatch[2]);
    const cap = Number(ratioMatch[3]) * mult(ratioMatch[4]);
    if (cap > 0) return Math.min(100, Math.round((used / cap) * 100));
  }

  return null;
}

function encodeClaudeProjectDir(cwd) {
  return (cwd ?? "").replace(/[:\\/]/g, "-");
}

function modelContextWindow(modelName) {
  const m = (modelName ?? "").toLowerCase();
  if (m.includes("1m") || m.includes("gemini")) return 1_000_000;
  if (m.includes("codex") || m.includes("gpt-5") || m.includes("o3")) return 272_000;
  return 200_000;
}

export class AgentTelemetry {
  constructor() {
    this.data = new Map(); // address -> { lastLine, contextPct, updatedAt }
    this.claudeCache = new Map(); // cwd -> { contextPct, checkedAt }
    this.polling = false;
    this.claudePolling = false;
  }

  get(address) {
    return this.data.get(address) ?? { lastLine: "", contextPct: null };
  }

  // Fast sync pass for attached terminals (runs safely inside render without spawning).
  refreshAttached(agentList) {
    for (const a of agentList) {
      const lines = readAttachedLines(a.address);
      if (!lines) continue;
      const prev = this.data.get(a.address) ?? { lastLine: "", contextPct: null };
      const lastLine = extractLastLine(lines) || prev.lastLine;
      const parsedCtx = parseContextFromLines(lines);
      this.data.set(a.address, {
        lastLine,
        contextPct: parsedCtx ?? prev.contextPct,
        updatedAt: Date.now(),
      });
    }
  }

  // Gentle background pass for detached terminals + Claude Code session JSONL lookup.
  pollBackground(agentList, paneMap, cx) {
    if (checking() || window()?.visible === false || !agentList.length) return;

    const now = Date.now();
    const detached = agentList.filter((a) => {
      if (readAttachedLines(a.address)) return false;
      const prev = this.data.get(a.address);
      return !prev || now - (prev.updatedAt ?? 0) > 4000;
    });

    if (detached.length && !this.polling) {
      this.polling = true;
      cx.spawn(async (cx) => {
        try {
          for (const a of detached.slice(0, 6)) {
            const res = await hc(["read", a.address, "--lines", "18"]);
            if (res.code !== 0) continue;
            const lines = (res.stdout ?? "").split(/\r?\n/);
            const prev = this.data.get(a.address) ?? { lastLine: "", contextPct: null };
            const lastLine = extractLastLine(lines) || prev.lastLine;
            const parsedCtx = parseContextFromLines(lines);
            this.data.set(a.address, {
              lastLine,
              contextPct: parsedCtx ?? prev.contextPct,
              updatedAt: Date.now(),
            });
          }
        } catch {}
        finally {
          this.polling = false;
          cx.notify();
        }
      });
    }

    // Check Claude Code session JSONL for local Claude agents without a terminal-scraped context %
    const claudeTargets = agentList.filter((a) => {
      if (a.address.includes("/")) return false;
      const key = (a.program?.key ?? a.app ?? "").toLowerCase();
      if (!key.includes("claude")) return false;
      const cwd = paneMap.get(a.pane)?.cwd;
      if (!cwd) return false;
      const cached = this.claudeCache.get(cwd);
      return !cached || now - cached.checkedAt > 15_000;
    });

    if (claudeTargets.length && !this.claudePolling) {
      this.claudePolling = true;
      cx.spawn(async (cx) => {
        try {
          const userHome = home().replace(/\\/g, "/").replace(/\/+$/, "");
          const isWin = window()?.platform === "windows";
          for (const a of claudeTargets.slice(0, 4)) {
            const cwd = paneMap.get(a.pane)?.cwd;
            if (!cwd) continue;
            const dir = `${userHome}/.claude/projects/${encodeClaudeProjectDir(cwd)}`;
            this.claudeCache.set(cwd, { contextPct: null, checkedAt: Date.now() });

            let res;
            if (isWin) {
              const psDir = dir.replace(/'/g, "''");
              res = await exec("powershell.exe", [
                "-NoProfile",
                "-Command",
                `$f = Get-ChildItem -Path '${psDir}' -Filter '*.jsonl' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if ($f) { Get-Content -Path $f.FullName -Tail 30 }`,
              ]);
            } else {
              res = await exec("sh", [
                "-c",
                `f=$(ls -t "$1"/*.jsonl 2>/dev/null | head -n 1); [ -n "$f" ] && tail -n 30 "$f"`,
                "_",
                dir,
              ]);
            }
            if (res.code !== 0 || !res.stdout.trim()) continue;
            const jsonLines = res.stdout.trim().split(/\r?\n/).reverse();
            for (const raw of jsonLines) {
              try {
                const obj = JSON.parse(raw);
                const usage = obj?.message?.usage ?? obj?.usage;
                if (!usage) continue;
                const total =
                  (usage.input_tokens ?? 0) +
                  (usage.cache_read_input_tokens ?? 0) +
                  (usage.cache_creation_input_tokens ?? 0);
                if (total <= 0) continue;
                const cap = modelContextWindow(obj?.message?.model ?? obj?.model);
                const pct = Math.min(100, Math.round((total / cap) * 100));
                this.claudeCache.set(cwd, { contextPct: pct, checkedAt: Date.now() });
                const prev = this.data.get(a.address) ?? { lastLine: "", contextPct: null };
                this.data.set(a.address, {
                  ...prev,
                  contextPct: pct,
                  updatedAt: prev.updatedAt ?? Date.now(),
                });
                break;
              } catch {}
            }
          }
        } catch {}
        finally {
          this.claudePolling = false;
          cx.notify();
        }
      });
    }
  }
}
