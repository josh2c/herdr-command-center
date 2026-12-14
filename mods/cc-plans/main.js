// Command Center Zone C Tab 4: Live Plans Watcher
// Watches `docs/plans/`, `.ai/active/`, and `PLAN.md` in the active repo,
// rendering markdown checklists as live progress bars + native TextView.markdown preview,
// with a Git worktree/branch fallback when no plan files exist.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import {
  spaces,
  panes,
  focused,
  exec,
  readTextFile,
  watchFolder,
  theme,
  checking,
  window,
} from "herdr";

function normalizePath(p) {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

function activeLocation() {
  const sp = spaces().find((s) => s.active);
  const f = focused();
  const allPanes = panes();
  const p = f?.pane ? allPanes.find((x) => x.pane === f.pane) : null;
  const firstSpacePane = sp
    ? allPanes.find((x) => (sp.tabs ?? []).some((t) => t.id === x.tab) && x.cwd)
    : null;
  return {
    cwd: normalizePath(p?.cwd || f?.cwd || firstSpacePane?.cwd || sp?.folder || ""),
    on: sp?.machine ?? null,
  };
}

function parsePlan(relPath, content) {
  const lines = (content ?? "").split(/\r?\n/);
  let title = relPath.split("/").pop()?.replace(/\.md$/i, "") || relPath;
  const tasks = [];
  let done = 0;
  let inProgress = 0;
  let blocked = 0;
  let open = 0;

  for (const raw of lines) {
    const h = /^#\s+(.+)$/.exec(raw.trim());
    if (h && title === (relPath.split("/").pop()?.replace(/\.md$/i, "") || relPath)) {
      title = h[1].trim();
    }
    const m = /^\s*[-*]\s+\[([ xX~!.-])\]\s+(.+)$/.exec(raw);
    if (!m) continue;
    const mark = m[1].toLowerCase();
    const text = m[2].trim();
    let state = "open";
    if (mark === "x") {
      state = "done";
      done++;
    } else if (mark === "~" || mark === "-") {
      state = "progress";
      inProgress++;
    } else if (mark === "!") {
      state = "blocked";
      blocked++;
    } else {
      open++;
    }
    tasks.push({ state, text });
  }

  const total = tasks.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return { relPath, title, content, tasks, done, inProgress, blocked, open, total, pct };
}

export default class PlansWatcher extends View {
  init(_props, cx) {
    this.locKey = "";
    this.root = null;
    this.plans = [];
    this.worktrees = [];
    this.openPlan = null;
    this.loading = false;
    this.watches = [];

    if (checking()) return;
    this.refresh(cx, true);
    cx.timer.every(12_000, (cx) => {
      if (window()?.visible !== false && !this.loading) this.refresh(cx, false);
    });
  }

  cancelWatches() {
    for (const w of this.watches) {
      try { w.pending?.cancel(); } catch {}
    }
    this.watches = [];
  }

  async close() {
    this.cancelWatches();
  }

  watchDir(dir, myKey, cx) {
    if (checking()) return;
    const entry = { dir, pending: null };
    this.watches.push(entry);
    cx.spawn(async (cx) => {
      try {
        while (this.locKey === myKey && this.watches.includes(entry)) {
          entry.pending = watchFolder(dir);
          const changed = await entry.pending;
          if (this.locKey !== myKey || !changed.length) break;
          await cx.sleep(250);
          if (this.locKey === myKey && !this.loading) this.refresh(cx, false);
        }
      } catch {}
    });
  }

  async listMarkdownFiles(root, relDir, on) {
    const absDir = `${root}/${relDir}`;
    const isWin = !on && window()?.platform === "windows";
    try {
      let res;
      if (isWin) {
        const psDir = absDir.replace(/'/g, "''");
        res = await exec("powershell.exe", [
          "-NoProfile",
          "-Command",
          `if (Test-Path '${psDir}') { Get-ChildItem -Path '${psDir}' -Filter '*.md' -File -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 20 -ExpandProperty Name }`,
        ]);
      } else {
        res = await exec(
          "sh",
          ["-c", `[ -d "$1" ] && ls -t "$1"/*.md 2>/dev/null | head -n 20`, "_", absDir],
          { on }
        );
      }
      if (res.code !== 0 || !res.stdout.trim()) return [];
      return res.stdout
        .trim()
        .split(/\r?\n/)
        .map((name) => name.trim())
        .filter(Boolean)
        .map((name) => {
          const base = normalizePath(name).split("/").pop();
          return `${relDir}/${base}`;
        });
    } catch {
      return [];
    }
  }

  refresh(cx, reset = false) {
    if (checking()) return;
    const loc = activeLocation();
    const nextKey = JSON.stringify([loc.on, loc.cwd]);
    const changedLoc = nextKey !== this.locKey;
    if (changedLoc) {
      this.cancelWatches();
      this.locKey = nextKey;
      this.openPlan = null;
    }
    if (!loc.cwd) {
      this.root = null;
      this.plans = [];
      this.worktrees = [];
      return;
    }
    if (this.loading && !reset) return;
    this.loading = true;
    const myKey = this.locKey;

    cx.spawn(async (cx) => {
      try {
        const top = await exec(
          "git",
          ["rev-parse", "--path-format=absolute", "--show-toplevel"],
          { cwd: loc.cwd, on: loc.on }
        );
        if (this.locKey !== myKey) return;
        const root = top.code === 0 ? normalizePath(top.stdout.trim()) : loc.cwd;
        this.root = root;

        const [docsFiles, aiFiles, rootPlanText] = await Promise.all([
          this.listMarkdownFiles(root, "docs/plans", loc.on),
          this.listMarkdownFiles(root, ".ai/active", loc.on),
          readTextFile(`${root}/PLAN.md`, { on: loc.on }).catch(() => null),
        ]);
        if (this.locKey !== myKey) return;

        const foundPlans = [];
        if (rootPlanText !== null) {
          foundPlans.push(parsePlan("PLAN.md", rootPlanText));
        }

        const relPaths = [...docsFiles, ...aiFiles];
        for (const rel of relPaths) {
          const text = await readTextFile(`${root}/${rel}`, { on: loc.on }).catch(
            () => null
          );
          if (text !== null) foundPlans.push(parsePlan(rel, text));
        }
        if (this.locKey !== myKey) return;

        this.plans = foundPlans;

        // Set up local watches on existing plan folders
        if (!loc.on && !this.watches.length) {
          if (docsFiles.length) this.watchDir(`${root}/docs/plans`, myKey, cx);
          if (aiFiles.length) this.watchDir(`${root}/.ai/active`, myKey, cx);
          if (!docsFiles.length && !aiFiles.length && rootPlanText !== null) {
            this.watchDir(root, myKey, cx);
          }
        }

        // Fallback: load Git worktrees when no plan files exist
        if (foundPlans.length === 0 && top.code === 0) {
          const wtRes = await exec("git", ["worktree", "list", "--porcelain"], {
            cwd: root,
            on: loc.on,
          });
          if (wtRes.code === 0 && this.locKey === myKey) {
            const list = [];
            for (const block of wtRes.stdout.trim().split(/\r?\n\r?\n+/)) {
              const lines = block.split(/\r?\n/);
              const wtPath = lines.find((l) => l.startsWith("worktree "))?.slice(9);
              const branch = lines
                .find((l) => l.startsWith("branch "))
                ?.slice(7)
                .replace(/^refs\/heads\//, "");
              if (wtPath) {
                list.push({
                  path: normalizePath(wtPath),
                  name: normalizePath(wtPath).split("/").pop(),
                  branch: branch || "(detached)",
                  main: list.length === 0,
                });
              }
            }
            this.worktrees = list;
          }
        } else {
          this.worktrees = [];
        }
      } catch {}
      finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  renderPlanCard(t, plan) {
    const expanded = this.openPlan === plan.relPath;
    const barColor =
      plan.blocked > 0
        ? t.blocked
        : plan.pct === 100 && plan.total > 0
        ? t.done
        : t.accent;

    return v_flex()
      .id(`cc-plan-${plan.relPath}`)
      .flex_none()
      .p(9)
      .gap(6)
      .rounded(7)
      .bg(t.chrome)
      .border(1)
      .border_color(expanded ? t.accent : t.border)
      .child(
        h_flex()
          .id(`cc-plan-head-${plan.relPath}`)
          .items_center()
          .justify_between()
          .gap(6)
          .cursor_pointer()
          .on_click((_e, cx) => {
            this.openPlan = expanded ? null : plan.relPath;
            cx.notify();
          })
          .child(
            h_flex()
              .flex_1()
              .min_w(0)
              .gap(5)
              .items_center()
              .child(
                svg(
                  `mods/workspace-chrome/chevron-${expanded ? "down" : "right"}.svg`
                )
                  .size(11)
                  .flex_none()
                  .text_color(t.dim)
              )
              .child(
                div()
                  .flex_1()
                  .min_w(0)
                  .truncate()
                  .text_size(12)
                  .font_semibold()
                  .text_color(t.foreground)
                  .child(plan.title)
              )
          )
          .when(plan.total > 0, (el) =>
            el.child(
              div()
                .flex_none()
                .text_size(10.5)
                .font_semibold()
                .text_color(barColor)
                .child(`${plan.done}/${plan.total} (${plan.pct}%)`)
            )
          )
      )
      .child(
        div()
          .text_size(10)
          .text_color(t.dim)
          .truncate()
          .child(plan.relPath)
      )
      .when(plan.total > 0, (el) =>
        el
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
                  .w(`${plan.pct}%`)
                  .rounded(3)
                  .bg(barColor)
              )
          )
          .when(plan.inProgress > 0 || plan.blocked > 0, (meta) =>
            meta.child(
              h_flex()
                .gap(8)
                .text_size(10)
                .when(plan.inProgress > 0, (m) =>
                  m.child(div().text_color(t.working).child(`${plan.inProgress} in progress`))
                )
                .when(plan.blocked > 0, (m) =>
                  m.child(div().text_color(t.blocked).child(`${plan.blocked} blocked`))
                )
            )
          )
      )
      .when(!expanded && plan.tasks.length > 0, (el) =>
        el.child(
          v_flex()
            .gap(3)
            .pt(2)
            .children(
              plan.tasks.slice(0, 4).map((task, idx) => {
                const glyph =
                  task.state === "done"
                    ? "✓"
                    : task.state === "progress"
                    ? "◐"
                    : task.state === "blocked"
                    ? "!"
                    : "○";
                const tone =
                  task.state === "done"
                    ? t.done
                    : task.state === "progress"
                    ? t.working
                    : task.state === "blocked"
                    ? t.blocked
                    : t.dim;
                return h_flex()
                  .id(`cc-pt-${plan.relPath}-${idx}`)
                  .gap(6)
                  .items_center()
                  .child(div().w(12).flex_none().text_size(10.5).text_color(tone).child(glyph))
                  .child(
                    div()
                      .flex_1()
                      .min_w(0)
                      .truncate()
                      .text_size(11)
                      .text_color(task.state === "done" ? t.dim : t.muted)
                      .child(task.text)
                  );
              })
            )
        )
      )
      .when(expanded, (el) =>
        el.child(
          div()
            .w_full()
            .mt(4)
            .p(8)
            .rounded(5)
            .bg(t.surface)
            .border(1)
            .border_color(t.border)
            .text_size(11.5)
            .text_color(t.foreground)
            .child(TextView.markdown(`cc-md-${plan.relPath}`, plan.content).raw_html(false))
        )
      );
  }

  render(cx) {
    const loc = activeLocation();
    const nextKey = JSON.stringify([loc.on, loc.cwd]);
    if (nextKey !== this.locKey && !this.loading) {
      this.refresh(cx, true);
    }

    const t = theme();
    const totalTasks = this.plans.reduce((n, p) => n + p.total, 0);
    const doneTasks = this.plans.reduce((n, p) => n + p.done, 0);
    const overallPct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : 0;

    return v_flex()
      .id("cc-plans-root")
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
            div()
              .text_size(10.5)
              .font_semibold()
              .text_color(t.muted)
              .child(
                this.plans.length > 0
                  ? `${this.plans.length} ${this.plans.length === 1 ? "PLAN" : "PLANS"}${
                      totalTasks > 0 ? ` · ${doneTasks}/${totalTasks} (${overallPct}%)` : ""
                    }`
                  : "PLANS WATCHER"
              )
          )
          .child(
            h_flex()
              .id("cc-plans-refresh")
              .h(20)
              .px(6)
              .items_center()
              .rounded(4)
              .text_size(10.5)
              .text_color(t.muted)
              .hover((s) => s.bg(t.hover).text_color(t.foreground))
              .cursor_pointer()
              .on_click((_e, cx) => this.refresh(cx, true))
              .child(this.loading ? "…" : "Refresh")
          )
      )
      .child(
        v_flex()
          .id("cc-plans-scroll")
          .flex_1()
          .min_h(0)
          .p(8)
          .gap(8)
          .overflow_y_scrollbar()
          .mode("hover")
          .when(this.plans.length > 0, (el) =>
            el.children(this.plans.map((p) => this.renderPlanCard(t, p)))
          )
          .when(this.plans.length === 0, (el) =>
            el
              .child(
                v_flex()
                  .p(10)
                  .gap(5)
                  .rounded(7)
                  .bg(t.chrome)
                  .border(1)
                  .border_color(t.border)
                  .child(
                    div()
                      .text_size(11.5)
                      .font_semibold()
                      .text_color(t.foreground)
                      .child("No plan files found in active Space")
                  )
                  .child(
                    div()
                      .text_size(11)
                      .line_height("16px")
                      .text_color(t.muted)
                      .child(
                        "Watches docs/plans/*.md, .ai/active/*.md, and PLAN.md. Supports [ ], [~], [x], and [!] checklist items."
                      )
                  )
              )
              .when(this.worktrees.length > 0, (wtEl) =>
                wtEl.child(
                  v_flex()
                    .p(9)
                    .gap(6)
                    .rounded(7)
                    .bg(t.chrome)
                    .border(1)
                    .border_color(t.border)
                    .child(
                      div()
                        .text_size(10)
                        .font_semibold()
                        .text_color(t.dim)
                        .child(`ACTIVE REPO WORKTREES (${this.worktrees.length})`)
                    )
                    .children(
                      this.worktrees.map((w, idx) =>
                        h_flex()
                          .id(`cc-wt-map-${idx}`)
                          .px(7)
                          .py(5)
                          .gap(6)
                          .items_center()
                          .rounded(5)
                          .bg(t.surface)
                          .child(
                            svg("mods/workspace-chrome/branch.svg")
                              .size(11)
                              .flex_none()
                              .text_color(w.main ? t.accent : t.muted)
                          )
                          .child(
                            div()
                              .flex_1()
                              .min_w(0)
                              .truncate()
                              .text_size(11)
                              .font_medium()
                              .text_color(t.foreground)
                              .child(w.branch)
                          )
                          .child(
                            div()
                              .flex_none()
                              .text_size(10)
                              .text_color(t.dim)
                              .child(w.main ? "main" : "worktree")
                          )
                      )
                    )
                )
              )
          )
      );
  }
}
