// Command Center Space Launcher (mod tab for newly created empty spaces)
// - Replaces the default shell tab spawned by `space.new` so new spaces open cleanly
//   instead of dropping into an unwanted bash/zsh/PowerShell terminal.
// - Offers one-click agent launch (with 1..9 hotkeys), Open Terminal, Pick Folder,
//   and Worktree dialogs.
// - Auto-closes itself the moment any real tab/agent/terminal is added or dragged in.

import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  spaces,
  panes,
  theme,
  props,
  shared,
  setShared,
  knownAgents,
  pickFolder,
  openOverlay,
  run,
  home,
  checking,
} from "herdr";

const KNOWN = "new-menu.agents";

const AVATAR_PALETTE = [
  "#1b8a7e",
  "#3f74d9",
  "#c8653a",
  "#7461e0",
  "#2f8f55",
  "#c24f84",
];

const STRONG_BY_ANSI = {
  ansi6: "#1b8a7e",
  ansi4: "#3f74d9",
  ansi3: "#c8653a",
  ansi5: "#7461e0",
  ansi2: "#2f8f55",
  ansi1: "#c24f84",
};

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
  return AVATAR_PALETTE[hashString(spaceId || spaceName) % AVATAR_PALETTE.length];
}

function spaceGlyph(name) {
  const s = (name ?? "").trim();
  if (!s) return "?";
  return [...s][0].toUpperCase();
}

function shortFolder(cwd) {
  if (!cwd) return "~";
  const norm = cwd.replace(/\\/g, "/");
  const h = home().replace(/\\/g, "/").replace(/\/+$/, "");
  if (norm.toLowerCase() === h.toLowerCase()) return "~";
  if (norm.toLowerCase().startsWith(h.toLowerCase() + "/")) return "~" + norm.slice(h.length);
  return norm;
}

