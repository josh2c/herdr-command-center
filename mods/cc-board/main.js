// Command Center Zone B Top Pane (Milestone 2)
// - Toggleable Board View (GitHub Issues -> Working -> Needs You -> Review / Done)
//   and Linear-style Dense List View (State, Address, Task, Space/Tab, Elapsed, Context %, Last Line)
// - Live `gh issue list` integration + one-click isolated `git worktree` & agent spawner

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import {
  agents,
  spaces,
  panes,
  focused,
  theme,
  run,
  exec,
  props,
  openOverlay,
  closeOverlay,
  nextCommand,
  shared,
  setShared,
  knownAgents,
  notify,
  layoutOptions,
  checking,
  window,
} from "herdr";
import { GitHubIssues } from "./github.js";
import { spawnIssueWorktree, findOpenIssueSpace } from "./spawner.js";
import { AgentTelemetry } from "./telemetry.js";

const RANK = { blocked: 4, working: 3, done: 2, idle: 1 };
const PREFERRED_AGENTS = ["gemini", "antigravity", "agy", "claude", "codex"];

function alpha(color, aa) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  if (color.length === 4) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}${aa}`;
  }
  return `${color.slice(0, 7)}${aa}`;
}

const cleanTitle = (s) =>
  (s ?? "")
    .replace(
      /^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u,
      ""
    )
    .trim();

function taskTitle(agent, tabMap, paneMap) {
  if (agent.pane_name) return agent.pane_name;
  const tab = tabMap.get(agent.tab);
  const pane = paneMap.get(agent.pane);
  const prog = agent.program?.name ?? "";
  const raw = agent.title || pane?.title || "";
  const live = cleanTitle(raw);
  const isPath = /^[~/]|^[A-Za-z]:[\\/]/.test(
    raw.replace(/^[^\p{L}\p{N}~/]+/u, "")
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

function formatAge(since, now) {
  if (!since) return "—";
  const sec = Math.max(0, Math.floor((now - since) / 1000));
  if (sec < 60) return `${Math.max(1, sec)}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hr = Math.floor(min / 60);
  return hr < 24 ? `${hr}h${min % 60 ? `${min % 60}m` : ""}` : `${Math.floor(hr / 24)}d`;
}

function iconEl(program, size, color) {
  if (!program?.icon) return null;
  return program.tint
    ? svg(program.icon).size(size).flex_none().text_color(color)
    : image(program.icon).size(size).flex_none();
}

function activeSpaceLocation() {
  const sp = spaces().find((s) => s.active);
  if (!sp) return { space: null, cwd: "", machine: null };
  const f = focused();
  const paneList = panes();
  const tabIds = new Set((sp.tabs ?? []).map((t) => t.id));
  const focusedPane = f?.pane ? paneList.find((p) => p.pane === f.pane && tabIds.has(p.tab)) : null;
  const firstPane = paneList.find((p) => tabIds.has(p.tab) && p.cwd);
  return {
    space: sp,
    cwd: focusedPane?.cwd || firstPane?.cwd || sp.folder || "",
    machine: sp.machine ?? null,
  };
}

function statusBadge(t, status) {
  if (status === "working") {
    return h_flex()
      .gap(5)
      .items_center()
      .child(
        svg("mods/workspace-chrome/spinner.svg")
          .size(11)
          .flex_none()
          .text_color(t.working)
          .spin(900)
      )
      .child(div().text_size(11).text_color(t.working).child("Working"));
  }
  if (status === "blocked") {
    return h_flex()
      .gap(5)
      .items_center()
      .child(
        div()
          .size(6)
          .rounded_full()
          .bg(t.blocked)
          .loop("opacity", { from: 0.4, to: 1, period: 1000 })
      )
      .child(div().text_size(11).font_semibold().text_color(t.blocked).child("Needs you"));
  }
  if (status === "done") {
    return h_flex()
      .gap(5)
      .items_center()
      .child(div().size(6).rounded_full().bg(t.done))
      .child(div().text_size(11).text_color(t.done).child("Done"));
  }
  return h_flex()
    .gap(5)
    .items_center()
    .child(div().size(6).rounded_full().border(1.5).border_color(t.idle ?? t.dim))
    .child(div().text_size(11).text_color(t.dim).child("Idle"));
}

function contextColor(t, pct) {
  if (pct >= 85) return t.blocked ?? t.ansi1;
  if (pct >= 65) return t.working ?? t.ansi3;
  return t.done ?? t.ansi2;
}

