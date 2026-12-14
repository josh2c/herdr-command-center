// Lightweight git/project resolver for grouping Spaces by repo/worktree or folder.

import { exec, watchFolder, checking, window, home } from "herdr";

const AT_ONCE = 6;
const FALLBACK_MS = 60000;

function normalizePath(p) {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

function baseName(p) {
  const clean = normalizePath(p);
  if (!clean) return "~";
  const parts = clean.split("/");
  return parts[parts.length - 1] || clean;
}

function repoNameFromCommon(common) {
  const clean = normalizePath(common);
  if (clean.endsWith("/.git")) return baseName(clean.slice(0, -5));
  const own = baseName(clean);
  if (own === ".bare") return baseName(clean.slice(0, -own.length - 1));
  return own.replace(/\.git$/, "");
}

export function spaceCwd(space, allPanes) {
  const tabIds = new Set((space.tabs ?? []).map((t) => t.id));
  const first = allPanes.find((p) => tabIds.has(p.tab) && p.cwd);
  return first?.cwd || space.folder || "";
}

export function parentFolderName(cwd) {
  const clean = normalizePath(cwd);
  if (!clean) return "Workspace";
  const userHome = normalizePath(home());
  if (userHome && clean.toLowerCase() === userHome.toLowerCase()) return "Home";
  const idx = clean.lastIndexOf("/");
  if (idx <= 0) return clean;
  const parent = clean.slice(0, idx);
  return baseName(parent) || "Workspace";
}

async function both(a, b) {
  const res = await Promise.allSettled([a, b]);
  const failed = res.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
  return res.map((r) => r.value);
}

export class RepoTracker {
  constructor(cx) {
    this.info = {}; // locationKey -> { repoKey, repoName, branch, linked, top } | null
    this.checked = {};
    this.pending = new Set();
    this.watching = new Map();
    this.refreshing = false;
    if (checking()) return;
    cx.timer.every(15000, (cx) => {
      if (window()?.visible) cx.notify();
    });
  }

  keyFor(machine, cwd) {
    return JSON.stringify([machine ?? null, normalizePath(cwd)]);
  }

  get(machine, cwd) {
    if (!cwd) return null;
    return this.info[this.keyFor(machine, cwd)] ?? null;
  }

  sync(spaceList, paneList, cx) {
    if (checking()) return;
    const now = Date.now();
    const activeKeys = new Set();
    const due = [];

    for (const s of spaceList) {
      const cwd = spaceCwd(s, paneList);
      if (!cwd) continue;
      const k = this.keyFor(s.machine, cwd);
      activeKeys.add(k);
      if (!(k in this.info) || (window()?.active && now - (this.checked[k] ?? 0) > FALLBACK_MS)) {
        due.push(k);
      }
    }

    for (const k of Object.keys(this.info)) {
      if (!activeKeys.has(k)) {
        delete this.info[k];
        delete this.checked[k];
      }
    }

    const activeRepos = new Set(
      Object.values(this.info).filter(Boolean).map((g) => g.repoPath)
    );
    for (const [repoPath, watch] of this.watching) {
      if (!activeRepos.has(repoPath)) {
        this.watching.delete(repoPath);
        watch.cancel();
      }
    }

    if (due.length) this.enqueue(due, cx);
  }

  enqueue(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      try {
        while (this.pending.size) {
          const batch = [...this.pending];
          this.pending.clear();
          let i = 0;
          await Promise.all(
            Array.from({ length: Math.min(AT_ONCE, batch.length) }, async () => {
              while (i < batch.length) await this.probe(batch[i++], cx);
            })
          );
        }
      } finally {
        this.refreshing = false;
        cx.notify();
      }
    });
  }

  async probe(k, cx) {
    const [on, cwd] = JSON.parse(k);
    this.checked[k] = Date.now();
    try {
      const [topRes, commonRes] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on })
      );
      if (topRes.code !== 0 || commonRes.code !== 0) {
        this.info[k] = null;
        return;
      }
      const top = normalizePath(topRes.stdout.trim());
      const common = normalizePath(commonRes.stdout.trim());
      const branchRes = await exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on });
      const branch =
        branchRes.code === 0
          ? branchRes.stdout.trim().replace(/^refs\/heads\//, "")
          : "(detached)";
      const repoName = repoNameFromCommon(common);
      const linked = common !== `${top}/.git`;
      this.info[k] = {
        repoKey: JSON.stringify([on, common]),
        repoPath: common,
        repoName,
        branch,
        linked,
        top,
      };
      if (!on) this.watchRepo(common, cx);
    } catch {
      this.info[k] ??= null;
    }
  }

  watchRepo(repoPath, cx) {
    if (this.watching.has(repoPath)) return;
    let pending;
    try {
      pending = watchFolder(repoPath);
    } catch {
      return;
    }
    this.watching.set(repoPath, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          const changed = await current;
          if (this.watching.get(repoPath) !== current) return;
          if (!changed.length) break;
          const keys = Object.keys(this.info).filter(
            (k) => this.info[k]?.repoPath === repoPath
          );
          if (!keys.length) break;
          this.enqueue(keys, cx);
          current = watchFolder(repoPath);
          this.watching.set(repoPath, current);
        }
      } catch {}
      if (this.watching.get(repoPath) === current) this.watching.delete(repoPath);
    });
  }
}
