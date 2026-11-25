$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$NodeDir = Join-Path $Root ".tools\node\node-v22.23.5-win-x64"
$NodeExe = Join-Path $NodeDir "node.exe"
$CastExe = Join-Path $Root ".tools\foundry\cast.exe"
$EnvArbSepolia = Join-Path $Root ".env.arbitrum-sepolia"

$env:PATH = "$NodeDir;$env:PATH"
$env:NODE_OPTIONS = "--use-system-ca"

if (-not (Test-Path $EnvArbSepolia)) {
    Write-Host "File .env.arbitrum-sepolia non trovato in: $EnvArbSepolia" -ForegroundColor Red
    Write-Host "Generalo prima con Tether WDK keygen L2 (zero chiavi stampate a schermo):" -ForegroundColor Yellow
    Write-Host "  `"$NodeExe`" `"$(Join-Path $Root 'qvac-runtime\wdk-keygen.mjs')`" --network arbitrum-sepolia" -ForegroundColor Cyan
    exit 1
}

# Termina eventuali console Node precedenti
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*magma-console-server*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 500

$env:MAGMA_CLIENT_PROFILE = "arbitrum-sepolia-gasless"
$env:MAGMA_ENV_FILE = ".env.arbitrum-sepolia"
if ([string]::IsNullOrWhiteSpace($env:MAGMA_CAST_BIN) -and (Test-Path $CastExe)) {
    $env:MAGMA_CAST_BIN = $CastExe
}
if ([string]::IsNullOrWhiteSpace($env:MAGMA_CONSOLE_PORT)) {
    $env:MAGMA_CONSOLE_PORT = "7710"
}

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  MAGMA CONSOLE — ARBITRUM SEPOLIA L2 + TETHER WDK ERC-4337" -ForegroundColor Cyan
Write-Host "  Modalita     : Zero-ETH Gasless (Safe Smart Account + Paymaster)" -ForegroundColor Cyan
Write-Host "  Profilo CMDB : $($env:MAGMA_CLIENT_PROFILE)" -ForegroundColor Cyan
Write-Host "  Env File     : $($env:MAGMA_ENV_FILE)" -ForegroundColor Cyan
Write-Host "  URL Console  : http://127.0.0.1:$($env:MAGMA_CONSOLE_PORT)" -ForegroundColor Cyan
Write-Host "==================================================================" -ForegroundColor Cyan

& $NodeExe (Join-Path $Root "qvac-runtime\magma-console-server.mjs")
