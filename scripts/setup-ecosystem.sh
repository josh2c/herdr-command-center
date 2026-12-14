#!/usr/bin/env bash
set -euo pipefail

echo "=== Herdr Command Center: Ecosystem Setup ==="

# 1. Refresh Herdr integrations & install herdr --skill
if command -v herdr >/dev/null 2>&1; then
  for agent in claude codex pi antigravity-cli; do
    herdr integration install "$agent" >/dev/null 2>&1 || true
  done
  mkdir -p "$HOME/.agents/skills/herdr" "$HOME/.claude/skills/herdr"
  herdr --skill > "$HOME/.agents/skills/herdr/SKILL.md"
  ln -sf "$HOME/.agents/skills/herdr/SKILL.md" "$HOME/.claude/skills/herdr/SKILL.md"
  echo "Updated Herdr integrations and installed herdr --skill."

  # 2. Install/upgrade Herdr plugins (auto-title, reviewr, annotate, memex)
  herdr plugin install -y kryptamine/herdr-auto-title --ref stable || true
  herdr plugin install -y persiyanov/herdr-reviewr || true
  herdr plugin install -y plannotator/herdr-annotate || true
  herdr plugin install -y nicosuave/memex || true

  # Configure auto-title in session-only mode so manual <Name>-<Role>-<Task> names are preserved
  mkdir -p "$HOME/.config/herdr-auto-title"
  if [[ ! -f "$HOME/.config/herdr-auto-title/config.env" ]]; then
    cat <<'EOF' > "$HOME/.config/herdr-auto-title/config.env"
HERDR_AUTO_TITLE_SESSION_ONLY=true
HERDR_AUTO_TITLE_PREFER_AGENT=true
HERDR_AUTO_TITLE_AGENT_STATUS=true
EOF
  fi

  # Install Desktop App background service for auto-title if available
  AUTO_TITLE_BIN="$(find "$HOME/.config/herdr/plugins" -maxdepth 5 -name herdr-auto-title -type f -perm -u+x 2>/dev/null | head -n 1 || true)"
  if [[ -n "$AUTO_TITLE_BIN" ]]; then
    "$AUTO_TITLE_BIN" desktop install >/dev/null 2>&1 || true
  fi
fi

# 3. Install Homebrew tools: tsk, terminal-browser, herdr-world
if command -v brew >/dev/null 2>&1; then
  brew install smarzban/tap/tsk || true
  brew install terminal-browser || true
  brew install IvoryHeart/tap/herdr-world || true

  if command -v tsk >/dev/null 2>&1; then
    tsk setup herdr >/dev/null 2>&1 || true
    tsk setup claude >/dev/null 2>&1 || true
    if [[ -d "$HOME/.claude/skills/tsk-cli" ]]; then
      mkdir -p "$HOME/.agents/skills"
      ln -sf "$HOME/.claude/skills/tsk-cli" "$HOME/.agents/skills/tsk-cli"
      ln -sf "$HOME/.claude/skills/tsk-coordinator" "$HOME/.agents/skills/tsk-coordinator"
    fi
  fi

  if [[ -f "$HOME/.zshrc" ]] && ! grep -q "DO_NOT_TRACK=1" "$HOME/.zshrc" 2>/dev/null; then
    printf '\n# Disable terminal-browser telemetry\nexport DO_NOT_TRACK=1\n' >> "$HOME/.zshrc"
  fi
fi

echo "Ecosystem setup complete!"
