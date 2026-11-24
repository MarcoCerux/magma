$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$AnvilExe = Join-Path $Root ".tools\foundry\anvil.exe"
$ForgeExe = Join-Path $Root ".tools\foundry\forge.exe"
$CastExe  = Join-Path $Root ".tools\foundry\cast.exe"
$NodeDir  = Join-Path $Root ".tools\node\node-v22.23.5-win-x64"
$NodeExe  = Join-Path $NodeDir "node.exe"

$env:PATH = "$NodeDir;$env:PATH"
$env:NODE_OPTIONS = "--use-system-ca"

$anvilProc = $null

# Pulizia eventuali istanze residue
Stop-Process -Name anvil, magma-trust-node, magma-worker -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*magma-*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 700

try {
    Write-Host "[1/3] Avvio Anvil EVM locale (127.0.0.1:8545)..." -ForegroundColor Cyan
    $anvilProc = Start-Process -FilePath $AnvilExe -ArgumentList "--host 127.0.0.1 --port 8545" -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Root "anvil.log") -RedirectStandardError (Join-Path $Root "anvil.err.log")
    Start-Sleep -Seconds 2

    Write-Host "[2/3] Deploy MockUSDT + MagmaComputeEscrow + 100k mUSDt Stake..." -ForegroundColor Cyan
    Push-Location $Root
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $deployOut = & $ForgeExe script contracts/script/SetupLocalMagma.s.sol:SetupLocalMagma --rpc-url http://127.0.0.1:8545 --broadcast 2>&1 | Out-String
    $forgeExit = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    Pop-Location
    if ($forgeExit -ne 0) { throw "forge script fallito ($forgeExit): $deployOut" }

    $usdtAddr = [regex]::Match($deployOut, "usdtAddr:\s*address\s*(0x[0-9a-fA-F]{40})").Groups[1].Value
    $escrowAddr = [regex]::Match($deployOut, "escrowAddr:\s*address\s*(0x[0-9a-fA-F]{40})").Groups[1].Value

    $env:MAGMA_RPC_URL = "http://127.0.0.1:8545"
    $env:MAGMA_USDT_ADDR = $usdtAddr
    $env:MAGMA_ESCROW_ADDR = $escrowAddr
    $env:MAGMA_CAST_BIN = $CastExe
    $env:MAGMA_CONSOLE_PORT = "7710"

    Write-Host "[3/3] Avvio Magma Console + Tether QVAC (QWEN3_600M_INST_Q4) su http://127.0.0.1:7710..." -ForegroundColor Cyan
    & $NodeExe (Join-Path $Root "qvac-runtime\magma-console-server.mjs")
}
finally {
    if ($anvilProc -and -not $anvilProc.HasExited) {
        Stop-Process -Id $anvilProc.Id -Force -ErrorAction SilentlyContinue
    }
}
