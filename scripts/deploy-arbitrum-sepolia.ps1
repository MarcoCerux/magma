<#
.SYNOPSIS
    Deploys MockUSDT and MagmaComputeEscrow on Arbitrum Sepolia (Chain ID 421614)
    using contracts/script/DeployTestnetMagma.s.sol and verifies via Blockscout.
.DESCRIPTION
    Zero hardcoded private keys: reads MAGMA_WDK_SEED_PHRASE (or DEPLOYER_PK) from
    .env.arbitrum-sepolia / process env and derives index #0 in memory via Foundry cast.
    Never prints private keys or seed phrases to stdout/stderr.
#>
[CmdletBinding()]
param(
    [switch]$SkipVerify
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ForgeExe = Join-Path $Root ".tools\foundry\forge.exe"
$CastExe  = Join-Path $Root ".tools\foundry\cast.exe"
$EnvFile  = Join-Path $Root ".env.arbitrum-sepolia"

function Import-MagmaEnvFile {
    param([string]$Path)
    if (-not (Test-Path $Path)) { return }
    foreach ($rawLine in (Get-Content -Path $Path -Encoding UTF8)) {
        $line = $rawLine.Trim()
        if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith("#")) { continue }
        if ($line.StartsWith("export ")) { $line = $line.Substring(7).Trim() }
        $eqIdx = $line.IndexOf("=")
        if ($eqIdx -le 0) { continue }
        $key = $line.Substring(0, $eqIdx).Trim()
        if ($key -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { continue }
        if (-not [string]::IsNullOrEmpty([Environment]::GetEnvironmentVariable($key, "Process"))) { continue }

        $val = $line.Substring($eqIdx + 1).Trim()
        if ($val.Length -ge 2 -and (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'")))) {
            $val = $val.Substring(1, $val.Length - 2)
        } else {
            $val = ($val -replace '\s+#.*$', '').Trim()
        }
        [Environment]::SetEnvironmentVariable($key, $val, "Process")
    }
}

if (-not (Test-Path $ForgeExe)) { throw "Foundry forge.exe non trovato: $ForgeExe" }
if (-not (Test-Path $CastExe))  { throw "Foundry cast.exe non trovato: $CastExe" }

Import-MagmaEnvFile -Path $EnvFile

$RpcUrl = if (-not [string]::IsNullOrWhiteSpace($env:MAGMA_RPC_URL)) { $env:MAGMA_RPC_URL } else { "https://sepolia-rollup.arbitrum.io/rpc" }
$ChainId = "421614"
$BlockscoutApi = "https://arbitrum-sepolia.blockscout.com/api/"

$hadDeployerPk = -not [string]::IsNullOrWhiteSpace($env:DEPLOYER_PK)
try {
    if (-not $hadDeployerPk) {
        if ([string]::IsNullOrWhiteSpace($env:MAGMA_WDK_SEED_PHRASE)) {
            throw "Imposta MAGMA_WDK_SEED_PHRASE in .env.arbitrum-sepolia (o DEPLOYER_PK in env) prima del deploy."
        }
        $derivedPk = (& $CastExe wallet private-key --mnemonic $env:MAGMA_WDK_SEED_PHRASE --mnemonic-index 0 2>$null).Trim()
        if ($LASTEXITCODE -ne 0 -or $derivedPk -notmatch '^0x[0-9a-fA-F]{64}$') {
            throw "Impossibile derivare la chiave Deployer index #0 da MAGMA_WDK_SEED_PHRASE."
        }
        $env:DEPLOYER_PK = $derivedPk
    }

    $deployerAddr = (& $CastExe wallet address --private-key $env:DEPLOYER_PK 2>$null).Trim()
    Write-Host "==================================================================" -ForegroundColor Cyan
    Write-Host "  MAGMA DEPLOY — ARBITRUM SEPOLIA L2 (Chain ID $ChainId)" -ForegroundColor Cyan
    Write-Host "  RPC          : $RpcUrl" -ForegroundColor Cyan
    Write-Host "  Deployer EOA : $deployerAddr" -ForegroundColor Cyan
    Write-Host "  Verifier     : $(if ($SkipVerify) { 'SKIPPED' } else { $BlockscoutApi })" -ForegroundColor Cyan
    Write-Host "==================================================================" -ForegroundColor Cyan

    $forgeArgs = @(
        "script",
        "contracts/script/DeployTestnetMagma.s.sol:DeployTestnetMagma",
        "--rpc-url", $RpcUrl,
        "--chain-id", $ChainId,
        "--broadcast"
    )
    if (-not $SkipVerify) {
        $forgeArgs += @("--verify", "--verifier", "blockscout", "--verifier-url", $BlockscoutApi)
    }

    Push-Location $Root
    try {
        $prevEap = $ErrorActionPreference
        $ErrorActionPreference = "Continue"
        $out = & $ForgeExe @forgeArgs 2>&1 | Out-String
        $exitCode = $LASTEXITCODE
        $ErrorActionPreference = $prevEap
    } finally {
        Pop-Location
    }

    $safeOut = $out -replace '0x[0-9a-fA-F]{64}', '0x[REDACTED]'
    if ($exitCode -ne 0) {
        throw "forge script Arbitrum Sepolia fallito ($exitCode):`n$safeOut"
    }

    $usdtMatch   = [regex]::Match($out, "MAGMA_USDT_ADDR=(0x[0-9a-fA-F]{40})")
    $escrowMatch = [regex]::Match($out, "MAGMA_ESCROW_ADDR=(0x[0-9a-fA-F]{40})")

    Write-Host "`n[PASS] Deploy completato su Arbitrum Sepolia ($ChainId)!" -ForegroundColor Green
    if ($usdtMatch.Success) {
        Write-Host "  MAGMA_USDT_ADDR=$($usdtMatch.Groups[1].Value)" -ForegroundColor Green
        Write-Host "  Blockscout : https://arbitrum-sepolia.blockscout.com/address/$($usdtMatch.Groups[1].Value)" -ForegroundColor DarkGray
    }
    if ($escrowMatch.Success) {
        Write-Host "  MAGMA_ESCROW_ADDR=$($escrowMatch.Groups[1].Value)" -ForegroundColor Green
        Write-Host "  Blockscout : https://arbitrum-sepolia.blockscout.com/address/$($escrowMatch.Groups[1].Value)" -ForegroundColor DarkGray
    }
    Write-Host "`nAggiorna MAGMA_USDT_ADDR e MAGMA_ESCROW_ADDR in .env.arbitrum-sepolia e avvia scripts\start-arbitrum-sepolia.ps1." -ForegroundColor Yellow
}
finally {
    if (-not $hadDeployerPk) {
        Remove-Item Env:DEPLOYER_PK -ErrorAction SilentlyContinue
    }
}
