// One-click Git Worktree + Agent Spawner for GitHub Issues.
// Respects settings.json `worktrees.directory` (default `~/.herdr/worktrees/<repo>/<branch>`).

import {
  exec,
  home,
  appHome,
  readTextFile,
  run,
  notify,
  spaces,
  panes,
} from "herdr";

function normalizePath(p) {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
}

function slugify(text) {
  const normalized = (text ?? "").normalize("NFC").toLowerCase();
  const clean = normalized
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean || "task";
}

export function issueBranchName(issue) {
  const shortSlug = slugify(issue.title).slice(0, 36).replace(/-+$/, "");
  return `issue-${issue.number}${shortSlug ? `-${shortSlug}` : ""}`;
}

async function resolveUserHome(on) {
  if (!on) return normalizePath(home());
  let res;
  try {
    res = await exec("sh", ["-c", 'printf %s "$HOME"'], { on });
  } catch {}
  if (!res || res.code !== 0 || !res.stdout.trim()) {
    res = await exec(
      "powershell.exe",
      ["-NoProfile", "-Command", "[Console]::Write($HOME)"],
      { on }
    );
  }
  if (!res || res.code !== 0 || !res.stdout.trim()) {
    throw new Error("Could not resolve remote home directory.");
  }
  return normalizePath(res.stdout.trim());
}

async function worktreesRoot(on) {
  const raw = await readTextFile(`${appHome()}/settings.json`);
  const parsed = raw ? JSON.parse(raw) : {};
  let dir = parsed?.worktrees?.directory ?? "~/.herdr/worktrees";
  if (typeof dir !== "string" || !dir.trim()) dir = "~/.herdr/worktrees";
  dir = dir.replace(/\\/g, "/");
  if (dir === "~" || dir.startsWith("~/")) {
    const h = await resolveUserHome(on);
    dir = h + dir.slice(1);
  }
  return dir.replace(/\/+$/, "");
}

async function git(cwd, args, on, timeout = 30_000) {
  const r = await exec("git", args, { cwd, on, timeout });
  return {
    ok: r.code === 0,
    out: (r.stdout ?? "").trim(),
    err: (r.stderr || r.stdout || "").trim(),
  };
}

async function repoInfo(cwd, on) {
  const [top, common] = await Promise.all([
    git(cwd, ["rev-parse", "--path-format=absolute", "--show-toplevel"], on),
    git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"], on),
  ]);
  if (!top.ok || !common.ok) throw new Error(top.err || common.err || "Not a git repository.");
  const commonPath = normalizePath(common.out);
  const main = commonPath.endsWith("/.git") ? commonPath.slice(0, -5) : commonPath;
  const parts = main.split("/");
  const name = parts.at(-1) === ".bare" ? parts.at(-2) : parts.at(-1);
  return { top: normalizePath(top.out), main, name };
}

export function findOpenIssueSpace(issueNumber) {
  const prefix = `issue-${issueNumber}`;
  const allPanes = panes();
  for (const s of spaces()) {
    const branch = s.branch ?? "";
    if (branch === prefix || branch.startsWith(`${prefix}-`)) return s;
    const tabIds = new Set((s.tabs ?? []).map((t) => t.id));
    const matchPane = allPanes.find(
      (p) =>
        tabIds.has(p.tab) &&
        ((p.branch ?? "") === prefix || (p.branch ?? "").startsWith(`${prefix}-`))
    );
    if (matchPane) return s;
  }
  return null;
}

export async function spawnIssueWorktree({ issue, cwd, machine, agent }) {
  const existing = findOpenIssueSpace(issue.number);
  if (existing) {
    run("space.select", { id: existing.id });
    notify({
      title: `Switched to Issue #${issue.number}`,
      body: `Worktree space is already open on branch ${existing.branch || issueBranchName(issue)}.`,
      level: "info",
    });
    return { ok: true, reused: true };
  }

  const repo = await repoInfo(cwd, machine);
  const root = await worktreesRoot(machine);
  const branch = issueBranchName(issue);
  const targetPath = `${root}/${repo.name}/${branch}`;

  // Check if a checkout already exists for this branch
  const listRes = await git(repo.main, ["worktree", "list", "--porcelain"], machine);
  let checkoutPath = null;
  if (listRes.ok) {
    for (const block of listRes.out.split(/\r?\n\r?\n+/)) {
      const lines = block.split(/\r?\n/);
      const wtPath = lines.find((l) => l.startsWith("worktree "))?.slice(9);
      const wtBranch = lines
        .find((l) => l.startsWith("branch "))
        ?.slice(7)
        .replace(/^refs\/heads\//, "");
      if (wtPath && wtBranch === branch) {
        checkoutPath = normalizePath(wtPath);
        break;
      }
    }
  }

  if (!checkoutPath) {
    const refExists = (
      await git(repo.main, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], machine)
    ).ok;
    const addArgs = refExists
      ? ["worktree", "add", targetPath, branch]
      : ["worktree", "add", "-b", branch, targetPath, "HEAD"];
    const addRes = await git(repo.top, addArgs, machine, 600_000);
    if (!addRes.ok) {
      throw new Error(addRes.err || "git worktree add failed.");
    }
    checkoutPath = targetPath;
  }

  const bodyText = (issue.body ?? "").trim();
  const trimmedBody =
    bodyText.length > 1800 ? `${bodyText.slice(0, 1800)}\n...(truncated)` : bodyText;
  const labels = (issue.labels ?? []).map((l) => l.name).filter(Boolean);
  const promptLines = [
    `Work on GitHub Issue #${issue.number}: ${issue.title}`,
    issue.url ? `URL: ${issue.url}` : null,
    labels.length ? `Labels: ${labels.join(", ")}` : null,
    trimmedBody ? `\nIssue description:\n${trimmedBody}` : null,
    "\nInspect the codebase, propose a brief plan, and implement the fix/feature on this worktree branch.",
  ].filter(Boolean);

  const tabName = `#${issue.number} ${issue.title.slice(0, 28)}`;
  const argv = agent?.run?.length ? agent.run : undefined;

  run("space.new", {
    folder: checkoutPath,
    machine: machine ?? "",
    tab: tabName,
    ...(argv ? { argv } : {}),
    task: promptLines.join("\n"),
  });

  notify({
    title: `Spawned #${issue.number} (${agent?.name ?? "Agent"})`,
    body: `Worktree: ${branch}`,
    level: "success",
  });
  return { ok: true, path: checkoutPath, branch };
}
