// Command Center Terminal Pane Header & Rename Terminal Dialog
// - Pane header: shows synced pane/tab name, double-click or pencil icon opens Rename dialog
// - Rename dialog (props().renameDialog === true): modal overlay with guaranteed focus,
//   Enter/Save syncs pane.rename + tab.rename (for single-pane tabs) directly to herdr-core & Herdr Mobile.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { panes, spaces, props, run, closeOverlay, openOverlay, theme, home } from "herdr";

function alpha(color, aa) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  if (color.length === 4) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}${aa}`;
  }
  return `${color.slice(0, 7)}${aa}`;
}

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint
    ? svg(p.icon).size(size).flex_none().text_color(color)
    : image(p.icon).w(size).h(size).flex_none();
}

function shortFolder(cwd) {
  if (!cwd) return "";
  const norm = cwd.replace(/\\/g, "/");
  const h = home().replace(/\\/g, "/").replace(/\/+$/, "");
  if (norm.toLowerCase() === h.toLowerCase()) return "~";
  if (norm.toLowerCase().startsWith(h.toLowerCase() + "/")) return "~" + norm.slice(h.length);
  return norm;
}

function programInk(base, background) {
  const rgb = [1, 3, 5].map((i) => parseInt(background.slice(i, i + 2), 16));
  const linear = (channel) => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
  const black = (light + 0.05) / 0.05;
  const white = 1.05 / (light + 0.05);
  const ink = black >= white ? 0 : 255;
  const mix = (weight) =>
    "#" +
    rgb
      .map((channel) =>
        Math.round(channel + (ink - channel) * weight)
          .toString(16)
          .padStart(2, "0")
      )
      .join("");
  const foreground = mix(1);
  return {
    ...base,
    foreground,
    muted: foreground,
    dim: mix(0.78),
    hover: mix(0.12),
    accent: foreground,
    working: foreground,
    blocked: foreground,
    done: foreground,
  };
}

function findTabForPane(tabId) {
  for (const s of spaces()) {
    const found = (s.tabs ?? []).find((t) => t.id === tabId);
    if (found) return { space: s, tab: found };
  }
  return { space: null, tab: null };
}

export function openTerminalRenameDialog({ paneId, tabId, currentName, address }) {
  openOverlay({
    mod: "cc-pane",
    kind: "dialog",
    width: 400,
    props: {
      renameDialog: true,
      paneId,
      tabId,
      currentName: currentName ?? "",
      address: address ?? "",
    },
  });
}

export default class CommandPaneHeader extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.renameDialog) {
      this.dialog = true;
      this.text = p.currentName ?? "";
      this.input = InputState.new({
        value: this.text,
        placeholder: "e.g. Command Center UI, API Auth…",
      });
      if (this.text) {
        this.input.set_selected_range({ start: 0, end: this.text.length });
      }
      this.input.on("change", (_e, cx) => {
        this.text = this.input.value();
        cx.notify();
      });
      this.input.on("submit", () => this.submitDialog());
      this.inputFocused = true;
      this.input.on("focus", (_e, cx) => {
        this.inputFocused = true;
        cx.notify();
      });
      this.input.on("blur", (_e, cx) => {
        this.inputFocused = false;
        cx.notify();
      });
      this.handle = cx.focus_handle();
      this.input.focus();
      cx.timer.after(120, () => this.input.focus());
      cx.timer.after(450, () => this.input.focus());
      return;
    }

    this.dialog = false;
    this.hovered = false;
  }

  submitDialog() {
    const p = props() ?? {};
    const nextName = (this.text ?? "").trim();
    closeOverlay(p.overlay);
    if (p.paneId) {
      run("pane.rename", { pane: p.paneId, name: nextName });
      const sameTabCount = panes().filter((x) => x.tab === p.tabId).length;
      if (p.tabId && sameTabCount <= 1) {
        run("tab.rename", { id: p.tabId, name: nextName });
      }
    } else if (p.tabId) {
      run("tab.rename", { id: p.tabId, name: nextName });
    }
  }

  renderDialog(t) {
    const p = props() ?? {};
    const close = () => closeOverlay(p.overlay);
    const btn = (id, label, primary, action) =>
      h_flex()
        .id(id)
        .h(30)
        .px(13)
        .items_center()
        .rounded(7)
        .border(1)
        .border_color(primary ? t.solid : t.input)
        .bg(primary ? t.solid : t.raised)
        .text_color(primary ? t.solid_foreground : t.foreground)
        .text_size(12)
        .font_medium()
        .cursor_pointer()
        .hover((s) => s.opacity(0.88))
        .on_click(action)
        .child(label);

    return v_flex()
      .id("cc-rename-dialog")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          close();
          cx.stop_propagation();
        }
      })
      .w_full()
      .min_h(0)
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_color(t.foreground)
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .child(
            div()
              .text_size(14.5)
              .font_semibold()
              .child(p.address ? `Rename terminal (${p.address})` : "Rename terminal")
          )
          .child(div().text_size(11).text_color(t.dim).child("Esc"))
      )
      .child(
        div()
          .text_size(11.5)
          .text_color(t.dim)
          .child("Updates the terminal & tab name (syncs live to Herdr Mobile). Leave blank to reset.")
      )
      .child(
        Input.new(this.input)
          .h(34)
          .px(10)
          .rounded(7)
          .border(1)
          .border_color(this.inputFocused ? t.accent : t.input)
          .bg(t.background)
          .text_size(12.5)
          .text_color(t.foreground)
      )
      .child(
        h_flex()
          .pt(6)
          .gap(8)
          .justify_end()
          .child(btn("cc-ren-cancel", "Cancel", false, close))
          .child(btn("cc-ren-save", "Save", true, () => this.submitDialog()))
      );
  }

  button(t, id, iconPath, label, action) {
    return div()
      .id(id)
      .p(3)
      .rounded(4)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer()
      .tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => {
        cx.stop_propagation();
        action(cx);
      })
      .child(svg(iconPath).size(13));
  }

  render() {
    const base = theme();
    if (this.dialog) return this.renderDialog(base);

    const pane = props()?.pane;
    const all = panes();
    const p = all.find((x) => x.pane === pane);
    if (!p) return div();

    const isLauncher = p.mod === "cc-space-home";
    const background = p.program_background;
    const t = background ? programInk(base, background) : base;
    const { space, tab } = findTabForPane(p.tab);
    const sameTabCount = all.filter((x) => x.tab === p.tab).length;

    if (isLauncher) {
      return h_flex()
        .id(`cc-pane-head-${pane}`)
        .size_full()
        .px(10)
        .gap(7)
        .items_center()
        .bg(t.surface)
        .border_b(1)
        .border_color(t.border)
        .text_size(10.5)
        .on_click(() => run("pane.focus", { pane }))
        .child(
          svg("mods/workspace-chrome/folder-plus.svg")
            .size(13)
            .flex_none()
            .text_color(t.accent)
        )
        .child(
          div()
            .flex_none()
            .font_semibold()
            .text_color(t.foreground)
            .child(`${(space?.name || "NEW SPACE").toUpperCase()} · LAUNCHER`)
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(10)
            .text_color(t.dim)
            .child("Pick an agent, open a terminal, or drag a session onto this space")
        );
    }

    const rawTitle =
      p.title && p.title !== p.terminal && !/^t\d+$/.test(p.title) ? p.title.trim() : null;
    const isPathTitle =
      Boolean(rawTitle) &&
      (/^[~/]|^[A-Za-z]:[\\/]/.test(rawTitle.replace(/^[^\p{L}\p{N}~/]+/u, "")) ||
        /\.(?:exe|cmd|bat|ps1)$/i.test(rawTitle));
    const cleanLiveTitle = rawTitle && !isPathTitle ? rawTitle : null;
    const progName = p.program?.name || "Terminal";
    const tabNamed = tab?.named && tab.name && tab.name !== progName ? tab.name : null;

    const displayName =
      p.name ||
      (sameTabCount <= 1 ? tabNamed : null) ||
      cleanLiveTitle ||
      (p.terminal ? `${progName} · ${p.terminal}` : progName);
    const editableInitial = p.name || (sameTabCount <= 1 ? tabNamed : "") || "";
    const showProgPill =
      Boolean(p.program?.name) &&
      !displayName.toLowerCase().startsWith(progName.toLowerCase());

    const triggerRename = () =>
      openTerminalRenameDialog({
        paneId: pane,
        tabId: p.tab,
        currentName: editableInitial,
        address: p.terminal,
      });

    const pic = icon(p.program, 13, p.focused ? t.foreground : t.dim);
    const st = p.status;

    return h_flex()
      .id(`cc-pane-head-${pane}`)
      .size_full()
      .px(10)
      .gap(7)
      .items_center()
      .when(!background, (el) => el.bg(t.surface))
      .border_b(1)
      .border_color(t.border)
      .text_size(10.5)
      .on_hover((hovered, cx) => {
        this.hovered = hovered;
        cx.notify();
      })
      .on_click(() => run("pane.focus", { pane }))
      .when(Boolean(pic), (el) =>
        el.child(div().flex_none().opacity(p.focused || background ? 1 : 0.65).child(pic))
      )
      .when(showProgPill, (row) =>
        row
          .child(
            div()
              .flex_none()
              .text_size(10)
              .font_semibold()
              .text_color(p.focused ? t.foreground : t.muted)
              .child(progName.toUpperCase())
          )
          .child(div().w(7).h(3).flex_none().rounded(1).bg(p.focused ? t.accent : t.dim))
      )
      .child(
        div()
          .id(`cc-pane-title-${pane}`)
          .flex_none()
          .truncate()
          .max_w(220)
          .font_semibold()
          .text_color(p.focused ? t.foreground : t.muted)
          .tooltip("Double-click to rename terminal (syncs to Herdr Mobile)")
          .on_mouse_down("left", (e, cx) => {
            if (e.click_count === 2) {
              cx.stop_propagation();
              triggerRename();
            }
          })
          .child(displayName.toUpperCase())
      )
      .when(p.zoomed, (el) =>
        el.child(
          h_flex()
            .id(`cc-ph-zoomed-${pane}`)
            .flex_none()
            .h(18)
            .px(6)
            .gap(4)
            .items_center()
            .rounded(2)
            .bg(alpha(t.accent, "24"))
            .border(1)
            .border_color(alpha(t.accent, "66"))
            .text_size(9.5)
            .font_semibold()
            .text_color(t.accent)
            .cursor_pointer()
            .tooltip("Show all panes")
            .on_click((_e, cx) => {
              cx.stop_propagation();
              run("pane.zoom", { pane });
            })
            .child(svg("mods/pane/unzoom.svg").size(10))
            .child(`ZOOMED · ${sameTabCount}`)
        )
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_size(10)
          .text_color(t.dim)
          .child(p.branch ? `${shortFolder(p.cwd)} · ${p.branch}` : shortFolder(p.cwd))
      )
      .when(Boolean(p.terminal) && !this.hovered, (el) =>
        el.child(
          div()
            .flex_none()
            .text_size(9.5)
            .text_color(t.dim)
            .child(String(p.terminal).toUpperCase())
        )
      )
      .when(st === "working", (el) =>
        el.child(
          svg("mods/workspace-chrome/spinner.svg")
            .size(11)
            .flex_none()
            .text_color(t.working)
            .spin(900)
        )
      )
      .when(st === "blocked", (el) =>
        el.child(
          div()
            .flex_none()
            .px(6)
            .h(16)
            .flex()
            .items_center()
            .rounded(2)
            .bg(alpha(t.blocked, "26"))
            .border(1)
            .border_color(alpha(t.blocked, "88"))
            .text_size(9)
            .font_semibold()
            .text_color(t.blocked)
            .child("NEEDS YOU")
        )
      )
      .when(st === "done", (el) =>
        el.child(div().size(6).flex_none().rounded(1).bg(t.done))
      )
      .when(!st || st === "idle", (el) =>
        el.child(div().size(5).flex_none().rounded_full().bg(p.focused ? t.muted : t.dim))
      )
      .when(this.hovered, (el) =>
        el
          .child(
            this.button(
              t,
              `cc-ph-ren-${pane}`,
              "mods/workspace-chrome/square-pen.svg",
              "Rename terminal (syncs to Mobile)",
              triggerRename
            )
          )
          .child(
            this.button(
              t,
              `cc-ph-r-${pane}`,
              "mods/pane/split-right.svg",
              "Split right",
              () => run("pane.split", { direction: "right", pane })
            )
          )
          .child(
            this.button(
              t,
              `cc-ph-d-${pane}`,
              "mods/pane/split-down.svg",
              "Split down",
              () => run("pane.split", { direction: "down", pane })
            )
          )
          .child(
            this.button(
              t,
              `cc-ph-z-${pane}`,
              p.zoomed ? "mods/pane/unzoom.svg" : "mods/pane/zoom.svg",
              p.zoomed ? "Unzoom pane" : "Zoom pane",
              () => run("pane.zoom", { pane })
            )
          )
          .child(
            this.button(
              t,
              `cc-ph-x-${pane}`,
              "mods/pane/close.svg",
              "Close pane",
              () => run("pane.close", { pane })
            )
          )
      );
  }
}
