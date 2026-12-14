// Command Center Unified Tactical Topbar (part: "topbar") & Live Workspace Strip (part: "tabs")

import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import {
  spaces,
  panes,
  agents,
  focused,
  layout,
  theme,
  window,
  props,
  run,
  shared,
  setShared,
  openOverlay,
  nextCommand,
  checking,
} from "herdr";

const INSPECTOR_TABS = [
  { id: "insp-review", label: "REVIEW", tip: "Git diff & inline review notes (Alt+Shift+1)" },
  { id: "insp-files", label: "FILES", tip: "Workspace file explorer (Alt+Shift+2)" },
  { id: "insp-browser", label: "BROWSER", tip: "Localhost CDP preview (Alt+Shift+3)" },
  { id: "insp-metrics", label: "METRICS", tip: "Live tokens, context % & quota (Alt+Shift+4)" },
  { id: "insp-plans", label: "PLANS", tip: "Markdown plans & checklists (Alt+Shift+5)" },
];

const cleanTitle = (s) =>
  (s ?? "")
    .replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "")
    .replace(/^\[ [!.] \] /, "")
    .trim();

function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

function tabLabel(tab, lead) {
  if (lead?.mod === "cc-space-home") return "New Space";
  const prog = lead?.program?.name;
  if (lead?.name) return lead.name;
  const fallback = tab.named ? tab.name : prog ?? `Tab ${tab.index}`;
  if (!lead?.program?.agent) return fallback;
  const live = cleanTitle(lead.title);
  const isPath = /^[~/]|^[A-Za-z]:[\\/]/.test(
    (lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, "")
  );
  const telling =
    live &&
    live !== lead.terminal &&
    live !== prog &&
    !isPath &&
    !live.includes("@") &&
    live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : fallback;
}

const stop = (_e, cx) => cx.stop_propagation();

