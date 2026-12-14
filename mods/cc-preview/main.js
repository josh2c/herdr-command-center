// Command Center Zone C Tab 2: Windows-Native Edge/Chrome CDP Localhost Preview
// Streams live PNG viewport snapshots + real browser console/network errors with 1-click send to agent.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import {
  appHome,
  exec,
  hc,
  theme,
  shared,
  setShared,
  agents,
  spaces,
  focused,
  notify,
  checking,
  window,
} from "herdr";

function resolveTargetTerminal() {
  const f = focused();
  const agentList = agents();
  const focusedAgent = agentList.find((a) => a.focused);
  if (focusedAgent) {
    return {
      address: focusedAgent.address,
      label: `${focusedAgent.program?.name ?? "Agent"} (${focusedAgent.address})`,
    };
  }
  const activeSpace = spaces().find((s) => s.active);
  if (activeSpace) {
    const spaceAgent = agentList.find((a) => a.space === activeSpace.id);
    if (spaceAgent) {
      return {
        address: spaceAgent.address,
        label: `${spaceAgent.program?.name ?? "Agent"} (${spaceAgent.address})`,
      };
    }
  }
  if (f?.terminal) return { address: f.terminal, label: f.terminal };
  return null;
}

function alpha(color, aa) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  if (color.length === 4) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}${aa}`;
  }
  return `${color.slice(0, 7)}${aa}`;
}

function normalizeUrl(raw) {
  const s = (raw ?? "").trim();
  if (!s) return "http://localhost:3000";
  if (/^https?:\/\//i.test(s)) return s;
  if (/^:\d+/.test(s)) return `http://localhost${s}`;
  if (/^\d+$/.test(s)) return `http://localhost:${s}`;
  return `http://${s}`;
}

export default class BrowserPreview extends View {
  init(_props, cx) {
    const initial =
      typeof shared("cc.preview.url") === "string" && shared("cc.preview.url")
        ? shared("cc.preview.url")
        : "http://localhost:3000";
    this.url = initial;
    this.lastTrigger = shared("cc.preview.trigger") ?? 0;
    this.mobile = false;
    this.loading = false;
    this.error = null;
    this.pageTitle = "";
    this.statusCode = null;
    this.logs = [];
    this.shotRelPath = null;
    this.shotSeq = 0;
    this.noteText = "";
    this.sending = false;
    this.autoRefresh = false;

    this.urlInput = InputState.new({
      value: this.url,
      placeholder: "http://localhost:3000",
    });
    this.urlInput.on("change", (_e, cx) => {
      this.url = this.urlInput.value();
      cx.notify();
    });
    this.urlInput.on("submit", (_e, cx) => this.capture(cx));

    this.noteInput = InputState.new({
      placeholder: "Note about this page to send to agent… (Enter)",
    });
    this.noteInput.on("change", (_e, cx) => {
      this.noteText = this.noteInput.value();
      cx.notify();
    });
    this.noteInput.on("submit", (_e, cx) => this.sendNote(cx));

    if (checking()) return;
    cx.timer.every(8000, (cx) => {
      if (this.autoRefresh && !this.loading && window()?.visible !== false) {
        this.capture(cx);
      }
    });
  }