export default class SpaceLauncher extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.spaceId = p.spaceId ?? null;
    this.machine = typeof p.machine === "string" ? p.machine : null;
    this.selectedFolder = p.folder ?? "";
    this.failed = false;
    this.handle = cx.focus_handle();

    const where = this.resolveMachine();
    this.agents = shared(KNOWN)?.[where] ?? [];

    if (checking()) return;
    this.handle.focus();
    this.loadAgents(where, cx);
  }

  resolveContext() {
    const allPanes = panes();
    const allSpaces = spaces();
    const myPanes = allPanes.filter((p) => p.mod === "cc-space-home");

    let space = this.spaceId
      ? allSpaces.find((s) => s.id === this.spaceId) ?? null
      : null;

    let myTab = null;
    if (space) {
      myTab =
        (space.tabs ?? []).find((tb) =>
          myPanes.some((p) => p.tab === tb.id)
        ) ?? null;
    }

    if (!space || !myTab) {
      for (const s of allSpaces) {
        const hit = (s.tabs ?? []).find((tb) =>
          myPanes.some((p) => p.tab === tb.id)
        );
        if (hit && (s.active || !space)) {
          space = s;
          myTab = hit;
          if (s.active) break;
        }
      }
    }

    return { space, myTab };
  }

  resolveMachine() {
    if (typeof this.machine === "string") return this.machine;
    const { space } = this.resolveContext();
    return space?.machine ?? "";
  }

  loadAgents(machine, cx) {
    const where = machine ?? "";
    this.failed = false;
    this.agents = shared(KNOWN)?.[where] ?? [];
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents({ on: where || undefined });
        this.agents = list;
        setShared(KNOWN, { ...shared(KNOWN), [where]: list });
      } catch {
        this.failed = true;
      }
      cx.notify();
    });
  }

  effectiveFolder(space) {
    if (this.selectedFolder) return this.selectedFolder;
    return space?.folder || "";
  }

  launchAgent(agent, space) {
    if (!space) return;
    const folder = this.effectiveFolder(space);
    run("tab.new", {
      space: space.id,
      argv: agent.run,
      ...(folder ? { folder } : {}),
    });
  }

  launchTerminal(space) {
    if (!space) return;
    const folder = this.effectiveFolder(space);
    run("tab.new", {
      space: space.id,
      ...(folder ? { folder } : {}),
    });
  }

  chooseFolder(cx) {
    cx.spawn(async (cx) => {
      try {
        const picked = await pickFolder({ prompt: "Use folder for this space" });
        if (picked) {
          this.selectedFolder = picked;
          cx.notify();
        }
      } catch {}
    });
  }

  render(cx) {
    const t = theme();
    const { space } = this.resolveContext();

    const spaceName = space?.name || "New Space";
    const machine = space?.machine ?? this.machine ?? "";
    const isRemote = Boolean(machine);
    const folder = this.effectiveFolder(space);
    const avatarCol = spaceAvatarColor(space?.id ?? "", spaceName);
    const installed = this.agents.filter((a) => a.installed);

    const actionCard = (id, iconEl, title, shortcutLabel, onClick) =>
      h_flex()
        .id(id)
        .flex_1()
        .min_w(0)
        .h(34)
        .px(10)
        .gap(8)
        .items_center()
        .rounded(6)
        .bg(t.surface)
        .border(1)
        .border_color(t.border)
        .hover((s) => s.bg(t.hover).border_color(alpha(t.accent, "88")))
        .cursor_pointer()
        .on_click(onClick)
        .child(iconEl)
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_size(11.5)
            .font_semibold()
            .text_color(t.foreground)
            .child(title)
        )
        .when(Boolean(shortcutLabel), (el) =>
          el.child(
            div()
              .flex_none()
              .px(5)
              .h(17)
              .flex()
              .items_center()
              .rounded(3)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .text_size(9)
              .text_color(t.muted)
              .child(shortcutLabel)
          )
        );

    const agentRows = [];
    const shownAgents = installed.slice(0, 6);
    for (let i = 0; i < shownAgents.length; i += 2) {
      const pair = shownAgents.slice(i, i + 2);
      agentRows.push(
        h_flex()
          .gap(6)
          .children(
            pair.map((a, offset) => {
              const idx = i + offset;
              return actionCard(
                `cc-sh-agent-${a.key}`,
                a.tint
                  ? svg(a.icon).size(14).flex_none().text_color(t.foreground)
                  : image(a.icon).size(14).flex_none(),
                a.name,
                idx < 9 ? String(idx + 1) : "",
                () => this.launchAgent(a, space)
              );
            })
          )
          .when(pair.length === 1, (el) => el.child(div().flex_1()))
      );
    }

    return v_flex()
      .id("cc-space-home-root")
      .track_focus(this.handle)
      .size_full()
      .min_h(0)
      .bg(t.background)
      .items_center()
      .py(14)
      .px(16)
      .overflow_y_scrollbar()
      .mode("hover")
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        if (/^[1-9]$/.test(e.key)) {
          const agent = installed[Number(e.key) - 1];
          if (agent) this.launchAgent(agent, space);
          return;
        }
        if (e.key === "t" || e.key === "T") {
          this.launchTerminal(space);
        }
      })
      .child(
        v_flex()
          .w(500)
          .max_w(540)
          .flex_none()
          .gap(11)
          .p(15)
          .rounded(8)
          .bg(t.chrome)
          .border(1)
          .border_color(t.border)
          // Header: Space avatar, name, machine, folder picker
          .child(
            h_flex()
              .gap(10)
              .items_center()
              .child(
                h_flex()
                  .size(30)
                  .flex_none()
                  .rounded(5)
                  .bg(alpha(avatarCol, "24"))
                  .border(1)
                  .border_color(alpha(avatarCol, "88"))
                  .items_center()
                  .justify_center()
                  .text_size(14)
                  .font_bold()
                  .text_color(avatarCol)
                  .child(spaceGlyph(spaceName))
              )
              .child(
                v_flex()
                  .flex_1()
                  .min_w(0)
                  .gap(1)
                  .child(
                    h_flex()
                      .gap(6)
                      .items_center()
                      .child(
                        div()
                          .truncate()
                          .text_size(13.5)
                          .font_bold()
                          .text_color(t.foreground)
                          .child(spaceName)
                      )
                      .child(
                        h_flex()
                          .h(17)
                          .px(6)
                          .gap(4)
                          .flex_none()
                          .items_center()
                          .rounded(3)
                          .bg(t.surface)
                          .border(1)
                          .border_color(t.border)
                          .text_size(9.5)
                          .text_color(t.muted)
                          .child(
                            svg(
                              `mods/workspace-chrome/${
                                isRemote ? "server" : "monitor"
                              }.svg`
                            )
                              .size(10)
                              .flex_none()
                          )
                          .child(isRemote ? machine : "This computer")
                      )
                  )
                  .child(
                    div()
                      .truncate()
                      .text_size(10.5)
                      .text_color(t.dim)
                      .child(
                        isRemote
                          ? folder || "~"
                          : shortFolder(folder)
                      )
                  )
              )
              .when(!isRemote, (el) =>
                el.child(
                  h_flex()
                    .id("cc-sh-folder")
                    .h(26)
                    .px(8)
                    .gap(5)
                    .flex_none()
                    .items_center()
                    .rounded(5)
                    .bg(t.surface)
                    .border(1)
                    .border_color(t.border)
                    .text_size(10.5)
                    .text_color(t.muted)
                    .hover((s) =>
                      s
                        .bg(t.hover)
                        .border_color(alpha(t.accent, "88"))
                        .text_color(t.foreground)
                    )
                    .cursor_pointer()
                    .tooltip("Choose starting folder for new agents & terminals in this space")
                    .on_click(() => this.chooseFolder(cx))
                    .child(svg("mods/workspace-chrome/folder.svg").size(12).flex_none())
                    .child("Folder…")
                )
              )
          )
          // Agents 2-column grid
          .child(
            v_flex()
              .gap(5)
              .child(
                div()
                  .text_size(9.5)
                  .font_semibold()
                  .text_color(t.dim)
                  .child("START AN AGENT")
              )
              .when(agentRows.length > 0, (el) =>
                el.child(v_flex().gap(5).children(agentRows))
              )
              .when(agentRows.length === 0, (el) =>
                el.child(
                  div()
                    .px(10)
                    .py(7)
                    .rounded(5)
                    .bg(t.surface)
                    .border(1)
                    .border_color(t.border)
                    .text_size(11)
                    .text_color(t.dim)
                    .child(
                      this.failed
                        ? "Could not check installed agents on this machine."
                        : "Checking installed agents…"
                    )
                )
              )
          )
          // Quick actions: Terminal & Worktrees in one crisp row
          .child(
            v_flex()
              .gap(5)
              .child(
                div()
                  .text_size(9.5)
                  .font_semibold()
                  .text_color(t.dim)
                  .child("OR OPEN")
              )
              .child(
                h_flex()
                  .gap(6)
                  .child(
                    actionCard(
                      "cc-sh-terminal",
                      svg("icons/shell.svg")
                        .size(13)
                        .flex_none()
                        .text_color(t.muted),
                      "Terminal",
                      "T",
                      () => this.launchTerminal(space)
                    )
                  )
                  .child(
                    h_flex()
                      .id("cc-sh-wt-new")
                      .flex_1()
                      .h(34)
                      .px(9)
                      .gap(6)
                      .items_center()
                      .justify_center()
                      .rounded(6)
                      .bg(t.surface)
                      .border(1)
                      .border_color(t.border)
                      .text_size(11)
                      .text_color(t.muted)
                      .hover((s) =>
                        s
                          .bg(t.hover)
                          .border_color(alpha(t.accent, "66"))
                          .text_color(t.foreground)
                      )
                      .cursor_pointer()
                      .on_click(() => {
                        if (!space) return;
                        openOverlay({
                          mod: "worktree",
                          kind: "dialog",
                          width: 460,
                          height: 280,
                          props: {
                            space: space.id,
                            folder: folder || undefined,
                            action: "new",
                          },
                        });
                      })
                      .child(svg("mods/workspace-chrome/branch.svg").size(12).flex_none())
                      .child("New Worktree…")
                  )
                  .child(
                    h_flex()
                      .id("cc-sh-wt-open")
                      .flex_1()
                      .h(34)
                      .px(9)
                      .gap(6)
                      .items_center()
                      .justify_center()
                      .rounded(6)
                      .bg(t.surface)
                      .border(1)
                      .border_color(t.border)
                      .text_size(11)
                      .text_color(t.muted)
                      .hover((s) =>
                        s
                          .bg(t.hover)
                          .border_color(alpha(t.accent, "66"))
                          .text_color(t.foreground)
                      )
                      .cursor_pointer()
                      .on_click(() => {
                        if (!space) return;
                        openOverlay({
                          mod: "worktree",
                          kind: "dialog",
                          width: 560,
                          height: 480,
                          props: {
                            space: space.id,
                            folder: folder || undefined,
                            action: "open",
                          },
                        });
                      })
                      .child(svg("mods/workspace-chrome/git-branch.svg").size(12).flex_none())
                      .child("Open Worktree…")
                  )
              )
          )
          // Drag & drop hint
          .child(
            div()
              .text_size(10)
              .text_color(t.dim)
              .child(
                "Tip: Drag any agent or terminal from the Left Rail onto this space to move it here."
              )
          )
      );
  }
}
