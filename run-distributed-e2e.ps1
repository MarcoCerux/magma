param(
    [switch]$Interactive
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$AnvilExe = Join-Path $Root ".tools\foundry\anvil.exe"
$ForgeExe = Join-Path $Root ".tools\foundry\forge.exe"
$CastExe  = Join-Path $Root ".tools\foundry\cast.exe"
$NodeDir  = Join-Path $Root ".tools\node\node-v22.23.5-win-x64"
$NodeExe  = Join-Path $NodeDir "node.exe"
$TrustExe = Join-Path $Root "target\debug\magma-trust-node.exe"
$WorkerExe = Join-Path $Root "target\debug\magma-worker.exe"
$ChatExe  = Join-Path $Root "target\debug\magma-chat.exe"

$env:PATH = "$NodeDir;$env:PATH"
$env:NODE_OPTIONS = "--use-system-ca"

$anvilProc = $null
$qvacProc = $null
$trustProc = $null
$workerProc = $null

try {
    Write-Host "[1/5] Avvio Anvil EVM locale (127.0.0.1:8545)..." -ForegroundColor Cyan
    $anvilProc = Start-Process -FilePath $AnvilExe -ArgumentList "--host 127.0.0.1 --port 8545" -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Root "anvil.log") -RedirectStandardError (Join-Path $Root "anvil.err.log")
    Start-Sleep -Seconds 2

    Write-Host "[2/5] Deploy MockUSDT + MagmaComputeEscrow + 100k mUSDt Stake su Anvil..." -ForegroundColor Cyan
    Push-Location $Root
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $deployOut = & $ForgeExe script contracts/script/SetupLocalMagma.s.sol:SetupLocalMagma --rpc-url http://127.0.0.1:8545 --broadcast 2>&1 | Out-String
    $forgeExit = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    Pop-Location
    if ($forgeExit -ne 0) {
        Write-Host $deployOut
        throw "forge script fallito ($forgeExit)"
    }

    $usdtAddr = [regex]::Match($deployOut, "usdtAddr:\s*address\s*(0x[0-9a-fA-F]{40})").Groups[1].Value
    $escrowAddr = [regex]::Match($deployOut, "escrowAddr:\s*address\s*(0x[0-9a-fA-F]{40})").Groups[1].Value
    if (-not $usdtAddr -or -not $escrowAddr) { throw "Indirizzi contratti non trovati" }

    $env:MAGMA_RPC_URL = "http://127.0.0.1:8545"
    $env:MAGMA_QVAC_URL = "http://127.0.0.1:11435"
    $env:MAGMA_TRUST_URL = "http://127.0.0.1:7700"
    $env:MAGMA_USDT_ADDR = $usdtAddr
    $env:MAGMA_ESCROW_ADDR = $escrowAddr
    $env:MAGMA_CAST_BIN = $CastExe

    Write-Host "      MockUSDT: $usdtAddr | MagmaComputeEscrow: $escrowAddr" -ForegroundColor Green

    Write-Host "[3/5] Avvio Tether QVAC Sidecar (127.0.0.1:11435 - QWEN3_600M_INST_Q4)..." -ForegroundColor Cyan
    $qvacProc = Start-Process -FilePath $NodeExe -ArgumentList (Join-Path $Root "qvac-runtime\magma-qvac-server.mjs") -WorkingDirectory (Join-Path $Root "qvac-runtime") -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Root "qvac-server.log") -RedirectStandardError (Join-Path $Root "qvac-server.err.log")

    $ready = $false
    for ($i = 0; $i -lt 90; $i++) {
        if ($qvacProc.HasExited) { throw "QVAC terminato inaspettatamente" }
        try {
            $r = Invoke-WebRequest -Uri "http://127.0.0.1:11435/health" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
            if ($r.StatusCode -eq 200) { $ready = $true; break }
        } catch {}
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw "Timeout avvio QVAC" }

    Write-Host "[4/5] Avvio Magma Trust Node H24 (:7700) + Magma Worker Daemon RTX 3070 (:7800)..." -ForegroundColor Cyan
    $trustProc = Start-Process -FilePath $TrustExe -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Root "trust-node.log") -RedirectStandardError (Join-Path $Root "trust-node.err.log")
    Start-Sleep -Seconds 1

    $workerProc = Start-Process -FilePath $WorkerExe -ArgumentList "--daemon --bind 127.0.0.1:7800 --connect http://127.0.0.1:7700" -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Root "worker-daemon.log") -RedirectStandardError (Join-Path $Root "worker-daemon.err.log")
    Start-Sleep -Seconds 2

    Write-Host "[5/5] Avvio Client magma-chat --distributed (parla SOLO con Trust Node :7700 + Client Wallet)..." -ForegroundColor Cyan
    if ($Interactive) {
        & $ChatExe --distributed
    } else {
        & $ChatExe --distributed --demo
    }

    Write-Host "`n--- LOG TRUST NODE H24 (:7700) ---" -ForegroundColor Yellow
    Get-Content (Join-Path $Root "trust-node.log") -ErrorAction SilentlyContinue
    Write-Host "`n--- LOG WORKER DAEMON RTX 3070 (:7800) ---" -ForegroundColor Yellow
    Get-Content (Join-Path $Root "worker-daemon.log") -ErrorAction SilentlyContinue
}
finally {
    foreach ($p in @($workerProc, $trustProc, $qvacProc, $anvilProc)) {
        if ($p -and -not $p.HasExited) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        }
    }
}
