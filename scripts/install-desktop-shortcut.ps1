# Creates or updates the Desktop shortcut for DeepSeek Harness.
# Run after git pull or pnpm install to ensure the shortcut points to the
# versioned launcher (scripts/launch-web.cmd) rather than a hardcoded
# cmd invocation.
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts/install-desktop-shortcut.ps1
#         (or:  pnpm run install:shortcut  — see package.json)

param(
  [string]$ShortcutName = 'DeepSeek Harness.lnk',
  [switch]$Force
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$LauncherCmd = Join-Path $Repo 'scripts\launch-web.cmd'
$LauncherPs1 = Join-Path $Repo 'scripts\launch-web.ps1'

if (-not (Test-Path $LauncherCmd)) { throw "Launcher not found: $LauncherCmd" }
if (-not (Test-Path $LauncherPs1)) { throw "Launcher not found: $LauncherPs1" }

$Desktop = [Environment]::GetFolderPath('Desktop')
if (-not $Desktop -or -not (Test-Path $Desktop)) {
  # Fallback to explicit user desktop
  $Desktop = Join-Path $env:USERPROFILE 'Desktop'
}
$ShortcutPath = Join-Path $Desktop $ShortcutName

$sh = New-Object -COM WScript.Shell
$lnk = $sh.CreateShortcut($ShortcutPath)

# Point to the versioned launcher, not to cmd.exe with hardcoded args.
# The launcher itself resolves its own location via its own directory,
# so the shortcut survives git pull and repo moves (just re-run this script
# after moving the repo).
$lnk.TargetPath = $LauncherCmd
$lnk.Arguments = ''
$lnk.WorkingDirectory = $Repo
$lnk.Description = 'DeepSeek Harness Web GUI (profile web) - resilient launcher'
$lnk.WindowStyle = 1  # normal window

# Icon: use the repo's web manifest icon if available, else generic
$iconCandidates = @(
  (Join-Path $Repo 'apps\web\public\favicon.ico'),
  (Join-Path $Repo 'apps\web\public\icon.png'),
  (Join-Path $Repo 'apps\web\public\manifest.webmanifest')
)
$icon = $null
foreach ($c in $iconCandidates) { if (Test-Path $c) { $icon = $c; break } }
if ($icon) { $lnk.IconLocation = "$icon,0" }

$lnk.Save()

Write-Host "Shortcut created: $ShortcutPath" -ForegroundColor Green
Write-Host "  Target: $LauncherCmd" -ForegroundColor DarkGray
Write-Host "  WorkingDirectory: $Repo" -ForegroundColor DarkGray
Write-Host ""
Write-Host "This shortcut points to the versioned launcher (scripts/launch-web.cmd)," -ForegroundColor Cyan
Write-Host "so it stays functional after git pull - the launcher handles" -ForegroundColor Cyan
Write-Host "pnpm install and pnpm run build automatically." -ForegroundColor Cyan
Write-Host ""
Write-Host "If you move the repo, re-run the installer script again." -ForegroundColor Yellow

# Also offer to pin the PowerShell variant (better error handling) as an alternative:
# To use it, change the shortcut to:
#   TargetPath = C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe
#   Arguments  = -ExecutionPolicy Bypass -File <path-to-launch-web.ps1>