  capture(cx) {
    if (checking() || this.loading) return;
    const targetUrl = normalizeUrl(this.url);
    this.url = targetUrl;
    this.urlInput.set_value(targetUrl);
    setShared("cc.preview.url", targetUrl);

    const homeDir = appHome().replace(/\\/g, "/").replace(/\/+$/, "");
    const scriptPath = `${homeDir}/mods/cc-preview/capture.mjs`;
    this.shotSeq++;
    const relPath = `data/cc-preview-${this.shotSeq % 2}.png`;
    const absOut = `${homeDir}/${relPath}`;
    const w = this.mobile ? "390" : "1280";
    const h = this.mobile ? "844" : "800";

    this.loading = true;
    this.error = null;
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        const res = await exec(
          "node",
          [scriptPath, targetUrl, absOut, w, h, this.mobile ? "1" : "0"],
          { timeout: 25_000 }
        );
        const raw = (res.stdout || "").trim();
        if (!raw) throw new Error((res.stderr || "Preview capture failed.").trim());
        const data = JSON.parse(raw);
        if (!data.ok) {
          this.error = data.error || "Could not load page.";
          this.logs = data.logs ?? [];
          return;
        }
        this.shotRelPath = relPath;
        this.pageTitle = data.title || "";
        this.statusCode = data.statusCode ?? null;
        this.logs = data.logs ?? [];
        this.error = null;
      } catch (err) {
        this.error = String(err?.message ?? err).split("\n")[0];
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  openExternal(cx) {
    if (checking()) return;
    const targetUrl = normalizeUrl(this.url);
    const plat = window()?.platform;
    cx.spawn(async () => {
      try {
        if (plat === "windows") {
          await exec("powershell.exe", [
            "-NoProfile",
            "-Command",
            `Start-Process '${targetUrl.replace(/'/g, "''")}'`,
          ]);
        } else if (plat === "macos") {
          await exec("open", [targetUrl]);
        } else {
          await exec("xdg-open", [targetUrl]);
        }
      } catch {}
    });
  }

  dispatchToAgent(message, title, cx) {
    if (this.sending) return;
    const target = resolveTargetTerminal();
    if (!target) {
      notify({
        title: "No active terminal",
        body: "Focus an agent terminal to send browser feedback.",
        level: "warning",
      });
      return;
    }
    this.sending = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await hc(["send", target.address, message]);
        if (res.code !== 0) throw new Error(res.stderr || res.stdout || "hc send failed");
        notify({
          title,
          body: `Sent to ${target.label}`,
          level: "success",
        });
      } catch (err) {
        notify({
          title: "Send failed",
          body: String(err?.message ?? err),
          level: "error",
        });
      } finally {
        this.sending = false;
        cx.notify();
      }
    });
  }

  sendErrorLog(entry, cx) {
    const msg = `Browser ${entry.source} ${entry.level} on ${this.url}:\n${entry.text}\nPlease investigate and fix this.`;
    this.dispatchToAgent(msg, "Console error sent", cx);
  }

  sendNote(cx) {
    const note = this.noteText.trim();
    if (!note) return;
    const errSummary = this.logs
      .filter((l) => l.level === "error")
      .slice(0, 5)
      .map((l) => `- [${l.source}] ${l.text}`)
      .join("\n");
    const msg = [
      `Browser preview note for ${this.url}:`,
      note,
      errSummary ? `\nConsole/network errors observed:\n${errSummary}` : null,
    ]
      .filter(Boolean)
      .join("\n");
    this.noteText = "";
    this.noteInput.set_value("");
    this.noteInput.blur();
    this.dispatchToAgent(msg, "Browser note sent", cx);
  }

  render(cx) {
    const sharedTrigger = shared("cc.preview.trigger") ?? 0;
    const sharedUrl = shared("cc.preview.url");
    if (
      !checking() &&
      sharedTrigger !== this.lastTrigger &&
      typeof sharedUrl === "string" &&
      sharedUrl
    ) {
      this.lastTrigger = sharedTrigger;
      this.url = sharedUrl;
      this.urlInput.set_value(sharedUrl);
      this.capture(cx);
    }

    const t = theme();
    const target = resolveTargetTerminal();
    const errorCount = this.logs.filter((l) => l.level === "error").length;

    return v_flex()
      .id("cc-preview-root")
      .size_full()
      .min_h(0)
      .bg(t.surface)
      .text_size(11.5)
      .child(
        v_flex()
          .flex_none()
          .p(7)
          .gap(6)
          .bg(t.chrome)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .gap(5)
              .items_center()
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .px(6)
                  .py(3)
                  .rounded(5)
                  .bg(t.surface)
                  .border(1)
                  .border_color(t.border)
                  .child(
                    Input.new(this.urlInput)
                      .w_full()
                      .text_size(11)
                      .text_color(t.foreground)
                  )
              )
              .child(
                h_flex()
                  .id("cc-prev-go")
                  .h(24)
                  .px(8)
                  .gap(4)
                  .flex_none()
                  .items_center()
                  .rounded(5)
                  .bg(t.accent)
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(t.accent_foreground ?? "#ffffff")
                  .hover((s) => s.opacity(0.9))
                  .cursor_pointer()
                  .on_click((_e, cx) => this.capture(cx))
                  .when(this.loading, (el) =>
                    el.child(
                      svg("mods/workspace-chrome/spinner.svg")
                        .size(10)
                        .text_color(t.accent_foreground ?? "#ffffff")
                        .spin(900)
                    )
                  )
                  .child(this.loading ? "Loading" : "Go")
              )
          )
          .child(
            h_flex()
              .items_center()
              .justify_between()
              .gap(6)
              .child(
                h_flex()
                  .gap(4)
                  .items_center()
                  .child(
                    h_flex()
                      .id("cc-prev-vp")
                      .h(20)
                      .px(6)
                      .items_center()
                      .rounded(4)
                      .bg(t.raised)
                      .text_size(10)
                      .text_color(t.muted)
                      .hover((s) => s.bg(t.hover).text_color(t.foreground))
                      .cursor_pointer()
                      .tooltip("Toggle Desktop (1280px) / Mobile (390px) viewport")
                      .on_click((_e, cx) => {
                        this.mobile = !this.mobile;
                        this.capture(cx);
                      })
                      .child(this.mobile ? "Mobile 390" : "Desktop 1280")
                  )
                  .child(
                    h_flex()
                      .id("cc-prev-auto")
                      .h(20)
                      .px(6)
                      .items_center()
                      .rounded(4)
                      .bg(this.autoRefresh ? alpha(t.accent, "28") : t.raised)
                      .text_size(10)
                      .text_color(this.autoRefresh ? t.accent : t.muted)
                      .hover((s) => s.bg(t.hover))
                      .cursor_pointer()
                      .tooltip("Auto-refresh snapshot every 8s")
                      .on_click((_e, cx) => {
                        this.autoRefresh = !this.autoRefresh;
                        cx.notify();
                      })
                      .child(this.autoRefresh ? "Auto: ON" : "Auto: OFF")
                  )
              )
              .child(
                h_flex()
                  .id("cc-prev-ext")
                  .h(20)
                  .px(6)
                  .items_center()
                  .rounded(4)
                  .text_size(10)
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .cursor_pointer()
                  .tooltip("Open URL in system browser")
                  .on_click((_e, cx) => this.openExternal(cx))
                  .child("Open ↗")
              )
          )
      )
      .child(
        v_flex()
          .flex_1()
          .min_h(140)
          .p(8)
          .gap(6)
          .items_center()
          .justify_center()
          .bg(t.background)
          .border_b(1)
          .border_color(t.border)
          .when(Boolean(this.error), (el) =>
            el.child(
              v_flex()
                .w_full()
                .p(10)
                .gap(4)
                .rounded(6)
                .bg(alpha(t.ansi1, "18"))
                .border(1)
                .border_color(alpha(t.ansi1, "55"))
                .child(
                  div()
                    .text_size(11)
                    .font_semibold()
                    .text_color(t.ansi1)
                    .child("Could not capture preview")
                )
                .child(
                  div()
                    .text_size(10.5)
                    .text_color(t.muted)
                    .child(this.error)
                )
            )
          )
          .when(!this.error && !this.shotRelPath, (el) =>
            el.child(
              v_flex()
                .items_center()
                .gap(6)
                .px(12)
                .child(
                  div()
                    .text_size(11.5)
                    .font_medium()
                    .text_color(t.muted)
                    .child("Localhost CDP Preview")
                )
                .child(
                  div()
                    .text_size(10.5)
                    .text_color(t.dim)
                    .child("Click Go or Ctrl+click any localhost URL in a terminal.")
                )
            )
          )
          .when(Boolean(this.shotRelPath) && !this.error, (el) =>
            el
              .child(
                h_flex()
                  .w_full()
                  .flex_none()
                  .items_center()
                  .justify_between()
                  .gap(6)
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .text_size(10.5)
                      .text_color(t.muted)
                      .child(this.pageTitle || this.url)
                  )
                  .when(this.statusCode !== null, (s) =>
                    s.child(
                      div()
                        .flex_none()
                        .px(5)
                        .h(16)
                        .flex()
                        .items_center()
                        .rounded(4)
                        .bg(alpha(this.statusCode >= 400 ? t.ansi1 : t.ansi2, "24"))
                        .text_size(9.5)
                        .font_semibold()
                        .text_color(this.statusCode >= 400 ? t.ansi1 : t.ansi2)
                        .child(String(this.statusCode))
                    )
                  )
              )
              .child(
                div()
                  .flex_1()
                  .w_full()
                  .min_h(0)
                  .rounded(6)
                  .overflow_hidden()
                  .border(1)
                  .border_color(t.border)
                  .child(image(this.shotRelPath).size_full())
              )
          )
      )
      .child(
        v_flex()
          .flex_none()
          .max_h(140)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .h(24)
              .flex_none()
              .px(8)
              .items_center()
              .justify_between()
              .bg(t.chrome)
              .child(
                div()
                  .text_size(10)
                  .font_semibold()
                  .text_color(errorCount > 0 ? t.blocked : t.dim)
                  .child(`CONSOLE & NETWORK (${this.logs.length})`)
              )
              .when(this.logs.length > 0, (el) =>
                el.child(
                  div()
                    .id("cc-prev-send-all-errs")
                    .px(5)
                    .h(16)
                    .flex()
                    .items_center()
                    .rounded(4)
                    .bg(alpha(t.blocked, "24"))
                    .text_size(9.5)
                    .font_semibold()
                    .text_color(t.blocked)
                    .hover((s) => s.bg(alpha(t.blocked, "3c")))
                    .cursor_pointer()
                    .on_click((_e, cx) => {
                      const summary = this.logs
                        .slice(0, 10)
                        .map((l) => `- [${l.source}/${l.level}] ${l.text}`)
                        .join("\n");
                      this.dispatchToAgent(
                        `Browser console/network issues on ${this.url}:\n${summary}\nPlease inspect and fix these.`,
                        "Console log sent",
                        cx
                      );
                    })
                    .child("Send all to agent")
                )
              )
          )
          .child(
            v_flex()
              .id("cc-prev-logs")
              .flex_1()
              .min_h(34)
              .max_h(112)
              .p(6)
              .gap(4)
              .overflow_y_scrollbar()
              .mode("hover")
              .when(this.logs.length === 0, (el) =>
                el.child(
                  div()
                    .px(4)
                    .text_size(10.5)
                    .text_color(t.dim)
                    .child("No console or network errors captured.")
                )
              )
              .children(
                this.logs.map((entry, idx) => {
                  const isErr = entry.level === "error";
                  return h_flex()
                    .id(`cc-plog-${idx}`)
                    .flex_none()
                    .px(6)
                    .py(4)
                    .gap(6)
                    .items_center()
                    .rounded(5)
                    .bg(alpha(isErr ? t.ansi1 : t.ansi3, "14"))
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .text_size(10.5)
                        .text_color(isErr ? t.ansi1 : t.ansi3)
                        .tooltip(entry.text)
                        .child(`[${entry.source}] ${entry.text}`)
                    )
                    .child(
                      div()
                        .id(`cc-plog-send-${idx}`)
                        .flex_none()
                        .px(5)
                        .h(17)
                        .flex()
                        .items_center()
                        .rounded(4)
                        .bg(t.raised)
                        .text_size(9.5)
                        .text_color(t.foreground)
                        .hover((s) => s.bg(t.accent).text_color("#ffffff"))
                        .cursor_pointer()
                        .on_click((_e, cx) => this.sendErrorLog(entry, cx))
                        .child("Send")
                    );
                })
              )
          )
      )
      .child(
        v_flex()
          .flex_none()
          .p(7)
          .gap(5)
          .bg(t.chrome)
          .child(
            h_flex()
              .gap(5)
              .items_center()
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .px(6)
                  .py(3)
                  .rounded(5)
                  .bg(t.surface)
                  .border(1)
                  .border_color(t.border)
                  .child(
                    Input.new(this.noteInput)
                      .w_full()
                      .text_size(11)
                      .text_color(t.foreground)
                  )
              )
              .child(
                h_flex()
                  .id("cc-prev-send-note")
                  .h(24)
                  .px(8)
                  .flex_none()
                  .items_center()
                  .rounded(5)
                  .bg(t.accent)
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(t.accent_foreground ?? "#ffffff")
                  .hover((s) => s.opacity(0.9))
                  .cursor_pointer()
                  .on_click((_e, cx) => this.sendNote(cx))
                  .child(this.sending ? "…" : "Send")
              )
          )
          .child(
            div()
              .truncate()
              .text_size(10)
              .text_color(t.dim)
              .child(target ? `Target: ${target.label}` : "No active terminal")
          )
      );
  }
}
