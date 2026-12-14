import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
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
const ROSTER = [
  "Bob", "Greg", "Paul", "Sam", "Mia", "Zoe",
  "Max", "Leo", "Ada", "Kai", "Eli", "Dan",
  "Ben", "Ray", "Nora", "Ava",
];
const QUICK_NAMES = ["Bob", "Greg", "Paul", "Sam", "Mia", "Zoe"];
const QUICK_TASKS = ["dev", "qa", "review", "bugfix", "plan", "docs"];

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

function slugify(raw, maxLen = 18) {
  const s = String(raw || "")
    .trim()
    .replace(/^.*[\\/]/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return (s || "work").slice(0, maxLen).replace(/-+$/, "");
}

function usedFirstNames() {
  const used = new Set();
  for (const s of spaces()) {
    for (const t of s.tabs ?? []) {
      if (t.named && t.name) {
        const first = t.name.split(/[-_\s]/)[0]?.toLowerCase();
        if (first) used.add(first);
      }
    }
  }
  for (const p of panes()) {
    if (p.name) {
      const first = p.name.split(/[-_\s]/)[0]?.toLowerCase();
      if (first) used.add(first);
    }
  }
  return used;
}

function pickNextName(used) {
  for (const n of ROSTER) {
    if (!used.has(n.toLowerCase())) return n;
  }
  return ROSTER[0];
}

export default class CCNewMenu extends View {
  init(p, cx) {
    const activeMachine = spaces().find((s) => s.active)?.machine ?? "";
    this.machine = typeof p?.machine === "string" ? p.machine : activeMachine;
    this.remoteMachines = [];
    this.agents = shared(KNOWN)?.[this.machine] ?? [];
    this.failed = false;
    this.loadSeq = 0;

    const used = usedFirstNames();
    this.selectedName = pickNextName(used);
    this.selectedTask = "dev";
    this.project = slugify(this.targetSpace()?.name || this.targetSpace()?.folder || "work");
    this.customEdited = false;
    this.sessionName = this.suggestedName();

    this.nameInput = InputState.new({ placeholder: "Name-project-task (e.g. Greg-qa-auth)" });
    this.nameInput.set_value(this.sessionName);
    this.nameInput.on("change", (_e, cx) => {
      const next = this.nameInput.value();
      if (next !== this.sessionName) {
        this.sessionName = next;
        this.customEdited = true;
        cx.notify();
      }
    });
    this.nameInput.on("submit", (_e, cx) => {
      this.nameInput.blur();
      this.handle.focus();
      cx.notify();
    });

    this.handle = cx.focus_handle();
    this.handle.focus();
    if (checking()) return;
    this.loadAgents(this.machine, cx);
    this.loadMachines(cx);
  }

  suggestedName() {
    return `${this.selectedName}-${this.project}-${this.selectedTask}`;
  }

  applySuggested(cx) {
    this.customEdited = false;
    this.sessionName = this.suggestedName();
    this.nameInput.set_value(this.sessionName);
    cx.notify();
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
    const sp = this.targetSpace();
    this.project = slugify(sp?.name || sp?.folder || (next || "work"));
    if (!this.customEdited) {
      this.sessionName = this.suggestedName();
      this.nameInput.set_value(this.sessionName);
    }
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
      .h(30)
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
    const used = usedFirstNames();
    const finalName = this.sessionName.trim() || this.suggestedName();

    const remoteNames = [
      ...new Set([
        ...spaces().map((s) => s.machine).filter(Boolean),
        ...this.remoteMachines.map((m) => m.name).filter(Boolean),
        ...(where ? [where] : []),
      ]),
    ].sort();
    const showSwitcher = remoteNames.length > 0;

    const openTerminal = () => {
      if (space) run("tab.new", { space: space.id, name: finalName });
      else run("space.new", { machine: where, tab: finalName });
    };

    const startAgent = (agent) => {
      let argv = Array.isArray(agent.run) ? [...agent.run] : agent.run;
      if (
        Array.isArray(argv) &&
        (agent.key === "claude" || argv[0] === "claude") &&
        !argv.includes("--name")
      ) {
        argv = [...argv, "--name", finalName];
      }
      if (space) run("tab.new", { space: space.id, name: finalName, argv });
      else run("space.new", { machine: where, tab: finalName, argv });
    };

    const installed = this.agents.filter((a) => a.installed);
    const choices = this.failed
      ? installed
      : [...installed, ...this.agents.filter((a) => !a.installed).slice(0, 2)];

    const switcherH = showSwitcher ? 30 : 0;
    const namingH = 98;
    const totalH = Math.min(
      620,
      166 + switcherH + namingH + Math.max(1, choices.length + (this.failed ? 1 : 0)) * 30
    );

    const pill = (id, label, active, dimmed, onClick) =>
      div()
        .id(id)
        .h(20)
        .px(6)
        .flex()
        .items_center()
        .rounded(4)
        .text_size(10)
        .font_semibold()
        .cursor_pointer()
        .bg(active ? alpha(t.accent, "2a") : t.surface)
        .border(1)
        .border_color(active ? t.accent : t.border)
        .text_color(active ? t.accent : dimmed ? t.dim : t.muted)
        .hover((s) => s.bg(active ? alpha(t.accent, "3a") : t.hover))
        .on_click(onClick)
        .child(label);

    return v_flex()
      .min_h(0)
      .w_full()
      .h(totalH)
      .bg(t.popover)
      .p(6)
      .text_size(12.5)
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
            .px(4)
            .pt(1)
            .pb(6)
            .gap(4)
            .items_center()
            .child(div().text_size(10.5).text_color(t.dim).child("On:"))
            .child(
              pill("cc-nm-local", "This computer", where === "", false, (_e, cx) =>
                this.selectMachine("", cx)
              )
            )
            .children(
              remoteNames.map((m) =>
                pill(`cc-nm-${m}`, m, where === m, false, (_e, cx) =>
                  this.selectMachine(m, cx)
                )
              )
            )
        )
      )
      .child(
        v_flex()
          .flex_none()
          .px(4)
          .pb(6)
          .gap(5)
          .child(
            h_flex()
              .items_center()
              .justify_between()
              .child(
                div()
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(t.dim)
                  .child("Session name (Name-Project-Task)")
              )
              .child(
                div()
                  .id("cc-nm-next-free")
                  .text_size(10)
                  .text_color(t.accent)
                  .cursor_pointer()
                  .hover((s) => s.text_color(t.foreground))
                  .on_click((_e, cx) => {
                    const idx = ROSTER.indexOf(this.selectedName);
                    this.selectedName = ROSTER[(idx + 1) % ROSTER.length];
                    this.applySuggested(cx);
                  })
                  .child("Shuffle ↻")
              )
          )
          .child(
            div()
              .w_full()
              .px(7)
              .py(4)
              .rounded(5)
              .bg(t.surface)
              .border(1)
              .border_color(alpha(t.accent, "88"))
              .child(
                Input.new(this.nameInput)
                  .w_full()
                  .text_size(11.5)
                  .text_color(t.foreground)
              )
          )
          .child(
            h_flex()
              .gap(3)
              .items_center()
              .children(
                QUICK_NAMES.map((n) => {
                  const isTaken = used.has(n.toLowerCase());
                  const isSel = !this.customEdited && this.selectedName === n;
                  return pill(
                    `cc-nm-name-${n}`,
                    isTaken ? `${n}·` : n,
                    isSel,
                    isTaken,
                    (_e, cx) => {
                      this.selectedName = n;
                      this.applySuggested(cx);
                    }
                  );
                })
              )
          )
          .child(
            h_flex()
              .gap(3)
              .items_center()
              .children(
                QUICK_TASKS.map((tk) =>
                  pill(
                    `cc-nm-task-${tk}`,
                    tk,
                    !this.customEdited && this.selectedTask === tk,
                    false,
                    (_e, cx) => {
                      this.selectedTask = tk;
                      this.applySuggested(cx);
                    }
                  )
                )
              )
          )
      )
      .child(div().h(1).mx(4).mb(4).bg(t.border))
      .child(
        this.row(
          "terminal",
          svg("icons/shell.svg").size(14),
          "Terminal",
          openTerminal,
          shortcut("tab.new")
        )
      )
      .child(div().px(9).pt(7).pb(3).text_size(11).text_color(t.dim).child("Start an agent"))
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
          () => run("space.new", { machine: where }),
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
