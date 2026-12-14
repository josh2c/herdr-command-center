// Command Center: "The Firm" — Interactive Startup Accounting Loft Office
// Works both docked in Zone B (`Board | List | Office`) and as a draggable Picture-in-Picture window.
// - Working agents sit at the 6 Bullpen dual-monitor desks with typing indicator + live speech bubbles
// - Needs You (blocked) agents move to the glass-walled Partner REVIEW office waving a pulsing `!`
// - Done / Idle agents relax in the Espresso & Break Lounge with `✓` or `☕`

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  agents,
  spaces,
  panes,
  terminalRows,
  appHome,
  exec,
  hc,
  layout,
  theme,
  settings,
  props,
  run,
  notify,
  openOverlay,
  closeOverlay,
  shared,
  setShared,
  checking,
  window,
} from "herdr";

const OFFICE_THEMES = {
  concrete: {
    id: "concrete",
    label: "Concrete",
    image: "mods/cc-office/loft-concrete.jpg",
    backdrop: "#171a20",
    bullpen: [
      { x: 0.18, y: 0.48 },
      { x: 0.29, y: 0.48 },
      { x: 0.40, y: 0.48 },
      { x: 0.18, y: 0.79 },
      { x: 0.29, y: 0.79 },
      { x: 0.40, y: 0.79 },
    ],
    review: [
      { x: 0.81, y: 0.27 },
      { x: 0.72, y: 0.34 },
      { x: 0.88, y: 0.34 },
      { x: 0.81, y: 0.39 },
    ],
    lounge: [
      { x: 0.65, y: 0.75 },
      { x: 0.83, y: 0.75 },
      { x: 0.73, y: 0.82 },
      { x: 0.69, y: 0.66 },
    ],
  },
  neon: {
    id: "neon",
    label: "Neon",
    image: "mods/cc-office/loft-neon.jpg",
    backdrop: "#10131a",
    bullpen: [
      { x: 0.21, y: 0.47 },
      { x: 0.32, y: 0.47 },
      { x: 0.43, y: 0.47 },
      { x: 0.21, y: 0.76 },
      { x: 0.32, y: 0.76 },
      { x: 0.43, y: 0.76 },
    ],
    review: [
      { x: 0.74, y: 0.27 },
      { x: 0.66, y: 0.34 },
      { x: 0.82, y: 0.34 },
      { x: 0.74, y: 0.39 },
    ],
    lounge: [
      { x: 0.66, y: 0.74 },
      { x: 0.84, y: 0.75 },
      { x: 0.74, y: 0.82 },
      { x: 0.70, y: 0.65 },
    ],
  },
  walnut: {
    id: "walnut",
    label: "Walnut",
    image: "mods/cc-office/loft-bg.jpg",
    backdrop: "#1b1e24",
    bullpen: [
      { x: 0.22, y: 0.47 },
      { x: 0.33, y: 0.47 },
      { x: 0.44, y: 0.47 },
      { x: 0.22, y: 0.78 },
      { x: 0.33, y: 0.78 },
      { x: 0.44, y: 0.78 },
    ],
    review: [
      { x: 0.76, y: 0.26 },
      { x: 0.67, y: 0.33 },
      { x: 0.85, y: 0.33 },
      { x: 0.76, y: 0.38 },
    ],
    lounge: [
      { x: 0.64, y: 0.76 },
      { x: 0.80, y: 0.75 },
      { x: 0.73, y: 0.83 },
      { x: 0.72, y: 0.64 },
    ],
  },
};

const OFFICE_THEME_ORDER = ["concrete", "neon", "walnut"];
const PIP_SIZES = [
  { id: "s", label: "S", width: 480, height: 300 },
  { id: "m", label: "M", width: 720, height: 435 },
  { id: "l", label: "L", width: 920, height: 550 },
];

const SPRITES = [
  { id: "analyst-teal", label: "Analyst Teal", path: "mods/cc-office/sprites/analyst-teal.svg" },
  { id: "auditor-blue", label: "Auditor Blue", path: "mods/cc-office/sprites/auditor-blue.svg" },
  { id: "partner-amber", label: "Partner Amber", path: "mods/cc-office/sprites/partner-amber.svg" },
  { id: "engineer-violet", label: "Engineer Violet", path: "mods/cc-office/sprites/engineer-violet.svg" },
  { id: "cfo-crimson", label: "CFO Crimson", path: "mods/cc-office/sprites/cfo-crimson.svg" },
  { id: "quant-emerald", label: "Quant Emerald", path: "mods/cc-office/sprites/quant-emerald.svg" },
  { id: "founder-slate", label: "Founder Slate", path: "mods/cc-office/sprites/founder-slate.svg" },
  { id: "advisor-rose", label: "Advisor Rose", path: "mods/cc-office/sprites/advisor-rose.svg" },
];

const SPRITE_BY_ID = new Map(SPRITES.map((s) => [s.id, s]));

// Normalized (0..1) coordinates matched directly to mods/cc-office/loft-bg.jpg (16:9)
const BULLPEN_SEATS = [
  { x: 0.22, y: 0.47 },
  { x: 0.33, y: 0.47 },
  { x: 0.44, y: 0.47 },
  { x: 0.22, y: 0.78 },
  { x: 0.33, y: 0.78 },
  { x: 0.44, y: 0.78 },
];

const REVIEW_SPOTS = [
  { x: 0.76, y: 0.26 },
  { x: 0.67, y: 0.33 },
  { x: 0.85, y: 0.33 },
  { x: 0.76, y: 0.38 },
];

const LOUNGE_SPOTS = [
  { x: 0.64, y: 0.76 },
  { x: 0.80, y: 0.75 },
  { x: 0.73, y: 0.83 },
  { x: 0.72, y: 0.64 },
  { x: 0.86, y: 0.82 },
];

