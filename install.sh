#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
HERDR_HOME="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

echo "Installing Command Center into: $HERDR_HOME"
mkdir -p "$HERDR_HOME/layouts" "$HERDR_HOME/mods" "$HERDR_HOME/themes"

# 1. Copy layout + SVG preview + obsidian theme
cp -f "$REPO_DIR/layouts/command-center.json" "$HERDR_HOME/layouts/command-center.json"
cp -f "$REPO_DIR/layouts/command-center.svg" "$HERDR_HOME/layouts/command-center.svg"
cp -f "$REPO_DIR/themes/command-center.json" "$HERDR_HOME/themes/command-center.json"

# 2. Copy all cc-* mods
for mod_dir in "$REPO_DIR"/mods/cc-*; do
  mod_name="$(basename "$mod_dir")"
  rm -rf "$HERDR_HOME/mods/$mod_name"
  cp -R "$mod_dir" "$HERDR_HOME/mods/$mod_name"
done

# 2b. Install agent-name helper CLI into ~/.local/bin
if [[ -f "$REPO_DIR/scripts/agent-name" ]]; then
  mkdir -p "$HOME/.local/bin"
  cp -f "$REPO_DIR/scripts/agent-name" "$HOME/.local/bin/agent-name"
  chmod +x "$HOME/.local/bin/agent-name"
  echo "Installed agent-name helper to $HOME/.local/bin/agent-name"
fi

# 3. Merge layout:command-center shortcuts into keys.json without clobbering existing keys
if command -v node >/dev/null 2>&1; then
  node - "$REPO_DIR/keys.json" "$HERDR_HOME/keys.json" <<'EOF'
const fs = require("fs");
const [srcPath, dstPath] = process.argv.slice(2);
const incoming = JSON.parse(fs.readFileSync(srcPath, "utf8"));
let existing = {};
if (fs.existsSync(dstPath)) {
  try { existing = JSON.parse(fs.readFileSync(dstPath, "utf8")); } catch {}
}
for (const [section, bindings] of Object.entries(incoming)) {
  existing[section] = { ...(existing[section] || {}), ...bindings };
}
fs.writeFileSync(dstPath, JSON.stringify(existing, null, 2) + "\n", "utf8");
console.log("Merged keys.json section: layout:command-center");
EOF
else
  echo "Note: node not found — merge keys.json manually if you want layout:command-center shortcuts."
fi

# 4. Validate mods with herdr-app if installed
if command -v herdr-app >/dev/null 2>&1; then
  echo "Validating mods with herdr-app check..."
  for mod_dir in "$HERDR_HOME"/mods/cc-*; do
    herdr-app check "$mod_dir"
  done
  echo "Switching layout to command-center (Ctrl+Shift+L switches back)..."
  herdr-app do layout.switch '{"name":"command-center"}' >/dev/null 2>&1 || true
fi

# 5. Optional full ecosystem install (--with-ecosystem)
for arg in "$@"; do
  if [[ "$arg" == "--with-ecosystem" ]] && [[ -f "$REPO_DIR/scripts/setup-ecosystem.sh" ]]; then
    bash "$REPO_DIR/scripts/setup-ecosystem.sh"
  fi
done

echo "Done! Command Center is installed."
