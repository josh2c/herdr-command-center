// Command Center Zone A: Left Rail (Milestone 4 Polish)
// - Permanently pinned "NEEDS YOU" section with colored letter avatars + mini agent badges
// - Inline "Jump to a terminal..." live filter + inline "+ New Space" prompt
// - Multi-machine headers (with online/offline status & per-machine +) when remote machines exist
// - Project/repo-grouped Spaces tree with colored letter tiles, clickable mini-tab pills,
//   hover ⋮ menu button, and active agents/sub-agents nested directly underneath
// - Footer with machine switcher, Dark/Light theme toggle, and Settings

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import {
  agents,
  spaces,
  panes,
  terminals,
  focused,
  theme,
  themes,
  settings,
  shared,
  setShared,
  props,
  appHome,
  readTextFile,
  writeTextFile,
  run,
  hc,
  openOverlay,
  closeOverlay,
  notify,
  setAgentOrder,
  layoutOptions,
  checking,
  window,
  updates,
} from "herdr";
import { RepoTracker, spaceCwd, parentFolderName } from "./git.js";

const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const urgency = (status) => RANK[status] ?? 0;

// Strong avatar tile colors (high contrast in both Light and Dark themes)
const AVATAR_PALETTE = [
  "#1b8a7e", // teal
  "#3f74d9", // blue
  "#c8653a", // warm orange
  "#7461e0", // indigo
  "#2f8f55", // green
  "#c24f84", // rose
];

const STRONG_BY_ANSI = {
  ansi6: "#1b8a7e",
  ansi4: "#3f74d9",
  ansi3: "#c8653a",
  ansi5: "#7461e0",
  ansi2: "#2f8f55",
  ansi1: "#c24f84",
};

const EMOJI_LEAD =
  /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)/u;

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < (s ?? "").length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

