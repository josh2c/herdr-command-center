$ErrorActionPreference = "Stop"

$RepoDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HerdrHome = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME ".config\herdr-app" }

Write-Host "Installing Command Center into: $HerdrHome"
New-Item -ItemType Directory -Force -Path (Join-Path $HerdrHome "layouts"), (Join-Path $HerdrHome "mods"), (Join-Path $HerdrHome "themes") | Out-Null

# 1. Copy layout + SVG preview + obsidian theme
Copy-Item -Force (Join-Path $RepoDir "layouts\command-center.json") (Join-Path $HerdrHome "layouts\command-center.json")
Copy-Item -Force (Join-Path $RepoDir "layouts\command-center.svg") (Join-Path $HerdrHome "layouts\command-center.svg")
Copy-Item -Force (Join-Path $RepoDir "themes\command-center.json") (Join-Path $HerdrHome "themes\command-center.json")

# 2. Copy all cc-* mods
Get-ChildItem -Path (Join-Path $RepoDir "mods") -Directory -Filter "cc-*" | ForEach-Object {
  $dest = Join-Path $HerdrHome ("mods\" + $_.Name)
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  Copy-Item -Recurse -Force $_.FullName $dest
}

# 3. Merge layout:command-center shortcuts into keys.json without clobbering existing keys
$SrcKeys = Join-Path $RepoDir "keys.json"
$DstKeys = Join-Path $HerdrHome "keys.json"
if (Get-Command node -ErrorAction SilentlyContinue) {
  node -e "
    const fs = require('fs');
    const incoming = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));
    let existing = {};
    if (fs.existsSync(process.argv[2])) {
      try { existing = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); } catch {}
    }
    for (const [sec, map] of Object.entries(incoming)) {
      existing[sec] = { ...(existing[sec] || {}), ...map };
    }
    fs.writeFileSync(process.argv[2], JSON.stringify(existing, null, 2) + '\n', 'utf8');
  " $SrcKeys $DstKeys
  Write-Host "Merged keys.json section: layout:command-center"
} else {
  Write-Host "Note: node not found - merge keys.json manually for layout:command-center shortcuts."
}

# 4. Validate mods with herdr-app if installed
if (Get-Command herdr-app -ErrorAction SilentlyContinue) {
  Write-Host "Validating mods with herdr-app check..."
  Get-ChildItem -Path (Join-Path $HerdrHome "mods") -Directory -Filter "cc-*" | ForEach-Object {
    herdr-app check $_.FullName
  }
  try {
    herdr-app do layout.switch '{"name":"command-center"}' | Out-Null
  } catch {}
}

Write-Host "Done! Command Center is installed. Press Ctrl+Shift+L anytime to switch layouts."
