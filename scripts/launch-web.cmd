@echo off
setlocal EnableDelayedExpansion
REM DeepSeek Harness — resilient Web launcher
REM Versioned entry point for the Desktop shortcut. The shortcut points here,
REM so `git pull` updates the launch logic without breaking the link.
REM It ensures Node/pnpm, dependencies, and build artifacts are ready,
REM then launches `dsh --profile web` via the most reliable method.

set "REPO=%~dp0.."
pushd "%REPO%" 2>nul || (
  echo dsh: cannot find repo at "%REPO%"
  pause
  exit /b 1
)
set "REPO=%CD%"

REM --- Node check ---
where node >nul 2>&1
if errorlevel 1 (
  echo dsh: node not found in PATH.
  echo dsh: Install Node.js ^22.19.0 ^|^| ^>=24.0.0 and ensure it is in PATH.
  echo dsh: See https://nodejs.org/
  pause
  exit /b 1
)

REM --- pnpm via corepack ---
where pnpm >nul 2>&1
if errorlevel 1 (
  echo dsh: pnpm not found, trying corepack...
  call corepack prepare pnpm@11.7.0 --activate >nul 2>&1
)
where pnpm >nul 2>&1
if errorlevel 1 (
  echo dsh: pnpm still not found.
  echo dsh: Run "corepack enable" and "corepack prepare pnpm@11.7.0 --activate"
  echo dsh: or install pnpm 11.7.0 manually: https://pnpm.io/installation
  pause
  exit /b 1
)

REM --- pnpm install if needed ---
set "NEED_INSTALL=0"
if not exist "node_modules\.modules.yaml" set "NEED_INSTALL=1"
if not exist "node_modules\.pnpm\lock.yaml" set "NEED_INSTALL=1"
if "%NEED_INSTALL%"=="0" (
  powershell -NoProfile -Command "if ((Get-Item 'pnpm-lock.yaml').LastWriteTime -gt (Get-Item 'node_modules\.modules.yaml').LastWriteTime) { exit 1 } else { exit 0 }" >nul 2>&1
  if !errorlevel! NEQ 0 set "NEED_INSTALL=1"
)
if "%NEED_INSTALL%"=="1" (
  echo dsh: installing dependencies ^(pnpm install --frozen-lockfile^)...
  call pnpm install --frozen-lockfile
  if errorlevel 1 (
    echo dsh: pnpm install failed. Try "pnpm install" manually in "%REPO%".
    pause
    exit /b 1
  )
)

REM --- build if needed ---
set "NEED_BUILD=0"
if not exist "apps\cli\lib\bin.js" set "NEED_BUILD=1"
if "%NEED_BUILD%"=="0" (
  powershell -NoProfile -Command "$src=Get-ChildItem -Path 'apps\cli\src','packages' -Recurse -Filter '*.ts' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; $lib=Get-Item 'apps\cli\lib\bin.js' -ErrorAction SilentlyContinue; if (-not $lib -or $src.LastWriteTime -gt $lib.LastWriteTime) { exit 1 } else { exit 0 }" >nul 2>&1
  if !errorlevel! NEQ 0 set "NEED_BUILD=1"
)
if "%NEED_BUILD%"=="1" (
  echo dsh: building ^(pnpm run build:lib:host^)...
  call pnpm run build:lib:host
  if errorlevel 1 (
    echo dsh: build failed. Try "pnpm run build" manually.
    pause
    exit /b 1
  )
)

REM --- launch ---
echo dsh: launching DeepSeek Harness Web ^(profile web^) from "%REPO%"...
if exist "apps\cli\lib\bin.js" (
  node "apps\cli\lib\bin.js" --profile web %*
) else (
  echo dsh: built bin not found, falling back to tsx source launch...
  node --import tsx/esm "apps\cli\src\bin.ts" --profile web %*
)
set "EXITCODE=%errorlevel%"
popd
exit /b %EXITCODE%