const NOISE_LINE = /^[\s─━═\-_=│┃┌┐└┘├┤┬┴┼╭╮╰╯•·>*$❯›%#]*$/;
const STATUS_FOOTER =
  /(?:^(?:esc to cancel|ctrl\+c|shift\+tab|press enter|type your message|bypass permissions|accept edits|auto\s*[·•]|\?\s*for shortcuts)|auto mode on\s*\(shift\+tab|Press up to edit queued messages|Navigate\s*[·•])/i;

function alpha(color, aa) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  if (color.length === 4) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}${aa}`;
  }
  return `${color.slice(0, 7)}${aa}`;
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < (s ?? "").length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function spriteInfoFor(address) {
  const custom = shared("cc.office.avatars");
  const chosen = custom && typeof custom === "object" ? SPRITE_BY_ID.get(custom[address]) : null;
  return chosen ?? SPRITES[hashStr(address) % SPRITES.length];
}

function spriteFor(address) {
  return spriteInfoFor(address).path;
}

function normalizePath(p) {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

function ctxTone(t, pct) {
  if (pct >= 85) return t.blocked ?? t.ansi1;
  if (pct >= 65) return t.working ?? t.ansi3;
  return t.done ?? t.ansi2;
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

const cleanTitle = (s) =>
  (s ?? "")
    .replace(
      /^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u,
      ""
    )
    .trim();

function agentLabel(a, tabMap, paneMap) {
  if (a.pane_name) return a.pane_name;
  const tab = tabMap.get(a.tab);
  const pane = paneMap.get(a.pane);
  const prog = a.program?.name ?? "";
  const raw = a.title || pane?.title || "";
  const live = cleanTitle(raw);
  const isPath = /^[~/]|^[A-Za-z]:[\\/]/.test(
    raw.replace(/^[^\p{L}\p{N}~/]+/u, "")
  );
  const telling =
    live &&
    live !== a.address &&
    live !== prog &&
    !isPath &&
    !live.includes("@") &&
    live.toLowerCase() !== (a.program?.key ?? "");
  if (tab?.named && tab.name !== prog) return tab.name;
  if (telling) return live;
  if (tab?.name && !/^\d+$/.test(tab.name)) return tab.name;
  return prog ? `${prog} · ${a.address}` : a.address;
}

function extractSpeech(lines) {
  if (!lines?.length) return "";
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (!line || NOISE_LINE.test(line) || STATUS_FOOTER.test(line)) continue;
    return line.length > 44 ? `${line.slice(0, 43)}…` : line;
  }
  return "";
}

function readAttachedSpeech(address) {
  try {
    const probe = terminalRows(address, 0, 1);
    if (!probe?.total) return null;
    const count = Math.min(16, probe.total);
    const slice = terminalRows(address, Math.max(0, probe.total - count), count);
    if (!slice?.rows) return null;
    const lines = slice.rows.map((r) =>
      (r.cells ?? []).map((c) => c.text || " ").join("").trimEnd()
    );
    return extractSpeech(lines);
  } catch {
    return null;
  }
}

function iconEl(program, size, color) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(color)
    : image(program.icon).size(size).flex_none();
}

const stop = (_e, cx) => cx.stop_propagation();

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export default class FirmOffice extends View {
  init(_props, cx) {
    this.isPip = Boolean(props()?.pip);
    this.isCorner = Boolean(props()?.corner);
    this.boxSize = this.isPip
      ? { width: 700, height: 394 }
      : { width: 1000, height: 260 };
    this.hovered = null;
    this.cornerHovered = false;
    this.speech = new Map(); // address -> { text, at }
    this.polling = false;
    this.byCwd = {};
    this.antigravitySessions = [];
    this.metricsLoading = false;
    this.sending = new Set();

    if (checking()) return;
    cx.timer.every(4000, (cx) => {
      if (window()?.visible === false) return;
      if (this.isCorner && shared("cc.office.corner") !== true) return;
      this.pollDetached(cx);
    });
    if (!this.isCorner && !this.isPip) {
      this.refreshMetrics(cx);
      cx.timer.every(12_000, (cx) => {
        if (window()?.visible === false) return;
        this.refreshMetrics(cx);
      });
    }
  }

  refreshMetrics(cx) {
    if (checking() || this.metricsLoading) return;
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
    this.metricsLoading = true;
    cx.spawn(async (cx) => {
      try {
        const res = await exec("node", [scriptPath, JSON.stringify(cwds)], {
          timeout: 15_000,
        });
        if (res.code === 0 && res.stdout.trim()) {
          const data = JSON.parse(res.stdout);
          if (data.ok) {
            this.byCwd = data.byCwd ?? {};
            this.antigravitySessions = Array.isArray(data.antigravity)
              ? data.antigravity
              : [];
          }
        }
      } catch {}
      finally {
        this.metricsLoading = false;
        cx.notify();
      }
    });
  }

  cycleAvatar(address) {
    const cur = spriteInfoFor(address);
    const idx = SPRITES.findIndex((s) => s.id === cur.id);
    const next = SPRITES[(idx + 1) % SPRITES.length];
    const prevMap = shared("cc.office.avatars");
    const nextMap = prevMap && typeof prevMap === "object" ? { ...prevMap } : {};
    nextMap[address] = next.id;
    setShared("cc.office.avatars", nextMap);
  }

  sendCompact(agent, cx) {
    const key = agent.address;
    if (this.sending.has(key)) return;
    this.sending.add(key);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await hc(["send", agent.address, "/compact"]);
        if (res.code !== 0) throw new Error(res.stderr || res.stdout || "hc send failed");
        notify({
          title: "Sent /compact",
          body: `${agent.pane_name || agent.program?.name || "Agent"} (${agent.address})`,
          level: "success",
        });
      } catch (err) {
        notify({
          title: "Failed to send /compact",
          body: String(err?.message ?? err),
          level: "error",
        });
      } finally {
        this.sending.delete(key);
        cx.notify();
      }
    });
  }

  isCornerVisible() {
    return shared("cc.office.corner") === true;
  }

  toggleCorner() {
    setShared("cc.office.corner", !this.isCornerVisible());
  }

  pollDetached(cx) {
    if (this.polling) return;
    const list = agents();
    const now = Date.now();
    const targets = list.filter((a) => {
      const live = readAttachedSpeech(a.address);
      if (live !== null) {
        if (live) this.speech.set(a.address, { text: live, at: now });
        return false;
      }
      const prev = this.speech.get(a.address);
      return !prev || now - prev.at > 5000;
    });
    if (!targets.length) return;
    this.polling = true;
    cx.spawn(async (cx) => {
      try {
        for (const a of targets.slice(0, 6)) {
          const res = await hc(["read", a.address, "--lines", "16"]);
          if (res.code !== 0) continue;
          const text = extractSpeech((res.stdout ?? "").split(/\r?\n/));
          this.speech.set(a.address, { text, at: Date.now() });
        }
      } catch {}
      finally {
        this.polling = false;
        cx.notify();
      }
    });
  }

  openAgentMenu(a, label) {
    openOverlay({
      mod: "cc-rail",
      kind: "popup",
      width: 214,
      height: 218,
      props: {
        agentMenu: true,
        address: a.address,
        pane: a.pane,
        tab: a.tab,
        currentName: a.pane_name || label,
        pinned: Boolean(a.pinned),
      },
    });
  }

  officeTheme() {
    const k = shared("cc.office.theme");
    return OFFICE_THEMES[k] ?? OFFICE_THEMES.concrete;
  }

  renderThemePicker(t, cur) {
    return h_flex()
      .p(2)
      .gap(2)
      .rounded(5)
      .bg(t.chrome)
      .border(1)
      .border_color(t.border)
      .children(
        OFFICE_THEME_ORDER.map((id) => {
          const item = OFFICE_THEMES[id];
          const on = cur.id === id;
          return h_flex()
            .id(`cc-off-theme-${id}`)
            .h(18)
            .px(6)
            .items_center()
            .rounded(4)
            .text_size(10)
            .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_semibold())
            .when(!on, (el) =>
              el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
            )
            .cursor_pointer()
            .on_mouse_down("left", stop)
            .on_click(() => setShared("cc.office.theme", id))
            .child(item.label);
        })
      );
  }

  isBigMode() {
    return !this.isPip && shared("cc.office.big") === true;
  }

  toggleBigMode() {
    const next = !this.isBigMode();
    setShared("cc.office.big", next);
    if (next) {
      run("layout.show", { id: "board" });
      run("layout.select", { stack: "board", child: "view-office" });
      run("layout.hide", { id: "inspector" });
      run("layout.resize", { id: "board", weight: 7 });
      run("layout.resize", { id: "terminals", weight: 3 });
    } else {
      run("layout.resize", { id: "board", weight: 2 });
      run("layout.resize", { id: "terminals", weight: 3 });
    }
  }

  openPipWindow(sizeSpec = PIP_SIZES[1]) {
    if (!this.isPip) {
      if (this.isBigMode()) {
        setShared("cc.office.big", false);
        run("layout.resize", { id: "board", weight: 2 });
        run("layout.resize", { id: "terminals", weight: 3 });
      }
      // Avoid showing two copies of the Office at once when popping out
      run("layout.select", { stack: "board", child: "view-board" });
    }
    openOverlay({
      mod: "cc-office",
      kind: "window",
      key: "cc-office-pip",
      keep: true,
      width: sizeSpec.width,
      height: sizeSpec.height,
      props: { pip: true, pipSize: sizeSpec.id },
    });
  }

  renderPipSizePicker(t) {
    const cur = props()?.pipSize ?? "m";
    return h_flex()
      .p(2)
      .gap(2)
      .rounded(5)
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .children(
        PIP_SIZES.map((sz) => {
          const on = cur === sz.id;
          return h_flex()
            .id(`cc-pip-sz-${sz.id}`)
            .h(18)
            .px(5)
            .items_center()
            .rounded(4)
            .text_size(9.5)
            .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_semibold())
            .when(!on, (el) =>
              el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
            )
            .cursor_pointer()
            .tooltip(`Resize PiP (${sz.width}×${sz.height})`)
            .on_mouse_down("left", stop)
            .on_click(() => this.openPipWindow(sz))
            .child(sz.label);
        })
      );
  }

  renderHeader(t, counts, curTheme) {
    if (this.isPip) {
      return h_flex()
        .h(30)
        .flex_none()
        .px(10)
        .gap(8)
        .items_center()
        .justify_between()
        .bg(t.chrome)
        .border_b(1)
        .border_color(t.border)
        .child(
          h_flex()
            .gap(8)
            .items_center()
            .child(
              div()
                .text_size(11.5)
                .font_semibold()
                .text_color(t.foreground)
                .child("The Firm · Live Office")
            )
            .child(
              div()
                .text_size(10.5)
                .text_color(t.dim)
                .child(
                  `${counts.working} Bullpen · ${counts.blocked} Review · ${counts.lounge} Lounge`
                )
            )
        )
        .child(
          h_flex()
            .gap(6)
            .items_center()
            .child(this.renderPipSizePicker(t))
            .child(this.renderThemePicker(t, curTheme))
            .child(
              h_flex()
                .id("cc-office-pip-close")
                .size(20)
                .items_center()
                .justify_center()
                .rounded(4)
                .text_color(t.dim)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .cursor_pointer()
                .on_mouse_down("left", stop)
                .on_click(() => closeOverlay(props().overlay))
                .child(svg("mods/workspace-chrome/x.svg").size(12))
            )
        );
    }

    const viewBtn = (id, label) => {
      const on = id === "office";
      return h_flex()
        .id(`cc-off-view-${id}`)
        .h(20)
        .px(8)
        .items_center()
        .rounded(4)
        .text_size(11)
        .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
        .when(!on, (el) =>
          el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        )
        .cursor_pointer()
        .on_click(() => {
          if (id === "office") return;
          if (this.isBigMode()) {
            setShared("cc.office.big", false);
            run("layout.resize", { id: "board", weight: 2 });
            run("layout.resize", { id: "terminals", weight: 3 });
          }
          setShared("cc.board.view", id);
          run("layout.select", { stack: "board", child: "view-board" });
        })
        .child(label);
    };

    return h_flex()
      .h(28)
      .flex_none()
      .px(8)
      .gap(8)
      .items_center()
      .justify_between()
      .bg(t.surface)
      .border_b(1)
      .border_color(t.border)
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(
            h_flex()
              .h(20)
              .px(7)
              .gap(5)
              .flex_none()
              .items_center()
              .rounded(2)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .text_size(9.5)
              .font_semibold()
              .text_color(t.foreground)
              .child("THE FIRM")
              .child(div().w(7).h(3).rounded(1).bg(t.accent))
          )
          .child(
            div()
              .text_size(9.5)
              .text_color(t.dim)
              .child(
                `${counts.working} BULLPEN · ${counts.blocked} PARTNER REVIEW · ${counts.lounge} LOUNGE`
              )
          )
      )
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(this.renderThemePicker(t, curTheme))
          .child(
            h_flex()
              .id("cc-office-big-toggle")
              .h(22)
              .px(8)
              .gap(4)
              .items_center()
              .rounded(5)
              .bg(this.isBigMode() ? alpha(t.accent, "28") : t.chrome)
              .border(1)
              .border_color(this.isBigMode() ? t.accent : t.border)
              .text_size(10.5)
              .font_medium()
              .text_color(this.isBigMode() ? t.accent : t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip(
                this.isBigMode()
                  ? "Restore 40/60 split with Floor Roster"
                  : "Expand into 70/30 Big Office hero view"
              )
              .on_click(() => this.toggleBigMode())
              .child(this.isBigMode() ? "Compact ⤡" : "Big Office ⤢")
          )
          .child(
            h_flex()
              .id("cc-office-corner-toggle")
              .h(22)
              .px(8)
              .gap(4)
              .items_center()
              .rounded(5)
              .bg(this.isCornerVisible() ? alpha(t.accent, "28") : t.chrome)
              .border(1)
              .border_color(this.isCornerVisible() ? t.accent : t.border)
              .text_size(10.5)
              .font_medium()
              .text_color(this.isCornerVisible() ? t.accent : t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Show/hide bottom-right Corner PiP office over terminals")
              .on_click(() => this.toggleCorner())
              .child(this.isCornerVisible() ? "Corner On" : "Corner PiP")
          )
          .child(
            h_flex()
              .id("cc-office-popout")
              .h(22)
              .px(8)
              .gap(4)
              .items_center()
              .rounded(5)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .text_size(10.5)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Pop out to floating PiP window (switches Zone B back to Board/List)")
              .on_click(() => this.openPipWindow(PIP_SIZES[1]))
              .child("Pop out PiP ↗")
          )
      );
  }

  renderRosterPanel(t, placed, counts, now, paneMap, spaceMap) {
    const zoneTag = (status) => {
      if (status === "blocked") return { text: "Partner Review", col: t.blocked };
      if (status === "working") return { text: "Bullpen", col: t.working };
      if (status === "done") return { text: "Lounge · Done", col: t.done };
      return { text: "Espresso Lounge", col: t.dim };
    };

    const formatAge = (since) => {
      if (!since) return "";
      const sec = Math.max(0, Math.floor((now - since) / 1000));
      if (sec < 60) return `${Math.max(1, sec)}s`;
      const min = Math.floor(sec / 60);
      if (min < 60) return `${min}m`;
      return `${Math.floor(min / 60)}h`;
    };

    const ordered = [...placed].sort((a, b) => {
      const rank = { blocked: 3, working: 2, done: 1, idle: 0 };
      return (rank[b.agent.status] ?? 0) - (rank[a.agent.status] ?? 0) || b.agent.seq - a.agent.seq;
    });

    const statPill = (label, count, col) =>
      h_flex()
        .px(6)
        .h(18)
        .gap(4)
        .items_center()
        .rounded(4)
        .bg(alpha(col, "1c"))
        .text_size(10)
        .child(div().size(5).rounded_full().bg(col))
        .child(div().text_color(col).font_semibold().child(`${count} ${label}`));

    let agyCounter = 0;

    return v_flex()
      .id("cc-office-roster")
      .flex_1()
      .min_w(240)
      .h_full()
      .min_h(0)
      .bg(t.surface)
      .border_l(1)
      .border_color(t.border)
      .child(
        h_flex()
          .h(30)
          .flex_none()
          .px(10)
          .gap(6)
          .items_center()
          .justify_between()
          .bg(t.chrome)
          .border_b(1)
          .border_color(t.border)
          .child(
            div()
              .text_size(10.5)
              .font_semibold()
              .text_color(t.muted)
              .child("FLOOR ROSTER & FEED")
          )
          .child(
            h_flex()
              .gap(4)
              .items_center()
              .child(statPill("Bullpen", counts.working, t.working))
              .when(counts.blocked > 0, (el) =>
                el.child(statPill("Review", counts.blocked, t.blocked))
              )
              .child(statPill("Lounge", counts.lounge, t.done))
          )
      )
      .child(
        v_flex()
          .id("cc-office-roster-list")
          .flex_1()
          .min_h(0)
          .p(8)
          .gap(6)
          .overflow_y_scrollbar()
          .mode("hover")
          .when(ordered.length === 0, (el) =>
            el.child(
              div()
                .p(8)
                .text_size(11.5)
                .text_color(t.dim)
                .child("The floor is quiet. Click + New Agent to seat someone in the Bullpen.")
            )
          )
          .children(
            ordered.map(({ agent, label, speechText }) => {
              const zone = zoneTag(agent.status);
              const age = formatAge(agent.since);
              const progPic = iconEl(agent.program, 12, agent.focused ? t.foreground : t.muted);
              const spriteInfo = spriteInfoFor(agent.address);
              const pane = paneMap.get(agent.pane);
              const space = spaceMap.get(agent.space);
              const cwd = normalizePath(pane?.cwd);
              const key = (agent.program?.key ?? agent.app ?? "").toLowerCase();
              const isAgy = key.includes("antigravity") || key === "agy" || key.includes("gemini");
              const agyIdx = isAgy ? agyCounter++ : -1;
              const logData = key.includes("codex")
                ? this.byCwd[`codex:${cwd}`] ?? null
                : key.includes("claude")
                ? this.byCwd[`claude:${cwd}`] ?? null
                : isAgy
                ? this.antigravitySessions[agyIdx] ?? null
                : null;
              const liveScrape = scrapeTerminalMeta(agent.address);
              const ctxPct = logData?.lastTurn?.contextPct ?? liveScrape?.contextPct ?? null;
              const hitPct = logData?.session?.cacheHitPct ?? null;
              const modelName =
                liveScrape?.model || logData?.model || agent.program?.name || "Agent";
              const spaceTag = space?.branch
                ? `${space.name || "Space"} · ${space.branch}`
                : agent.space_name || space?.name || "";
              const compacting = this.sending.has(agent.address);

              return h_flex()
                .id(`cc-roster-${agent.address}`)
                .flex_none()
                .p(7)
                .gap(8)
                .items_center()
                .rounded(6)
                .bg(agent.focused ? t.selected : t.chrome)
                .border(1)
                .border_color(agent.focused ? t.accent : t.border)
                .hover((s) => s.bg(t.hover).border_color(zone.col))
                .cursor_pointer()
                .on_click(() => run("pane.focus", { pane: agent.pane }))
                .on_mouse_down("right", (_e, cx) => {
                  cx.stop_propagation();
                  this.openAgentMenu(agent, label);
                })
                .child(
                  v_flex()
                    .id(`cc-roster-av-${agent.address}`)
                    .w(36)
                    .h(38)
                    .flex_none()
                    .rounded(6)
                    .bg(t.background)
                    .border(1)
                    .border_color(alpha(zone.col, "66"))
                    .hover((s) => s.border_color(t.accent).bg(t.raised))
                    .items_center()
                    .justify_center()
                    .gap(1)
                    .cursor_pointer()
                    .tooltip(`Look: ${spriteInfo.label} · Click to cycle coworker style (8 styles)`)
                    .on_mouse_down("left", stop)
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      this.cycleAvatar(agent.address);
                    })
                    .child(image(spriteInfo.path).size(24))
                    .child(
                      div()
                        .text_size(7.5)
                        .text_color(t.dim)
                        .truncate()
                        .max_w(32)
                        .child("style")
                    )
                )
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .gap(3)
                    .child(
                      h_flex()
                        .items_center()
                        .gap(6)
                        .when(Boolean(progPic), (r) => r.child(progPic))
                        .child(
                          div()
                            .flex_1()
                            .min_w(0)
                            .truncate()
                            .text_size(11.5)
                            .font_semibold()
                            .text_color(t.foreground)
                            .child(label)
                        )
                        .child(
                          div()
                            .flex_none()
                            .px(5)
                            .h(16)
                            .flex()
                            .items_center()
                            .rounded(4)
                            .bg(alpha(zone.col, "20"))
                            .text_size(9.5)
                            .font_semibold()
                            .text_color(zone.col)
                            .child(zone.text)
                        )
                        .when(Boolean(age), (r) =>
                          r.child(
                            div()
                              .flex_none()
                              .text_size(10)
                              .text_color(t.dim)
                              .child(age)
                          )
                        )
                    )
                    .child(
                      div()
                        .truncate()
                        .text_size(10.5)
                        .text_color(t.muted)
                        .child(
                          speechText ||
                            spaceTag ||
                            `${agent.space_name || "Space"} · ${agent.address}`
                        )
                    )
                    .child(
                      h_flex()
                        .items_center()
                        .gap(6)
                        .child(
                          div()
                            .px(5)
                            .h(15)
                            .flex()
                            .items_center()
                            .rounded(3)
                            .bg(t.surface)
                            .border(1)
                            .border_color(t.border)
                            .text_size(9)
                            .text_color(t.muted)
                            .max_w(116)
                            .truncate()
                            .child(modelName)
                        )
                        .when(Number.isFinite(ctxPct), (r) => {
                          const tone = ctxTone(t, ctxPct);
                          return r.child(
                            h_flex()
                              .gap(4)
                              .items_center()
                              .tooltip(`Context window: ${ctxPct}%`)
                              .child(
                                div()
                                  .w(44)
                                  .h(5)
                                  .rounded(2.5)
                                  .bg(t.raised)
                                  .overflow_hidden()
                                  .child(
                                    div()
                                      .h_full()
                                      .w(`${Math.max(ctxPct > 0 ? 6 : 0, Math.min(100, ctxPct))}%`)
                                      .rounded(2.5)
                                      .bg(tone)
                                  )
                              )
                              .child(
                                div()
                                  .text_size(9.5)
                                  .font_semibold()
                                  .text_color(tone)
                                  .child(`${ctxPct}%`)
                              )
                          );
                        })
                        .when(Number.isFinite(hitPct), (r) =>
                          r.child(
                            div()
                              .text_size(9)
                              .text_color(t.dim)
                              .child(`${hitPct}% hit`)
                          )
                        )
                        .when(Boolean(spaceTag), (r) =>
                          r.child(
                            div()
                              .flex_1()
                              .min_w(0)
                              .truncate()
                              .text_size(9)
                              .text_color(t.dim)
                              .child(spaceTag)
                          )
                        )
                        .when(!spaceTag, (r) => r.child(div().flex_1()))
                        .child(
                          h_flex()
                            .id(`cc-roster-compact-${agent.address}`)
                            .h(16)
                            .px(5)
                            .flex_none()
                            .items_center()
                            .rounded(3)
                            .bg(t.raised)
                            .text_size(9)
                            .font_medium()
                            .text_color(t.muted)
                            .hover((s) => s.bg(t.hover).text_color(t.foreground))
                            .cursor_pointer()
                            .tooltip(`Send /compact to ${label}`)
                            .on_mouse_down("left", stop)
                            .on_click((_e, cx) => {
                              cx.stop_propagation();
                              this.sendCompact(agent, cx);
                            })
                            .child(compacting ? "…" : "/compact")
                        )
                    )
                )
                .child(
                  h_flex()
                    .id(`cc-roster-menu-${agent.address}`)
                    .size(22)
                    .flex_none()
                    .items_center()
                    .justify_center()
                    .rounded(4)
                    .text_size(12)
                    .font_bold()
                    .text_color(t.dim)
                    .hover((s) => s.bg(t.raised).text_color(t.foreground))
                    .tooltip("Terminal actions")
                    .on_mouse_down("left", stop)
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      this.openAgentMenu(agent, label);
                    })
                    .child("⋮")
                );
            })
          )
      )
      .child(
        h_flex()
          .h(28)
          .flex_none()
          .px(8)
          .items_center()
          .justify_between()
          .bg(t.chrome)
          .border_t(1)
          .border_color(t.border)
          .child(
            div()
              .text_size(10)
              .text_color(t.dim)
              .child("Click avatar to change style · Click row to focus")
          )
          .child(
            h_flex()
              .id("cc-roster-new-agent")
              .h(20)
              .px(7)
              .gap(4)
              .items_center()
              .rounded(4)
              .bg(alpha(t.accent, "22"))
              .text_size(10)
              .font_semibold()
              .text_color(t.accent)
              .hover((s) => s.bg(alpha(t.accent, "38")))
              .cursor_pointer()
              .on_click(() =>
                openOverlay({
                  mod: "cc-new-menu",
                  kind: "popup",
                  width: 264,
                  height: 536,
                  props: { machine: "" },
                })
              )
              .child("+ New Agent")
          )
      );
  }

  renderCornerMini(t, placed, counts, curTheme) {
    if (!this.isCornerVisible()) return div();
    const w = 340;
    const h = 192; // exact 16:9 full-bleed inside Herdr's own floating frame

    const pill = (dotCol, text) =>
      h_flex()
        .h(20)
        .px(8)
        .gap(5)
        .items_center()
        .rounded(10)
        .bg("#121621d9")
        .border(1)
        .border_color("#ffffff1f")
        .text_size(10)
        .font_semibold()
        .text_color("#f1f5f9")
        .child(div().size(6).rounded_full().bg(dotCol))
        .child(text);

    return div()
      .id("cc-office-corner-root")
      .relative()
      .w(w)
      .h(h)
      .rounded(6)
      .overflow_hidden()
      .bg(curTheme.backdrop)
      .on_mouse_down("left", stop)
      .on_hover((over, cx) => {
        this.cornerHovered = over;
        cx.notify();
      })
      .child(image(curTheme.image).size_full())
      // Translucent floating status pills overlaid at top-center (cozy-office preview style)
      .child(
        h_flex()
          .absolute()
          .top(8)
          .left(0)
          .right(0)
          .justify_center()
          .gap(6)
          .child(pill(t.working, `Working ${counts.working}`))
          .child(pill(t.blocked, `Needs you ${counts.blocked}`))
          .child(pill(t.done, `Done ${counts.lounge}`))
      )
      // Subtle hover-only close button in top-right corner
      .when(this.cornerHovered, (el) =>
        el.child(
          h_flex()
            .id("cc-corner-close")
            .absolute()
            .top(7)
            .right(7)
            .size(18)
            .items_center()
            .justify_center()
            .rounded(9)
            .bg("#0f131ce6")
            .border(1)
            .border_color("#ffffff22")
            .text_color("#cbd5e1")
            .hover((s) => s.bg("#1e293b").text_color("#ffffff"))
            .cursor_pointer()
            .tooltip("Hide Corner Office")
            .on_mouse_down("left", stop)
            .on_click(() => setShared("cc.office.corner", false))
            .child(svg("mods/workspace-chrome/x.svg").size(10))
        )
      )
      .children(
        placed.map((item) => this.renderAgentSprite(t, item, w, h, true))
      );
  }

  renderAgentSprite(t, item, canvasW, canvasH, mini = false) {
    const { agent, label, spot, speechText } = item;
    const isHovered = this.hovered === agent.address;
    const scale = mini ? 0.54 : Math.max(0.62, Math.min(1.15, canvasW / 680));
    const spritePx = mini ? 18 : Math.round(32 * scale);
    const wrapW = mini ? 76 : Math.round(136 * scale);
    const left = Math.max(
      2,
      Math.min(canvasW - wrapW - 2, Math.round(spot.x * canvasW - wrapW / 2))
    );
    const top = Math.max(
      2,
      Math.min(
        canvasH - spritePx - (mini ? 16 : 24),
        Math.round(spot.y * canvasH - spritePx / 2 - (mini ? 8 : 14))
      )
    );

    const statusCol =
      agent.status === "blocked"
        ? t.blocked
        : agent.status === "working"
        ? t.working
        : agent.status === "done"
        ? t.done
        : t.dim;

    const showBubble =
      Boolean(speechText) &&
      (mini ? isHovered || agent.status === "blocked" : isHovered || agent.status === "working" || agent.status === "blocked");
    const progPic = iconEl(agent.program, mini ? 8 : 10, "#ffffff");

    return v_flex()
      .id(`cc-off-agent-${agent.address}`)
      .absolute()
      .left(left)
      .top(top)
      .w(wrapW)
      .items_center()
      .gap(2)
      .cursor_pointer()
      .tooltip(
        `${label} (${agent.space_name || "Space"}) · ${agent.status}${
          speechText ? `\n${speechText}` : ""
        }\nClick to focus · Right-click for actions`
      )
      .on_mouse_down("left", stop)
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.openAgentMenu(agent, label);
      })
      .on_hover((over, cx) => {
        if (over) this.hovered = agent.address;
        else if (this.hovered === agent.address) this.hovered = null;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane: agent.pane }))
      // Floating speech bubble or status callout
      .when(showBubble, (el) =>
        el.child(
          div()
            .max_w(wrapW)
            .px(5)
            .py(2)
            .rounded(5)
            .bg("#12151ce6")
            .border(1)
            .border_color(agent.status === "blocked" ? t.blocked : alpha(t.border, "cc"))
            .text_size(9.5)
            .text_color("#f1f5f9")
            .truncate()
            .child(speechText)
        )
      )
      // Character sprite + status badge
      .child(
        div()
          .relative()
          .size(spritePx)
          .flex_none()
          .child(image(spriteFor(agent.address)).size(spritePx))
          .when(agent.status === "blocked", (el) =>
            el.child(
              h_flex()
                .absolute()
                .top(-5)
                .right(-8)
                .h(14)
                .px(4)
                .items_center()
                .justify_center()
                .rounded(7)
                .bg(t.blocked)
                .text_size(9)
                .font_bold()
                .text_color("#ffffff")
                .loop("opacity", { from: 0.45, to: 1, period: 900 })
                .child("!")
            )
          )
          .when(agent.status === "working", (el) =>
            el.child(
              h_flex()
                .absolute()
                .top(-5)
                .right(-10)
                .h(13)
                .px(4)
                .items_center()
                .justify_center()
                .rounded(6)
                .bg("#0f172ae6")
                .border(1)
                .border_color(t.working)
                .text_size(8.5)
                .font_semibold()
                .text_color(t.working)
                .frames(["·", "··", "···"], 280)
            )
          )
          .when(agent.status === "done", (el) =>
            el.child(
              h_flex()
                .absolute()
                .top(-4)
                .right(-6)
                .size(14)
                .items_center()
                .justify_center()
                .rounded_full()
                .bg(t.done)
                .text_size(9)
                .font_bold()
                .text_color("#0b1117")
                .child("✓")
            )
          )
      )
      // Nameplate pill
      .child(
        h_flex()
          .max_w(wrapW)
          .h(17)
          .px(5)
          .gap(4)
          .items_center()
          .rounded(4)
          .bg(agent.focused ? t.accent : "#11141be8")
          .border(1)
          .border_color(agent.focused ? "#ffffff66" : statusCol)
          .when(Boolean(progPic), (row) => row.child(progPic))
          .child(
            div()
              .min_w(0)
              .truncate()
              .text_size(9.5)
              .font_semibold()
              .text_color("#ffffff")
              .child(label)
          )
      );
  }

  renderActivityTicker(t, placed) {
    if (!placed.length) return null;
    const rank = { blocked: 3, working: 2, done: 1, idle: 0 };
    const top = [...placed]
      .sort((a, b) => (rank[b.agent.status] ?? 0) - (rank[a.agent.status] ?? 0))
      .slice(0, 4);

    return v_flex()
      .absolute()
      .left(12)
      .top(10)
      .max_w(460)
      .gap(3)
      .children(
        top.map(({ agent, label, speechText }) => {
          const zone =
            agent.status === "blocked"
              ? { name: "Partner Review", col: t.blocked }
              : agent.status === "working"
              ? { name: "Bullpen", col: t.working }
              : { name: "Espresso Lounge", col: t.done };
          const summary =
            speechText ||
            (agent.status === "blocked"
              ? "awaiting partner sign-off"
              : agent.status === "working"
              ? "actively working"
              : "resting in the lounge");
          return h_flex()
            .id(`cc-tick-${agent.address}`)
            .px(7)
            .py(3)
            .gap(5)
            .items_center()
            .rounded(4)
            .bg("#0c0f15cc")
            .border(1)
            .border_color("#ffffff14")
            .hover((s) => s.bg("#141923ee").border_color(zone.col))
            .cursor_pointer()
            .on_mouse_down("left", stop)
            .on_click(() => run("pane.focus", { pane: agent.pane }))
            .child(
              div()
                .flex_none()
                .text_size(10)
                .font_semibold()
                .text_color(zone.col)
                .child(`[${zone.name}]`)
            )
            .child(
              div()
                .flex_none()
                .text_size(10)
                .font_semibold()
                .text_color("#f1f5f9")
                .child(label)
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(10)
                .text_color("#cbd5e1")
                .child(`— ${summary}`)
            );
        })
      );
  }

  render() {
    const t = theme();
    const spaceList = spaces();
    const paneList = panes();
    const agentList = agents();

    const tabMap = new Map();
    const spaceMap = new Map();
    for (const s of spaceList) {
      spaceMap.set(s.id, s);
      for (const tab of s.tabs ?? []) tabMap.set(tab.id, tab);
    }
    const paneMap = new Map(paneList.map((p) => [p.pane, p]));

    // Sync attached speeches fast
    const now = Date.now();
    for (const a of agentList) {
      const live = readAttachedSpeech(a.address);
      if (live) this.speech.set(a.address, { text: live, at: now });
    }

    const working = agentList.filter((a) => a.status === "working");
    const blocked = agentList.filter((a) => a.status === "blocked");
    const lounge = agentList.filter(
      (a) => a.status !== "working" && a.status !== "blocked"
    );

    const bigMode = this.isBigMode();
    const curTheme = this.officeTheme();

    const placed = [];
    working.forEach((a, i) => {
      const spot = curTheme.bullpen[i % curTheme.bullpen.length];
      placed.push({
        agent: a,
        label: agentLabel(a, tabMap, paneMap),
        spot,
        speechText: this.speech.get(a.address)?.text || "",
      });
    });
    blocked.forEach((a, i) => {
      const spot = curTheme.review[i % curTheme.review.length];
      placed.push({
        agent: a,
        label: agentLabel(a, tabMap, paneMap),
        spot,
        speechText: this.speech.get(a.address)?.text || "Needs sign-off",
      });
    });
    lounge.forEach((a, i) => {
      const spot = curTheme.lounge[i % curTheme.lounge.length];
      placed.push({
        agent: a,
        label: agentLabel(a, tabMap, paneMap),
        spot,
        speechText: this.speech.get(a.address)?.text || "",
      });
    });

    const zoom = settings().zoom || 1;
    const availW = Math.max(240, this.boxSize.width);
    const availH = Math.max(120, this.boxSize.height);
    const ratio = 16 / 9;
    const counts = {
      working: working.length,
      blocked: blocked.length,
      lounge: lounge.length,
    };

    if (this.isCorner) {
      return this.renderCornerMini(t, placed, counts, curTheme);
    }

    const showRoster = !this.isPip && !bigMode && availW - Math.round(availH * ratio) >= 220;
    const stageW = showRoster ? Math.min(Math.round(availH * ratio), Math.round(availW * 0.56)) : availW;
    const stageH = availH;

    // Cover scaling in Big Office mode -> 100% edge-to-edge with zero dark side bars;
    // Contain scaling in Roster split & PiP modes -> full top-down loft cleanly framed.
    let canvasW;
    let canvasH;
    if (bigMode) {
      canvasW = stageW;
      canvasH = Math.round(canvasW / ratio);
      if (canvasH < stageH) {
        canvasH = stageH;
        canvasW = Math.round(canvasH * ratio);
      }
    } else {
      canvasH = stageH;
      canvasW = Math.round(canvasH * ratio);
      if (canvasW > stageW) {
        canvasW = stageW;
        canvasH = Math.round(canvasW / ratio);
      }
    }
    const offsetX = Math.round((stageW - canvasW) / 2);
    const offsetY = Math.round((stageH - canvasH) / 2);

    const floorCanvas = div()
      .relative()
      .w(stageW)
      .h(stageH)
      .flex_none()
      .overflow_hidden()
      .child(
        div()
          .absolute()
          .left(offsetX)
          .top(offsetY)
          .w(canvasW)
          .h(canvasH)
          .child(image(curTheme.image).size_full())
          .when(!bigMode, (el) =>
            el
              .child(
                div()
                  .absolute()
                  .left(Math.round(canvasW * 0.08))
                  .top(Math.round(canvasH * 0.11))
                  .px(5)
                  .py(1)
                  .rounded(4)
                  .bg("#0f1218b8")
                  .text_size(9)
                  .font_semibold()
                  .text_color("#cbd5e1")
                  .child(`THE BULLPEN · ${working.length}`)
              )
              .child(
                div()
                  .absolute()
                  .left(Math.round(canvasW * 0.61))
                  .top(Math.round(canvasH * 0.60))
                  .px(5)
                  .py(1)
                  .rounded(4)
                  .bg("#0f1218b8")
                  .text_size(9)
                  .font_semibold()
                  .text_color("#cbd5e1")
                  .child(`ESPRESSO LOUNGE · ${lounge.length}`)
              )
          )
          .children(
            placed.map((item) => this.renderAgentSprite(t, item, canvasW, canvasH))
          )
      );

    return v_flex()
      .id(this.isPip ? "cc-office-pip-root" : "cc-office-docked-root")
      .size_full()
      .min_h(0)
      .bg(curTheme.backdrop)
      .child(this.renderHeader(t, counts, curTheme))
      .child(
        h_flex()
          .id(this.isPip ? "cc-office-pip-stage" : "cc-office-docked-stage")
          .relative()
          .flex_1()
          .min_h(0)
          .w_full()
          .items_center()
          .when(!showRoster, (el) => el.justify_center())
          .bg(curTheme.backdrop)
          .on_size_change((sz, cx) => {
            const w = Math.round(sz.width / zoom);
            const h = Math.round(sz.height / zoom);
            if (Math.abs(w - this.boxSize.width) > 2 || Math.abs(h - this.boxSize.height) > 2) {
              this.boxSize = { width: w, height: h };
              cx.notify();
            }
          })
          .child(floorCanvas)
          .when(bigMode, (el) => {
            const ticker = this.renderActivityTicker(t, placed);
            return ticker ? el.child(ticker) : el;
          })
          .when(showRoster, (el) =>
            el.child(this.renderRosterPanel(t, placed, counts, now, paneMap, spaceMap))
          )
      );
  }
}
