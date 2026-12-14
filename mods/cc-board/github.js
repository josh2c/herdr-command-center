// GitHub Issues & Pull Requests (+ CI status rollup) fetcher/cache via `gh`.
// Supports auto-detecting the active Space's repo OR an explicit `owner/repo` override.

import { exec, checking, window } from "herdr";

const CACHE_TTL_MS = 60_000;

function normalizePath(p) {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

function summarizeCi(rollup) {
  if (!Array.isArray(rollup) || !rollup.length) return null;
  let failed = 0;
  let pending = 0;
  let passed = 0;
  for (const c of rollup) {
    const conclusion = (c.conclusion ?? c.state ?? "").toUpperCase();
    const status = (c.status ?? "").toUpperCase();
    if (
      conclusion === "FAILURE" ||
      conclusion === "ERROR" ||
      conclusion === "TIMED_OUT" ||
      conclusion === "CANCELLED" ||
      conclusion === "ACTION_REQUIRED"
    ) {
      failed++;
    } else if (
      status === "IN_PROGRESS" ||
      status === "QUEUED" ||
      status === "PENDING" ||
      conclusion === "PENDING" ||
      conclusion === ""
    ) {
      pending++;
    } else {
      passed++;
    }
  }
  if (failed > 0) return { state: "fail", label: `✗ ${failed}`, total: rollup.length };
  if (pending > 0) return { state: "pending", label: `◐ ${pending}`, total: rollup.length };
  if (passed > 0) return { state: "pass", label: `✓ ${passed}`, total: rollup.length };
  return null;
}

export class GitHubIssues {
  constructor() {
    this.cache = new Map();
  }

  keyFor(machine, cwd, repoOverride) {
    const cleanOverride = (repoOverride ?? "").trim();
    if (cleanOverride) return JSON.stringify([machine ?? null, `repo:${cleanOverride}`]);
    return JSON.stringify([machine ?? null, normalizePath(cwd)]);
  }

  stateFor(machine, cwd, repoOverride) {
    const k = this.keyFor(machine, cwd, repoOverride);
    const hasTarget = Boolean((repoOverride ?? "").trim() || cwd);
    return (
      this.cache.get(k) ?? {
        status: hasTarget ? "idle" : "no-repo",
        repoRoot: null,
        repoName: (repoOverride ?? "").trim() || null,
        isOverride: Boolean((repoOverride ?? "").trim()),
        issues: [],
        prs: [],
        error: null,
        fetchedAt: 0,
        loading: false,
      }
    );
  }

  ensure(machine, cwd, repoOverride, cx, force = false) {
    const cleanOverride = (repoOverride ?? "").trim();
    if (checking() || (!cwd && !cleanOverride)) return;
    const norm = normalizePath(cwd);
    const k = this.keyFor(machine, norm, cleanOverride);
    const now = Date.now();
    const cur = this.cache.get(k);

    if (cur?.loading) return;
    if (!force && cur && now - cur.fetchedAt < CACHE_TTL_MS) return;
    if (!force && window()?.visible === false) return;

    const entry = cur ?? {
      status: "loading",
      repoRoot: null,
      repoName: cleanOverride || null,
      isOverride: Boolean(cleanOverride),
      issues: [],
      prs: [],
      error: null,
      fetchedAt: 0,
      loading: false,
    };
    entry.loading = true;
    entry.isOverride = Boolean(cleanOverride);
    if (!cur) entry.status = "loading";
    this.cache.set(k, entry);

    cx.spawn(async (cx) => {
      try {
        let execCwd = norm || undefined;
        let repoFlags = [];

        if (cleanOverride) {
          repoFlags = ["-R", cleanOverride];
          entry.repoName = cleanOverride;
          if (norm) {
            const top = await exec(
              "git",
              ["rev-parse", "--path-format=absolute", "--show-toplevel"],
              { cwd: norm, on: machine }
            ).catch(() => null);
            entry.repoRoot = top?.code === 0 ? normalizePath(top.stdout.trim()) : null;
          }
        } else {
          const top = await exec(
            "git",
            ["rev-parse", "--path-format=absolute", "--show-toplevel"],
            { cwd: norm, on: machine }
          );
          if (top.code !== 0) {
            entry.status = "no-repo";
            entry.repoRoot = null;
            entry.repoName = null;
            entry.issues = [];
            entry.prs = [];
            entry.error = null;
            entry.fetchedAt = Date.now();
            return;
          }
          const root = normalizePath(top.stdout.trim());
          entry.repoRoot = root;
          execCwd = root;
        }

        const [issueRes, prRes] = await Promise.all([
          exec(
            "gh",
            [
              "issue",
              "list",
              ...repoFlags,
              "--state",
              "open",
              "--limit",
              "30",
              "--json",
              "number,title,labels,url,body,assignees,updatedAt",
            ],
            { cwd: execCwd, on: machine, timeout: 20_000 }
          ),
          exec(
            "gh",
            [
              "pr",
              "list",
              ...repoFlags,
              "--state",
              "open",
              "--limit",
              "20",
              "--json",
              "number,title,headRefName,url,isDraft,reviewDecision,statusCheckRollup,updatedAt",
            ],
            { cwd: execCwd, on: machine, timeout: 20_000 }
          ),
        ]);

        if (issueRes.code !== 0 && prRes.code !== 0) {
          const msg = (issueRes.stderr || issueRes.stdout || "gh failed").trim();
          entry.status = /not a git|no git remotes|could not resolve/i.test(msg)
            ? "no-remote"
            : "error";
          entry.error = msg.split("\n")[0];
          entry.issues = [];
          entry.prs = [];
          entry.fetchedAt = Date.now();
          return;
        }

        const parsedIssues = issueRes.code === 0 ? JSON.parse(issueRes.stdout || "[]") : [];
        const parsedPrs = prRes.code === 0 ? JSON.parse(prRes.stdout || "[]") : [];

        entry.issues = Array.isArray(parsedIssues) ? parsedIssues : [];
        entry.prs = Array.isArray(parsedPrs)
          ? parsedPrs.map((pr) => ({
              ...pr,
              ci: summarizeCi(pr.statusCheckRollup),
            }))
          : [];
        entry.status = "ready";
        entry.error = null;
        entry.fetchedAt = Date.now();

        if (!cleanOverride) {
          const sampleUrl = entry.issues[0]?.url || entry.prs[0]?.url || "";
          const m = /github\.com\/([^/]+\/[^/]+)\/(?:issues|pull)\//.exec(sampleUrl);
          entry.repoName = m ? m[1] : entry.repoRoot?.split("/").pop() ?? null;
        }
      } catch (err) {
        entry.status = "error";
        entry.error = String(err?.message ?? err).split("\n")[0];
        entry.fetchedAt = Date.now();
      } finally {
        entry.loading = false;
        cx.notify();
      }
    });
  }
}
