# Command Center

A 3-zone multi-agent workspace layout for [Herdr](https://herdr.dev) built for orchestrating coding agents (Antigravity / Gemini, Claude Code, Codex, and shells) across GitHub issues, isolated git worktrees, diff reviews, live metrics, and an interactive **Startup Accounting Firm Loft** office with customizable pixel-art coworkers and a bottom-right Corner PiP.

![Command Center](preview.png)

## What you see

- **Topbar (`36px`, frameless, draggable):** Left-rail toggle, `Command Center / <Active Space> <branch>` breadcrumb, `Commands` palette button, live pulsing `N needs you` and spinning `N working` status pills, plus toggles for **Corner** (bottom-right Mini Office PiP), **Office** (pop-out PiP window), **Board**, **Inspector**, and native macOS traffic lights (`[12, 12]`) or Windows/Linux window buttons.
- **Zone A — Left Rail (`240px`, resizable `180–420px`):**
  - Pinned **`NEEDS YOU`** section across all spaces showing blocked agents with Space, task, and elapsed time.
  - Inline **`Jump to a terminal…`** filter and **`+ New Space`** prompt.
  - **Spaces Tree** grouped by machine, with colored letter/emoji avatars (`shared("space.colors")`), nested agents and plain shell terminals, empty-space indicator, clickable mini-tab pills, hover `⋮` Space & Terminal action menus, and a bottom Dark/Light theme toggle + Settings button.
- **Zone B — Center Stage (top/bottom split, default 40/60):**
  - **Top Pane (`board` stack):** Switches seamlessly between:
    - **Board View:** `GitHub Issues & PRs` (with CI rollup, `Set repo` override, `+ Worktree`, and one-click `Spawn` CLI selector) → `Working` → `Needs You` → foldable `Review / Done`.
    - **List View:** Linear-style dense table (`State`, `Addr`, `Task`, `Space / Tab`, `Elapsed`, `Context`, `Last Line`) plus open GitHub Issues underneath.
    - **Office View ("The Firm"):** Interactive Startup Accounting Firm Loft with 3 themes (**Concrete**, **Neon**, **Walnut**), **Regular Roster** split (loft on left + `FLOOR ROSTER & FEED` cards showing Model, Context % bar, Cache Hit %, Space/Branch, `/compact`, and clickable avatar style cycling through 8 coworkers), **Big Office ⤢** (70/30 full-bleed hero view with live activity ticker), and **Pop out PiP ↗** (`S | M | L` presets).
  - **Bottom Pane (`terminals`):** `30px` terminal tab switcher with quick keys (`Esc`, `⇧Tab`, `^C`), `+` new tab, split right/down, zoom, and live split terminal panes (`cc-pane` headers with modal rename synced to Herdr Mobile) plus the toggleable **Corner PiP** (`340×192`, bottom-right) showing translucent `Working · Needs you · Done` pills directly over the live floor.
- **Zone C — Right Inspector (`360px`, collapsible, `260–680px`):**
  - 5-tab bar (`Review | Files | Browser | Metrics | Plans`):
    - **Review:** Worktree `git diff` (`Uncommitted | Branch`) with click-any-line inline review note composer and batch queue sent via `hc send`.
    - **Files:** Shipped `files` mod (`bare: true`).
    - **Browser:** Zero-dependency Node + headless Chrome/Edge CDP screenshot preview, `localhost` `Ctrl/Cmd+click` link handler, viewport presets, and console/network error forwarder.
    - **Metrics:** `Session | Last Turn` toggle, 24-segment Context % bar, `IN / OUT / CACHE / HIT %`, `/compact` & `/clear` actions, and 5h/24h Provider Quota Pacing bar across Antigravity, Claude Code, and Codex.
    - **Plans:** Watches `docs/plans/*.md`, `.ai/active/*.md`, and `PLAN.md` and renders markdown checklists as live progress bars.

## How it behaves

- **Working (`working`):** Spinning accent indicator in topbar/rail/tabs; coworker sits at one of 6 Bullpen dual-monitor desks with animated `···` typing indicator and live speech bubble.
- **Needs You (`blocked`):** Pulsing red pill pinned at the top of Left Rail and topbar; coworker moves to the glass-walled Partner `REVIEW` office waving a pulsing `!`. Clicking any row, pill, or coworker immediately runs `pane.focus`.
- **Done / Idle (`done`, `idle`):** Coworker relaxes in the `ESPRESSO LOUNGE` with `✓` (when done); clicking focuses the pane.
- **Avatars:** Clicking any coworker's avatar tile in `FLOOR ROSTER & FEED` cycles through 8 pixel-art styles persisted in `shared("cc.office.avatars")` across all Office views.
- **Renaming:** Clicking Rename in a pane header or Left Rail `⋮` menu opens a guaranteed-focus modal dialog that syncs both `pane.rename` and `tab.rename` (for single-pane tabs) so names stay consistent on desktop and Herdr Mobile.
- **New Spaces (`cc-space-home`):** Creating a space replaces Herdr's auto-spawned shell tab with a clean Space Launcher card (start an installed agent with `1–9`, open a terminal with `T`, pick a folder, or open a worktree). As soon as any real tab is launched or dragged into the space, the launcher auto-closes.
- **GitHub + Worktrees:** Clicking **Spawn** on an issue runs `git worktree add` under `settings.json`'s `worktrees.directory` (`~/.herdr/worktrees/<repo>/<branch>`), opens a Space via `space.new`, and launches the selected CLI pre-prompted with the issue details.
- **Shortcuts (`keys.json`):** `Ctrl+Shift+I` (Inspector), `Ctrl+Shift+M` (Board), `Alt+Shift+B` (Board/List toggle), `Alt+Shift+O` (Office PiP window), `Alt+Shift+C` (Corner PiP toggle), `Alt+Shift+R` (refresh GitHub), `Alt+Shift+1..5` (Inspector tabs).

## Built from

- **Layout:** `layouts/command-center.json` (`preview: "layouts/command-center.svg"`, `link_handlers: ["cc-preview"]`, `options.density`).
- **Node tree:** `root` (`column`) → `topbar` (`cc-tabs`, `part: "topbar"`) + `workspace` (`row`) → `sidebar` (`cc-rail`) + `center` (`column`: `board` stack [`view-board`: `cc-board`, `view-office`: `cc-office`] + `terminals` [`term-tabs`: `cc-tabs` `part: "tabs"`, `main`: `{ tab: "active" }` with `cc-pane` headers and floating `office-corner`: `cc-office` `corner: true`]) + `inspector` (`inspector-bar`: `cc-inspector-bar` + `inspector-stack`: `cc-review`, shipped `files`, `cc-preview`, `cc-metrics`, `cc-plans`).
- **Mods (12):** `cc-rail`, `cc-new-menu`, `cc-space-home`, `cc-tabs`, `cc-pane`, `cc-board`, `cc-office`, `cc-inspector-bar`, `cc-review`, `cc-preview`, `cc-metrics`, `cc-plans`.
- **External programs used:**
  - `git` (diffs, branches, worktrees)
  - `gh` (GitHub Issues & PRs — optional; Board works without it)
  - `node` (v20+ / v24 for `cc-metrics/collect.mjs` and `cc-preview/capture.mjs`)
  - Chrome / Chromium / Edge (optional, for `cc-preview` headless CDP snapshots)
  - `hc` (reading detached terminal lines and sending `/compact`, `/clear`, and review notes)
- **Art:** `layouts/command-center.svg`, 3 top-down 16:9 Startup Firm Loft illustrations (`loft-concrete.jpg`, `loft-neon.jpg`, `loft-bg.jpg`), and 8 outlined 24×24 chibi coworker SVGs in `mods/cc-office/sprites/`.

## Watch out

- **Hex alpha helper:** Herdr theme tokens like `t.border` already include 8-character hex alpha (`#ffffff18`). Always strip to 7 chars before appending alpha (`color.slice(0, 7) + aa`).
- **No WebView in GPUI:** `cc-preview` uses headless CDP screenshots rather than an embedded browser. On macOS/Linux, you can optionally swap `insp-browser` to `cockpit-browser` if you run a Chromium sidecar.
- **Floating Corner PiP:** Herdr draws the outer frame around floating blocks; `cc-office` (`corner: true`) renders `div()` when hidden and stops `on_mouse_down("left")` propagation inside the card so clicking coworkers doesn't drag the frame.
- **Permissions / sandboxing:** All mods guard `init()` timers and `exec`/`hc` calls with `if (checking()) return;` so `herdr-app check` stays fast and side-effect free.

## Done when

- `herdr-app check` passes with zero errors on all 12 `mods/cc-*` folders.
- `herdr-app status` reports `"layout": "command-center"` and `"errors": []`.
- Switching `Board | List | Office`, toggling `Big Office ⤢`, cycling coworker avatar styles, toggling `Corner` PiP, and switching `Review | Files | Browser | Metrics | Plans` all render cleanly with zero layout errors on Windows, macOS, and Linux.
