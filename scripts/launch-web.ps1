# DeepSeek Harness — resilient Web launcher (PowerShell)
# Versioned entry point for the Desktop shortcut. The shortcut points here,
# so `git pull` updates the launch logic without breaking the link.
# Ensures Node/pnpm, dependencies, and build artifacts are ready, then
# launches `dsh --profile web` via the most reliable method.

param(
  [Parameter(ValueFromRemainingArguments=$true)]
  [string[]]$ForwardArgs
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$Repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $Repo

function Fail($msg, $code = 1) {
  Write-Host "dsh: $msg" -ForegroundColor Red
  Write-Host "dsh: Press any key to close..."
  try { $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown') } catch {}
  exit $code
}

# Node check
try { $null = Get-Command node -ErrorAction Stop } catch { Fail "node not found in PATH. Install Node.js ^22.19.0 || >=24.0.0  https://nodejs.org/" }
$nodeVersion = (node --version) 2>$null
Write-Host "dsh: node $nodeVersion  repo $Repo" -ForegroundColor DarkGray

# pnpm via corepack
try { $null = Get-Command pnpm -ErrorAction Stop } catch {
  Write-Host "dsh: pnpm not found, trying corepack..." -ForegroundColor Yellow
  try { corepack prepare pnpm@11.7.0 --activate | Out-Null } catch {}
}
try { $null = Get-Command pnpm -ErrorAction Stop } catch {
  Fail "pnpm still not found. Run 'corepack enable' and 'corepack prepare pnpm@11.7.0 --activate', or install pnpm 11.7.0 https://pnpm.io/installation"
}

# pnpm install if needed
$needInstall = $false
if (-not (Test-Path 'node_modules\.modules.yaml')) { $needInstall = $true }
elseif (-not (Test-Path 'node_modules\.pnpm\lock.yaml')) { $needInstall = $true }
elseif ((Get-Item 'pnpm-lock.yaml').LastWriteTime -gt (Get-Item 'node_modules\.modules.yaml').LastWriteTime) { $needInstall = $true }

if ($needInstall) {
  Write-Host "dsh: installing dependencies (pnpm install --frozen-lockfile)..." -ForegroundColor Cyan
  $code = 0
  try { pnpm install --frozen-lockfile; $code = $LASTEXITCODE } catch { $code = 1 }
  if ($code -ne 0) { Fail "pnpm install failed. Try 'pnpm install' manually in '$Repo'." $code }
}

# build if needed
$needBuild = $false
if (-not (Test-Path 'apps\cli\lib\bin.js')) { $needBuild = $true }
else {
  $src = Get-ChildItem -Path 'apps\cli\src','packages' -Recurse -Filter '*.ts' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $lib = Get-Item 'apps\cli\lib\bin.js' -ErrorAction SilentlyContinue
  if ($src -and $lib -and $src.LastWriteTime -gt $lib.LastWriteTime) { $needBuild = $true }
}
if ($needBuild) {
  Write-Host "dsh: building (pnpm run build:lib:host)..." -ForegroundColor Cyan
  $code = 0
  try { pnpm run build:lib:host; $code = $LASTEXITCODE } catch { $code = 1 }
  if ($code -ne 0) { Fail "build failed. Try 'pnpm run build' manually." $code }
}

Write-Host "dsh: launching DeepSeek Harness Web (profile web) from '$Repo'..." -ForegroundColor Green
if (Test-Path 'apps\cli\lib\bin.js') {
  & node 'apps\cli\lib\bin.js' --profile web @ForwardArgs
  exit $LASTEXITCODE
} else {
  Write-Host "dsh: built bin not found, falling back to tsx source launch..." -ForegroundColor Yellow
  & node --import tsx/esm 'apps\cli\src\bin.ts' --profile web @ForwardArgs
  exit $LASTEXITCODE
}
