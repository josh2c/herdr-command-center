# Herdr Command Center

A 3-zone multi-agent workspace layout & interactive **Startup Firm Office** for [Herdr](https://herdr.dev) — works out of the box on **macOS, Linux, and Windows**.

![Herdr Command Center](preview.png)

## Features

- **Zone A — Left Rail (`cc-rail`, `cc-new-menu`):** Pinned `NEEDS YOU` triage bar across all spaces, inline terminal jump filter, inline `+ New Space` with **multi-machine `On: [This computer] [<remote>]` pill selector**, **drag-and-drop terminals between spaces on the same machine**, multi-machine Spaces tree with colored avatars (`space.colors`), hover `⋮` actions, `cc-new-menu` popup with one-click machine switcher, and Dark/Light theme switcher.
- **Zone B — Center Stage (`cc-board`, `cc-office`, `cc-tabs`, `cc-pane`):**
  - **Board / List View:** GitHub Issues & PRs (with CI rollup), one-click `git worktree` + agent spawner (`Antigravity / Gemini`, `Claude Code`, `Codex`), live `Context %` and `Last Line`.
  - **Interactive Startup Firm Office ("The Firm"):** 3 themes (`Concrete | Neon | Walnut`), Regular Roster split with live **Model / Context % / Cache Hit % / `/compact`** cards, **8 customizable pixel-art coworker styles** (click any avatar in the roster to cycle), **Big Office ⤢** 70/30 hero view, **Corner PiP** pinned in the bottom-right, and **Pop-out PiP** (`S | M | L`).
  - **Live Split Terminals:** Tab switcher with `Esc`, `⇧Tab`, `^C` quick keys and modal Rename synced to desktop & Herdr Mobile.
- **Zone C — Right Inspector (`cc-review`, `files`, `cc-preview`, `cc-metrics`, `cc-plans`):**
  - **Review:** Worktree `git diff` with click-to-comment inline review notes dispatched to the active agent.
  - **Files:** Built-in Herdr Files browser.
  - **Browser:** Cross-platform headless Chrome/Chromium/Edge CDP preview + `Ctrl/Cmd+click` `localhost` link handler + console/network error forwarder.
  - **Metrics:** Live token usage, cache hit rate, 24-segment Context % bar, `/compact` & `/clear`, and 5h/24h quota pacing for Antigravity, Claude Code, and Codex.
  - **Plans:** Live markdown checklist progress bars from `docs/plans/`, `.ai/active/`, or `PLAN.md`.

---

## Install (macOS, Linux & Windows)

### Option 1: One-command installer (recommended)

**macOS / Linux:**
```bash
git clone https://github.com/josh2c/herdr-command-center.git
cd herdr-command-center
./install.sh

# Optional: also install the full modernized multi-agent ecosystem
# (herdr-auto-title, tsk, terminal-browser, herdr-world, reviewr, annotate, memex, herdr --skill)
./install.sh --with-ecosystem
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/josh2c/herdr-command-center.git
cd herdr-command-center
.\install.ps1
```

Both installers:
1. Copy `layouts/command-center.*` and `mods/cc-*` (including `cc-new-menu`) into `~/.config/herdr-app/` (or `$HERDR_APP_HOME` if set) without touching any of Herdr's shipped files.
2. Install the `agent-name` helper CLI (`~/.local/bin/agent-name`) on macOS/Linux for synchronized `<Name>-<Role>-<Task>` naming and crash-recovery logging across Herdr, Claude Code, and Gemini/Antigravity CLI.
3. Safely merge the `"layout:command-center"` shortcuts into your `keys.json` (never overwriting your existing global/terminal bindings).
4. Run `herdr-app check` on every mod and switch Herdr to `command-center` (use `Ctrl+Shift+L` anytime to switch back).

### Synchronized Agent Naming (`agent-name`)

```bash
agent-name start gemini Greg-qa-engineer-auth-tests   # or claude / agy
agent-name set Greg-qa-engineer-login-fix             # quick mid-session rename
agent-name list                                       # inspect recent sessions for crash recovery
```

### Option 2: Install via Herdr's Agent

Once pushed to GitHub, paste your repo URL into any coding agent inside Herdr and say:

> Add the Herdr layout from `https://github.com/josh2c/herdr-command-center`

Herdr's `AGENTS.md` automatically reads `RECIPE.md`, installs `layouts/` + `mods/`, merges `keys.json`, and runs `herdr-app check`.

---

## Optional: macOS / Linux `cockpit-browser` swap

`cc-preview` works everywhere (Windows, macOS, Linux) with zero external dependencies using Node + headless Chrome/Chromium/Edge. If you are on **macOS or Linux** and prefer a live interactive Chromium sidecar (`cockpit-browser`), install `cockpit-browser` into `mods/` and swap `"mod": "cc-preview"` to `"mod": "cockpit-browser"` in `layouts/command-center.json` (`insp-browser`).

## Shortcuts (`layout:command-center`)

| Shortcut | Action |
|---|---|
| `Ctrl+Shift+B` | Toggle Left Rail |
| `Ctrl+Shift+M` | Toggle Top Board / Office pane |
| `Ctrl+Shift+I` | Toggle Right Inspector |
| `Alt+Shift+B` | Toggle Board / List view |
| `Alt+Shift+O` | Open Office Pop-out PiP window |
| `Alt+Shift+C` | Toggle Bottom-Right Corner Office PiP |
| `Alt+Shift+R` | Refresh GitHub Issues & PRs |
| `Alt+Shift+1..5` | Jump to Inspector tabs (`Review`, `Files`, `Browser`, `Metrics`, `Plans`) |

## Publishing to herdr.dev/layouts

To list your fork on [herdr.dev/layouts](https://herdr.dev/layouts), make the GitHub repo public and add the repository topic **`herdr-layout`**. `RECIPE.md` and `preview.png` are already formatted to Herdr's official spec.