function alpha(color, aa) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  if (color.length === 4) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}${aa}`;
  }
  return `${color.slice(0, 7)}${aa}`;
}

function spaceAvatarColor(spaceId, spaceName) {
  const custom = shared("space.colors")?.[spaceId];
  if (typeof custom === "string") {
    if (STRONG_BY_ANSI[custom]) return STRONG_BY_ANSI[custom];
    if (/^#[0-9a-f]{6}$/i.test(custom)) return custom;
  }
  const idx = hashString(spaceId || spaceName) % AVATAR_PALETTE.length;
  return AVATAR_PALETTE[idx];
}

function spaceAvatarGlyph(name) {
  const s = (name ?? "").trim();
  if (!s) return "?";
  const em = EMOJI_LEAD.exec(s);
  if (em) return em[0];
  return [...s][0].toUpperCase();
}

const cleanTitle = (s) =>
  (s ?? "")
    .replace(
      /^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u,
      ""
    )
    .trim();

function agentTaskLabel(agent, tabMap, paneMap) {
  if (agent.pane_name) return agent.pane_name;
  const tab = tabMap.get(agent.tab);
  const pane = paneMap.get(agent.pane);
  const prog = agent.program?.name ?? "";
  const rawTitle = agent.title || pane?.title || "";
  const live = cleanTitle(rawTitle);
  const isPath = /^[~/]|^[A-Za-z]:[\\/]/.test(
    rawTitle.replace(/^[^\p{L}\p{N}~/]+/u, "")
  );
  const telling =
    live &&
    live !== agent.address &&
    live !== prog &&
    !isPath &&
    !live.includes("@") &&
    live.toLowerCase() !== (agent.program?.key ?? "");

  if (tab?.named && tab.name !== prog) return tab.name;
  if (telling) return live;
  if (tab?.name && !/^\d+$/.test(tab.name)) return tab.name;
  if (prog) return `${prog} · ${agent.address}`;
  return agent.address;
}

function shellTaskLabel(pane, tab) {
  if (pane.name) return pane.name;
  if (tab?.named && tab.name && !/^\d+$/.test(tab.name)) return tab.name;
  if (pane.program?.name) return pane.program.name;
  return pane.terminal || "Terminal";
}

function formatElapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "";
  const sec = Math.floor(ms / 1000);
  if (sec < 60) return `${Math.max(1, sec)}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h${min % 60 ? `${min % 60}m` : ""}`;
  return `${Math.floor(hr / 24)}d`;
}

function appIcon(program, size, color) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(color)
    : image(program.icon).size(size).flex_none();
}

function letterAvatar(name, color, size = 18, badgeProgram = null, badgeBorder = "#0e1116") {
  const tile = h_flex()
    .size(size)
    .flex_none()
    .rounded(2)
    .bg(alpha(color, "22"))
    .border(1)
    .border_color(alpha(color, "88"))
    .items_center()
    .justify_center()
    .text_size(size <= 18 ? 9.5 : 10)
    .font_bold()
    .text_color(color)
    .child(spaceAvatarGlyph(name));

  if (!badgeProgram?.icon) return tile;
  const badgePic = appIcon(badgeProgram, 9, "#ffffff");
  return div()
    .relative()
    .size(size)
    .flex_none()
    .child(tile)
    .child(
      h_flex()
        .absolute()
        .right(-3)
        .bottom(-3)
        .size(12)
        .rounded(3)
        .bg(badgeBorder)
        .items_center()
        .justify_center()
        .child(badgePic)
    );
}

function statusDot(t, status) {
  if (status === "working") {
    return svg("mods/workspace-chrome/spinner.svg")
      .size(11)
      .flex_none()
      .text_color(t.working)
      .spin(900);
  }
  if (status === "blocked") {
    return div()
      .size(7)
      .rounded_full()
      .flex_none()
      .bg(t.blocked)
      .loop("opacity", { from: 0.45, to: 1, period: 1100 });
  }
  if (status === "done") {
    return div().size(7).rounded_full().flex_none().bg(t.done);
  }
  return div()
    .size(7)
    .rounded_full()
    .flex_none()
    .border(1.5)
    .border_color(t.idle ?? t.dim);
}

function statusText(status) {
  if (status === "blocked") return "Needs you";
  if (status === "working") return "Working";
  if (status === "done") return "Done";
  return "Idle";
}

export default class CommandRail extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.agentMenu) {
      this.agentMenu = p;
      this.menuFocus = cx.focus_handle();
      this.menuFocus.focus();
      return;
    }
    if (p.spaceMenu) {
      this.spaceMenu = p;
      this.menuFocus = cx.focus_handle();
      this.menuFocus.focus();
      return;
    }

    this.repos = new RepoTracker(cx);
    this.scroll = ScrollHandle.new();
    this.collapsedGroups = new Set();
    this.collapsedSpaces = new Set();
    this.collapsedMachines = new Set();
    this.hoveredSpace = null;
    this.hoveredAgent = null;
    this.filterText = "";
    this.creatingSpace = false;
    this.newSpaceName = "";
    this.newSpaceMachine = "";
    this.remoteMachines = [];
    this.dragTerminal = null;
    this.dropTargetSpace = null;

    this.filterInput = InputState.new({ placeholder: "Jump to a terminal…" });
    this.filterInput.on("change", (_e, cx) => {
      this.filterText = this.filterInput.value();
      cx.notify();
    });

    this.newSpaceInput = InputState.new({ placeholder: "Space name… (Enter)" });
    this.newSpaceInput.on("change", (_e, cx) => {
      this.newSpaceName = this.newSpaceInput.value();
      cx.notify();
    });
    this.newSpaceInput.on("submit", (_e, cx) => this.commitNewSpace(cx));

    try {
      const saved = JSON.parse(localStorage.getItem("cc.rail.collapsedGroups") ?? "[]");
      if (Array.isArray(saved)) this.collapsedGroups = new Set(saved);
    } catch {}
    try {
      this.changed = JSON.parse(localStorage.getItem("cc.rail.changed") ?? "{}");
      if (!this.changed || typeof this.changed !== "object" || Array.isArray(this.changed)) {
        this.changed = {};
      }
    } catch {
      this.changed = {};
    }

    if (checking()) return;
    this.refreshMachines(cx);
    cx.timer.every(15000, (cx) => {
      if (window()?.visible) {
        this.refreshMachines(cx);
        if (agents().length) cx.notify();
      }
    });
  }

  refreshMachines(cx) {
    cx.spawn(async (cx) => {
      try {
        const res = await hc(["machine", "ls", "--json"]);
        if (res.code === 0 && res.stdout.trim()) {
          const parsed = JSON.parse(res.stdout);
          this.remoteMachines = (parsed.machines ?? []).filter((m) => !m.temporary);
          cx.notify();
        }
      } catch {}
    });
  }

  saveCollapsed() {
    if (checking()) return;
    localStorage.setItem(
      "cc.rail.collapsedGroups",
      JSON.stringify([...this.collapsedGroups])
    );
  }

  startNewSpace(machine, cx) {
    this.creatingSpace = true;
    this.newSpaceName = "";
    this.newSpaceMachine = machine ?? "";
    this.newSpaceInput.set_value("");
    cx.notify();
    cx.timer.after(30, () => this.newSpaceInput.focus());
  }

  commitNewSpace(cx) {
    const name = this.newSpaceName.trim();
    const machine = this.newSpaceMachine;
    this.creatingSpace = false;
    this.newSpaceName = "";
    this.newSpaceInput.set_value("");
    this.newSpaceInput.blur();
    setShared("cc.pendingNewSpace", {
      beforeIds: spaces().map((s) => s.id),
      machine: machine ?? "",
      at: Date.now(),
    });
    run("space.new", {
      ...(name ? { name } : {}),
      machine: machine ?? "",
    });
    cx.notify();
  }

  moveTerminalToSpace(drag, targetSpace, cx) {
    if (!drag || !targetSpace) return;
    if (drag.spaceId === targetSpace.id) return;
    if ((targetSpace.machine ?? "") !== (drag.machine ?? "")) return;
    const terminal = drag.terminal;
    this.dragTerminal = null;
    this.dropTargetSpace = null;
    cx.notify();
    run("terminal.park", { terminal });
    run("space.select", { id: targetSpace.id });
    cx.timer.after(220, () => {
      run("terminal.keep", { terminal, place: "tab" });
    });
  }

  cancelNewSpace(cx) {
    this.creatingSpace = false;
    this.newSpaceName = "";
    this.newSpaceInput.set_value("");
    this.newSpaceInput.blur();
    cx.notify();
  }

  openAgentRename(a) {
    const initial =
      a.pane_name ||
      (a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : "");
    openOverlay({
      mod: "cc-pane",
      kind: "dialog",
      width: 400,
      props: {
        renameDialog: true,
        paneId: a.pane,
        tabId: a.tab,
        currentName: initial,
        address: a.address,
      },
    });
  }

  toggleTheme(cx) {
    if (checking()) return;
    const isDark = settings().dark !== false;
    const nextAppearance = isDark ? "light" : "dark";
    const all = themes();
    const target = all.find((x) => x.light === isDark);
    cx.spawn(async () => {
      try {
        const path = `${appHome()}/settings.json`;
        const raw = await readTextFile(path);
        const parsed = raw ? JSON.parse(raw) : {};
        parsed.appearance = nextAppearance;
        await writeTextFile(path, JSON.stringify(parsed, null, 2) + "\n", raw);
      } catch {}
      run("app.theme", { name: target ? target.name : isDark ? "paper" : "graphite" });
    });
  }

  trackAgents(list, now) {
    let dirty = false;
    for (const a of list) {
      const norm = a.status === "done" ? "idle" : a.status;
      const prev = this.changed[a.address];
      if (prev?.s === norm) continue;
      this.changed[a.address] = { s: norm, at: a.since ?? now };
      dirty = true;
    }
    if (!dirty) return;
    const live = new Set(list.map((a) => a.address));
    for (const [addr, entry] of Object.entries(this.changed)) {
      if (!live.has(addr) && now - entry.at > 14 * 86400000) delete this.changed[addr];
    }
    if (!checking()) {
      localStorage.setItem("cc.rail.changed", JSON.stringify(this.changed));
    }
  }

  sinceMs(agent, now) {
    const base = agent.since ?? this.changed[agent.address]?.at ?? now;
    return Math.max(0, now - base);
  }

  focusAgent(item) {
    if (item.pane) {
      run("pane.focus", { pane: item.pane });
    } else {
      run("terminal.peek", { terminal: item.address });
    }
  }

  renderNeedsYou(t, blockedItems, compact) {
    const count = blockedItems.length;
    const hasBlocked = count > 0;

    return v_flex()
      .flex_none()
      .border_b(1)
      .border_color(t.border)
      .bg(hasBlocked ? alpha(t.blocked, "0e") : t.chrome)
      .px(8)
      .py(compact ? 6 : 8)
      .gap(4)
      .child(
        h_flex()
          .h(20)
          .px(4)
          .items_center()
          .justify_between()
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(
                div()
                  .size(6)
                  .rounded_full()
                  .bg(hasBlocked ? t.blocked : t.dim)
                  .when(hasBlocked, (el) =>
                    el.loop("opacity", { from: 0.4, to: 1, period: 1000 })
                  )
              )
              .child(
                div()
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(hasBlocked ? t.blocked : t.dim)
                  .child("NEEDS YOU")
              )
          )
          .child(
            div()
              .px(5)
              .h(16)
              .flex()
              .items_center()
              .rounded(8)
              .bg(hasBlocked ? alpha(t.blocked, "28") : t.hover)
              .text_size(10)
              .font_semibold()
              .text_color(hasBlocked ? t.blocked : t.dim)
              .child(String(count))
          )
      )
      .when(!hasBlocked, (el) =>
        el.child(
          div()
            .px(4)
            .pb(2)
            .text_size(11)
            .text_color(t.dim)
            .child("All agents clear")
        )
      )
      .when(hasBlocked, (el) =>
        el.child(
          v_flex()
            .id("cc-needs-list")
            .max_h(168)
            .overflow_y_scrollbar()
            .mode("hover")
            .gap(4)
            .children(
              blockedItems.map((item) => {
                const color = spaceAvatarColor(item.spaceId, item.spaceName);
                return h_flex()
                  .id(`cc-need-${item.address}`)
                  .flex_none()
                  .px(7)
                  .py(compact ? 5 : 6)
                  .gap(8)
                  .items_center()
                  .rounded(6)
                  .bg(item.focused ? t.selected : t.surface)
                  .border(1)
                  .border_color(item.focused ? t.blocked : alpha(t.blocked, "44"))
                  .hover((s) => s.bg(t.hover).border_color(t.blocked))
                  .cursor_pointer()
                  .tooltip(`Focus ${item.spaceName} · ${item.task}`)
                  .on_click(() => this.focusAgent(item))
                  .child(
                    letterAvatar(
                      item.spaceName,
                      color,
                      22,
                      item.program,
                      item.focused ? t.selected : t.surface
                    )
                  )
                  .child(
                    v_flex()
                      .flex_1()
                      .min_w(0)
                      .gap(1)
                      .child(
                        h_flex()
                          .items_center()
                          .gap(5)
                          .child(
                            div()
                              .flex_1()
                              .min_w(0)
                              .truncate()
                              .text_size(11.5)
                              .font_medium()
                              .text_color(t.foreground)
                              .child(item.task)
                          )
                          .child(
                            div()
                              .flex_none()
                              .text_size(10.5)
                              .font_medium()
                              .text_color(t.blocked)
                              .child(item.elapsed)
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
                              .text_size(10)
                              .text_color(t.muted)
                              .child(item.spaceName)
                          )
                          .child(
                            div()
                              .flex_none()
                              .text_size(9.5)
                              .text_color(t.dim)
                              .child(item.address)
                          )
                      )
                  );
              })
            )
        )
      );
  }

  renderFilterBox(t) {
    return h_flex()
      .flex_none()
      .px(8)
      .pt(6)
      .pb(2)
      .child(
        h_flex()
          .w_full()
          .h(26)
          .px(7)
          .gap(6)
          .items_center()
          .rounded(6)
          .bg(t.surface)
          .border(1)
          .border_color(this.filterText ? t.accent : t.border)
          .child(svg("mods/workspace-chrome/search.svg").size(12).flex_none().text_color(t.dim))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .child(
                Input.new(this.filterInput)
                  .w_full()
                  .text_size(11.5)
                  .text_color(t.foreground)
              )
          )
          .when(Boolean(this.filterText), (el) =>
            el.child(
              div()
                .id("cc-filter-clear")
                .flex_none()
                .text_color(t.dim)
                .hover((s) => s.text_color(t.foreground))
                .cursor_pointer()
                .on_click((_e, cx) => {
                  this.filterText = "";
                  this.filterInput.set_value("");
                  this.filterInput.blur();
                  cx.notify();
                })
                .child(svg("mods/workspace-chrome/x.svg").size(11))
            )
          )
      );
  }

  buildGroups(spaceList, paneList) {
    const groups = new Map();
    const order = [];

    for (const s of spaceList) {
      const cwd = spaceCwd(s, paneList);
      const git = this.repos.get(s.machine, cwd);
      const groupKey = git
        ? `repo:${git.repoKey}`
        : `dir:${s.machine ?? "local"}:${parentFolderName(cwd)}`;
      const groupTitle = git ? git.repoName : parentFolderName(cwd);
      const isRepo = Boolean(git);

      if (!groups.has(groupKey)) {
        const entry = {
          key: groupKey,
          title: groupTitle,
          isRepo,
          machine: s.machine ?? null,
          spaces: [],
        };
        groups.set(groupKey, entry);
        order.push(entry);
      }
      groups.get(groupKey).spaces.push({
        space: s,
        git,
        cwd,
      });
    }

    for (const g of order) {
      if (g.isRepo) {
        g.spaces.sort(
          (a, b) => Number(Boolean(a.git?.linked)) - Number(Boolean(b.git?.linked))
        );
      }
    }
    return order;
  }

  renderTabPills(t, space) {
    const tabs = (space.tabs ?? []).filter((tab) => !tab.settled);
    if (tabs.length <= 1) return null;

    return h_flex()
      .pl(32)
      .pr(8)
      .pb(4)
      .gap(4)
      .flex_none()
      .items_center()
      .children(
        tabs.slice(0, 8).map((tab) => {
          const isCurrent = space.active && tab.active;
          const borderCol =
            tab.status === "blocked"
              ? t.blocked
              : tab.status === "working"
              ? t.working
              : isCurrent
              ? t.accent
              : t.border;
          const fillCol = isCurrent
            ? alpha(t.accent, "44")
            : tab.status === "blocked"
            ? alpha(t.blocked, "30")
            : tab.status === "working"
            ? alpha(t.working, "26")
            : t.surface;
          return div()
            .id(`cc-tabpill-${space.id}-${tab.id}`)
            .w(20)
            .h(7)
            .rounded(2.5)
            .bg(fillCol)
            .border(1)
            .border_color(borderCol)
            .hover((s) => s.border_color(t.accent))
            .cursor_pointer()
            .tooltip(`${tab.name || `Tab ${tab.index}`}${tab.status ? ` · ${tab.status}` : ""}`)
            .on_click((_e, cx) => {
              cx.stop_propagation();
              if (!space.active) run("space.select", { id: space.id });
              run("tab.select", { id: tab.id });
            });
        })
      )
      .when(tabs.length > 8, (el) =>
        el.child(
          div()
            .text_size(9.5)
            .text_color(t.dim)
            .child(`+${tabs.length - 8}`)
        )
      );
  }

  openAgentMenu(a) {
    const initial =
      a.pane_name ||
      (a.tab_name && !/^\d+$/.test(a.tab_name) ? a.tab_name : "");
    const isShell = Boolean(a.isShell);
    openOverlay({
      mod: "cc-rail",
      kind: "popup",
      width: 214,
      height: isShell ? 156 : 218,
      props: {
        agentMenu: true,
        address: a.address,
        pane: a.pane,
        tab: a.tab,
        currentName: initial,
        pinned: Boolean(a.pinned),
        isShell,
      },
    });
  }

  openSpaceMenu(space) {
    openOverlay({
      mod: "cc-rail",
      kind: "popup",
      width: 216,
      height: 162,
      props: {
        spaceMenu: true,
        spaceId: space.id,
        machine: space.machine ?? "",
      },
    });
  }

  renderSpaceMenu(t) {
    const m = this.spaceMenu;
    const close = () => closeOverlay(m.overlay);
    const items = [
      {
        id: "new-term",
        label: "New terminal / agent",
        icon: "plus",
        action: () => {
          close();
          openOverlay({
            mod: "cc-new-menu",
            kind: "popup",
            width: 310,
            height: 560,
            props: {
              machine: m.machine ?? "",
              space: m.spaceId,
            },
          });
        },
      },
      {
        id: "rename",
        label: "Rename space",
        icon: "edit",
        action: () => {
          close();
          run("space.rename", { id: m.spaceId });
        },
      },
      {
        id: "close",
        label: "Close space",
        icon: "x",
        separated: true,
        danger: true,
        action: () => {
          close();
          run("space.close", { id: m.spaceId });
        },
      },
    ];

    const currentColor = shared("space.colors")?.[m.spaceId] ?? null;
    const setColor = (col) => {
      const next = { ...(shared("space.colors") ?? {}) };
      if (col) next[m.spaceId] = col;
      else delete next[m.spaceId];
      setShared("space.colors", next);
      close();
    };

    return v_flex()
      .id("cc-space-menu")
      .track_focus(this.menuFocus)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.5)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          close();
          cx.stop_propagation();
        }
      })
      .children(
        items.map((item) => {
          const row = h_flex()
            .id(`cc-sm-${item.id}`)
            .h(29)
            .px(8)
            .gap(8)
            .rounded(6)
            .items_center()
            .text_color(item.danger ? t.blocked : t.foreground)
            .hover((s) => s.bg(t.selected))
            .cursor_pointer()
            .on_click(item.action)
            .child(
              svg(`mods/workspace-chrome/${item.icon}.svg`)
                .size(13)
                .flex_none()
                .text_color(item.danger ? t.blocked : t.muted)
            )
            .child(div().flex_1().child(item.label));
          return item.separated
            ? v_flex()
                .child(div().h(1).mx(4).my(4).bg(t.border))
                .child(row)
            : row;
        })
      )
      .child(div().h(1).mx(4).my(4).bg(t.border))
      .child(
        h_flex()
          .px(8)
          .py(4)
          .gap(6)
          .items_center()
          .children(
            AVATAR_PALETTE.slice(0, 6).map((hex, idx) =>
              div()
                .id(`cc-sm-col-${idx}`)
                .size(16)
                .rounded_full()
                .bg(hex)
                .border(2)
                .border_color(currentColor === hex ? t.foreground : "#00000000")
                .cursor_pointer()
                .on_click(() => setColor(hex))
            )
          )
          .child(
            div()
              .id("cc-sm-col-reset")
              .ml(2)
              .text_size(10)
              .text_color(t.dim)
              .hover((s) => s.text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Reset to default color")
              .on_click(() => setColor(null))
              .child("Auto")
          )
      );
  }

  renderAgentMenu(t) {
    const m = this.agentMenu;
    const close = () => closeOverlay(m.overlay);
    const items = [
      {
        id: "rename",
        label: "Rename terminal",
        icon: "square-pen",
        action: () => {
          close();
          openOverlay({
            mod: "cc-pane",
            kind: "dialog",
            width: 400,
            props: {
              renameDialog: true,
              paneId: m.pane,
              tabId: m.tab,
              currentName: m.currentName,
              address: m.address,
            },
          });
        },
      },
      ...(!m.isShell
        ? [
            {
              id: "pin",
              label: m.pinned ? "Unpin agent" : "Pin to top",
              icon: m.pinned ? "pin-off" : "pin",
              action: () => {
                close();
                run("terminal.pin", { terminal: m.address, pinned: !m.pinned });
              },
            },
          ]
        : []),
      {
        id: "split-r",
        label: "Split right",
        icon: "panel-right",
        action: () => {
          close();
          run("pane.split", { direction: "right", pane: m.pane });
        },
      },
      {
        id: "split-d",
        label: "Split down",
        icon: "panel-bottom",
        action: () => {
          close();
          run("pane.split", { direction: "down", pane: m.pane });
        },
      },
      ...(!m.isShell
        ? [
            {
              id: "compact",
              label: "Send /compact",
              icon: "layers",
              action: (_e, cx) => {
                close();
                cx.spawn(async () => {
                  try {
                    await hc(["send", m.address, "/compact"]);
                    notify({ title: "Sent /compact", body: m.address, level: "success" });
                  } catch {}
                });
              },
            },
          ]
        : []),
      {
        id: "close",
        label: "Close terminal",
        icon: "x",
        separated: true,
        danger: true,
        action: () => {
          close();
          run("pane.close", { pane: m.pane });
        },
      },
    ];

    return v_flex()
      .id("cc-agent-menu")
      .track_focus(this.menuFocus)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.5)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          close();
          cx.stop_propagation();
        }
      })
      .children(
        items.map((item) => {
          const row = h_flex()
            .id(`cc-am-${item.id}`)
            .h(30)
            .px(8)
            .gap(8)
            .rounded(6)
            .flex_none()
            .items_center()
            .text_color(item.danger ? t.ansi1 : t.foreground)
            .hover((s) => s.bg(t.hover))
            .cursor_pointer()
            .on_click(item.action)
            .child(
              svg(`mods/workspace-chrome/${item.icon}.svg`)
                .size(13)
                .flex_none()
                .text_color(item.danger ? t.ansi1 : t.muted)
            )
            .child(div().flex_1().truncate().child(item.label));
          if (!item.separated) return row;
          return v_flex()
            .flex_none()
            .child(div().mx(6).my(4).h(1).bg(t.border))
            .child(row);
        })
      );
  }

  renderAgentRow(t, a, task, elapsed, subAgents, shownTerminal, compact) {
    const pic = appIcon(a.program, 13, a.focused ? t.foreground : t.muted);
    const rowH = compact ? 24 : 27;
    const isHovered = this.hoveredAgent === a.address;

    const isDraggingThis = this.dragTerminal?.moved && this.dragTerminal?.terminal === a.address;
    const spaceObj = spaces().find((s) => s.id === a.space);
    const agentMachine = spaceObj?.machine ?? "";

    const mainRow = h_flex()
      .id(`cc-agent-${a.address}`)
      .h(rowH)
      .pl(24)
      .pr(8)
      .gap(6)
      .rounded(5)
      .flex_none()
      .items_center()
      .when(a.focused, (el) => el.bg(t.selected))
      .when(isDraggingThis, (el) => el.bg(alpha(t.accent, "24")).border(1).border_color(alpha(t.accent, "88")))
      .hover((s) => s.bg(t.hover))
      .cursor_pointer()
      .tooltip(`${a.space_name} · ${task} (${statusText(a.status)}) · Drag onto another space on the same machine to move · Double-click to rename, right-click for menu`)
      .on_hover((over, cx) => {
        if (over) this.hoveredAgent = a.address;
        else if (this.hoveredAgent === a.address) this.hoveredAgent = null;
        cx.notify();
      })
      .on_mouse_down("left", (e, cx) => {
        if (e.click_count === 2) {
          this.dragTerminal = null;
          this.dropTargetSpace = null;
          cx.stop_propagation();
          this.openAgentRename(a);
          return;
        }
        this.dragTerminal = {
          terminal: a.address,
          spaceId: a.space,
          machine: agentMachine,
          label: task,
          moved: false,
        };
      })
      .on_mouse_move((_e, cx) => {
        if (this.dragTerminal && this.dragTerminal.terminal === a.address && !this.dragTerminal.moved) {
          this.dragTerminal.moved = true;
          cx.notify();
        }
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.openAgentMenu(a);
      })
      .on_click((_e, cx) => {
        if (this.dragTerminal?.moved) {
          this.dragTerminal = null;
          this.dropTargetSpace = null;
          cx.notify();
          return;
        }
        this.dragTerminal = null;
        run("pane.focus", { pane: a.pane });
      })
      .child(statusDot(t, a.status))
      .when(Boolean(pic), (el) => el.child(pic))
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(11.5)
          .text_color(
            a.focused
              ? t.foreground
              : a.status === "idle"
              ? t.muted
              : t.foreground
          )
          .child(task)
      )
      .when(a.pinned && !isHovered, (row) =>
        row.child(
          svg("mods/workspace-chrome/pin.svg")
            .size(10)
            .flex_none()
            .text_color(t.accent)
        )
      )
      .when(isHovered, (row) =>
        row.child(
          h_flex()
            .id(`cc-agent-menu-btn-${a.address}`)
            .size(18)
            .flex_none()
            .items_center()
            .justify_center()
            .rounded(4)
            .text_size(12)
            .font_bold()
            .text_color(t.muted)
            .hover((s) => s.bg(t.raised).text_color(t.foreground))
            .tooltip("Terminal actions (Rename, Pin, Split, /compact, Close)")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.openAgentMenu(a);
            })
            .child("⋮")
        )
      )
      .when(!isHovered && a.status === "blocked", (row) =>
        row.child(
          div()
            .flex_none()
            .px(4)
            .h(15)
            .flex()
            .items_center()
            .rounded(4)
            .bg(alpha(t.blocked, "26"))
            .text_size(9.5)
            .font_semibold()
            .text_color(t.blocked)
            .child("!")
        )
      )
      .when(!isHovered && a.status !== "blocked" && Boolean(elapsed), (row) =>
        row.child(
          div()
            .flex_none()
            .text_size(10.5)
            .text_color(t.dim)
            .child(elapsed)
        )
      );

    if (!subAgents.length) return [mainRow];

    const kids = subAgents.map((sub) => {
      const subPic = appIcon(sub.terminal.program, 12, t.muted);
      const isShown = sub.terminal.address === shownTerminal;
      return h_flex()
        .id(`cc-sub-${a.address}-${sub.terminal.address}`)
        .h(22)
        .pl(40)
        .pr(6)
        .gap(5)
        .rounded(5)
        .flex_none()
        .items_center()
        .when(isShown, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .cursor_pointer()
        .on_click(() =>
          run(sub.hasPane ? "pane.focus" : "terminal.peek", {
            terminal: sub.terminal.address,
          })
        )
        .child(statusDot(t, sub.status))
        .when(Boolean(subPic), (el) => el.child(subPic))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(11)
            .text_color(isShown ? t.foreground : t.dim)
            .child(
              sub.terminal.name ||
                sub.terminal.template ||
                sub.terminal.program?.name ||
                sub.terminal.address
            )
        );
    });

    return [mainRow, ...kids];
  }

  renderShellRow(t, p, tab, space, compact) {
    const label = shellTaskLabel(p, tab);
    const rowH = compact ? 23 : 26;
    const key = `shell:${p.pane}`;
    const isHovered = this.hoveredAgent === key;
    const isDraggingThis =
      this.dragTerminal?.moved && this.dragTerminal?.terminal === p.terminal;
    const shellPic =
      appIcon(p.program, 12, p.focused ? t.foreground : t.dim) ??
      svg("icons/shell.svg")
        .size(12)
        .flex_none()
        .text_color(p.focused ? t.foreground : t.dim);

    const menuTarget = {
      address: p.terminal,
      pane: p.pane,
      tab: p.tab,
      pane_name: p.name,
      tab_name: tab?.name,
      pinned: false,
      isShell: true,
    };

    return h_flex()
      .id(`cc-shell-${p.pane}`)
      .h(rowH)
      .pl(24)
      .pr(8)
      .gap(6)
      .rounded(5)
      .flex_none()
      .items_center()
      .when(p.focused, (el) => el.bg(t.selected))
      .when(isDraggingThis, (el) =>
        el
          .bg(alpha(t.accent, "24"))
          .border(1)
          .border_color(alpha(t.accent, "88"))
      )
      .hover((s) => s.bg(t.hover))
      .cursor_pointer()
      .tooltip(
        `${space.name || "Space"} · ${label} (${p.terminal}) · Drag onto another space on the same machine to move · Double-click to rename, right-click for menu`
      )
      .on_hover((over, cx) => {
        if (over) this.hoveredAgent = key;
        else if (this.hoveredAgent === key) this.hoveredAgent = null;
        cx.notify();
      })
      .on_mouse_down("left", (e, cx) => {
        if (e.click_count === 2) {
          this.dragTerminal = null;
          this.dropTargetSpace = null;
          cx.stop_propagation();
          this.openAgentRename(menuTarget);
          return;
        }
        this.dragTerminal = {
          terminal: p.terminal,
          spaceId: space.id,
          machine: space.machine ?? "",
          label,
          moved: false,
        };
      })
      .on_mouse_move((_e, cx) => {
        if (
          this.dragTerminal &&
          this.dragTerminal.terminal === p.terminal &&
          !this.dragTerminal.moved
        ) {
          this.dragTerminal.moved = true;
          cx.notify();
        }
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.openAgentMenu(menuTarget);
      })
      .on_click((_e, cx) => {
        if (this.dragTerminal?.moved) {
          this.dragTerminal = null;
          this.dropTargetSpace = null;
          cx.notify();
          return;
        }
        this.dragTerminal = null;
        run("pane.focus", { pane: p.pane });
      })
      .child(shellPic)
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(11.5)
          .text_color(p.focused ? t.foreground : t.muted)
          .child(label)
      )
      .when(isHovered, (row) =>
        row.child(
          h_flex()
            .id(`cc-shell-menu-btn-${p.pane}`)
            .size(18)
            .flex_none()
            .items_center()
            .justify_center()
            .rounded(4)
            .text_size(12)
            .font_bold()
            .text_color(t.muted)
            .hover((s) => s.bg(t.raised).text_color(t.foreground))
            .tooltip("Terminal actions (Rename, Split, Close)")
            .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
            .on_click((_e, cx) => {
              cx.stop_propagation();
              this.openAgentMenu(menuTarget);
            })
            .child("⋮")
        )
      )
      .when(!isHovered, (row) =>
        row.child(
          div()
            .flex_none()
            .text_size(9.5)
            .text_color(t.dim)
            .child(p.terminal ?? "")
        )
      );
  }

  renderFooter(t) {
    const isDark = settings().dark !== false;
    const { app, mode } = updates();
    const hasUpdate = Boolean(
      app.ready || (app.available && !(mode === "auto" && app.downloading))
    );

    const iconBtn = (id, iconPath, tip, onClick, badge = false) =>
      h_flex()
        .id(id)
        .size(24)
        .flex_none()
        .items_center()
        .justify_center()
        .rounded(4)
        .text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .cursor_pointer()
        .tooltip(tip)
        .on_click(onClick)
        .child(svg(iconPath).size(12))
        .when(badge, (el) => el.child(div().size(5).rounded_full().bg(t.accent)));

    return h_flex()
      .flex_none()
      .h(32)
      .px(8)
      .gap(6)
      .items_center()
      .justify_between()
      .bg(t.surface)
      .border_t(1)
      .border_color(t.border)
      .child(
        h_flex()
          .id("cc-act-new-term")
          .h(22)
          .px(8)
          .gap(5)
          .items_center()
          .rounded(4)
          .bg(alpha(t.accent, "22"))
          .border(1)
          .border_color(alpha(t.accent, "66"))
          .text_size(10.5)
          .font_semibold()
          .text_color(t.accent)
          .hover((s) => s.bg(alpha(t.accent, "36")))
          .cursor_pointer()
          .tooltip("New named terminal or agent")
          .on_click(() =>
            openOverlay({
              mod: "cc-new-menu",
              kind: "popup",
              width: 310,
              height: 620,
              props: { machine: "" },
            })
          )
          .child(svg("mods/workspace-chrome/plus.svg").size(11))
          .child("New")
      )
      .child(
        h_flex()
          .gap(2)
          .items_center()
          .child(
            iconBtn(
              "cc-rail-machine",
              "mods/workspace-chrome/server.svg",
              "Machines",
              () =>
                openOverlay({
                  mod: "sheet-side",
                  kind: "popup",
                  width: 220,
                  height: 320,
                  props: { menu: "machines" },
                })
            )
          )
          .child(
            iconBtn(
              "cc-rail-settings",
              "mods/workspace-chrome/settings.svg",
              "Settings",
              () => run("app.settings"),
              hasUpdate
            )
          )
          .child(
            h_flex()
              .id("cc-rail-theme")
              .h(20)
              .px(5)
              .flex_none()
              .items_center()
              .rounded(3)
              .border(1)
              .border_color(t.border)
              .text_size(9)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip(isDark ? "Switch to Light theme" : "Switch to Dark theme")
              .on_click((_e, cx) => this.toggleTheme(cx))
              .child(isDark ? "LIGHT" : "DARK")
          )
      );
  }

  render(cx) {
    const t = theme();
    if (this.agentMenu) return this.renderAgentMenu(t);
    if (this.spaceMenu) return this.renderSpaceMenu(t);
    const compact = (layoutOptions().density ?? "compact") === "compact";
    const now = Date.now();
    const spaceList = spaces();
    const paneList = panes();
    const agentList = agents();
    const allTerminals = terminals();
    const focus = focused();
    const query = this.filterText.trim().toLowerCase();

    this.repos.sync(spaceList, paneList, cx);
    this.trackAgents(agentList, now);

    const tabMap = new Map();
    const tabToSpace = new Map();
    for (const s of spaceList) {
      for (const tab of s.tabs ?? []) {
        tabMap.set(tab.id, tab);
        tabToSpace.set(tab.id, s);
      }
    }
    const paneMap = new Map(paneList.map((p) => [p.pane, p]));
    const agentByAddr = new Map(agentList.map((a) => [a.address, a]));
    const agentPaneIds = new Set(agentList.map((a) => a.pane));

    const childrenByParent = new Map();
    for (const term of allTerminals) {
      if (!term.parent || term.state !== "live") continue;
      if (!childrenByParent.has(term.parent)) childrenByParent.set(term.parent, []);
      childrenByParent.get(term.parent).push(term);
    }
    const collectSubs = (parentAddr) => {
      const kids = childrenByParent.get(parentAddr) ?? [];
      return kids.flatMap((k) => {
        const listed = agentByAddr.get(k.address);
        const st =
          listed?.status ??
          (k.status === "error"
            ? "blocked"
            : k.status === "done"
            ? "idle"
            : k.status || "idle");
        return [
          { terminal: k, status: st, hasPane: Boolean(listed) },
          ...collectSubs(k.address),
        ];
      });
    };

    const agentsBySpace = new Map();
    const nestedAddrs = new Set();
    for (const a of agentList) {
      for (const sub of collectSubs(a.address)) {
        nestedAddrs.add(sub.terminal.address);
      }
    }
    for (const a of agentList) {
      if (nestedAddrs.has(a.address)) continue;
      if (!agentsBySpace.has(a.space)) agentsBySpace.set(a.space, []);
      agentsBySpace.get(a.space).push(a);
    }

    const shellsBySpace = new Map();
    const launcherSpaces = new Set();
    for (const p of paneList) {
      const ownerSpace = tabToSpace.get(p.tab);
      if (!ownerSpace) continue;
      if (p.mod === "cc-space-home") {
        launcherSpaces.add(ownerSpace.id);
        continue;
      }
      if (!p.terminal) continue;
      if (agentPaneIds.has(p.pane) || agentByAddr.has(p.terminal) || nestedAddrs.has(p.terminal)) {
        continue;
      }
      if (!shellsBySpace.has(ownerSpace.id)) shellsBySpace.set(ownerSpace.id, []);
      shellsBySpace.get(ownerSpace.id).push(p);
    }

    // Collect NEEDS YOU items
    const blockedItems = [];
    for (const a of agentList) {
      if (a.status === "blocked") {
        blockedItems.push({
          address: a.address,
          pane: a.pane,
          spaceId: a.space,
          spaceName: a.space_name || "Space",
          task: agentTaskLabel(a, tabMap, paneMap),
          elapsed: formatElapsed(this.sinceMs(a, now)),
          since: a.since ?? this.changed[a.address]?.at ?? now,
          program: a.program,
          focused: a.focused,
        });
      }
    }
    for (const term of allTerminals) {
      if (term.state !== "live" || agentByAddr.has(term.address)) continue;
      if (term.status === "blocked" || term.status === "error") {
        const parentAgent = term.parent ? agentByAddr.get(term.parent) : null;
        blockedItems.push({
          address: term.address,
          pane: null,
          spaceId: parentAgent?.space ?? "sub",
          spaceName: parentAgent?.space_name ?? "Sub-agent",
          task: term.name || term.template || term.program?.name || term.address,
          elapsed: "",
          since: now,
          program: term.program,
          focused: focus?.terminal === term.address,
        });
      }
    }
    blockedItems.sort((a, b) => a.since - b.since);

    // Filter spaces/agents/shells when search query is active
    const matchesSpace = (s, git, list, shells) => {
      if (!query) return true;
      const hay = [s.name, s.branch, git?.branch, git?.repoName, s.machine, s.folder]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (hay.includes(query)) return true;
      if (
        list.some((a) => {
          const task = agentTaskLabel(a, tabMap, paneMap);
          return `${task} ${a.address} ${a.program?.name ?? ""}`.toLowerCase().includes(query);
        })
      ) {
        return true;
      }
      return shells.some((p) => {
        const label = shellTaskLabel(p, tabMap.get(p.tab));
        return `${label} ${p.terminal ?? ""} ${p.program?.name ?? ""}`
          .toLowerCase()
          .includes(query);
      });
    };

    const allGroups = this.buildGroups(spaceList, paneList);

    // Publish navigation order
    const navOrder = [];
    const seenNav = new Set();
    for (const item of blockedItems) {
      if (item.pane && !seenNav.has(item.address)) {
        seenNav.add(item.address);
        navOrder.push(item.address);
      }
    }
    for (const g of allGroups) {
      for (const { space } of g.spaces) {
        const list = [...(agentsBySpace.get(space.id) ?? [])].sort(
          (a, b) => urgency(b.status) - urgency(a.status) || b.seq - a.seq
        );
        for (const a of list) {
          if (!seenNav.has(a.address)) {
            seenNav.add(a.address);
            navOrder.push(a.address);
          }
        }
      }
    }
    setAgentOrder(navOrder);

    // Multi-machine awareness (show machine headers when remote machines exist)
    const remoteNames = [
      ...new Set([
        ...spaceList.map((s) => s.machine).filter(Boolean),
        ...this.remoteMachines.map((m) => m.name).filter(Boolean),
      ]),
    ].sort();
    const showMachines = remoteNames.length > 0;
    const machineBuckets = showMachines ? [null, ...remoteNames] : [null];

    const treeRows = [];

    for (const machineName of machineBuckets) {
      const mInfo = machineName
        ? this.remoteMachines.find((m) => m.name === machineName)
        : null;
      const connected = !machineName || mInfo?.state === "connected";
      const machineFolded = showMachines && this.collapsedMachines.has(machineName);

      if (showMachines) {
        treeRows.push(
          h_flex()
            .id(`cc-mach-${machineName ?? "local"}`)
            .h(24)
            .px(6)
            .mt(treeRows.length ? 8 : 2)
            .gap(6)
            .flex_none()
            .items_center()
            .rounded(5)
            .text_size(11)
            .font_semibold()
            .text_color(connected ? t.muted : t.dim)
            .hover((s) => s.bg(t.hover))
            .cursor_pointer()
            .on_click((_e, cx) => {
              if (machineFolded) this.collapsedMachines.delete(machineName);
              else this.collapsedMachines.add(machineName);
              cx.notify();
            })
            .child(
              svg(`mods/workspace-chrome/${machineName ? "server" : "monitor"}.svg`)
                .size(12)
                .flex_none()
            )
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .child(
                  machineName
                    ? connected
                      ? machineName
                      : `${machineName} · offline`
                    : "This computer"
                )
            )
            .when(connected, (el) =>
              el.child(
                div()
                  .id(`cc-mach-add-${machineName ?? "local"}`)
                  .px(4)
                  .rounded(4)
                  .text_color(t.accent)
                  .hover((s) => s.bg(t.raised))
                  .tooltip(`New space on ${machineName ?? "this computer"}`)
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.startNewSpace(machineName ?? "", cx);
                  })
                  .child("+")
              )
            )
            .child(
              div()
                .size(6)
                .rounded_full()
                .bg(connected ? t.ansi2 : t.dim)
            )
        );
      }

      if (machineFolded) continue;

      const bucketGroups = allGroups.filter(
        (g) => !showMachines || (g.machine ?? null) === machineName
      );

      for (const g of bucketGroups) {
        const visibleSpaces = g.spaces.filter(({ space, git }) =>
          matchesSpace(
            space,
            git,
            agentsBySpace.get(space.id) ?? [],
            shellsBySpace.get(space.id) ?? []
          )
        );
        if (!visibleSpaces.length) continue;

        for (const { space, git } of visibleSpaces) {
          const spaceAgents = [...(agentsBySpace.get(space.id) ?? [])].sort(
            (a, b) => urgency(b.status) - urgency(a.status) || b.seq - a.seq
          );
          const spaceShells = shellsBySpace.get(space.id) ?? [];
          const hasChildren = spaceAgents.length + spaceShells.length > 0;
          const isEmptyLauncher = !hasChildren && launcherSpaces.has(space.id);
          const spaceFolded = !query && this.collapsedSpaces.has(space.id);
          const isLinked = Boolean(git?.linked);
          const branchLabel = git?.branch || space.branch || "";
          const displayName =
            isLinked && !space.named && branchLabel
              ? branchLabel
              : space.name || "Space";
          const showBranchTail =
            Boolean(branchLabel) &&
            branchLabel !== displayName &&
            !/^\(?detached\)?$/i.test(branchLabel) &&
            !isLinked;
          const avatarCol = spaceAvatarColor(space.id, displayName);
          const isHovered = this.hoveredSpace === space.id;
          const canDropHere =
            Boolean(this.dragTerminal?.moved) &&
            this.dragTerminal.spaceId !== space.id &&
            (space.machine ?? "") === (this.dragTerminal.machine ?? "");
          const isDropTarget = canDropHere && this.dropTargetSpace === space.id;

          treeRows.push(
            h_flex()
              .id(`cc-space-${space.id}`)
              .h(compact ? 26 : 30)
              .pl(isLinked ? 14 : 6)
              .pr(8)
              .gap(7)
              .rounded(3)
              .flex_none()
              .items_center()
              .border(1)
              .border_color(
                isDropTarget
                  ? t.accent
                  : canDropHere
                  ? alpha(t.accent, "55")
                  : space.active
                  ? alpha(t.accent, "55")
                  : "#00000000"
              )
              .when(isDropTarget, (el) => el.bg(alpha(t.accent, "28")))
              .when(!isDropTarget && space.active, (el) => el.bg(t.selected))
              .hover((s) => s.bg(isDropTarget ? alpha(t.accent, "30") : t.hover))
              .cursor_pointer()
              .tooltip(
                canDropHere
                  ? `Drop to move "${this.dragTerminal.label}" into ${displayName}`
                  : [space.name, branchLabel ? `branch: ${branchLabel}` : null, space.folder, "Double-click to rename"]
                      .filter(Boolean)
                      .join(" · ")
              )
              .on_hover((over, cx) => {
                if (over) {
                  this.hoveredSpace = space.id;
                  if (canDropHere) this.dropTargetSpace = space.id;
                } else {
                  if (this.hoveredSpace === space.id) this.hoveredSpace = null;
                  if (this.dropTargetSpace === space.id) this.dropTargetSpace = null;
                }
                cx.notify();
              })
              .on_mouse_down("left", (e, cx) => {
                if (e.click_count === 2) {
                  cx.stop_propagation();
                  run("space.rename", { id: space.id });
                }
              })
              .on_mouse_up("left", (_e, cx) => {
                if (canDropHere) {
                  cx.stop_propagation();
                  this.moveTerminalToSpace(this.dragTerminal, space, cx);
                }
              })
              .on_click(() => {
                if (this.dragTerminal?.moved) return;
                run("space.select", { id: space.id });
              })
              .on_mouse_down("right", (_e, cx) => {
                cx.stop_propagation();
                this.openSpaceMenu(space);
              })
              .when(!isLinked, (el) =>
                el.child(letterAvatar(displayName, avatarCol, 19))
              )
              .when(isLinked, (el) =>
                el.child(
                  h_flex()
                    .size(18)
                    .flex_none()
                    .rounded(5)
                    .bg(t.raised)
                    .items_center()
                    .justify_center()
                    .child(
                      svg("mods/workspace-chrome/branch.svg")
                        .size(11)
                        .text_color(t.muted)
                    )
                )
              )
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(12)
                  .font_medium()
                  .text_color(space.active ? t.foreground : t.muted)
                  .child(displayName)
              )
              .when(isEmptyLauncher && !showBranchTail && !isHovered, (el) =>
                el.child(
                  div()
                    .flex_none()
                    .px(5)
                    .h(15)
                    .flex()
                    .items_center()
                    .rounded(3)
                    .bg(t.surface)
                    .border(1)
                    .border_color(t.border)
                    .text_size(9)
                    .text_color(t.dim)
                    .child("empty")
                )
              )
              .when(showBranchTail && !isHovered, (el) =>
                el.child(
                  div()
                    .flex_none()
                    .max_w(64)
                    .truncate()
                    .text_size(10)
                    .text_color(t.dim)
                    .child(branchLabel)
                )
              )
              .when(space.status === "working" && !isHovered, (el) =>
                el.child(
                  svg("mods/workspace-chrome/spinner.svg")
                    .size(11)
                    .flex_none()
                    .text_color(t.working)
                    .spin(900)
                )
              )
              .when(isHovered, (el) =>
                el.child(
                  h_flex()
                    .id(`cc-space-menu-${space.id}`)
                    .size(20)
                    .flex_none()
                    .items_center()
                    .justify_center()
                    .rounded(4)
                    .text_size(12)
                    .font_bold()
                    .text_color(t.muted)
                    .hover((s) => s.bg(t.raised).text_color(t.foreground))
                    .tooltip("Space actions (New Terminal, Rename, Close)")
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      this.openSpaceMenu(space);
                    })
                    .child("⋮")
                )
              )
              .when(hasChildren, (el) =>
                el.child(
                  div()
                    .id(`cc-space-fold-${space.id}`)
                    .px(3)
                    .py(2)
                    .rounded(4)
                    .flex_none()
                    .text_color(t.dim)
                    .hover((s) => s.bg(t.raised).text_color(t.foreground))
                    .on_click((_e, cx) => {
                      cx.stop_propagation();
                      if (spaceFolded) this.collapsedSpaces.delete(space.id);
                      else this.collapsedSpaces.add(space.id);
                      cx.notify();
                    })
                    .child(
                      svg(
                        `mods/workspace-chrome/chevron-${
                          spaceFolded ? "right" : "down"
                        }.svg`
                      ).size(10)
                    )
                )
              )
          );

          if (!spaceFolded) {
            for (const a of spaceAgents) {
              const task = agentTaskLabel(a, tabMap, paneMap);
              const elapsed = formatElapsed(this.sinceMs(a, now));
              const subs = collectSubs(a.address);
              for (const rowEl of this.renderAgentRow(
                t,
                a,
                task,
                elapsed,
                subs,
                focus?.terminal,
                compact
              )) {
                treeRows.push(rowEl);
              }
            }
            for (const p of spaceShells) {
              treeRows.push(
                this.renderShellRow(t, p, tabMap.get(p.tab), space, compact)
              );
            }
          }
        }
      }
    }

    return v_flex()
      .id("cc-rail-root")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(12)
      .child(this.renderNeedsYou(t, blockedItems, compact))
      .child(this.renderFilterBox(t))
      .child(
        h_flex()
          .h(26)
          .flex_none()
          .px(10)
          .items_center()
          .justify_between()
          .child(
            h_flex()
              .gap(5)
              .items_center()
              .child(
                div()
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(t.dim)
                  .child("SPACES")
              )
              .child(
                div()
                  .text_size(10.5)
                  .text_color(t.dim)
                  .opacity(0.75)
                  .child(String(spaceList.length))
              )
          )
          .when(!showMachines, (el) =>
            el.child(
              h_flex()
                .id("cc-new-space")
                .size(20)
                .items_center()
                .justify_center()
                .rounded(4)
                .text_color(t.dim)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .cursor_pointer()
                .tooltip("New named space")
                .on_click((_e, cx) => this.startNewSpace("", cx))
                .child(svg("mods/workspace-chrome/plus.svg").size(13))
            )
          )
      )
      .when(this.creatingSpace, (el) => {
        const pill = (id, label, value) => {
          const active = (this.newSpaceMachine ?? "") === value;
          return div()
            .id(id)
            .h(18)
            .px(6)
            .flex()
            .items_center()
            .rounded(4)
            .text_size(10)
            .font_semibold()
            .cursor_pointer()
            .bg(active ? alpha(t.accent, "28") : t.surface)
            .border(1)
            .border_color(active ? t.accent : t.border)
            .text_color(active ? t.accent : t.muted)
            .hover((s) => s.bg(active ? alpha(t.accent, "38") : t.hover))
            .on_click((_e, cx) => {
              this.newSpaceMachine = value;
              cx.notify();
            })
            .child(label);
        };
        return el.child(
          v_flex()
            .flex_none()
            .px(8)
            .pb(6)
            .gap(4)
            .when(showMachines, (box) =>
              box.child(
                h_flex()
                  .gap(4)
                  .items_center()
                  .child(div().text_size(10).text_color(t.dim).child("On:"))
                  .child(pill("cc-ns-mach-local", "This computer", ""))
                  .children(
                    remoteNames.map((m) => pill(`cc-ns-mach-${m}`, m, m))
                  )
              )
            )
            .child(
              h_flex()
                .gap(4)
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
                    .border_color(t.accent)
                    .child(
                      Input.new(this.newSpaceInput)
                        .w_full()
                        .text_size(11.5)
                        .text_color(t.foreground)
                    )
                )
                .child(
                  div()
                    .id("cc-new-space-ok")
                    .h(22)
                    .px(6)
                    .flex()
                    .items_center()
                    .rounded(4)
                    .bg(t.accent)
                    .text_size(10)
                    .font_semibold()
                    .text_color(t.accent_foreground ?? "#ffffff")
                    .cursor_pointer()
                    .on_click((_e, cx) => this.commitNewSpace(cx))
                    .child("Add")
                )
                .child(
                  div()
                    .id("cc-new-space-cancel")
                    .size(20)
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded(4)
                    .text_color(t.dim)
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .cursor_pointer()
                    .on_click((_e, cx) => this.cancelNewSpace(cx))
                    .child(svg("mods/workspace-chrome/x.svg").size(11))
                )
            )
        );
      })
      .when(Boolean(this.dragTerminal?.moved), (el) =>
        el.child(
          h_flex()
            .flex_none()
            .mx(8)
            .mb(4)
            .px(7)
            .py(3)
            .rounded(4)
            .bg(alpha(t.accent, "1c"))
            .border(1)
            .border_color(alpha(t.accent, "55"))
            .text_size(10)
            .text_color(t.accent)
            .child(
              `Drop "${this.dragTerminal.label}" on a space on ${
                this.dragTerminal.machine || "This computer"
              }`
            )
        )
      )
      .child(
        v_flex()
          .id("cc-spaces-tree")
          .flex_1()
          .min_h(0)
          .pl(6)
          .pr(10)
          .pb(8)
          .gap(1)
          .overflow_y_scrollbar()
          .mode("hover")
          .track_scroll(this.scroll)
          .on_mouse_up("left", (_e, cx) => {
            if (this.dragTerminal) {
              this.dragTerminal = null;
              this.dropTargetSpace = null;
              cx.notify();
            }
          })
          .when(treeRows.length === 0, (el) =>
            el.child(
              div()
                .px(8)
                .py(12)
                .text_size(11.5)
                .text_color(t.dim)
                .child(
                  query
                    ? `No spaces or agents match "${this.filterText.trim()}".`
                    : "No spaces open. Click + to start one."
                )
            )
          )
          .children(treeRows)
      )
      .child(this.renderFooter(t));
  }
}
