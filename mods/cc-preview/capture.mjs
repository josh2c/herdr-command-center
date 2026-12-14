// Zero-dependency Node 24 Chrome DevTools Protocol (CDP) snapshot + console/network collector.
// Usage: node capture.mjs <url> <outPngPath> <width> <height> <mobile:0|1>

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [url, outPng, widthArg = "1280", heightArg = "800", mobileArg = "0"] = process.argv.slice(2);
const width = Math.max(320, Number(widthArg) || 1280);
const height = Math.max(320, Number(heightArg) || 800);
const mobile = mobileArg === "1";

function findBrowser() {
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          path.join(process.env.LOCALAPPDATA || "", "Google\\Chrome\\Application\\chrome.exe"),
          path.join(process.env.LOCALAPPDATA || "", "Microsoft\\Edge\\Application\\msedge.exe"),
        ]
      : process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
        ]
      : [
          "/usr/bin/google-chrome",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/usr/bin/microsoft-edge",
        ];
  return candidates.find((p) => p && fs.existsSync(p)) || null;
}

function output(obj) {
  process.stdout.write(JSON.stringify(obj));
}

async function run() {
  if (!url || !outPng) {
    output({ ok: false, error: "Missing url or output path." });
    return;
  }

  const browserPath = findBrowser();
  if (!browserPath) {
    output({ ok: false, error: "No Edge or Chrome executable found on this machine." });
    return;
  }

  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-cc-cdp-"));
  const proc = spawn(
    browserPath,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-extensions",
      "--disable-sync",
      "--mute-audio",
      `--user-data-dir=${profileDir}`,
      `--window-size=${width},${height}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] }
  );

  const cleanup = () => {
    try { proc.kill("SIGKILL"); } catch {}
    try { fs.rmSync(profileDir, { recursive: true, force: true }); } catch {}
  };

  try {
    const wsBrowserUrl = await new Promise((resolve, reject) => {
      let buf = "";
      const timer = setTimeout(() => reject(new Error("Timed out starting headless browser.")), 10000);
      proc.stderr.on("data", (chunk) => {
        buf += chunk.toString();
        const m = /DevTools listening on (ws:\/\/[^\s]+)/.exec(buf);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      });
      proc.on("error", (err) => { clearTimeout(timer); reject(err); });
      proc.on("exit", (code) => { clearTimeout(timer); reject(new Error(`Browser exited (${code}) before CDP ready.`)); });
    });

    const portMatch = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(wsBrowserUrl) || /ws:\/\/\[::1\]:(\d+)/.exec(wsBrowserUrl);
    if (!portMatch) throw new Error("Could not determine CDP port.");
    const port = portMatch[1];

    const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
    const targets = await listRes.json();
    const pageTarget = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
    if (!pageTarget) throw new Error("No CDP page target found.");

    const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve, { once: true });
      ws.addEventListener("error", () => reject(new Error("CDP WebSocket connection failed.")), { once: true });
    });

    let seq = 0;
    const pending = new Map();
    const logs = [];
    let mainStatus = null;
    let loadResolve;
    const loadPromise = new Promise((r) => { loadResolve = r; });

    ws.addEventListener("message", (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || "CDP error"));
        else resolve(msg.result);
        return;
      }
      if (msg.method === "Page.loadEventFired") {
        loadResolve?.();
      } else if (msg.method === "Runtime.consoleAPICalled") {
        const type = msg.params?.type || "log";
        if (type === "error" || type === "warning" || type === "assert") {
          const text = (msg.params?.args || [])
            .map((a) => a.value ?? a.description ?? a.type ?? "")
            .join(" ")
            .trim();
          if (text) logs.push({ level: type === "warning" ? "warn" : "error", source: "console", text });
        }
      } else if (msg.method === "Runtime.exceptionThrown") {
        const ex = msg.params?.exceptionDetails;
        const text = ex?.exception?.description || ex?.text || "Uncaught exception";
        logs.push({ level: "error", source: "exception", text: String(text).split("\n")[0] });
      } else if (msg.method === "Log.entryAdded") {
        const e = msg.params?.entry;
        if (e && (e.level === "error" || e.level === "warning")) {
          logs.push({ level: e.level === "warning" ? "warn" : "error", source: e.source || "browser", text: e.text || "" });
        }
      } else if (msg.method === "Network.responseReceived") {
        const r = msg.params?.response;
        if (r) {
          if (msg.params?.type === "Document" && mainStatus === null) mainStatus = r.status;
          if (r.status >= 400) {
            logs.push({ level: "error", source: "http", text: `${r.status} ${r.url}` });
          }
        }
      } else if (msg.method === "Network.loadingFailed") {
        const p = msg.params;
        if (p?.errorText && !p?.canceled) {
          logs.push({ level: "error", source: "network", text: `${p.errorText}${p.type ? ` (${p.type})` : ""}` });
        }
      }
    });

    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });

    await send("Page.enable");
    await send("Runtime.enable");
    await send("Log.enable");
    await send("Network.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });

    const nav = await send("Page.navigate", { url });
    if (nav?.errorText) {
      throw new Error(`Navigation failed: ${nav.errorText}`);
    }

    await Promise.race([
      loadPromise,
      new Promise((r) => setTimeout(r, 8000)),
    ]);
    await new Promise((r) => setTimeout(r, 450));

    const titleRes = await send("Runtime.evaluate", {
      expression: "document.title",
      returnByValue: true,
    }).catch(() => null);
    const title = titleRes?.result?.value || "";

    const shot = await send("Page.captureScreenshot", { format: "png" });
    fs.mkdirSync(path.dirname(outPng), { recursive: true });
    fs.writeFileSync(outPng, Buffer.from(shot.data, "base64"));

    try { ws.close(); } catch {}

    // Deduplicate identical log entries
    const seen = new Set();
    const deduped = logs.filter((l) => {
      const k = `${l.level}|${l.source}|${l.text}`;
      if (!l.text || seen.has(k)) return false;
      seen.add(k);
      return true;
    }).slice(0, 30);

    output({
      ok: true,
      url,
      title,
      statusCode: mainStatus,
      logs: deduped,
    });
  } catch (err) {
    output({
      ok: false,
      url,
      error: String(err?.message ?? err),
      logs: [],
    });
  } finally {
    cleanup();
  }
}

run();
