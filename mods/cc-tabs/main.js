// Command Center Top Titlebar (part: "topbar") & Terminal Tab Switcher (part: "tabs")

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
    if (checking() || props()?.part !== "topbar") return;
    cx.spawn(async () => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "open_office") this.openOfficePip();
        if (cmd === "toggle_corner") {
          setShared("cc.office.corner", shared("cc.office.corner") !== true);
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

  iconBtn(t, id, iconPath, label, action, active = false) {
    return h_flex()
      .id(id)
      .h(24)
      .px(6)
      .gap(5)
      .flex_none()
      .items_center()
      .justify_center()
      .rounded(5)
      .when(active, (el) => el.bg(t.selected).text_color(t.foreground))
      .when(!active, (el) => el.text_color(t.muted))
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer()
      .tooltip(label)
      .on_mouse_down("left", stop)
      .on_click(action)
      .child(svg(iconPath).size(14).flex_none());
  }

  renderTopbar(t) {
    const w = window();
    const root = layout();
    const sidebarHidden = Boolean(findNode(root, "sidebar")?.hidden);
    const cornerOn = shared("cc.office.corner") === true;
    const boardHidden = Boolean(findNode(root, "board")?.hidden);
    const inspectorHidden = Boolean(findNode(root, "inspector")?.hidden);
    const activeSpace = spaces().find((s) => s.active);
    const agentList = agents();
    const blocked = agentList.filter((a) => a.status === "blocked");
    const working = agentList.filter((a) => a.status === "working");
    const macLights = w?.platform === "macos" && w?.titlebar === "none" && !w?.fullscreen;
    const isWindows = w?.platform === "windows";
    const winIcon = (name) =>
      svg(`mods/tabs/win-${name}.svg`).size(isWindows ? 15 : 13);

    return h_flex()
      .id("cc-topbar")
      .size_full()
      .pl(macLights ? 78 : 8)
      .pr(8)
      .gap(8)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .text_size(12)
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
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .flex_none()
          .child(
            div()
              .text_size(12)
              .font_semibold()
              .text_color(t.foreground)
              .child("Command Center")
          )
          .when(Boolean(activeSpace), (el) =>
            el
              .child(div().text_color(t.dim).child("/"))
              .child(
                div()
                  .max_w(160)
                  .truncate()
                  .text_size(12)
                  .text_color(t.muted)
                  .child(activeSpace.name || "Space")
              )
              .when(Boolean(activeSpace.branch), (b) =>
                b.child(
                  h_flex()
                    .h(18)
                    .px(6)
                    .gap(4)
                    .items_center()
                    .rounded(4)
                    .bg(t.raised)
                    .text_size(10.5)
                    .text_color(t.muted)
                    .child(svg("mods/workspace-chrome/branch.svg").size(10))
                    .child(div().max_w(110).truncate().child(activeSpace.branch))
                )
              )
          )
      )
      .child(
        h_flex()
          .id("cc-palette-btn")
          .h(24)
          .px(8)
          .gap(6)
          .flex_none()
          .items_center()
          .rounded(5)
          .bg(t.surface)
          .border(1)
          .border_color(t.border)
          .text_size(11)
          .text_color(t.dim)
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .cursor_pointer()
          .on_mouse_down("left", stop)
          .on_click(() => run("app.palette"))
          .child(svg("mods/workspace-chrome/search.svg").size(12))
          .child("Commands")
      )
      .child(div().flex_1())
      .when(blocked.length > 0, (el) =>
        el.child(
          h_flex()
            .id("cc-top-blocked")
            .h(22)
            .px(8)
            .gap(5)
            .flex_none()
            .items_center()
            .rounded(11)
            .bg(alpha(t.blocked, "26"))
            .text_size(11)
            .font_semibold()
            .text_color(t.blocked)
            .hover((s) => s.bg(alpha(t.blocked, "3c")))
            .cursor_pointer()
            .tooltip("Jump to next agent needing attention")
            .on_mouse_down("left", stop)
            .on_click(() => run("pane.focus", { pane: blocked[0].pane }))
            .child(
              div()
                .size(6)
                .rounded_full()
                .bg(t.blocked)
                .loop("opacity", { from: 0.4, to: 1, period: 1000 })
            )
            .child(`${blocked.length} needs you`)
        )
      )
      .when(working.length > 0, (el) =>
        el.child(
          h_flex()
            .h(22)
            .px(8)
            .gap(5)
            .flex_none()
            .items_center()
            .rounded(11)
            .bg(alpha(t.working, "1c"))
            .text_size(11)
            .text_color(t.working)
            .child(
              svg("mods/workspace-chrome/spinner.svg")
                .size(11)
                .text_color(t.working)
                .spin(900)
            )
            .child(`${working.length} working`)
        )
      )
      .child(
        h_flex()
          .gap(3)
          .items_center()
          .flex_none()
          .child(
            this.iconBtn(
              t,
              "cc-toggle-corner-office",
              "mods/workspace-chrome/monitor.svg",
              cornerOn
                ? "Hide bottom-right Corner Office PiP"
                : "Show bottom-right Corner Office PiP",
              () => setShared("cc.office.corner", !cornerOn),
              cornerOn
            ).child(div().text_size(11).child("Corner"))
          )
          .child(
            this.iconBtn(
              t,
              "cc-open-office-pip",
              "mods/pane/zoom.svg",
              "Pop out Firm Office PiP window (Alt+Shift+O)",
              () => this.openOfficePip(),
              false
            ).child(div().text_size(11).child("Office"))
          )
          .child(
            this.iconBtn(
              t,
              "cc-toggle-board",
              "mods/workspace-chrome/layers.svg",
              boardHidden ? "Show Board / List pane" : "Hide Board / List pane",
              () => run("layout.toggle", { id: "board" }),
              !boardHidden
            ).child(div().text_size(11).child("Board"))
          )
          .child(
            this.iconBtn(
              t,
              "cc-toggle-inspector",
              "mods/workspace-chrome/panel-right.svg",
              inspectorHidden ? "Show Right Inspector" : "Hide Right Inspector",
              () => run("layout.toggle", { id: "inspector" }),
              !inspectorHidden
            ).child(div().text_size(11).child("Inspector"))
          )
      )
      .when(Boolean(w?.buttons), (el) =>
        el.child(
          h_flex()
            .ml(6)
            .gap(4)
            .items_center()
            .flex_none()
            .child(
              h_flex()
                .id("cc-win-min")
                .size(26)
                .items_center()
                .justify_center()
                .rounded(5)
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
                .size(26)
                .items_center()
                .justify_center()
                .rounded(5)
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
                .size(26)
                .items_center()
                .justify_center()
                .rounded(5)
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
        .h(24)
        .px(8)
        .gap(5)
        .flex_none()
        .items_center()
        .rounded(5)
        .when(tab.active, (el) =>
          el
            .bg(t.background)
            .border(1)
            .border_color(t.border)
            .text_color(t.foreground)
            .font_medium()
        )
        .when(!tab.active, (el) =>
          el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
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
        .when(Boolean(prog?.icon), (el) =>
          el.child(
            prog.tint
              ? svg(prog.icon)
                  .size(12)
                  .flex_none()
                  .text_color(tab.active ? t.foreground : t.dim)
              : image(prog.icon).size(12).flex_none()
          )
        )
        .child(div().max_w(140).truncate().text_size(11.5).child(name))
        .when(paneCount > 1, (el) =>
          el.child(
            div()
              .text_size(10)
              .text_color(t.dim)
              .child(`·${paneCount}`)
          )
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
          el.child(
            div()
              .size(6)
              .rounded_full()
              .flex_none()
              .bg(t[tab.status])
          )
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
              .child(svg("mods/pane/close.svg").size(11))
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
      .text_size(11.5)
      .child(
        div()
          .flex_none()
          .text_size(10)
          .font_semibold()
          .text_color(t.dim)
          .child("TERMINALS")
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
          .gap(2)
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
                .rounded(4)
                .bg(t.chrome)
                .border(1)
                .border_color(t.border)
                .text_size(9.5)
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
                .mr(4)
                .gap(3)
                .items_center()
                .child(keyBtn("cc-key-esc", "Esc", "escape", "Send Escape to focused terminal"))
                .child(keyBtn("cc-key-stab", "⇧Tab", "shift-tab", "Send Shift+Tab (cycle agent mode)"))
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
                  mod: "new-menu",
                  kind: "popup",
                  width: 250,
                  height: 512,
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
