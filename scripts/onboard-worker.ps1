<#
.SYNOPSIS
    Magma (magma.crypto) Guided Pilot Worker Onboarding (< 3 min) — Windows (KZ-011).
.DESCRIPTION
    Performs 4-step pilot Worker onboarding:
      1. Auto-Discovery Hardware via nvidia-smi (GPU, VRAM, temperature) + AC power check -> Class S/M/L
      2. Non-custodial Tether WDK BIP-39 wallet provisioning via qvac-runtime/wdk-keygen.mjs
         (reuses existing .env.worker seed without ever overwriting or printing the seed!)
      3. HITL Policy configuration saved to gitignored .env.worker
      4. Pre-Flight Check against target Trust Node (/health & /p2p/peers)
.PARAMETER NonInteractive
    Runs with default/CLI parameters and zero interactive prompts (suitable for QA/CI).
.PARAMETER TrustNodeUrl
    Target Trust Node base URL (default: http://127.0.0.1:7700).
.PARAMETER MaxTempC
    Maximum GPU start temperature in Celsius for HITL policy (default: 74).
.PARAMETER AutoAcceptMin
    Auto-accept task duration threshold in minutes (default: 30).
.PARAMETER UpdateChannel
    Worker release update channel: pilot, beta, stable (default: pilot).
.PARAMETER EnvFile
    Target env file path relative to repo root or absolute (default: .env.worker).
#>
[CmdletBinding()]
param(
    [switch]$NonInteractive,
    [string]$TrustNodeUrl = "http://127.0.0.1:7700",
    [int]$MaxTempC = 74,
    [int]$AutoAcceptMin = 30,
    [ValidateSet("pilot", "beta", "stable")]
    [string]$UpdateChannel = "pilot",
    [string]$EnvFile = ".env.worker"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$EnvPath = if ([System.IO.Path]::IsPathRooted($EnvFile)) { $EnvFile } else { Join-Path $Root $EnvFile }
$NodeExe = Join-Path $Root ".tools\node\node-v22.23.5-win-x64\node.exe"
if (-not (Test-Path $NodeExe)) {
    $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
    if ($nodeCmd) { $NodeExe = $nodeCmd.Source }
}

function Get-HardwareDiscovery {
    $gpuName = "No NVIDIA GPU detected"
    $vramFreeMiB = 0
    $vramTotalMiB = 0
    $tempC = 0
    $nvidiaOk = $false

    $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
    if ($smi) {
        try {
            $raw = & $smi.Source --query-gpu=name,memory.free,memory.total,temperature.gpu --format=csv,noheader,nounits 2>$null | Select-Object -First 1
            if ($LASTEXITCODE -eq 0 -and -not [string]::IsNullOrWhiteSpace($raw)) {
                $parts = $raw.Split(",") | ForEach-Object { $_.Trim() }
                if ($parts.Count -ge 4) {
                    $gpuName = $parts[0]
                    $vramFreeMiB = [int]$parts[1]
                    $vramTotalMiB = [int]$parts[2]
                    $tempC = [int]$parts[3]
                    $nvidiaOk = $true
                }
            }
        } catch {
            $nvidiaOk = $false
        }
    }

    # Check AC power: desktop machines with no battery report AC = true
    $acPower = $true
    try {
        $batteries = @(Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue)
        if ($batteries.Count -gt 0) {
            # BatteryStatus 2 = AC Power (also 6,7,8,9 = charging states)
            $acPower = @($batteries | Where-Object { $_.BatteryStatus -in @(2, 6, 7, 8, 9) }).Count -gt 0
        }
    } catch {
        $acPower = $true
    }

    $hwClass = if ($vramTotalMiB -ge 20480) {
        "Class L"
    } elseif ($vramTotalMiB -ge 6144) {
        "Class M"
    } elseif ($vramTotalMiB -ge 3072) {
        "Class S"
    } else {
        "CPU/Unclassified"
    }

    return [pscustomobject]@{
        NvidiaDetected = $nvidiaOk
        GpuName        = $gpuName
        VramFreeMiB    = $vramFreeMiB
        VramTotalMiB   = $vramTotalMiB
        TempC          = $tempC
        AcPower        = $acPower
        HardwareClass  = $hwClass
    }
}

function Set-EnvKey {
    param(
        [string[]]$Lines,
        [string]$Key,
        [string]$Value
    )
    $pattern = "^$([regex]::Escape($Key))="
    $found = $false
    $out = New-Object System.Collections.Generic.List[string]
    foreach ($line in $Lines) {
        if ($line -match $pattern) {
            $out.Add("$Key=$Value")
            $found = $true
        } else {
            $out.Add($line)
        }
    }
    if (-not $found) {
        $out.Add("$Key=$Value")
    }
    return $out.ToArray()
}

Push-Location $Root
try {
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host " MAGMA PILOT WORKER ONBOARDING (< 3 min) — Windows" -ForegroundColor Cyan
    Write-Host "============================================================" -ForegroundColor Cyan

    # [1/4] Auto-Discovery Hardware
    Write-Host "`n[1/4] Auto-Discovery Hardware (nvidia-smi + AC Power)" -ForegroundColor Yellow
    $hw = Get-HardwareDiscovery
    Write-Host "  GPU         : $($hw.GpuName)"
    Write-Host "  VRAM        : $($hw.VramFreeMiB) MiB free / $($hw.VramTotalMiB) MiB total"
    Write-Host "  Temperature : $($hw.TempC) C"
    Write-Host "  AC Power    : $($hw.AcPower)"
    Write-Host "  Class       : $($hw.HardwareClass)" -ForegroundColor Green

    if (-not $NonInteractive) {
        $inUrl = Read-Host "Trust Node URL [$TrustNodeUrl]"
        if (-not [string]::IsNullOrWhiteSpace($inUrl)) { $TrustNodeUrl = $inUrl.Trim() }

        $inTemp = Read-Host "HITL Max GPU Start Temperature C [$MaxTempC]"
        if (-not [string]::IsNullOrWhiteSpace($inTemp)) { $MaxTempC = [int]$inTemp }

        $inMin = Read-Host "HITL Auto-Accept Max Duration (min) [$AutoAcceptMin]"
        if (-not [string]::IsNullOrWhiteSpace($inMin)) { $AutoAcceptMin = [int]$inMin }
    }

    if ($hw.NvidiaDetected -and $hw.TempC -gt $MaxTempC) {
        Write-Host "  [WARN] GPU temperature ($($hw.TempC) C) exceeds HITL start threshold ($MaxTempC C)." -ForegroundColor DarkYellow
    } else {
        Write-Host "  [OK] Thermal check within HITL limit (<= $MaxTempC C)." -ForegroundColor Green
    }

    # [2/4] Non-Custodial Tether WDK BIP-39 Wallet
    Write-Host "`n[2/4] Wallet Tether WDK BIP-39 (.env.worker)" -ForegroundColor Yellow
    $workerAddress = ""
    $hasExistingSeed = $false

    if (Test-Path $EnvPath) {
        $existingText = Get-Content -Path $EnvPath -Raw -Encoding UTF8
        if ($existingText -match '(?m)^MAGMA_WDK_SEED_PHRASE="?.+?"?$') {
            $hasExistingSeed = $true
        }
    }

    if ($hasExistingSeed) {
        Write-Host "  [OK] Existing wallet seed detected in $EnvPath — preserved (never overwritten or printed)." -ForegroundColor Green
        if (Test-Path $NodeExe) {
            $DeriveJs = @'
import fs from "node:fs";
import { deriveWdkAddresses } from "./qvac-runtime/wdk-wallet.mjs";
const raw = fs.readFileSync(process.env.MAGMA_ENV_TARGET, "utf8");
const m = raw.match(/^MAGMA_WDK_SEED_PHRASE=(.+)$/m);
if (m) {
  const seed = m[1].trim().replace(/^["']|["']$/g, "");
  const addrs = await deriveWdkAddresses(seed, 4);
  console.log(addrs[3] || addrs[0] || "");
}
'@
            $env:MAGMA_ENV_TARGET = $EnvPath
            try {
                $workerAddress = ($DeriveJs | & $NodeExe --input-type=module -).Trim()
            } finally {
                Remove-Item Env:MAGMA_ENV_TARGET -ErrorAction SilentlyContinue
            }
        }
    } else {
        if (-not (Test-Path $NodeExe)) {
            throw "Node.js runtime not found at $NodeExe. Cannot invoke qvac-runtime/wdk-keygen.mjs."
        }
        $KeygenJs = @'
import { generateSepoliaEnvFile } from "./qvac-runtime/wdk-keygen.mjs";
const res = await generateSepoliaEnvFile({ targetPath: process.env.MAGMA_ENV_TARGET });
console.log(res.addresses.worker);
'@
        $env:MAGMA_ENV_TARGET = $EnvPath
        try {
            $workerAddress = ($KeygenJs | & $NodeExe --input-type=module -).Trim()
            if ($LASTEXITCODE -ne 0) {
                throw "wdk-keygen.mjs failed with exit code $LASTEXITCODE"
            }
        } finally {
            Remove-Item Env:MAGMA_ENV_TARGET -ErrorAction SilentlyContinue
        }
        Write-Host "  [OK] New Tether WDK BIP-39 wallet generated in $EnvPath (seed never printed)." -ForegroundColor Green
    }

    if (-not [string]::IsNullOrWhiteSpace($workerAddress)) {
        Write-Host "  Worker Public Address (WDK #3): $workerAddress" -ForegroundColor Cyan
    }

    # [3/4] HITL Policy Persistence
    Write-Host "`n[3/4] Saving HITL Policy & Pilot Profile to $EnvPath" -ForegroundColor Yellow
    $lines = if (Test-Path $EnvPath) { @(Get-Content -Path $EnvPath -Encoding UTF8) } else { @() }
    $lines = Set-EnvKey -Lines $lines -Key "MAGMA_HITL_MAX_TEMP_C" -Value "$MaxTempC"
    $lines = Set-EnvKey -Lines $lines -Key "MAGMA_HITL_AUTO_ACCEPT_MIN" -Value "$AutoAcceptMin"
    $lines = Set-EnvKey -Lines $lines -Key "MAGMA_HITL_REQUIRE_AC" -Value "true"
    $lines = Set-EnvKey -Lines $lines -Key "MAGMA_TRUST_NODE_URL" -Value $TrustNodeUrl
    $lines = Set-EnvKey -Lines $lines -Key "MAGMA_UPDATE_CHANNEL" -Value $UpdateChannel
    $lines = Set-EnvKey -Lines $lines -Key "MAGMA_WORKER_HARDWARE_CLASS" -Value "`"$($hw.HardwareClass)`""
    if (-not [string]::IsNullOrWhiteSpace($workerAddress)) {
        $lines = Set-EnvKey -Lines $lines -Key "MAGMA_WORKER_ADDR" -Value $workerAddress
    }
    [IO.File]::WriteAllText($EnvPath, ($lines -join "`n") + "`n", [Text.UTF8Encoding]::new($false))
    Write-Host "  [OK] Saved HITL policy (MaxTemp=${MaxTempC}C, AutoAccept=${AutoAcceptMin}m, RequireAC=true, Channel=$UpdateChannel)." -ForegroundColor Green

    # [4/4] Pre-Flight Check against Target Trust Node
    Write-Host "`n[4/4] Pre-Flight Check -> $TrustNodeUrl" -ForegroundColor Yellow
    $baseUrl = $TrustNodeUrl.TrimEnd("/")
    foreach ($ep in @("/health", "/p2p/peers")) {
        $url = "$baseUrl$ep"
        try {
            $resp = Invoke-WebRequest -Uri $url -TimeoutSec 3 -UseBasicParsing -ErrorAction Stop
            Write-Host "  [ONLINE] $ep -> HTTP $($resp.StatusCode)" -ForegroundColor Green
        } catch {
            Write-Host "  [OFFLINE] $ep unreachable ($($_.Exception.Message))" -ForegroundColor DarkYellow
        }
    }

    Write-Host "`n============================================================" -ForegroundColor Green
    Write-Host " ONBOARDING COMPLETE — READY TO LAUNCH MAGMA WORKER" -ForegroundColor Green
    Write-Host "============================================================" -ForegroundColor Green
    Write-Host "Next command to start your Worker:" -ForegroundColor Cyan
    Write-Host "  cargo run --bin magma-worker   (or .\magma-worker.exe from release zip)" -ForegroundColor White
    exit 0
}
finally {
    Pop-Location
}