export default class CommandBoard extends View {
  init(_props, cx) {
    const p = props() ?? {};
    if (p.repoDialog) {
      this.repoDialog = true;
      this.repoDraft = typeof shared("cc.gh.repoOverride") === "string" ? shared("cc.gh.repoOverride") : "";
      this.repoInput = InputState.new({
        value: this.repoDraft,
        placeholder: "owner/repo (leave blank to auto-detect from Space)",
      });
      this.repoInput.on("change", (_e, cx) => {
        this.repoDraft = this.repoInput.value();
        cx.notify();
      });
      this.repoInput.on("submit", () => this.saveRepoOverride());
      this.repoFocused = true;
      this.repoInput.on("focus", (_e, cx) => { this.repoFocused = true; cx.notify(); });
      this.repoInput.on("blur", (_e, cx) => { this.repoFocused = false; cx.notify(); });
      this.handle = cx.focus_handle();
      this.repoInput.focus();
      cx.timer.after(120, () => this.repoInput.focus());
      return;
    }

    this.repoDialog = false;
    this.gh = new GitHubIssues();
    this.telemetry = new AgentTelemetry();
    this.installedAgents = [];
    this.agentsLoaded = false;
    this.spawning = new Set(); // issue numbers currently creating worktrees
    this.backlogExpanded = true;
    this.backlogTab = "issues"; // "issues" | "prs"
    this.showAllDone = false;
    this.hoveredAgent = null;

    if (checking()) return;
    this.loadAgents(cx);
    cx.spawn(async (cx) => {
      for (;;) {
        const cmd = await nextCommand();
        if (cmd === "toggle_view") {
          setShared("cc.board.view", this.viewMode() === "list" ? "board" : "list");
          cx.notify();
        } else if (cmd === "refresh") {
          const loc = activeSpaceLocation();
          const ov = this.repoOverride();
          if (loc.cwd || ov) this.gh.ensure(loc.machine, loc.cwd, ov, cx, true);
          cx.notify();
        }
      }
    });
    cx.timer.every(3500, (cx) => {
      if (window()?.visible === false) return;
      const list = agents();
      const paneMap = new Map(panes().map((p) => [p.pane, p]));
      this.telemetry.pollBackground(list, paneMap, cx);
      if (list.length) cx.notify();
    });
    cx.timer.every(30000, (cx) => {
      if (window()?.visible === false) return;
      const loc = activeSpaceLocation();
      const ov = this.repoOverride();
      if (loc.cwd || ov) this.gh.ensure(loc.machine, loc.cwd, ov, cx, false);
    });
  }

  repoOverride() {
    const v = shared("cc.gh.repoOverride");
    return typeof v === "string" ? v.trim() : "";
  }

  saveRepoOverride(clear = false) {
    const p = props() ?? {};
    const val = clear ? "" : (this.repoDraft ?? "").trim();
    setShared("cc.gh.repoOverride", val);
    closeOverlay(p.overlay);
  }

  openUrl(url, cx) {
    if (!url || checking()) return;
    const plat = window()?.platform;
    cx.spawn(async () => {
      try {
        if (plat === "windows") {
          await exec("powershell.exe", [
            "-NoProfile",
            "-Command",
            `Start-Process '${url.replace(/'/g, "''")}'`,
          ]);
        } else if (plat === "macos") {
          await exec("open", [url]);
        } else {
          await exec("xdg-open", [url]);
        }
      } catch {}
    });
  }

