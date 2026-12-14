import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  theme,
  spaces,
  panes,
  knownAgents,
  hc,
  checking,
  run,
  openOverlay,
  closeOverlay,
  props,
  window,
  keys,
  shared,
  setShared,
} from "herdr";

const KNOWN = "new-menu.agents";

function formatShortcut(keysStr, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([
    ...Object.entries(labels),
    ["escape", "Esc"],
    ["pageup", "Page Up"],
    ["pagedown", "Page Down"],
  ]);
  const lowerAscii = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

  return (keysStr ?? "")
    .split(/\p{White_Space}+/u)
    .filter(Boolean)
    .map((stroke) => {
      const parts = stroke.split("-");
      const held = new Set();
      let key;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const lower = lowerAscii(part);
        const mod = modifier.get(lower);
        if (mod) {
          held.add(mod);
        } else if (i === parts.length - 1) {
          if (/^[A-Z]$/.test(part)) held.add("shift");
          key = lower;
        } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
          key = "-";
          break;
        } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
          key = part;
          i++;
        } else {
          return stroke;
        }
      }
      if (key === undefined) {
        key = ["shift", "control", "alt", "platform", "function"].find((mod) => held.has(mod));
        if (key === undefined) return stroke;
        held.delete(key);
      }
      const first = [...key][0] ?? "";
      const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
      return [
        ...Object.keys(labels)
          .filter((mod) => held.has(mod))
          .map((mod) => labels[mod]),
        label,
      ].join(mac ? "" : " ");
    })
    .join(", ");
}

function shortcut(name) {
  const k = keys().find((b) => b.section === "global" && b.action === name);
  return formatShortcut(k?.keys, window()?.platform === "macos");
}

function alpha(hex, aa) {
  if (!hex || typeof hex !== "string") return "#888888" + aa;
  return hex.slice(0, 7) + aa;
}

export default class CCNewMenu extends View {
  init(p, cx) {
    const activeMachine = spaces().find((s) => s.active)?.machine ?? "";
    this.machine = typeof p?.machine === "string" ? p.machine : activeMachine;
    this.remoteMachines = [];
    this.agents = shared(KNOWN)?.[this.machine] ?? [];
    this.failed = false;
    this.loadSeq = 0;
    this.handle = cx.focus_handle();
    this.handle.focus();
    if (checking()) return;
    this.loadAgents(this.machine, cx);
    this.loadMachines(cx);
  }

