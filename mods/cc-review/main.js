// Command Center Zone C Tab 1: Review (Worktree Git Diff + Click-Line Review Notes -> `hc send`)

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import {
  spaces,
  panes,
  agents,
  focused,
  exec,
  hc,
  readTextFile,
  watchFolder,
  theme,
  settings,
  notify,
  checking,
  window,
} from "herdr";

const READ = [
  "--no-optional-locks",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "diff.autoRefreshIndex=false",
];

function alpha(color, aa) {
  if (typeof color !== "string" || !color.startsWith("#")) return color;
  if (color.length === 4) {
    const [, r, g, b] = color;
    return `#${r}${r}${g}${g}${b}${b}${aa}`;
  }
  return `${color.slice(0, 7)}${aa}`;
}

function untab(text) {
  return (text ?? "").replace(/[^\t]*\t/g, (s) =>
    s.slice(0, -1).padEnd(s.length - 1 - ((s.length - 1) % 4) + 4)
  );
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
    cwd: p?.cwd || f?.cwd || firstSpacePane?.cwd || sp?.folder || "",
    on: sp?.machine ?? null,
    spaceId: sp?.id ?? null,
  };
}

function resolveTargetTerminal() {
  const f = focused();
  const agentList = agents();
  const focusedAgent = agentList.find((a) => a.focused);
  if (focusedAgent) {
    return {
      address: focusedAgent.address,
      label: `${focusedAgent.program?.name ?? "Agent"} (${focusedAgent.address})`,
    };
  }
  const activeSpace = spaces().find((s) => s.active);
  if (activeSpace) {
    const spaceAgent = agentList.find((a) => a.space === activeSpace.id);
    if (spaceAgent) {
      return {
        address: spaceAgent.address,
        label: `${spaceAgent.program?.name ?? "Agent"} (${spaceAgent.address})`,
      };
    }
  }
  if (f?.terminal) {
    return { address: f.terminal, label: f.terminal };
  }
  return null;
}

function parseDiffRows(lines) {
  let oldNum = 0;
  let newNum = 0;
  return lines.map((line, idx) => {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
    if (m) {
      oldNum = Number(m[1]);
      newNum = Number(m[2]);
      return { idx, kind: "@", lineNo: null, text: line };
    }
    const kind = line[0];
    if (kind === "-") {
      return { idx, kind, lineNo: oldNum++, text: untab(line.slice(1)) || " " };
    }
    if (kind === "+") {
      return { idx, kind, lineNo: newNum++, text: untab(line.slice(1)) || " " };
    }
    if (kind === " ") {
      oldNum++;
      return { idx, kind, lineNo: newNum++, text: untab(line.slice(1)) || " " };
    }
    return { idx, kind: "", lineNo: null, text: line };
  });
}

