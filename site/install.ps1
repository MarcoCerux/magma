<#
  Magma GPU Worker — 1-Click Zero-Prerequisite Windows Installer (KZ-025)
  Usage (Windows PowerShell 5.1 & 7+):
    irm https://magmafoundry.org/install.ps1 | iex
  Optional overrides via env vars:
    $env:MAGMA_WORKER_INVITE_CODE="magma_inv_..."; irm https://magmafoundry.org/install.ps1 | iex

  Installs portable Node.js 22 + Magma Worker strictly inside %LOCALAPPDATA%\MagmaWorker
  (no Git, no Node, no cloudflared, no router port forwarding, no admin rights required).
#>

function Install-MagmaWorker {
  param(
    [string]$TrustNode = $(if ($env:MAGMA_TRUST_NODE_URL) { $env:MAGMA_TRUST_NODE_URL } else { "https://eu.magmafoundry.org" }),
    [string]$InviteCode = $(if ($env:MAGMA_WORKER_INVITE_CODE) { $env:MAGMA_WORKER_INVITE_CODE } else { "" }),
    [string]$DefaultModel = $(if ($env:MAGMA_DEFAULT_MODEL) { $env:MAGMA_DEFAULT_MODEL } else { "GEMMA4_4B_MULTIMODAL_Q4_K_M" }),
    [int]$MaxTempC = $(if ($env:MAGMA_MAX_TEMP_C) { [int]$env:MAGMA_MAX_TEMP_C } else { 74 })
  )

  $ErrorActionPreference = "Stop"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

  Write-Host ""
  Write-Host "==================================================================" -ForegroundColor Cyan
  Write-Host "  MAGMA GPU WORKER — 1-Click Gamer Setup (v0.9.3 NAT-Zero)" -ForegroundColor Cyan
  Write-Host "  https://magmafoundry.org | Apache-2.0 Open Source" -ForegroundColor DarkCyan
  Write-Host "==================================================================" -ForegroundColor Cyan

  # 1. Verify NVIDIA GPU
  $nvidiaSmi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
  if (-not $nvidiaSmi) {
    Write-Host "[WARN] nvidia-smi not found. Make sure NVIDIA CUDA drivers are installed." -ForegroundColor Yellow
  } else {
    $gpuInfo = (& nvidia-smi --query-gpu=name,memory.total,temperature.gpu --format=csv,noheader 2>$null)
    Write-Host "[OK] Detected GPU: $gpuInfo" -ForegroundColor Green
  }

  $baseDir = Join-Path $env:LOCALAPPDATA "MagmaWorker"
  $nodeRoot = Join-Path $baseDir "node"
  $nodeDir = Join-Path $nodeRoot "node-v22.23.5-win-x64"
  $nodeExe = Join-Path $nodeDir "node.exe"
  $npmCmd = Join-Path $nodeDir "npm.cmd"
  $appDir = Join-Path $baseDir "magma"

  New-Item -ItemType Directory -Force -Path $baseDir | Out-Null

  # 2. Download portable Node.js v22.23.5 (official OpenJS signed binary)
  if (-not (Test-Path $nodeExe)) {
    Write-Host "[1/4] Downloading portable Node.js v22.23.5..." -ForegroundColor Cyan
    $nodeZip = Join-Path $baseDir "node22.zip"
    Invoke-WebRequest -Uri "https://nodejs.org/dist/v22.23.5/node-v22.23.5-win-x64.zip" -OutFile $nodeZip
    New-Item -ItemType Directory -Force -Path $nodeRoot | Out-Null
    Expand-Archive -Path $nodeZip -DestinationPath $nodeRoot -Force
    Remove-Item -Force $nodeZip
    Write-Host "[OK] Portable Node.js ready." -ForegroundColor Green
  } else {
    Write-Host "[1/4] Portable Node.js already installed." -ForegroundColor Green
  }

  # 3. Download latest Magma source bundle (no Git required)
  Write-Host "[2/4] Downloading Magma Worker (latest main)..." -ForegroundColor Cyan
  $repoZip = Join-Path $baseDir "magma-main.zip"
  $extractTmp = Join-Path $baseDir "extract-tmp"
  if (Test-Path $extractTmp) { Remove-Item -Recurse -Force $extractTmp }
  Invoke-WebRequest -Uri "https://github.com/MarcoCerux/magma/archive/refs/heads/main.zip" -OutFile $repoZip
  Expand-Archive -Path $repoZip -DestinationPath $extractTmp -Force
  Remove-Item -Force $repoZip

  $unpacked = Join-Path $extractTmp "magma-main"
  $envBackup = Join-Path $baseDir ".env.worker.bak"
  if (Test-Path (Join-Path $appDir ".env.worker")) {
    Copy-Item -Force (Join-Path $appDir ".env.worker") $envBackup
  }
  if (Test-Path $appDir) { Remove-Item -Recurse -Force $appDir }
  Move-Item -Path $unpacked -Destination $appDir
  Remove-Item -Recurse -Force $extractTmp
  if (Test-Path $envBackup) {
    Move-Item -Force $envBackup (Join-Path $appDir ".env.worker")
  }

  # 4. Install qvac-runtime dependencies via portable npm
  Write-Host "[3/4] Installing Tether QVAC + WDK worker runtime (~30s)..." -ForegroundColor Cyan
  $env:Path = "$nodeDir;$env:Path"
  Push-Location (Join-Path $appDir "qvac-runtime")
  try {
    & $npmCmd ci --no-audit --no-fund
  } finally {
    Pop-Location
  }

  # 5. Write initial .env.worker (preserves existing non-custodial WDK seed if present)
  $envWorkerPath = Join-Path $appDir ".env.worker"
  if (-not (Test-Path $envWorkerPath)) {
    $lines = @(
      "MAGMA_TRUST_NODE_URL=$TrustNode",
      "MAGMA_WORKER_TRANSPORT=reverse-ws",
      "MAGMA_WORKER_BIND=127.0.0.1",
      "MAGMA_WORKER_PORT=7810",
      "MAGMA_DEFAULT_MODEL=$DefaultModel",
      "MAGMA_MAX_TEMP_C=$MaxTempC",
      "MAGMA_GAMING_AUTO_PAUSE=true",
      "MAGMA_PREVENT_SLEEP=true"
    )
    if ($InviteCode) {
      if ($InviteCode.StartsWith("magma_inv_")) {
        $lines += "MAGMA_WORKER_INVITE_CODE=$InviteCode"
      } else {
        $lines += "MAGMA_WORKER_JOIN_TOKEN=$InviteCode"
      }
    }
    Set-Content -Path $envWorkerPath -Value ($lines -join "`n") -Encoding UTF8
  }

  # 6. Create 1-click launcher & Desktop shortcut
  Write-Host "[4/4] Creating Desktop shortcut 'Magma GPU Worker'..." -ForegroundColor Cyan
  $launcherCmd = Join-Path $baseDir "Start-MagmaWorker.cmd"
  $cmdBody = @"
@echo off
title Magma GPU Worker — Local Gamer Dashboard
set "PATH=$nodeDir;%PATH%"
set "MAGMA_WORKER_ENV_PATH=$envWorkerPath"
set "MAGMA_DEFER_MODEL_PRELOAD=true"
start "" "http://127.0.0.1:7810"
"$nodeExe" "$appDir\qvac-runtime\magma-qvac-worker.mjs"
pause
"@
  Set-Content -Path $launcherCmd -Value $cmdBody -Encoding ASCII

  try {
    $desktop = [Environment]::GetFolderPath("Desktop")
    $shortcutPath = Join-Path $desktop "Magma GPU Worker.lnk"
    $wsh = New-Object -ComObject WScript.Shell
    $sc = $wsh.CreateShortcut($shortcutPath)
    $sc.TargetPath = $launcherCmd
    $sc.WorkingDirectory = $appDir
    $sc.Description = "Magma GPU Worker — Local Gamer Dashboard (http://127.0.0.1:7810)"
    $sc.Save()
    Write-Host "[OK] Desktop shortcut created: $shortcutPath" -ForegroundColor Green
  } catch {
    Write-Host "[WARN] Could not create Desktop shortcut; launch anytime via $launcherCmd" -ForegroundColor Yellow
  }

  Write-Host ""
  Write-Host "==================================================================" -ForegroundColor Green
  Write-Host "  READY! Opening Magma Gamer Dashboard -> http://127.0.0.1:7810" -ForegroundColor Green
  Write-Host "  Paste your one-time Invite Code there and click Save & Connect!" -ForegroundColor Green
  Write-Host "==================================================================" -ForegroundColor Green

  Start-Process "http://127.0.0.1:7810"
  $env:MAGMA_WORKER_ENV_PATH = $envWorkerPath
  $env:MAGMA_DEFER_MODEL_PRELOAD = "true"
  & $nodeExe (Join-Path $appDir "qvac-runtime\magma-qvac-worker.mjs")
}

if (-not $env:MAGMA_INSTALL_NO_RUN) {
  Install-MagmaWorker
}