  renderRepoDialog(t) {
    const p = props() ?? {};
    const close = () => closeOverlay(p.overlay);
    const btn = (id, label, primary, action) =>
      h_flex()
        .id(id)
        .h(30)
        .px(12)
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
      .id("cc-repo-dialog")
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
          .child(div().text_size(14.5).font_semibold().child("GitHub Repository"))
          .child(div().text_size(11).text_color(t.dim).child("Esc"))
      )
      .child(
        div()
          .text_size(11.5)
          .text_color(t.dim)
          .child("Pin an owner/repo to view Issues & PRs from any Space, or leave blank to auto-detect from the active Space's git repo.")
      )
      .child(
        Input.new(this.repoInput)
          .h(34)
          .px(10)
          .rounded(7)
          .border(1)
          .border_color(this.repoFocused ? t.accent : t.input)
          .bg(t.background)
          .text_size(12.5)
          .text_color(t.foreground)
      )
      .child(
        h_flex()
          .pt(6)
          .gap(8)
          .justify_between()
          .child(btn("cc-repo-auto", "Auto-detect", false, () => this.saveRepoOverride(true)))
          .child(
            h_flex()
              .gap(8)
              .child(btn("cc-repo-cancel", "Cancel", false, close))
              .child(btn("cc-repo-save", "Save", true, () => this.saveRepoOverride(false)))
          )
      );
  }

  loadAgents(cx) {
    cx.spawn(async (cx) => {
      try {
        const list = await knownAgents();
        const installed = list.filter((a) => a.installed);
        this.installedAgents = installed.length ? installed : list.slice(0, 4);
      } catch {
        this.installedAgents = [
          { key: "gemini", name: "Gemini", run: ["gemini"], installed: true },
          { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
        ];
      } finally {
        this.agentsLoaded = true;
        cx.notify();
      }
    });
  }

  selectedAgent() {
    const saved = shared("cc.spawn.agent");
    if (saved) {
      const match = this.installedAgents.find((a) => a.key === saved);
      if (match) return match;
    }
    for (const pref of PREFERRED_AGENTS) {
      const match = this.installedAgents.find(
        (a) =>
          a.key.toLowerCase() === pref ||
          a.run?.[0]?.toLowerCase() === pref
      );
      if (match) return match;
    }
    return (
      this.installedAgents[0] ?? {
        key: "gemini",
        name: "Gemini",
        run: ["gemini"],
      }
    );
  }

  cycleAgent(cx) {
    if (this.installedAgents.length <= 1) return;
    const cur = this.selectedAgent();
    const idx = this.installedAgents.findIndex((a) => a.key === cur.key);
    const next = this.installedAgents[(idx + 1) % this.installedAgents.length];
    setShared("cc.spawn.agent", next.key);
    cx.notify();
  }

  viewMode() {
    return shared("cc.board.view") === "list" ? "list" : "board";
  }

  startAgentRename(agent) {
    const initial =
      agent.pane_name ||
      (agent.tab_name && !/^\d+$/.test(agent.tab_name) ? agent.tab_name : "");
    openOverlay({
      mod: "cc-pane",
      kind: "dialog",
      width: 400,
      props: {
        renameDialog: true,
        paneId: agent.pane,
        tabId: agent.tab,
        currentName: initial,
        address: agent.address,
      },
    });
  }

  handleSpawn(issue, loc, cx) {
    if (this.spawning.has(issue.number)) return;
    const agent = this.selectedAgent();
    this.spawning.add(issue.number);
    cx.notify();

    cx.spawn(async (cx) => {
      try {
        await spawnIssueWorktree({
          issue,
          cwd: loc.cwd,
          machine: loc.machine,
          agent,
        });
      } catch (err) {
        notify({
          title: `Failed to spawn #${issue.number}`,
          body: String(err?.message ?? err),
          level: "error",
        });
      } finally {
        this.spawning.delete(issue.number);
        cx.notify();
      }
    });
  }

  renderToolbar(t, loc, ghState, agentCount) {
    const mode = this.viewMode();
    const chosen = this.selectedAgent();
    const chosenPic = iconEl(chosen, 12, t.foreground);

    const toggleBtn = (id, label) => {
      const on = mode === id;
      return h_flex()
        .id(`cc-view-${id}`)
        .h(20)
        .px(8)
        .items_center()
        .rounded(4)
        .text_size(11)
        .when(on, (el) =>
          el.bg(t.selected).text_color(t.foreground).font_medium()
        )
        .when(!on, (el) =>
          el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        )
        .cursor_pointer()
        .on_click(() => setShared("cc.board.view", id))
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
              .child(mode === "list" ? "LINEAR TABLE" : "ACTIVE BOARD")
              .child(div().w(7).h(3).rounded(1).bg(t.accent))
          )
          .child(
            h_flex()
              .h(20)
              .p(1)
              .gap(1)
              .items_center()
              .rounded(3)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .child(
                div()
                  .id("cc-board-view-cards")
                  .h(16)
                  .px(6)
                  .flex()
                  .items_center()
                  .rounded(2)
                  .text_size(9.5)
                  .font_semibold()
                  .cursor_pointer()
                  .bg(mode === "board" ? t.selected : "#00000000")
                  .text_color(mode === "board" ? t.foreground : t.dim)
                  .hover((s) => s.text_color(t.foreground))
                  .on_click(() => setShared("cc.board.view", "board"))
                  .child("Cards")
              )
              .child(
                div()
                  .id("cc-board-view-table")
                  .h(16)
                  .px(6)
                  .flex()
                  .items_center()
                  .rounded(2)
                  .text_size(9.5)
                  .font_semibold()
                  .cursor_pointer()
                  .bg(mode === "list" ? t.selected : "#00000000")
                  .text_color(mode === "list" ? t.foreground : t.dim)
                  .hover((s) => s.text_color(t.foreground))
                  .on_click(() => setShared("cc.board.view", "list"))
                  .child("Table")
              )
          )
          .child(
            (() => {
              const scope = shared("cc.board.scope") ?? "all";
              return h_flex()
                .h(20)
                .p(1)
                .gap(1)
                .items_center()
                .rounded(3)
                .bg(t.chrome)
                .border(1)
                .border_color(t.border)
                .child(
                  div()
                    .id("cc-board-scope-space")
                    .h(16)
                    .px(6)
                    .flex()
                    .items_center()
                    .rounded(2)
                    .text_size(9.5)
                    .font_semibold()
                    .cursor_pointer()
                    .bg(scope === "space" ? t.selected : "#00000000")
                    .text_color(scope === "space" ? t.foreground : t.dim)
                    .hover((s) => s.text_color(t.foreground))
                    .on_click(() => setShared("cc.board.scope", "space"))
                    .child("This Space")
                )
                .child(
                  div()
                    .id("cc-board-scope-all")
                    .h(16)
                    .px(6)
                    .flex()
                    .items_center()
                    .rounded(2)
                    .text_size(9.5)
                    .font_semibold()
                    .cursor_pointer()
                    .bg(scope !== "space" ? t.selected : "#00000000")
                    .text_color(scope !== "space" ? t.foreground : t.dim)
                    .hover((s) => s.text_color(t.foreground))
                    .on_click(() => setShared("cc.board.scope", "all"))
                    .child("All")
                );
            })()
          )
          .child(
            div()
              .text_size(9.5)
              .text_color(t.dim)
              .child(
                `${agentCount} ${agentCount === 1 ? "AGENT" : "AGENTS"}${
                  ghState.status === "ready"
                    ? ` · ${ghState.issues.length} OPEN ${
                        ghState.issues.length === 1 ? "ISSUE" : "ISSUES"
                      }`
                    : ""
                }`
              )
          )
          .child(
            h_flex()
              .id("cc-gh-repo-btn")
              .h(20)
              .px(6)
              .gap(4)
              .items_center()
              .rounded(2)
              .bg(ghState.isOverride ? alpha(t.accent, "24") : t.chrome)
              .border(1)
              .border_color(ghState.isOverride ? alpha(t.accent, "88") : t.border)
              .text_size(9.5)
              .text_color(ghState.isOverride ? t.accent : t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Pin a GitHub owner/repo (or auto-detect from Space)")
              .on_click(() =>
                openOverlay({
                  mod: "cc-board",
                  kind: "dialog",
                  width: 420,
                  props: { repoDialog: true },
                })
              )
              .child(svg("mods/workspace-chrome/git-branch.svg").size(10))
              .child(ghState.repoName || "SET REPO")
          )
      )
      .child(
        h_flex()
          .gap(5)
          .items_center()
          .child(
            h_flex()
              .id("cc-spawn-agent-picker")
              .h(22)
              .px(7)
              .gap(5)
              .items_center()
              .rounded(5)
              .bg(t.chrome)
              .border(1)
              .border_color(t.border)
              .text_size(10.5)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Click to switch default agent CLI for Issue Spawn")
              .on_click((_e, cx) => this.cycleAgent(cx))
              .child(div().text_color(t.dim).child("Spawn:"))
              .when(Boolean(chosenPic), (el) => el.child(chosenPic))
              .child(div().font_medium().text_color(t.foreground).child(chosen.name))
          )
          .child(
            h_flex()
              .id("cc-gh-refresh")
              .h(22)
              .px(7)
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
              .tooltip("Refresh GitHub Issues & PRs")
              .on_click((_e, cx) => {
                const ov = this.repoOverride();
                if (loc.cwd || ov) this.gh.ensure(loc.machine, loc.cwd, ov, cx, true);
              })
              .when(ghState.loading, (el) =>
                el.child(
                  svg("mods/workspace-chrome/spinner.svg")
                    .size(11)
                    .text_color(t.accent)
                    .spin(900)
                )
              )
              .child(ghState.loading ? "Syncing" : "Refresh")
          )
      );
  }

  renderIssueCard(t, issue, loc, compact) {
    const busy = this.spawning.has(issue.number);
    const openSpace = findOpenIssueSpace(issue.number);
    const labels = (issue.labels ?? []).slice(0, 3);

    return v_flex()
      .id(`cc-issue-${issue.number}`)
      .flex_none()
      .p(compact ? 7 : 8)
      .gap(4)
      .rounded(6)
      .bg(t.surface)
      .border(1)
      .border_color(openSpace ? alpha(t.accent, "66") : t.border)
      .hover((s) => s.bg(t.hover))
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .gap(6)
          .child(
            div()
              .flex_none()
              .text_size(10.5)
              .font_semibold()
              .text_color(t.accent)
              .child(`#${issue.number}`)
          )
          .child(
            h_flex()
              .id(`cc-issue-spawn-${issue.number}`)
              .h(19)
              .px(7)
              .gap(4)
              .flex_none()
              .items_center()
              .rounded(4)
              .bg(openSpace ? t.selected : alpha(t.accent, "24"))
              .text_size(10.5)
              .font_semibold()
              .text_color(openSpace ? t.foreground : t.accent)
              .hover((s) =>
                s.bg(openSpace ? t.hover : alpha(t.accent, "40"))
              )
              .cursor_pointer()
              .tooltip(
                openSpace
                  ? `Jump to existing worktree space for #${issue.number}`
                  : `Create worktree & launch ${this.selectedAgent().name} on #${issue.number}`
              )
              .on_click((_e, cx) => {
                cx.stop_propagation();
                this.handleSpawn(issue, loc, cx);
              })
              .when(busy, (el) =>
                el.child(
                  svg("mods/workspace-chrome/spinner.svg")
                    .size(10)
                    .text_color(t.accent)
                    .spin(900)
                )
              )
              .child(busy ? "Spawning" : openSpace ? "Focus" : "Spawn")
          )
      )
      .child(
        div()
          .text_size(11.5)
          .font_medium()
          .line_height("15px")
          .text_color(t.foreground)
          .truncate()
          .tooltip(issue.title)
          .child(issue.title)
      )
      .when(labels.length > 0, (el) =>
        el.child(
          h_flex()
            .gap(4)
            .flex_wrap()
            .children(
              labels.map((lbl, idx) => {
                const hex =
                  typeof lbl.color === "string" && /^[0-9a-f]{6}$/i.test(lbl.color)
                    ? `#${lbl.color}`
                    : t.muted;
                return div()
                  .id(`cc-lbl-${issue.number}-${idx}`)
                  .px(5)
                  .h(15)
                  .flex()
                  .items_center()
                  .rounded(4)
                  .bg(alpha(hex, "24"))
                  .text_size(9.5)
                  .text_color(hex)
                  .child(lbl.name);
              })
            )
        )
      );
  }

  renderAgentCard(t, agent, title, elapsed, tel, compact) {
    const pic = iconEl(agent.program, 13, agent.focused ? t.foreground : t.muted);
    const accent = t[agent.status] ?? t.dim;
    const hasCtx = Number.isFinite(tel.contextPct);
    const isHovered = this.hoveredAgent === agent.address;

    return v_flex()
      .id(`cc-card-${agent.address}`)
      .flex_none()
      .p(compact ? 7 : 8)
      .gap(4)
      .rounded(6)
      .bg(agent.focused ? t.selected : t.surface)
      .border(1)
      .border_color(agent.focused ? t.accent : t.border)
      .hover((s) => s.bg(t.hover).border_color(accent))
      .cursor_pointer()
      .on_hover((over, cx) => {
        if (over) this.hoveredAgent = agent.address;
        else if (this.hoveredAgent === agent.address) this.hoveredAgent = null;
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        this.startAgentRename(agent);
      })
      .on_click(() => run("pane.focus", { pane: agent.pane }))
      .child(
        h_flex()
          .items_center()
          .gap(6)
          .when(Boolean(pic), (el) => el.child(pic))
          .child(
            div()
              .flex_1()
              .min_w(0)
              .truncate()
              .text_size(11.5)
              .font_medium()
              .text_color(t.foreground)
              .child(title)
          )
          .when(isHovered, (row) =>
            row.child(
              h_flex()
                .id(`cc-card-ren-${agent.address}`)
                .size(18)
                .flex_none()
                .items_center()
                .justify_center()
                .rounded(4)
                .text_color(t.muted)
                .hover((s) => s.bg(t.raised).text_color(t.foreground))
                .tooltip("Rename terminal (syncs to Mobile)")
                .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                .on_click((_e, cx) => {
                  cx.stop_propagation();
                  this.startAgentRename(agent);
                })
                .child(svg("mods/workspace-chrome/square-pen.svg").size(11))
            )
          )
          .when(!isHovered, (row) =>
            row.child(
              div()
                .flex_none()
                .text_size(10.5)
                .text_color(t.dim)
                .child(elapsed)
            )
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
              .child(agent.space_name || "Space")
          )
          .when(hasCtx, (el) =>
            el.child(
              div()
                .flex_none()
                .px(4)
                .h(15)
                .flex()
                .items_center()
                .rounded(4)
                .bg(alpha(contextColor(t, tel.contextPct), "22"))
                .text_size(9.5)
                .font_medium()
                .text_color(contextColor(t, tel.contextPct))
                .child(`${tel.contextPct}%`)
            )
          )
          .child(
            div()
              .flex_none()
              .text_size(10)
              .text_color(t.dim)
              .child(agent.address)
          )
      )
      .when(Boolean(tel.lastLine), (el) =>
        el.child(
          div()
            .truncate()
            .text_size(10.5)
            .text_color(t.dim)
            .child(tel.lastLine)
        )
      );
  }

  renderColumn(t, id, title, dotColor, items, emptyText) {
    return v_flex()
      .id(`cc-col-${id}`)
      .flex_1()
      .min_w(160)
      .h_full()
      .min_h(0)
      .rounded(7)
      .bg(t.chrome)
      .border(1)
      .border_color(t.border)
      .child(
        h_flex()
          .h(26)
          .flex_none()
          .px(9)
          .gap(6)
          .items_center()
          .justify_between()
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .child(div().size(6).rounded_full().bg(dotColor))
              .child(
                div()
                  .text_size(11)
                  .font_semibold()
                  .text_color(t.muted)
                  .child(title)
              )
          )
          .child(
            div()
              .text_size(10.5)
              .text_color(t.dim)
              .child(String(items.length))
          )
      )
      .child(
        v_flex()
          .id(`cc-col-body-${id}`)
          .flex_1()
          .min_h(0)
          .p(6)
          .gap(5)
          .overflow_y_scrollbar()
          .mode("hover")
          .when(items.length === 0, (el) =>
            el.child(
              div()
                .px(6)
                .py(8)
                .text_size(11)
                .line_height("16px")
                .text_color(t.dim)
                .child(emptyText)
            )
          )
          .children(items)
      );
  }

  backlogEmptyText(ghState) {
    if (ghState.status === "loading") return "Loading GitHub issues…";
    if (ghState.status === "no-repo") return "Select a Git repo Space to load GitHub issues.";
    if (ghState.status === "no-remote") return "No GitHub remote found for this repo.";
    if (ghState.status === "error") return ghState.error || "Could not load GitHub issues.";
    return "No open GitHub issues.";
  }

  renderPrCard(t, pr, compact) {
    const ciCol =
      pr.ci?.state === "fail"
        ? t.ansi1
        : pr.ci?.state === "pending"
        ? t.working
        : pr.ci?.state === "pass"
        ? t.ansi2
        : t.dim;
    return v_flex()
      .id(`cc-pr-${pr.number}`)
      .flex_none()
      .p(compact ? 7 : 8)
      .gap(4)
      .rounded(6)
      .bg(t.surface)
      .border(1)
      .border_color(t.border)
      .hover((s) => s.bg(t.hover))
      .child(
        h_flex()
          .items_center()
          .justify_between()
          .gap(6)
          .child(
            h_flex()
              .gap(5)
              .items_center()
              .child(
                div()
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(t.accent)
                  .child(`PR #${pr.number}`)
              )
              .when(Boolean(pr.isDraft), (el) =>
                el.child(
                  div()
                    .px(4)
                    .h(15)
                    .flex()
                    .items_center()
                    .rounded(4)
                    .bg(t.raised)
                    .text_size(9.5)
                    .text_color(t.dim)
                    .child("Draft")
                )
              )
              .when(Boolean(pr.ci), (el) =>
                el.child(
                  div()
                    .px(5)
                    .h(15)
                    .flex()
                    .items_center()
                    .rounded(4)
                    .bg(alpha(ciCol, "24"))
                    .text_size(9.5)
                    .font_semibold()
                    .text_color(ciCol)
                    .child(`CI ${pr.ci.label}`)
                )
              )
          )
          .child(
            div()
              .id(`cc-pr-open-${pr.number}`)
              .px(6)
              .h(18)
              .flex()
              .items_center()
              .rounded(4)
              .bg(t.raised)
              .text_size(10)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .tooltip("Open PR on GitHub")
              .on_click((_e, cx) => this.openUrl(pr.url, cx))
              .child("Open ↗")
          )
      )
      .child(
        div()
          .text_size(11.5)
          .font_medium()
          .text_color(t.foreground)
          .truncate()
          .tooltip(pr.title)
          .child(pr.title)
      )
      .when(Boolean(pr.headRefName), (el) =>
        el.child(
          div()
            .truncate()
            .text_size(10)
            .text_color(t.dim)
            .child(pr.headRefName)
        )
      );
  }

  renderBoardView(t, loc, ghState, enrichedAgents, compact) {
    const showingPrs = this.backlogTab === "prs";
    const backlogCards = showingPrs
      ? (ghState.prs ?? []).map((pr) => this.renderPrCard(t, pr, compact))
      : (ghState.issues ?? []).map((issue) =>
          this.renderIssueCard(t, issue, loc, compact)
        );
    const working = [];
    const needsYou = [];
    const reviewDoneItems = [];

    for (const item of enrichedAgents) {
      const card = this.renderAgentCard(
        t,
        item.agent,
        item.title,
        item.elapsed,
        item.tel,
        compact
      );
      if (item.agent.status === "blocked") needsYou.push(card);
      else if (item.agent.status === "working") working.push(card);
      else reviewDoneItems.push({ item, card });
    }

    reviewDoneItems.sort(
      (a, b) =>
        Number(b.item.agent.focused) - Number(a.item.agent.focused) ||
        Number(b.item.agent.status === "done") - Number(a.item.agent.status === "done") ||
        b.item.agent.seq - a.item.agent.seq
    );
    const MAX_DONE_VISIBLE = 3;
    const hiddenDoneCount = Math.max(0, reviewDoneItems.length - MAX_DONE_VISIBLE);
    const reviewDone = (
      this.showAllDone ? reviewDoneItems : reviewDoneItems.slice(0, MAX_DONE_VISIBLE)
    ).map((x) => x.card);
    if (hiddenDoneCount > 0) {
      reviewDone.push(
        h_flex()
          .id("cc-done-toggle")
          .h(24)
          .px(8)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(5)
          .bg(t.surface)
          .border(1)
          .border_color(t.border)
          .text_size(10.5)
          .font_medium()
          .text_color(t.accent)
          .hover((s) => s.bg(t.hover))
          .cursor_pointer()
          .on_click((_e, cx) => {
            this.showAllDone = !this.showAllDone;
            cx.notify();
          })
          .child(this.showAllDone ? "Show less" : `Show ${hiddenDoneCount} more`)
      );
    }

    const ghTabBtn = (id, label, count) => {
      const on = this.backlogTab === id;
      return h_flex()
        .id(`cc-gh-col-tab-${id}`)
        .h(18)
        .px(5)
        .gap(3)
        .items_center()
        .rounded(4)
        .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_semibold())
        .when(!on, (el) => el.text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.muted)))
        .cursor_pointer()
        .text_size(10.5)
        .on_click((_e, cx) => {
          this.backlogTab = id;
          cx.notify();
        })
        .child(label)
        .child(div().text_size(9.5).text_color(t.dim).child(String(count)));
    };

    const backlogCol = v_flex()
      .id("cc-col-backlog")
      .flex_1()
      .min_w(170)
      .h_full()
      .min_h(0)
      .rounded(7)
      .bg(t.chrome)
      .border(1)
      .border_color(t.border)
      .child(
        h_flex()
          .h(26)
          .flex_none()
          .px(7)
          .gap(4)
          .items_center()
          .justify_between()
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .gap(4)
              .items_center()
              .child(div().size(6).rounded_full().bg(t.accent))
              .child(ghTabBtn("issues", "Issues", ghState.issues?.length ?? 0))
              .child(ghTabBtn("prs", "PRs", ghState.prs?.length ?? 0))
          )
      )
      .child(
        v_flex()
          .id("cc-col-body-backlog")
          .flex_1()
          .min_h(0)
          .p(6)
          .gap(5)
          .overflow_y_scrollbar()
          .mode("hover")
          .when(backlogCards.length === 0, (el) =>
            el.child(
              div()
                .px(6)
                .py(8)
                .text_size(11)
                .line_height("16px")
                .text_color(t.dim)
                .child(
                  showingPrs && ghState.status === "ready"
                    ? "No open pull requests."
                    : this.backlogEmptyText(ghState)
                )
            )
          )
          .children(backlogCards)
      );

    return h_flex()
      .flex_1()
      .min_h(0)
      .p(8)
      .gap(8)
      .child(backlogCol)
      .child(
        this.renderColumn(
          t,
          "working",
          "Working",
          t.working,
          working,
          "No agents running"
        )
      )
      .child(
        this.renderColumn(
          t,
          "blocked",
          "Needs You",
          t.blocked,
          needsYou,
          "All clear"
        )
      )
      .child(
        this.renderColumn(
          t,
          "done",
          "Review / Done",
          t.done,
          reviewDone,
          "No completed or idle agents"
        )
      );
  }

  renderListView(t, loc, ghState, enrichedAgents, compact) {
    const rowH = compact ? 26 : 30;
    const sorted = [...enrichedAgents].sort(
      (a, b) =>
        (RANK[b.agent.status] ?? 0) - (RANK[a.agent.status] ?? 0) ||
        b.agent.seq - a.agent.seq
    );

    const header = h_flex()
      .h(24)
      .flex_none()
      .px(10)
      .gap(10)
      .items_center()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .text_size(10.5)
      .font_semibold()
      .text_color(t.dim)
      .child(div().w(84).flex_none().child("STATE"))
      .child(div().w(48).flex_none().child("ADDR"))
      .child(div().flex_1().min_w(120).child("TASK"))
      .child(div().w(140).flex_none().child("SPACE / TAB"))
      .child(div().w(54).flex_none().text_right().child("ELAPSED"))
      .child(div().w(76).flex_none().child("CONTEXT"))
      .child(div().flex_1().min_w(140).child("LAST LINE"));

    const rows = sorted.map(({ agent, title, elapsed, tel }) => {
      const pic = iconEl(agent.program, 13, agent.focused ? t.foreground : t.muted);
      const hasCtx = Number.isFinite(tel.contextPct);
      const ctxFill = hasCtx ? contextColor(t, tel.contextPct) : t.dim;
      const barPx = hasCtx ? Math.max(3, Math.round((tel.contextPct / 100) * 38)) : 0;
      const isHovered = this.hoveredAgent === agent.address;

      return h_flex()
        .id(`cc-row-${agent.address}`)
        .h(rowH)
        .flex_none()
        .pl(agent.focused ? 8 : 10)
        .pr(10)
        .gap(10)
        .items_center()
        .border_b(1)
        .border_color(t.border)
        .when(agent.focused, (el) =>
          el.bg(t.selected).border_l(2).border_color(t.accent)
        )
        .hover((s) => s.bg(t.hover))
        .cursor_pointer()
        .on_hover((over, cx) => {
          if (over) this.hoveredAgent = agent.address;
          else if (this.hoveredAgent === agent.address) this.hoveredAgent = null;
          cx.notify();
        })
        .on_mouse_down("right", (_e, cx) => {
          cx.stop_propagation();
          this.startAgentRename(agent);
        })
        .on_click(() => run("pane.focus", { pane: agent.pane }))
        .child(div().w(84).flex_none().child(statusBadge(t, agent.status)))
        .child(
          div()
            .w(48)
            .flex_none()
            .truncate()
            .text_size(11)
            .text_color(t.dim)
            .child(agent.address)
        )
        .child(
          h_flex()
            .flex_1()
            .min_w(120)
            .gap(6)
            .items_center()
            .when(Boolean(pic), (el) => el.child(pic))
            .child(
              div()
                .flex_1()
                .min_w(0)
                .truncate()
                .text_size(11.5)
                .font_medium()
                .text_color(t.foreground)
                .child(title)
            )
            .when(isHovered, (row) =>
              row.child(
                h_flex()
                  .id(`cc-row-ren-${agent.address}`)
                  .size(18)
                  .flex_none()
                  .items_center()
                  .justify_center()
                  .rounded(4)
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.raised).text_color(t.foreground))
                  .tooltip("Rename terminal (syncs to Mobile)")
                  .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
                  .on_click((_e, cx) => {
                    cx.stop_propagation();
                    this.startAgentRename(agent);
                  })
                  .child(svg("mods/workspace-chrome/square-pen.svg").size(11))
              )
            )
        )
        .child(
          div()
            .w(140)
            .flex_none()
            .truncate()
            .text_size(11)
            .text_color(t.muted)
            .child(
              `${agent.space_name || "Space"}${
                agent.tab_name ? ` / ${agent.tab_name}` : ""
              }`
            )
        )
        .child(
          div()
            .w(54)
            .flex_none()
            .text_right()
            .text_size(11)
            .text_color(t.muted)
            .child(elapsed)
        )
        .child(
          h_flex()
            .w(76)
            .flex_none()
            .gap(5)
            .items_center()
            .when(hasCtx, (el) =>
              el
                .child(
                  div()
                    .w(38)
                    .h(5)
                    .rounded(3)
                    .bg(t.raised)
                    .child(div().w(barPx).h(5).rounded(3).bg(ctxFill))
                )
                .child(
                  div()
                    .text_size(10.5)
                    .text_color(ctxFill)
                    .child(`${tel.contextPct}%`)
                )
            )
            .when(!hasCtx, (el) =>
              el.child(div().text_size(11).text_color(t.dim).child("—"))
            )
        )
        .child(
          div()
            .flex_1()
            .min_w(140)
            .truncate()
            .text_size(11)
            .text_color(t.dim)
            .child(tel.lastLine || "—")
        );
    });

    const issueRows =
      this.backlogExpanded && ghState.issues?.length
        ? ghState.issues.map((issue) => {
            const busy = this.spawning.has(issue.number);
            const openSpace = findOpenIssueSpace(issue.number);
            return h_flex()
              .id(`cc-list-issue-${issue.number}`)
              .h(rowH)
              .flex_none()
              .px(10)
              .gap(10)
              .items_center()
              .border_b(1)
              .border_color(t.border)
              .hover((s) => s.bg(t.hover))
              .child(
                div()
                  .w(84)
                  .flex_none()
                  .text_size(10.5)
                  .text_color(t.accent)
                  .child("Backlog")
              )
              .child(
                div()
                  .w(48)
                  .flex_none()
                  .text_size(11)
                  .font_semibold()
                  .text_color(t.accent)
                  .child(`#${issue.number}`)
              )
              .child(
                div()
                  .flex_1()
                  .min_w(160)
                  .truncate()
                  .text_size(11.5)
                  .text_color(t.foreground)
                  .child(issue.title)
              )
              .child(
                h_flex()
                  .id(`cc-list-spawn-${issue.number}`)
                  .h(20)
                  .px(8)
                  .gap(4)
                  .flex_none()
                  .items_center()
                  .rounded(4)
                  .bg(openSpace ? t.selected : alpha(t.accent, "24"))
                  .text_size(10.5)
                  .font_semibold()
                  .text_color(openSpace ? t.foreground : t.accent)
                  .hover((s) => s.bg(openSpace ? t.hover : alpha(t.accent, "40")))
                  .cursor_pointer()
                  .on_click((_e, cx) => this.handleSpawn(issue, loc, cx))
                  .child(busy ? "Spawning…" : openSpace ? "Focus" : "Spawn")
              );
          })
        : [];

    return v_flex()
      .flex_1()
      .min_h(0)
      .child(header)
      .child(
        v_flex()
          .id("cc-list-scroll")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .mode("hover")
          .when(rows.length === 0, (el) =>
            el.child(
              div()
                .px(12)
                .py(10)
                .text_size(11.5)
                .text_color(t.dim)
                .child("No active agents yet.")
            )
          )
          .children(rows)
          .child(
            h_flex()
              .id("cc-list-backlog-toggle")
              .h(24)
              .flex_none()
              .px(10)
              .gap(6)
              .items_center()
              .justify_between()
              .bg(t.chrome)
              .border_b(1)
              .border_color(t.border)
              .text_size(10.5)
              .font_semibold()
              .text_color(t.dim)
              .cursor_pointer()
              .on_click((_e, cx) => {
                this.backlogExpanded = !this.backlogExpanded;
                cx.notify();
              })
              .child(
                h_flex()
                  .gap(6)
                  .items_center()
                  .child(
                    svg(
                      `mods/workspace-chrome/chevron-${
                        this.backlogExpanded ? "down" : "right"
                      }.svg`
                    ).size(11)
                  )
                  .child(`GITHUB ISSUES (${ghState.issues?.length ?? 0})`)
              )
              .when(Boolean(ghState.repoName), (el) =>
                el.child(div().text_size(10).text_color(t.muted).child(ghState.repoName))
              )
          )
          .when(this.backlogExpanded && issueRows.length > 0, (el) =>
            el.children(issueRows)
          )
          .when(this.backlogExpanded && issueRows.length === 0, (el) =>
            el.child(
              div()
                .px(12)
                .py(7)
                .text_size(11)
                .text_color(t.dim)
                .child(this.backlogEmptyText(ghState))
            )
          )
      );
  }

  render(cx) {
    const t = theme();
    if (this.repoDialog) return this.renderRepoDialog(t);

    const compact = (layoutOptions().density ?? "compact") === "compact";
    const now = Date.now();
    const loc = activeSpaceLocation();
    const repoOv = this.repoOverride();

    if (loc.cwd || repoOv) this.gh.ensure(loc.machine, loc.cwd, repoOv, cx, false);
    const ghState = this.gh.stateFor(loc.machine, loc.cwd, repoOv);

    const spaceList = spaces();
    const paneList = panes();
    const scope = shared("cc.board.scope") ?? "all";
    const allAgents = agents();
    const agentList =
      scope === "space" && loc.space
        ? allAgents.filter((a) => a.space === loc.space.id)
        : allAgents;
    this.telemetry.refreshAttached(agentList);

    const tabMap = new Map();
    for (const s of spaceList) {
      for (const tab of s.tabs ?? []) tabMap.set(tab.id, tab);
    }
    const paneMap = new Map(paneList.map((p) => [p.pane, p]));
    this.telemetry.pollBackground(agentList, paneMap, cx);

    const enriched = agentList.map((a) => ({
      agent: a,
      title: taskTitle(a, tabMap, paneMap),
      elapsed: formatAge(a.since, now),
      tel: this.telemetry.get(a.address),
    }));

    return v_flex()
      .id("cc-board-root")
      .size_full()
      .min_h(0)
      .bg(t.background)
      .child(this.renderToolbar(t, loc, ghState, agentList.length))
      .child(
        this.viewMode() === "list"
          ? this.renderListView(t, loc, ghState, enriched, compact)
          : this.renderBoardView(t, loc, ghState, enriched, compact)
      );
  }
}