export default class ReviewDiff extends View {
  init(_props, cx) {
    this.scope = "uncommitted"; // "uncommitted" | "branch"
    this.baseRef = null;
    this.root = null;
    this.on = null;
    this.locKey = "";
    this.files = [];
    this.openFile = null;
    this.rows = [];
    this.loading = false;
    this.error = null;
    this.selectedLine = null; // { file, lineNo, kind, text }
    this.queue = []; // [{ file, lineNo, kind, text, note }]
    this.sending = false;
    this.noteText = "";
    this.watch = null;

    this.input = InputState.new({
      placeholder: "Type review note for this line… (Enter to send)",
    });
    this.input.on("change", (_e, cx) => {
      this.noteText = this.input.value();
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.sendSingleNote(cx));

    if (checking()) return;
    this.refresh(cx, true);
    cx.timer.every(10_000, (cx) => {
      if (window()?.visible !== false && !this.loading) this.refresh(cx, false);
    });
  }

  async close() {
    this.watch?.pending?.cancel();
    this.watch = null;
  }

  startWatch(root, on, cx) {
    if (checking() || on || this.watch?.root === root) return;
    this.watch?.pending?.cancel();
    const w = { root, pending: null };
    this.watch = w;
    cx.spawn(async (cx) => {
      try {
        while (this.watch === w) {
          w.pending = watchFolder(root);
          const changed = await w.pending;
          if (this.watch !== w || !changed.length) break;
          await cx.sleep(300);
          if (this.watch === w && !this.loading) this.refresh(cx, false);
        }
      } catch {}
      if (this.watch === w) this.watch = null;
    });
  }

  setScope(scope, cx) {
    if (this.scope === scope) return;
    this.scope = scope;
    this.selectedLine = null;
    this.openFile = null;
    this.rows = [];
    this.refresh(cx, true);
    cx.notify();
  }

  refresh(cx, reset = false) {
    if (checking()) return;
    const loc = activeLocation();
    const nextKey = JSON.stringify([loc.on, loc.cwd, this.scope]);
    if (reset || nextKey !== this.locKey) {
      this.locKey = nextKey;
      if (reset) {
        this.selectedLine = null;
        this.error = null;
      }
    }
    if (!loc.cwd) {
      this.root = null;
      this.files = [];
      this.rows = [];
      this.openFile = null;
      this.error = "Open a Git repository Space to inspect diffs.";
      return;
    }
    if (this.loading) return;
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
        if (top.code !== 0) {
          this.root = null;
          this.files = [];
          this.rows = [];
          this.openFile = null;
          this.error = "Not a git repository.";
          return;
        }
        const root = top.stdout.trim();
        this.root = root;
        this.on = loc.on;
        this.startWatch(root, loc.on, cx);

        const git = (args) => exec("git", [...READ, ...args], { cwd: root, on: loc.on });

        if (this.scope === "branch") {
          let base = null;
          for (const candidate of ["origin/main", "main", "origin/master", "master"]) {
            const check = await git(["rev-parse", "--verify", "--quiet", candidate]);
            if (check.code === 0) {
              base = candidate;
              break;
            }
          }
          if (!base) {
            this.files = [];
            this.rows = [];
            this.baseRef = null;
            this.error = "Could not find a main or master base branch.";
            return;
          }
          this.baseRef = base;
          const [nsRes, stRes] = await Promise.all([
            git(["diff", `${base}...HEAD`, "--numstat", "-z", "--no-renames"]),
            git(["diff", `${base}...HEAD`, "--name-status", "-z", "--no-renames"]),
          ]);
          if (this.locKey !== myKey) return;
          const stats = {};
          if (nsRes.code === 0) {
            for (const entry of nsRes.stdout.split("\0")) {
              const [a, d, ...rest] = entry.split("\t");
              if (!rest.length) continue;
              stats[rest.join("\t")] = { add: Number(a) || 0, del: Number(d) || 0 };
            }
          }
          const files = [];
          if (stRes.code === 0) {
            const tokens = stRes.stdout.split("\0").filter(Boolean);
            for (let i = 0; i + 1 < tokens.length; i += 2) {
              const code = tokens[i][0] || "M";
              const path = tokens[i + 1];
              files.push({
                path,
                status: code,
                fresh: false,
                ...(stats[path] ?? { add: 0, del: 0 }),
              });
            }
          }
          this.files = files;
          this.error = null;
        } else {
          this.baseRef = null;
          const st = await git([
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "--untracked-files=all",
          ]);
          if (this.locKey !== myKey) return;
          if (st.code !== 0) throw new Error(st.stderr || "git status failed");
          const entries = st.stdout.split("\0").filter(Boolean).slice(0, 500);
          const hasHead = (await git(["rev-parse", "--verify", "HEAD"])).code === 0;
          const stats = {};
          const numRes = hasHead
            ? await git(["diff", "HEAD", "--numstat", "-z", "--no-renames"])
            : await git(["diff", "--numstat", "-z", "--no-renames"]);
          if (numRes.code === 0) {
            for (const entry of numRes.stdout.split("\0")) {
              const [a, d, ...rest] = entry.split("\t");
              if (!rest.length) continue;
              stats[rest.join("\t")] = { add: Number(a) || 0, del: Number(d) || 0 };
            }
          }
          const files = [];
          for (const entry of entries) {
            const xy = entry.slice(0, 2);
            const path = entry.slice(3);
            const fresh = xy === "??";
            const status = xy.includes("U")
              ? "U"
              : xy.includes("D")
              ? "D"
              : fresh || xy.includes("A")
              ? "A"
              : "M";
            files.push({ path, status, fresh, ...(stats[path] ?? { add: 0, del: 0 }) });
          }
          this.files = files;
          this.error = null;
        }

        if (this.openFile && !this.files.some((f) => f.path === this.openFile)) {
          this.openFile = null;
          this.rows = [];
        }
        if (!this.openFile && this.files.length) {
          this.openFile = this.files[0].path;
        }
        if (this.openFile) {
          await this.loadDiff(this.openFile, myKey);
        }
      } catch (err) {
        if (this.locKey === myKey) this.error = String(err?.message ?? err);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
  }

  async loadDiff(filePath, myKey) {
    const file = this.files.find((f) => f.path === filePath);
    if (!file || !this.root) return;
    let lines = [];
    if (this.scope === "uncommitted" && file.fresh) {
      const text = await readTextFile(`${this.root}/${filePath}`, { on: this.on }).catch(
        () => null
      );
      if (text === null) lines = ["Cannot preview file"];
      else if (text.includes("\0")) lines = ["Binary file"];
      else {
        const split = text.slice(0, 180_000).replace(/\r?\n$/, "").split(/\r?\n/);
        lines = [`@@ -0,0 +1,${split.length} @@`, ...split.slice(0, 600).map((l) => `+${l}`)];
      }
    } else {
      const args =
        this.scope === "branch" && this.baseRef
          ? ["diff", `${this.baseRef}...HEAD`, "--no-ext-diff", "--no-color", "--", filePath]
          : ["diff", "HEAD", "--no-ext-diff", "--no-color", "--", filePath];
      const res = await exec("git", [...READ, ...args], { cwd: this.root, on: this.on });
      const raw = res.stdout.replace(/\r?\n$/, "").split(/\r?\n/);
      const firstHunk = raw.findIndex((l) => l.startsWith("@@"));
      lines = firstHunk < 0 ? ["No text diff available"] : raw.slice(firstHunk, firstHunk + 600);
    }
    if (this.locKey === myKey && this.openFile === filePath) {
      this.rows = parseDiffRows(lines);
    }
  }

  pickFile(filePath, cx) {
    this.openFile = filePath;
    this.selectedLine = null;
    this.rows = [];
    const myKey = this.locKey;
    cx.spawn(async (cx) => {
      await this.loadDiff(filePath, myKey);
      cx.notify();
    });
    cx.notify();
  }

  selectLine(row, cx) {
    if (!this.openFile || row.kind === "@") return;
    this.selectedLine = {
      file: this.openFile,
      lineNo: row.lineNo,
      kind: row.kind,
      text: row.text.trim(),
    };
    this.noteText = "";
    this.input.set_value("");
    cx.notify();
    cx.timer.after(40, () => this.input.focus());
  }

  queueNote(cx) {
    const note = this.noteText.trim();
    if (!note || !this.selectedLine) return;
    this.queue.push({ ...this.selectedLine, note });
    this.selectedLine = null;
    this.noteText = "";
    this.input.set_value("");
    this.input.blur();
    cx.notify();
  }

  formatSingle(item, note) {
    const loc = item.lineNo ? `${item.file}:${item.lineNo}` : item.file;
    const prefix = item.kind === "+" || item.kind === "-" ? `${item.kind} ` : "";
    const snippet = item.text ? `\n\`${prefix}${item.text.slice(0, 140)}\`` : "";
    return `Review note on ${loc}:${snippet}\n${note}`;
  }

  sendSingleNote(cx) {
    const note = this.noteText.trim();
    if (!note || !this.selectedLine || this.sending) return;
    const target = resolveTargetTerminal();
    if (!target) {
      notify({
        title: "No active terminal",
        body: "Focus an agent terminal to send a review note.",
        level: "warning",
      });
      return;
    }
    const payload = this.formatSingle(this.selectedLine, note);
    this.sending = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await hc(["send", target.address, payload]);
        if (res.code !== 0) throw new Error(res.stderr || res.stdout || "hc send failed");
        this.selectedLine = null;
        this.noteText = "";
        this.input.set_value("");
        this.input.blur();
        notify({
          title: `Review note sent to ${target.label}`,
          body: note.slice(0, 90),
          level: "success",
        });
      } catch (err) {
        notify({
          title: "Could not send note",
          body: String(err?.message ?? err),
          level: "error",
        });
      } finally {
        this.sending = false;
        cx.notify();
      }
    });
  }

  sendBatchQueue(cx) {
    if (!this.queue.length || this.sending) return;
    const target = resolveTargetTerminal();
    if (!target) {
      notify({
        title: "No active terminal",
        body: "Focus an agent terminal to send queued review notes.",
        level: "warning",
      });
      return;
    }
    const items = [...this.queue];
    const body = [
      `Please address these ${items.length} code review notes:`,
      ...items.map((it, idx) => {
        const loc = it.lineNo ? `${it.file}:${it.lineNo}` : it.file;
        return `${idx + 1}. [${loc}] ${it.note}${
          it.text ? ` (line: \`${it.text.slice(0, 100)}\`)` : ""
        }`;
      }),
    ].join("\n");

    this.sending = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const res = await hc(["send", target.address, body]);
        if (res.code !== 0) throw new Error(res.stderr || res.stdout || "hc send failed");
        this.queue = [];
        notify({
          title: `Sent ${items.length} review notes`,
          body: `Delivered to ${target.label}`,
          level: "success",
        });
      } catch (err) {
        notify({
          title: "Batch send failed",
          body: String(err?.message ?? err),
          level: "error",
        });
      } finally {
        this.sending = false;
        cx.notify();
      }
    });
  }

  render(cx) {
    const loc = activeLocation();
    const nextKey = JSON.stringify([loc.on, loc.cwd, this.scope]);
    if (nextKey !== this.locKey && !this.loading) {
      this.refresh(cx, true);
    }

    const t = theme();
    const target = resolveTargetTerminal();
    const totalAdd = this.files.reduce((n, f) => n + (f.add || 0), 0);
    const totalDel = this.files.reduce((n, f) => n + (f.del || 0), 0);

    const scopeBtn = (id, label) => {
      const on = this.scope === id;
      return h_flex()
        .id(`cc-rev-scope-${id}`)
        .h(20)
        .px(7)
        .items_center()
        .rounded(4)
        .text_size(10.5)
        .when(on, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
        .when(!on, (el) =>
          el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        )
        .cursor_pointer()
        .on_click((_e, cx) => this.setScope(id, cx))
        .child(label);
    };

    const statusColor = (st) =>
      st === "A" ? t.ansi2 : st === "D" ? t.ansi1 : st === "U" ? t.blocked : t.ansi3;

    return v_flex()
      .id("cc-review-root")
      .size_full()
      .min_h(0)
      .bg(t.surface)
      .text_size(11.5)
      .child(
        h_flex()
          .h(30)
          .flex_none()
          .px(8)
          .gap(6)
          .items_center()
          .justify_between()
          .bg(t.chrome)
          .border_b(1)
          .border_color(t.border)
          .child(
            h_flex()
              .p(2)
              .gap(2)
              .rounded(5)
              .bg(t.surface)
              .border(1)
              .border_color(t.border)
              .child(scopeBtn("uncommitted", "Uncommitted"))
              .child(scopeBtn("branch", "Branch"))
          )
          .child(
            h_flex()
              .gap(6)
              .items_center()
              .when(this.files.length > 0, (el) =>
                el.child(
                  h_flex()
                    .gap(4)
                    .text_size(10.5)
                    .child(div().text_color(t.ansi2).child(`+${totalAdd}`))
                    .child(div().text_color(t.ansi1).child(`-${totalDel}`))
                )
              )
              .child(
                h_flex()
                  .id("cc-rev-refresh")
                  .h(20)
                  .px(6)
                  .items_center()
                  .rounded(4)
                  .text_size(10.5)
                  .text_color(t.muted)
                  .hover((s) => s.bg(t.hover).text_color(t.foreground))
                  .cursor_pointer()
                  .on_click((_e, cx) => this.refresh(cx, false))
                  .child(this.loading ? "…" : "Refresh")
              )
          )
      )
      .when(Boolean(this.error), (el) =>
        el.child(
          div()
            .p(12)
            .text_size(11.5)
            .text_color(t.dim)
            .child(this.error)
        )
      )
      .when(!this.error && this.files.length === 0 && !this.loading, (el) =>
        el.child(
          div()
            .p(12)
            .text_size(11.5)
            .text_color(t.dim)
            .child(
              this.scope === "branch"
                ? `No commits ahead of ${this.baseRef ?? "main"}.`
                : "Working tree is clean."
            )
        )
      )
      .when(this.files.length > 0, (el) =>
        el
          .child(
            v_flex()
              .id("cc-rev-files")
              .flex_none()
              .max_h(128)
              .p(6)
              .gap(2)
              .overflow_y_scrollbar()
              .mode("hover")
              .border_b(1)
              .border_color(t.border)
              .children(
                this.files.map((f) => {
                  const open = f.path === this.openFile;
                  const queuedCount = this.queue.filter((q) => q.file === f.path).length;
                  return h_flex()
                    .id(`cc-rf-${f.path}`)
                    .h(23)
                    .px(6)
                    .gap(6)
                    .flex_none()
                    .items_center()
                    .rounded(5)
                    .when(open, (r) => r.bg(t.selected))
                    .hover((s) => s.bg(t.hover))
                    .cursor_pointer()
                    .on_click((_e, cx) => this.pickFile(f.path, cx))
                    .child(
                      div()
                        .w(12)
                        .flex_none()
                        .text_size(10.5)
                        .font_semibold()
                        .text_color(statusColor(f.status))
                        .child(f.status)
                    )
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .text_size(11.5)
                        .text_color(open ? t.foreground : t.muted)
                        .child(f.path)
                    )
                    .when(queuedCount > 0, (r) =>
                      r.child(
                        div()
                          .px(4)
                          .h(15)
                          .flex()
                          .items_center()
                          .rounded(4)
                          .bg(alpha(t.accent, "26"))
                          .text_size(9.5)
                          .font_semibold()
                          .text_color(t.accent)
                          .child(String(queuedCount))
                      )
                    )
                    .child(
                      h_flex()
                        .gap(4)
                        .flex_none()
                        .text_size(10)
                        .when(f.add > 0, (r) =>
                          r.child(div().text_color(t.ansi2).child(`+${f.add}`))
                        )
                        .when(f.del > 0, (r) =>
                          r.child(div().text_color(t.ansi1).child(`-${f.del}`))
                        )
                    );
                })
              )
          )
          .child(
            h_flex()
              .h(22)
              .flex_none()
              .px(8)
              .items_center()
              .justify_between()
              .bg(t.chrome)
              .border_b(1)
              .border_color(t.border)
              .child(
                div()
                  .truncate()
                  .text_size(10.5)
                  .text_color(t.muted)
                  .child(this.openFile ?? "")
              )
              .child(
                div()
                  .flex_none()
                  .text_size(10)
                  .text_color(t.dim)
                  .child("Click any line to annotate")
              )
          )
          .child(
            v_flex()
              .id("cc-rev-diff")
              .flex_1()
              .min_h(0)
              .overflow_y_scrollbar()
              .mode("hover")
              .bg(t.background)
              .font_family(settings().font_family ?? "JetBrains Mono")
              .text_size(11)
              .children(
                this.rows.map((row) => {
                  if (row.kind === "@") {
                    return div()
                      .id(`cc-dl-${row.idx}`)
                      .w_full()
                      .h(20)
                      .px(8)
                      .flex_none()
                      .truncate()
                      .bg(t.raised)
                      .text_color(t.dim)
                      .child(row.text);
                  }
                  const picked =
                    this.selectedLine &&
                    this.selectedLine.file === this.openFile &&
                    this.selectedLine.lineNo === row.lineNo &&
                    this.selectedLine.kind === row.kind;
                  const rowBg = picked
                    ? alpha(t.accent, "30")
                    : row.kind === "+"
                    ? alpha(t.ansi2, "1c")
                    : row.kind === "-"
                    ? alpha(t.ansi1, "1c")
                    : undefined;
                  return h_flex()
                    .id(`cc-dl-${row.idx}`)
                    .w_full()
                    .h(19)
                    .px(6)
                    .gap(6)
                    .flex_none()
                    .items_center()
                    .when(Boolean(rowBg), (el) => el.bg(rowBg))
                    .hover((s) => s.bg(t.hover))
                    .cursor_pointer()
                    .on_click((_e, cx) => this.selectLine(row, cx))
                    .child(
                      div()
                        .w(30)
                        .flex_none()
                        .text_right()
                        .text_size(10)
                        .text_color(t.dim)
                        .child(row.lineNo !== null ? String(row.lineNo) : "")
                    )
                    .child(
                      div()
                        .w(10)
                        .flex_none()
                        .text_color(
                          row.kind === "+"
                            ? t.ansi2
                            : row.kind === "-"
                            ? t.ansi1
                            : t.dim
                        )
                        .child(row.kind === "+" || row.kind === "-" ? row.kind : " ")
                    )
                    .child(
                      div()
                        .flex_1()
                        .min_w(0)
                        .truncate()
                        .text_color(t.foreground)
                        .child(row.text)
                    );
                })
              )
          )
      )
      .when(Boolean(this.selectedLine), (el) =>
        el.child(
          v_flex()
            .flex_none()
            .p(8)
            .gap(6)
            .bg(t.chrome)
            .border_t(1)
            .border_color(t.accent)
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
                    .font_semibold()
                    .text_color(t.accent)
                    .child(
                      `${this.selectedLine.file}${
                        this.selectedLine.lineNo ? `:${this.selectedLine.lineNo}` : ""
                      }`
                    )
                )
                .child(
                  div()
                    .id("cc-rev-cancel-note")
                    .px(4)
                    .text_size(10.5)
                    .text_color(t.dim)
                    .hover((s) => s.text_color(t.foreground))
                    .cursor_pointer()
                    .on_click((_e, cx) => {
                      this.selectedLine = null;
                      this.input.blur();
                      cx.notify();
                    })
                    .child("Cancel")
                )
            )
            .child(
              div()
                .px(6)
                .py(4)
                .rounded(5)
                .bg(t.surface)
                .border(1)
                .border_color(t.border)
                .child(Input.new(this.input).w_full().text_size(11.5).text_color(t.foreground))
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
                    .text_color(t.dim)
                    .child(target ? `To: ${target.label}` : "No active terminal")
                )
                .child(
                  h_flex()
                    .gap(5)
                    .child(
                      h_flex()
                        .id("cc-rev-queue-btn")
                        .h(22)
                        .px(8)
                        .items_center()
                        .rounded(4)
                        .bg(t.raised)
                        .text_size(10.5)
                        .text_color(t.foreground)
                        .hover((s) => s.bg(t.hover))
                        .cursor_pointer()
                        .on_click((_e, cx) => this.queueNote(cx))
                        .child("+ Queue")
                    )
                    .child(
                      h_flex()
                        .id("cc-rev-send-btn")
                        .h(22)
                        .px(9)
                        .items_center()
                        .rounded(4)
                        .bg(t.accent)
                        .text_size(10.5)
                        .font_semibold()
                        .text_color(t.accent_foreground ?? "#ffffff")
                        .hover((s) => s.opacity(0.9))
                        .cursor_pointer()
                        .on_click((_e, cx) => this.sendSingleNote(cx))
                        .child(this.sending ? "Sending…" : "Send")
                    )
                )
            )
        )
      )
      .when(this.queue.length > 0 && !this.selectedLine, (el) =>
        el.child(
          h_flex()
            .flex_none()
            .h(34)
            .px(8)
            .gap(6)
            .items_center()
            .justify_between()
            .bg(t.chrome)
            .border_t(1)
            .border_color(t.border)
            .child(
              div()
                .text_size(11)
                .text_color(t.muted)
                .child(`${this.queue.length} queued review ${this.queue.length === 1 ? "note" : "notes"}`)
            )
            .child(
              h_flex()
                .gap(5)
                .child(
                  h_flex()
                    .id("cc-rev-clear-queue")
                    .h(22)
                    .px(7)
                    .items_center()
                    .rounded(4)
                    .text_size(10.5)
                    .text_color(t.dim)
                    .hover((s) => s.bg(t.hover).text_color(t.foreground))
                    .cursor_pointer()
                    .on_click((_e, cx) => {
                      this.queue = [];
                      cx.notify();
                    })
                    .child("Clear")
                )
                .child(
                  h_flex()
                    .id("cc-rev-send-batch")
                    .h(22)
                    .px(9)
                    .items_center()
                    .rounded(4)
                    .bg(t.accent)
                    .text_size(10.5)
                    .font_semibold()
                    .text_color(t.accent_foreground ?? "#ffffff")
                    .hover((s) => s.opacity(0.9))
                    .cursor_pointer()
                    .on_click((_e, cx) => this.sendBatchQueue(cx))
                    .child(this.sending ? "Sending…" : `Send ${this.queue.length}`)
                )
            )
        )
      );
  }
}