  loadMachines(cx) {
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

  loadAgents(machine, cx) {
    const where = machine ?? "";
    const seq = ++this.loadSeq;
    this.failed = false;
    this.agents = shared(KNOWN)?.[where] ?? [];
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: where || undefined });
        if (seq !== this.loadSeq) return;
        this.agents = list;
        setShared(KNOWN, { ...shared(KNOWN), [where]: list });
      } catch {
        if (seq !== this.loadSeq) return;
        this.failed = true;
      }
      cx.notify();
    });
  }

  selectMachine(machine, cx) {
    const next = machine ?? "";
    if (next === this.machine) return;
    this.machine = next;
    this.loadAgents(next, cx);
  }

  targetSpace() {
    const where = this.machine ?? "";
    const all = spaces();
    const onMachine = all.filter((s) => (s.machine ?? "") === where);
    return onMachine.find((s) => s.active) ?? onMachine[0] ?? null;
  }

  row(id, icon, name, action, hint = "", enabled = true) {
    const t = theme();
    return h_flex()
      .id(id)
      .h(31)
      .px(9)
      .gap(10)
      .rounded(7)
      .items_center()
      .flex_none()
      .text_color(enabled ? t.foreground : t.dim)
      .when(enabled, (el) => el.hover((s) => s.bg(t.selected)))
      .on_click(() => {
        if (enabled) {
          closeOverlay(props().overlay);
          action();
        }
      })
      .child(icon)
      .child(div().flex_1().child(name))
      .child(div().text_size(11).text_color(t.dim).child(hint));
  }

  render() {
    const t = theme();
    const space = this.targetSpace();
    const where = this.machine ?? "";

    const remoteNames = [
      ...new Set([
        ...spaces().map((s) => s.machine).filter(Boolean),
        ...this.remoteMachines.map((m) => m.name).filter(Boolean),
        ...(where ? [where] : []),
      ]),
    ].sort();
    const showSwitcher = remoteNames.length > 0;

    const openTerminal = () => {
      if (space) run("tab.new", { space: space.id });
      else run("space.new", { machine: where });
    };

    const startAgent = (agent) => {
      if (space) run("tab.new", { space: space.id, argv: agent.run });
      else run("space.new", { machine: where, argv: agent.run });
    };

    const installed = this.agents.filter((a) => a.installed);
    const choices = this.failed
      ? installed
      : [...installed, ...this.agents.filter((a) => !a.installed).slice(0, 2)];

    const switcherH = showSwitcher ? 34 : 0;
    const totalH = Math.min(
      525,
      167 + switcherH + Math.max(1, choices.length + (this.failed ? 1 : 0)) * 31
    );

    const machinePill = (id, label, value) => {
      const active = where === value;
      return div()
        .id(id)
        .h(22)
        .px(8)
        .flex()
        .items_center()
        .rounded(5)
        .text_size(11)
        .font_semibold()
        .cursor_pointer()
        .bg(active ? alpha(t.accent, "28") : t.surface)
        .border(1)
        .border_color(active ? t.accent : t.border)
        .text_color(active ? t.accent : t.muted)
        .hover((s) => s.bg(active ? alpha(t.accent, "36") : t.hover))
        .on_click((_e, cx) => this.selectMachine(value, cx))
        .child(label);
    };

    return v_flex()
      .min_h(0)
      .w_full()
      .h(totalH)
      .bg(t.popover)
      .p(5)
      .text_size(12.8)
      .id("cc-new-menu")
      .track_focus(this.handle)
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const agent = /^[1-9]$/.test(e.key) ? installed[Number(e.key) - 1] : null;
        if (!agent) return;
        closeOverlay(props().overlay);
        startAgent(agent);
      })
      .when(showSwitcher, (el) =>
        el.child(
          h_flex()
            .flex_none()
            .px(6)
            .pt(2)
            .pb(6)
            .gap(4)
            .items_center()
            .child(div().text_size(10.5).text_color(t.dim).child("On:"))
            .child(machinePill("cc-nm-local", "This computer", ""))
            .children(
              remoteNames.map((m) => machinePill(`cc-nm-${m}`, m, m))
            )
        )
      )
      .child(
        this.row(
          "terminal",
          svg("icons/shell.svg").size(14),
          "Terminal",
          openTerminal,
          shortcut("tab.new")
        )
      )
      .child(div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child("Start an agent"))
      .child(
        v_flex()
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .children(
            choices.map((a, i) =>
              this.row(
                a.key,
                a.tint
                  ? svg(a.icon).size(14).text_color(t.foreground)
                  : image(a.icon).size(14),
                a.name,
                () => startAgent(a),
                a.installed ? (i < 9 ? String(i + 1) : "") : "not installed",
                a.installed
              )
            )
          )
          .when(this.failed || this.agents.length === 0, (el) =>
            el.child(
              div()
                .px(9)
                .py(6)
                .text_color(t.dim)
                .child(
                  this.failed
                    ? "Could not check installed agents"
                    : "Checking installed agents…"
                )
            )
          )
      )
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(
        this.row(
          "space",
          div().w(14).child("+"),
          "New space",
          () => {
            setShared("cc.pendingNewSpace", {
              beforeIds: spaces().map((s) => s.id),
              machine: where,
              at: Date.now(),
            });
            run("space.new", { machine: where });
          },
          shortcut("space.new")
        )
      )
      .child(
        this.row(
          "worktree",
          svg("mods/workspace-chrome/branch.svg").size(14),
          "New worktree…",
          () =>
            openOverlay({
              mod: "worktree",
              kind: "dialog",
              width: 460,
              height: 280,
              props: {
                space: space?.id,
                folder: panes().find((p) => p.focused)?.cwd,
                action: "new",
              },
            }),
          "",
          Boolean(space)
        )
      )
      .child(
        this.row(
          "worktree-open",
          svg("mods/workspace-chrome/branch.svg").size(14),
          "Open worktree…",
          () =>
            openOverlay({
              mod: "worktree",
              kind: "dialog",
              width: 560,
              height: 480,
              props: {
                space: space?.id,
                folder: panes().find((p) => p.focused)?.cwd,
                action: "open",
              },
            }),
          "",
          Boolean(space)
        )
      );
  }
}