function alpha(color, aa) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  if (color.length === 4) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}${aa}`;
  }
  return `${color.slice(0, 7)}${aa}`;
}

export default class CommandTabs extends View {
  init(_props, cx) {
    this.scroll = ScrollHandle.new();
    this.selectedTab = null;
    this.replacingTabs = new Map();
    this.closingLaunchers = new Set();
    if (checking() || props()?.part !== "topbar") return;
    cx.spawn(async () => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "open_office") this.openOfficePip();
        if (cmd === "toggle_corner") {
          setShared("cc.office.corner", shared("cc.office.corner") !== true);
        }
        if (cmd === "new_space") {
          const activeMachine = spaces().find((s) => s.active)?.machine ?? "";
          setShared("cc.pendingNewSpace", {
            beforeIds: spaces().map((s) => s.id),
            machine: activeMachine,
            at: Date.now(),
          });
          run("space.new", { machine: activeMachine });
        }
      }
    });
  }

  openOfficePip() {
    openOverlay({
      mod: "cc-office",
      kind: "window",
      key: "cc-office-pip",
      keep: true,
      width: 720,
      height: 435,
      props: { pip: true },
    });
  }

  setWorkspaceMode(mode) {
    if (shared("cc.office.big") === true && mode !== "office") {
      setShared("cc.office.big", false);
    }
    if (mode === "board") {
      run("layout.show", { id: "board" });
      run("layout.select", { stack: "board", child: "view-board" });
      run("layout.hide", { id: "terminals" });
    } else if (mode === "split") {
      run("layout.show", { id: "board" });
      run("layout.show", { id: "terminals" });
      run("layout.select", { stack: "board", child: "view-board" });
      run("layout.resize", { id: "board", weight: 2 });
      run("layout.resize", { id: "terminals", weight: 3 });
    } else if (mode === "terminal") {
      run("layout.hide", { id: "board" });
      run("layout.show", { id: "terminals" });
    } else if (mode === "office") {
      run("layout.show", { id: "board" });
      run("layout.show", { id: "terminals" });
      run("layout.select", { stack: "board", child: "view-office" });
      run("layout.resize", { id: "board", weight: 2 });
      run("layout.resize", { id: "terminals", weight: 3 });
    }
  }

  toggleInspectorTab(tabId, inspectorHidden, activeInspector) {
    if (!inspectorHidden && activeInspector === tabId) {
      run("layout.hide", { id: "inspector" });
      return;
    }
    run("layout.show", { id: "inspector" });
    run("layout.select", { stack: "inspector-stack", child: tabId });
  }

  segBtn(t, id, label, active, onClick, tip, dotCol = null) {
    const sqCol = dotCol ?? (active ? t.accent : t.dim);
    return h_flex()
      .id(id)
      .h(22)
      .px(7)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded(2)
      .text_size(9.5)
      .when(active, (el) =>
        el
          .bg(t.selected)
          .border(1)
          .border_color(alpha(dotCol ?? t.accent, "66"))
          .text_color(t.foreground)
          .font_semibold()
      )
      .when(!active, (el) =>
        el
          .border(1)
          .border_color("#00000000")
          .text_color(t.muted)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
      )
      .cursor_pointer()
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_mouse_down("left", stop)
      .on_click(onClick)
      .child(div().size(4).rounded(1).bg(sqCol))
      .child(label);
  }

  groupBox(t, children) {
    return h_flex()
      .p(1)
      .gap(1)
      .flex_none()
      .items_center()
      .rounded(3)
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .children(children);
  }

  iconBtn(t, id, iconPath, label, action, active = false) {
    return h_flex()
      .id(id)
      .h(22)
      .px(6)
      .gap(5)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(3)
      .border(1)
      .border_color(active ? alpha(t.accent, "66") : t.border)
      .when(active, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(!active, (el) => el.bg(t.surface).text_color(t.muted))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer()
      .tooltip(label)
      .on_mouse_down("left", stop)
      .on_click(action)
      .child(svg(iconPath).size(12).flex_none());
  }

  syncPendingNewSpace(spaceList, paneList) {
    if (checking()) return;

    // 1. Detect newly created space and add the Space Launcher mod tab
    const pending = shared("cc.pendingNewSpace");
    if (pending && typeof pending === "object") {
      if (Date.now() - (pending.at ?? 0) > 8000) {
        setShared("cc.pendingNewSpace", null);
      } else {
        const before = new Set(Array.isArray(pending.beforeIds) ? pending.beforeIds : []);
        const targetMachine = pending.machine ?? "";
        const created = spaceList.find(
          (s) => !before.has(s.id) && (s.machine ?? "") === targetMachine
        );
        if (created) {
          setShared("cc.pendingNewSpace", null);
          const tabs = created.tabs ?? [];
          if (tabs.length === 1) {
            const initTab = tabs[0];
            const hasLauncher = paneList.some(
              (p) => p.tab === initTab.id && p.mod === "cc-space-home"
            );
            if (!hasLauncher) {
              this.replacingTabs.set(created.id, {
                tabId: initTab.id,
                at: Date.now(),
              });
              run("tab.new", {
                space: created.id,
                name: "New Space",
                mod: "cc-space-home",
                props: {
                  spaceId: created.id,
                  machine: created.machine ?? "",
                },
              });
            }
          }
        }
      }
    }

    // 2. Manage launcher tab lifecycle across all spaces (always mounted in topbar):
    //    - Once a space has both its initial default shell tab and the launcher tab, close the default shell.
    //    - Once a space with a launcher tab gets any real tab (launched or dragged in), auto-close the launcher.
    const liveTabIds = new Set();
    for (const s of spaceList) {
      const tabs = s.tabs ?? [];
      for (const tb of tabs) liveTabIds.add(tb.id);

      const launcherTabs = tabs.filter((tb) =>
        paneList.some((p) => p.tab === tb.id && p.mod === "cc-space-home")
      );
      if (!launcherTabs.length || tabs.length < 2) continue;

      const repl = this.replacingTabs.get(s.id);
      if (repl) {
        const initStillThere = tabs.some((tb) => tb.id === repl.tabId);
        if (initStillThere) {
          if (!repl.closing) {
            repl.closing = true;
            run("tab.close", { id: repl.tabId, confirmed: true });
          }
          continue;
        }
        this.replacingTabs.delete(s.id);
      }

      const hasRealTab = tabs.some(
        (tb) => !launcherTabs.some((lt) => lt.id === tb.id)
      );
      if (hasRealTab) {
        for (const lt of launcherTabs) {
          if (!this.closingLaunchers.has(lt.id)) {
            this.closingLaunchers.add(lt.id);
            run("tab.close", { id: lt.id, confirmed: true });
          }
        }
      }
    }

    // Prune closed launcher ids
    for (const id of this.closingLaunchers) {
      if (!liveTabIds.has(id)) this.closingLaunchers.delete(id);
    }
  }

  renderTopbar(t) {
    const w = window();
    const root = layout();
    const sidebarHidden = Boolean(findNode(root, "sidebar")?.hidden);
    const boardNode = findNode(root, "board");
    const termsNode = findNode(root, "terminals");
    const inspectorNode = findNode(root, "inspector");
    const inspectorStack = findNode(root, "inspector-stack");

    const boardHidden = Boolean(boardNode?.hidden);
    const termsHidden = Boolean(termsNode?.hidden);
    const boardActive = boardNode?.active ?? "view-board";
    const inspectorHidden = Boolean(inspectorNode?.hidden);
    const activeInspector = inspectorStack?.active ?? "insp-review";

    const currentMode = boardHidden
      ? "terminal"
      : boardActive === "view-office"
      ? "office"
      : termsHidden
      ? "board"
      : "split";

    const boardView = shared("cc.board.view") ?? "board";
    const scope = shared("cc.board.scope") ?? "all";
    const cornerOn = shared("cc.office.corner") === true;

    const spaceList = spaces();
    const paneList = panes();
    this.syncPendingNewSpace(spaceList, paneList);
    const agentList = agents();
    const blocked = agentList.filter((a) => a.status === "blocked");
    const working = agentList.filter((a) => a.status === "working");

    const macLights = w?.platform === "macos" && w?.titlebar === "none" && !w?.fullscreen;
    const isWindows = w?.platform === "windows";
    const winIcon = (name) =>
      svg(`mods/tabs/win-${name}.svg`).size(isWindows ? 14 : 12);

    return h_flex()
      .id("cc-topbar")
      .size_full()
      .pl(macLights ? 78 : 8)
      .pr(8)
      .gap(6)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .text_size(11)
      // Left Brand Strip (aligned with Left Rail)
      .child(
        h_flex()
          .w(sidebarHidden ? 156 : 232)
          .flex_none()
          .items_center()
          .justify_between()
          .pr(8)
          .border_r(1)
          .border_color(t.border)
          .child(
            h_flex()
              .gap(7)
              .items_center()
              .child(
                h_flex()
                  .size(16)
                  .rounded(2)
                  .bg(alpha(t.accent, "22"))
                  .border(1)
                  .border_color(alpha(t.accent, "88"))
                  .items_center()
                  .justify_center()
                  .child(div().size(6).rounded(1).bg(t.accent))
              )
              .child(
                div()
                  .text_size(10.5)
                  .font_bold()
                  .text_color(t.foreground)
                  .child("COMMAND CENTER")
              )
          )
          .child(
            h_flex()
              .id("cc-palette-btn")
              .size(20)
              .items_center()
              .justify_center()
              .rounded(3)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Command Palette (Ctrl+Shift+P)")
              .on_mouse_down("left", stop)
              .on_click(() => run("app.palette"))
              .child(svg("mods/workspace-chrome/search.svg").size(12))
          )
      )
      // Sidebar toggle
      .child(
        this.iconBtn(
          t,
          "cc-toggle-sidebar",
          "mods/workspace-chrome/panel-left.svg",
          sidebarHidden ? "Show Left Rail (Ctrl+Shift+B)" : "Hide Left Rail (Ctrl+Shift+B)",
          () => run("layout.toggle", { id: "sidebar" }),
          !sidebarHidden
        )
      )
      // Mode switcher: BOARD | SPLIT | TERMINAL | OFFICE
      .child(
        this.groupBox(t, [
          this.segBtn(t, "cc-mode-board", "BOARD", currentMode === "board", () => this.setWorkspaceMode("board"), "Full-screen Board / Table"),
          this.segBtn(t, "cc-mode-split", "SPLIT", currentMode === "split", () => this.setWorkspaceMode("split"), "40/60 Board + Terminals"),
          this.segBtn(t, "cc-mode-terminal", "TERMINAL", currentMode === "terminal", () => this.setWorkspaceMode("terminal"), "Full-screen Terminals"),
          this.segBtn(t, "cc-mode-office", "OFFICE", currentMode === "office", () => this.setWorkspaceMode("office"), "Startup Firm Office & Roster"),
        ])
      )
      // Sub-view toggle when on Board / Split: CARDS | TABLE
      .when(currentMode === "board" || currentMode === "split", (el) =>
        el.child(
          this.groupBox(t, [
            this.segBtn(t, "cc-sub-cards", "CARDS", boardView === "board", () => setShared("cc.board.view", "board"), "Kanban Board view"),
            this.segBtn(t, "cc-sub-table", "TABLE", boardView === "list", () => setShared("cc.board.view", "list"), "Linear Table view"),
          ])
        )
      )
      // Spacer
      .child(div().flex_1())
      // Telemetry readout + blocked jump pill
      .when(blocked.length > 0, (el) =>
        el.child(
          h_flex()
            .id("cc-top-blocked")
            .h(22)
            .px(7)
            .gap(5)
            .flex_none()
            .items_center()
            .rounded(2)
            .bg(alpha(t.blocked, "22"))
            .border(1)
            .border_color(alpha(t.blocked, "88"))
            .text_size(9.5)
            .font_semibold()
            .text_color(t.blocked)
            .hover((s) => s.bg(alpha(t.blocked, "36")))
            .cursor_pointer()
            .tooltip("Jump to next blocked agent")
            .on_mouse_down("left", stop)
            .on_click(() => run("pane.focus", { pane: blocked[0].pane }))
            .child(
              div()
                .size(5)
                .rounded(1)
                .bg(t.blocked)
                .loop("opacity", { from: 0.35, to: 1, period: 900 })
            )
            .child(`${blocked.length} NEEDS YOU`)
        )
      )
      .child(
        div()
          .flex_none()
          .px(4)
          .text_size(9.5)
          .text_color(t.dim)
          .child(`${agentList.length} AGENTS / ${spaceList.length} SPACES`)
      )
      // Scope toggle: THIS SPACE | ALL SPACES
      .child(
        this.groupBox(t, [
          this.segBtn(t, "cc-scope-space", "THIS SPACE", scope === "space", () => setShared("cc.board.scope", "space"), "Show active space agents only"),
          this.segBtn(t, "cc-scope-all", "ALL SPACES", scope !== "space", () => setShared("cc.board.scope", "all"), "Show agents across all spaces"),
        ])
      )
      // Corner Mini-PiP Office toggle
      .child(
        this.groupBox(t, [
          this.segBtn(
            t,
            "cc-toggle-corner-office",
            "CORNER",
            cornerOn,
            () => setShared("cc.office.corner", !cornerOn),
            cornerOn ? "Hide bottom-right Corner Office PiP" : "Show bottom-right Corner Office PiP (Alt+Shift+C)",
            cornerOn ? t.done : null
          ),
        ])
      )
      // Right Inspector direct drawer buttons (Cerebro-style)
      .child(
        this.groupBox(
          t,
          INSPECTOR_TABS.map((tab) =>
            this.segBtn(
              t,
              `cc-top-${tab.id}`,
              tab.label,
              !inspectorHidden && activeInspector === tab.id,
              () => this.toggleInspectorTab(tab.id, inspectorHidden, activeInspector),
              tab.tip
            )
          )
        )
      )
      // LIVE status dot
      .child(
        h_flex()
          .flex_none()
          .pl(4)
          .gap(4)
          .items_center()
          .text_size(9.5)
          .font_semibold()
          .text_color(working.length > 0 ? t.working : t.done)
          .child(
            div()
              .size(5)
              .rounded_full()
              .bg(working.length > 0 ? t.working : t.done)
          )
          .child("LIVE")
      )
      // OS window buttons (Windows / Linux)
      .when(Boolean(w?.buttons), (el) =>
        el.child(
          h_flex()
            .ml(4)
            .gap(2)
            .items_center()
            .flex_none()
            .child(
              h_flex()
                .id("cc-win-min")
                .size(24)
                .items_center()
                .justify_center()
                .rounded(3)
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .cursor_pointer()
                .tooltip("Minimize")
                .on_mouse_down("left", stop)
                .on_click(() => run("window.minimize"))
                .child(winIcon("min"))
            )
            .child(
              h_flex()
                .id("cc-win-max")
                .size(24)
                .items_center()
                .justify_center()
                .rounded(3)
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .cursor_pointer()
                .tooltip(w.maximized ? "Restore" : "Maximize")
                .on_mouse_down("left", stop)
                .on_click(() => run("window.maximize"))
                .child(winIcon(w.maximized ? "restore" : "max"))
            )
            .child(
              h_flex()
                .id("cc-win-close")
                .size(24)
                .items_center()
                .justify_center()
                .rounded(3)
                .text_color(t.muted)
                .hover((s) => s.bg(alpha(t.ansi1, "cc")).text_color("#ffffff"))
                .cursor_pointer()
                .tooltip("Close window")
                .on_mouse_down("left", stop)
                .on_click(() => run("window.close"))
                .child(winIcon("close"))
            )
        )
      );
  }

  renderTerminalTabs(t) {
    const activeSpace = spaces().find((s) => s.active);
    const tabList = activeSpace?.tabs ?? [];
    const activeIdx = tabList.findIndex((tab) => tab.active);
    const selectedId = tabList[activeIdx]?.id ?? null;
    const allPanes = panes();
    const f = focused();

    if (selectedId !== this.selectedTab) {
      this.selectedTab = selectedId;
      if (activeIdx >= 0) this.scroll.scroll_to_item(activeIdx);
    }

    const tabEls = tabList.map((tab) => {
      const lead =
        allPanes.find((p) => p.tab === tab.id && p.program?.agent) ??
        allPanes.find((p) => p.tab === tab.id);
      const prog = lead?.program;
      const name = tabLabel(tab, lead);
      const paneCount = tab.panes ?? 1;

      return h_flex()
        .id(`cc-tab-${tab.id}`)
        .h(22)
        .px(7)
        .gap(5)
        .flex_none()
        .items_center()
        .rounded(2)
        .when(tab.active, (el) =>
          el
            .bg(t.selected)
            .border(1)
            .border_color(alpha(t.accent, "66"))
            .text_color(t.foreground)
            .font_semibold()
        )
        .when(!tab.active, (el) =>
          el
            .border(1)
            .border_color(t.border)
            .bg(t.chrome)
            .text_color(t.muted)
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
        )
        .cursor_pointer()
        .tooltip(name)
        .on_mouse_down("left", (e, cx) => {
          cx.stop_propagation();
          if (e.click_count === 2) run("tab.rename", { id: tab.id });
        })
        .on_click(() => run("tab.select", { id: tab.id }))
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          if (!activeSpace) return;
          openOverlay({
            mod: "menu",
            kind: "popup",
            width: 200,
            props: { tab: "tab", target: { id: tab.id, space: activeSpace.id } },
          });
        })
        .when(lead?.mod === "cc-space-home", (el) =>
          el.child(
            svg("mods/workspace-chrome/folder-plus.svg")
              .size(11)
              .flex_none()
              .text_color(tab.active ? t.accent : t.dim)
          )
        )
        .when(lead?.mod !== "cc-space-home" && Boolean(prog?.icon), (el) =>
          el.child(
            prog.tint
              ? svg(prog.icon)
                  .size(11)
                  .flex_none()
                  .text_color(tab.active ? t.foreground : t.dim)
              : image(prog.icon).size(11).flex_none()
          )
        )
        .child(div().max_w(140).truncate().text_size(10).child(name.toUpperCase()))
        .when(paneCount > 1, (el) =>
          el.child(div().text_size(9.5).text_color(t.dim).child(`·${paneCount}`))
        )
        .when(tab.status === "working", (el) =>
          el.child(
            svg("mods/workspace-chrome/spinner.svg")
              .size(10)
              .flex_none()
              .text_color(t.working)
              .spin(900)
          )
        )
        .when(tab.status === "blocked" || tab.status === "done", (el) =>
          el.child(div().size(5).rounded(1).flex_none().bg(t[tab.status]))
        )
        .when(tab.active, (el) =>
          el.child(
            div()
              .id(`cc-tab-close-${tab.id}`)
              .pl(2)
              .text_color(t.dim)
              .hover((s) => s.text_color(t.foreground))
              .tooltip("Close tab")
              .on_mouse_down("left", stop)
              .on_click((_e, cx) => {
                cx.stop_propagation();
                run("tab.close", { id: tab.id });
              })
              .child(svg("mods/pane/close.svg").size(10))
          )
        );
    });

    return h_flex()
      .id("cc-term-tabs")
      .size_full()
      .px(8)
      .gap(6)
      .items_center()
      .bg(t.surface)
      .border_b(1)
      .border_color(t.border)
      .text_size(10)
      .child(
        h_flex()
          .h(20)
          .px(6)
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
          .child("LIVE WORKSPACE")
          .child(div().w(8).h(3).rounded(1).bg(t.accent))
      )
      .when(Boolean(activeSpace), (el) =>
        el.child(
          div()
            .flex_none()
            .max_w(130)
            .truncate()
            .text_size(9.5)
            .text_color(t.muted)
            .child(
              `${(activeSpace.name || "SPACE").toUpperCase()}${
                activeSpace.branch ? ` / ${activeSpace.branch.toUpperCase()}` : ""
              }`
            )
        )
      )
      .child(
        h_flex()
          .id("cc-tab-strip")
          .flex_1()
          .min_w(0)
          .h_full()
          .gap(4)
          .items_center()
          .overflow_x_scroll()
          .track_scroll(this.scroll)
          .children(tabEls)
      )
      .child(
        h_flex()
          .gap(3)
          .items_center()
          .flex_none()
          .when(Boolean(f?.terminal), (el) => {
            const keyBtn = (id, label, keyStr, tip) =>
              h_flex()
                .id(id)
                .h(20)
                .px(5)
                .flex_none()
                .items_center()
                .justify_center()
                .rounded(2)
                .bg(t.chrome)
                .border(1)
                .border_color(t.border)
                .text_size(9)
                .font_medium()
                .text_color(t.muted)
                .hover((s) => s.bg(t.hover).text_color(t.foreground))
                .cursor_pointer()
                .tooltip(tip)
                .on_mouse_down("left", stop)
                .on_click(() =>
                  run("terminal.send_key", { keys: keyStr, terminal: f.terminal })
                )
                .child(label);
            return el.child(
              h_flex()
                .mr(3)
                .gap(2)
                .items_center()
                .child(keyBtn("cc-key-esc", "ESC", "escape", "Send Escape to focused terminal"))
                .child(keyBtn("cc-key-stab", "⇧TAB", "shift-tab", "Send Shift+Tab (cycle agent mode)"))
                .child(keyBtn("cc-key-ctrlc", "^C", "ctrl-c", "Send Ctrl+C interrupt"))
            );
          })
          .child(
            this.iconBtn(
              t,
              "cc-tab-new",
              "mods/workspace-chrome/plus.svg",
              "New tab / agent",
              () =>
                openOverlay({
                  mod: "cc-new-menu",
                  kind: "popup",
                  width: 264,
                  height: 536,
                  props: { machine: activeSpace?.machine ?? "" },
                })
            )
          )
          .when(Boolean(f?.pane), (el) =>
            el
              .child(
                this.iconBtn(
                  t,
                  "cc-split-right",
                  "mods/pane/split-right.svg",
                  "Split pane right (Ctrl+Shift+O)",
                  () => run("pane.split", { direction: "right" })
                )
              )
              .child(
                this.iconBtn(
                  t,
                  "cc-split-down",
                  "mods/pane/split-down.svg",
                  "Split pane down (Ctrl+Shift+E)",
                  () => run("pane.split", { direction: "down" })
                )
              )
              .child(
                this.iconBtn(
                  t,
                  "cc-pane-zoom",
                  "mods/pane/zoom.svg",
                  "Zoom / unzoom pane (Ctrl+Shift+Z)",
                  () => run("pane.zoom")
                )
              )
          )
      );
  }

  render() {
    const t = theme();
    if (props()?.part === "topbar") return this.renderTopbar(t);
    return this.renderTerminalTabs(t);
  }
}
