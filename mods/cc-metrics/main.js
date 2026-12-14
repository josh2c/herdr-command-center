// Command Center Zone C Tab 3: Live Agent Metrics
// - Per-agent token usage, cache hit rate, 24-segment context % bar
// - One-click `/compact` and `/clear` buttons via `hc send`
// - Compact Provider Quota Pacing bar

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  agents,
  panes,
  terminalRows,
  appHome,
  exec,
  hc,
  theme,
  run,
  notify,
  checking,
  window,
} from "herdr";

const QUOTA_PRESETS = [2_000_000, 5_000_000, 10_000_000, 25_000_000];

function alpha(color, aa) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  if (color.length === 4) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}${aa}`;
  }
  return `${color.slice(0, 7)}${aa}`;
}

function normalizePath(p) {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

function fmtTokens(n) {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function iconEl(program, size, color) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(color)
    : image(program.icon).size(size).flex_none();
}

function scrapeTerminalMeta(address) {
  try {
    const probe = terminalRows(address, 0, 1);
    if (!probe?.total) return null;
    const count = Math.min(10, probe.total);
    const slice = terminalRows(address, Math.max(0, probe.total - count), count);
    if (!slice?.rows) return null;
    const text = slice.rows
      .map((r) => (r.cells ?? []).map((c) => c.text || " ").join("").trimEnd())
      .join("\n");

    let contextPct = null;
    const leftM = /(\d{1,3})\s*%\s*(?:context\s*)?(?:left|remaining)/i.exec(text);
    if (leftM) contextPct = Math.max(0, 100 - Math.min(100, Number(leftM[1])));
    else {
      const usedM = /(?:(?:ctx|context)\s*[:=]?\s*(\d{1,3})\s*%|(\d{1,3})\s*%\s*(?:ctx|context|used))/i.exec(text);
      if (usedM) contextPct = Math.min(100, Number(usedM[1] ?? usedM[2]));
    }

    const modelM = /(Gemini\s+\d[\w.\- ]{0,24}|Claude\s+(?:Opus|Sonnet|Haiku|\d)[\w.\- ]{0,24}|GPT-\d[\w.\-]{0,20})/i.exec(text);
    return {
      contextPct,
      model: modelM ? modelM[1].trim() : null,
    };
  } catch {
    return null;
  }
}

function ctxTone(t, pct) {
  if (pct >= 85) return t.blocked ?? t.ansi1;
  if (pct >= 65) return t.working ?? t.ansi3;
  return t.done ?? t.ansi2;
}

export default class AgentMetrics extends View {
  init(_props, cx) {
    this.mode = "session"; // "session" | "turn"
    this.byCwd = {};
    this.antigravitySessions = [];
    this.quota = { tokens5h: 0, tokens24h: 0 };
    this.loading = false;
    this.sending = new Set();
    const savedCap = Number(localStorage.getItem("cc.metrics.quotaCap"));
    this.quotaCap = QUOTA_PRESETS.includes(savedCap) ? savedCap : 5_000_000;

    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(10_000, (cx) => {
      if (window()?.visible !== false) this.refresh(cx);
    });
  }

  cycleQuotaCap(cx) {
    const idx = QUOTA_PRESETS.indexOf(this.quotaCap);
    this.quotaCap = QUOTA_PRESETS[(idx + 1) % QUOTA_PRESETS.length];
    if (!checking()) localStorage.setItem("cc.metrics.quotaCap", String(this.quotaCap));
    cx.notify();
  }

  refresh(cx) {
    if (checking() || this.loading) return;
    const paneMap = new Map(panes().map((p) => [p.pane, p]));
    const cwds = [
      ...new Set(
        agents()
          .map((a) => paneMap.get(a.pane)?.cwd)
          .filter(Boolean)
      ),
    ];
    const homeDir = appHome().replace(/\\/g, "/").replace(/\/+$/, "");
    const scriptPath = `${homeDir}/mods/cc-metrics/collect.mjs`;

    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const res = await exec("node", [scriptPath, JSON.stringify(cwds)], {
          timeout: 15_000,
        });
        if (res.code === 0 && res.stdout.trim()) {
          const data = JSON.parse(res.stdout);
          if (data.ok) {
            this.byCwd = data.byCwd ?? {};
            this.antigravitySessions = Array.isArray(data.antigravity) ? data.antigravity : [];
            this.quota = data.quota ?? { tokens5h: 0, tokens24h: 0 };
          }
        }
      } catch {}
      finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  sendSlash(agent, cmd, cx) {
    const key = `${agent.address}:${cmd}`;
    if (this.sending.has(key)) return;
    this.sending.add(key);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await hc(["send", agent.address, cmd]);
        if (res.code !== 0) throw new Error(res.stderr || res.stdout || "hc send failed");
        notify({
          title: `Sent ${cmd}`,
          body: `${agent.program?.name ?? "Agent"} (${agent.address})`,
          level: "success",
        });
      } catch (err) {
        notify({
          title: `Failed to send ${cmd}`,
          body: String(err?.message ?? err),
          level: "error",
        });
      } finally {
        this.sending.delete(key);
        cx.notify();
      }
    });
  }

  renderSegmentBar(t, pct) {
    const totalSegs = 24;
    const filled = Number.isFinite(pct)
      ? Math.round((Math.min(100, Math.max(0, pct)) / 100) * totalSegs)
      : 0;
    const fill = ctxTone(t, pct ?? 0);
    return h_flex()
      .w_full()
      .h(7)
      .gap(2)
      .children(
        Array.from({ length: totalSegs }, (_, i) =>
          div()
            .flex_1()
            .h_full()
            .rounded(1.5)
            .bg(i < filled ? fill : t.raised)
        )
      );
  }

  renderQuotaBar(t) {
    const used = this.quota.tokens5h ?? 0;
    const pct = Math.min(100, Math.round((used / this.quotaCap) * 100));
    const fill = ctxTone(t, pct);

    return v_flex()
      .flex_none()
      .p(8)
      .gap(5)
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            div()
              .text_size(10)
              .font_semibold()
              .text_color(t.dim)
              .child("PROVIDER QUOTA PACING (5H WINDOW)")
          )
          .child(
            div()
              .id("cc-quota-cap")
              .px(5)
              .h(16)
              .flex()
              .items_center()
              .rounded(4)
              .bg(t.raised)
              .text_size(9.5)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Click to adjust local 5h pacing budget cap")
              .on_click((_e, cx) => this.cycleQuotaCap(cx))
              .child(`Cap: ${fmtTokens(this.quotaCap)}`)
          )
      )
      .child(
        div()
          .w_full()
          .h(6)
          .rounded(3)
          .bg(t.raised)
          .overflow_hidden()
          .child(
            div()
              .h_full()
              .w(`${Math.max(used > 0 ? 3 : 0, pct)}%`)
              .rounded(3)
              .bg(fill)
          )
      )
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .text_size(10.5)
          .child(
            div()
              .text_color(t.muted)
              .child(`5h: ${fmtTokens(used)} (${pct}%)`)
          )
          .child(
            div()
              .text_color(t.dim)
              .child(`24h: ${fmtTokens(this.quota.tokens24h ?? 0)}`)
          )
      );
  }

  renderAgentCard(t, agent, pane, agyIndex) {
    const cwd = normalizePath(pane?.cwd);
    const key = (agent.program?.key ?? agent.app ?? "").toLowerCase();
    const isAgy = key.includes("antigravity") || key === "agy" || key.includes("gemini");
    const logData = key.includes("codex")
      ? this.byCwd[`codex:${cwd}`] ?? null
      : key.includes("claude")
      ? this.byCwd[`claude:${cwd}`] ?? null
      : isAgy
      ? this.antigravitySessions[agyIndex] ?? null
      : null;

    const liveScrape = scrapeTerminalMeta(agent.address);
    const stats =
      logData ? (this.mode === "turn" ? logData.lastTurn : logData.session) : null;
    const ctxPct = logData?.lastTurn?.contextPct ?? liveScrape?.contextPct ?? null;
    const model = liveScrape?.model || logData?.model || agent.program?.name || "Agent";
    const pic = iconEl(agent.program, 14, agent.focused ? t.foreground : t.muted);

    const actionBtn = (cmd, label, danger = false) => {
      const busy = this.sending.has(`${agent.address}:${cmd}`);
      return h_flex()
        .id(`cc-m-${agent.address}-${cmd.slice(1)}`)
        .h(21)
        .px(7)
        .flex_none()
        .items_center()
        .rounded(4)
        .bg(danger ? alpha(t.ansi1, "1a") : t.raised)
        .text_size(10.5)
        .font_medium()
        .text_color(danger ? t.ansi1 : t.foreground)
        .hover((s) => s.bg(danger ? alpha(t.ansi1, "34") : t.hover))
        .cursor_pointer()
        .tooltip(`Send ${cmd} to ${agent.address}`)
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.sendSlash(agent, cmd, cx);
        })
        .child(busy ? "…" : label);
    };

    const metricCell = (label, value, color = t.foreground) =>
      v_flex()
        .flex_1()
        .px(6)
        .py(4)
        .rounded(4)
        .bg(t.surface)
        .child(div().text_size(9.5).text_color(t.dim).child(label))
        .child(div().text_size(11.5).font_semibold().text_color(color).child(value));

    return v_flex()
      .id(`cc-mcard-${agent.address}`)
      .flex_none()
      .p(9)
      .gap(7)
      .rounded(7)
      .bg(t.chrome)
      .border(1)
      .border_color(agent.focused ? t.accent : t.border)
      .child(
        h_flex()
          .id(`cc-mcard-head-${agent.address}`)
          .items_center()
          .justify_between()
          .gap(6)
          .cursor_pointer()
          .on_click(() => run("pane.focus", { pane: agent.pane }))
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(6)
              .items_center()
              .when(Boolean(pic), (el) => el.child(pic))
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(12)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(agent.space_name || agent.program?.name || agent.address)
              )
          )
          .child(
            div()
              .flex_none()
              .px(5)
              .h(16)
              .flex()
              .items_center()
              .rounded(4)
              .bg(t.raised)
              .text_size(9.5)
              .text_color(t.muted)
              .child(agent.address)
          )
      )
      .child(
        h_flex()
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
              .child(model)
          )
          .child(
            div()
              .flex_none()
              .text_size(10.5)
              .font_semibold()
              .text_color(ctxPct !== null ? ctxTone(t, ctxPct) : t.dim)
              .child(ctxPct !== null ? `Context ${ctxPct}%` : "Context —")
          )
      )
      .child(this.renderSegmentBar(t, ctxPct))
      .when(Boolean(stats), (el) =>
        el.child(
          h_flex()
            .gap(4)
            .child(metricCell("IN", fmtTokens(stats.input)))
            .child(metricCell("OUT", fmtTokens(stats.output)))
            .child(metricCell("CACHE", fmtTokens(stats.cacheRead)))
            .child(
              metricCell(
                "HIT %",
                `${stats.cacheHitPct}%`,
                stats.cacheHitPct >= 60 ? t.ansi2 : t.foreground
              )
            )
        )
      )
      .when(!stats, (el) =>
        el.child(
          div()
            .text_size(10.5)
            .text_color(t.dim)
            .child("Live session token logs unavailable for this CLI; quick actions ready.")
        )
      )
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .pt(2)
          .child(
            div()
              .text_size(10)
              .text_color(t[agent.status] ?? t.dim)
              .child(agent.status === "blocked" ? "Needs you" : agent.status)
          )
          .child(
            h_flex()
              .gap(5)
              .child(actionBtn("/compact", "/compact"))
              .child(actionBtn("/clear", "/clear", true))
          )
      );
  }

  render() {
    const t = theme();
    const paneMap = new Map(panes().map((p) => [p.pane, p]));
    const list = [...agents()].sort(
      (a, b) => Number(b.focused) - Number(a.focused) || b.seq - a.seq
    );

    const modeBtn = (id, label) => {
      const on = this.mode === id;
      return h_flex()
        .id(`cc-met-mode-${id}`)
        .h(20)
        .px(7)
        .items_center()
        .rounded(4)
        .text_size(10.5)
        .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
        .when(!on, (el) =>
          el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        )
        .cursor_pointer()
        .on_click((_e, cx) => {
          this.mode = id;
          cx.notify();
        })
        .child(label);
    };

    return v_flex()
      .id("cc-metrics-root")
      .size_full()
      .min_h(0)
      .bg(t.surface)
      .text_size(11.5)
      .child(
        h_flex()
          .h(30)
          .flex_none()
          .px(8)
          .items_center()
          .justify_between()
          .bg(t.chrome)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .p(2)
              .gap(2)
              .rounded(5)
              .bg(t.surface)
              .border(1)
              .border_color(t.border)
              .child(modeBtn("session", "Session"))
              .child(modeBtn("turn", "Last Turn"))
          )
          .child(
            h_flex()
              .id("cc-met-refresh")
              .h(20)
              .px(6)
              .items_center()
              .rounded(4)
              .text_size(10.5)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .on_click((_e, cx) => this.refresh(cx))
              .child(this.loading ? "…" : "Refresh")
          )
      )
      .child(this.renderQuotaBar(t))
      .child(
        v_flex()
          .id("cc-metrics-list")
          .flex_1()
          .min_h(0)
          .p(8)
          .gap(8)
          .overflow_y_scrollbar()
          .mode("hover")
          .when(list.length === 0, (el) =>
            el.child(
              div()
                .p(8)
                .text_size(11.5)
                .text_color(t.dim)
                .child("No active agents reporting yet.")
            )
          )
          .children((() => {
            let agyIdx = 0;
            return list.map((a) => {
              const key = (a.program?.key ?? a.app ?? "").toLowerCase();
              const isAgy = key.includes("antigravity") || key === "agy" || key.includes("gemini");
              const idx = isAgy ? agyIdx++ : -1;
              return this.renderAgentCard(t, a, paneMap.get(a.pane), idx);
            });
          })())
      );
  }
}
