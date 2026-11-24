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
$CargoExe = Join-Path $env:USERPROFILE ".cargo\bin\cargo.exe"

$env:PATH = "$NodeDir;$env:PATH"
$env:NODE_OPTIONS = "--use-system-ca"

$anvilProc = $null
$qvacProc = $null

try {
    Write-Host "[BOOT] 1/4 Avvio nodo Ethereum locale Anvil (127.0.0.1:8545)..." -ForegroundColor Cyan
    $anvilProc = Start-Process -FilePath $AnvilExe -ArgumentList "--host 127.0.0.1 --port 8545" -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $Root "anvil.log") -RedirectStandardError (Join-Path $Root "anvil.err.log")
    Start-Sleep -Seconds 2

    Write-Host "[BOOT] 2/4 Deploy MockUSDT + MagmaComputeEscrow + Trust Network (100k mUSDt stake) su Anvil..." -ForegroundColor Cyan
    Push-Location $Root
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $deployOut = & $ForgeExe script contracts/script/SetupLocalMagma.s.sol:SetupLocalMagma --rpc-url http://127.0.0.1:8545 --broadcast 2>&1 | Out-String
    $forgeExit = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    Pop-Location

    if ($forgeExit -ne 0) {
        Write-Host $deployOut
        throw "forge script fallito con exit code $forgeExit"
    }

    $usdtMatch = [regex]::Match($deployOut, "usdtAddr:\s*address\s*(0x[0-9a-fA-F]{40})")
    $escrowMatch = [regex]::Match($deployOut, "escrowAddr:\s*address\s*(0x[0-9a-fA-F]{40})")
    if (-not $usdtMatch.Success -or -not $escrowMatch.Success) {
        Write-Host $deployOut
        throw "Impossibile estrarre gli indirizzi MockUSDT / MagmaComputeEscrow dall'output di forge script."
    }

    $env:MAGMA_RPC_URL = "http://127.0.0.1:8545"
    $env:MAGMA_QVAC_URL = "http://127.0.0.1:11435"
    $env:MAGMA_USDT_ADDR = $usdtMatch.Groups[1].Value
    $env:MAGMA_ESCROW_ADDR = $escrowMatch.Groups[1].Value
    $env:MAGMA_CAST_BIN = $CastExe

    Write-Host "       MockUSDT           : $($env:MAGMA_USDT_ADDR)" -ForegroundColor Green
    Write-Host "       MagmaComputeEscrow : $($env:MAGMA_ESCROW_ADDR)" -ForegroundColor Green

    Write-Host "[BOOT] 3/4 Avvio sidecar Tether QVAC (caricamento QWEN3_600M_INST_Q4 sulla GPU)..." -ForegroundColor Cyan
    $qvacOutLog = Join-Path $Root "qvac-server.log"
    $qvacErrLog = Join-Path $Root "qvac-server.err.log"
    $qvacProc = Start-Process -FilePath $NodeExe -ArgumentList (Join-Path $Root "qvac-runtime\magma-qvac-server.mjs") -WorkingDirectory (Join-Path $Root "qvac-runtime") -PassThru -WindowStyle Hidden -RedirectStandardOutput $qvacOutLog -RedirectStandardError $qvacErrLog

    $ready = $false
    for ($i = 0; $i -lt 180; $i++) {
        if ($qvacProc.HasExited) {
            Write-Host "QVAC stderr:" -ForegroundColor Red
            Get-Content $qvacErrLog -ErrorAction SilentlyContinue
            Get-Content $qvacOutLog -ErrorAction SilentlyContinue
            throw "Il processo QVAC è terminato inaspettatamente (exit code $($qvacProc.ExitCode))."
        }
        try {
            $resp = Invoke-WebRequest -Uri "http://127.0.0.1:11435/health" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
            if ($resp.StatusCode -eq 200) {
                $ready = $true
                break
            }
        } catch {}
        Start-Sleep -Seconds 2
    }

    if (-not $ready) {
        Get-Content $qvacOutLog -ErrorAction SilentlyContinue
        Get-Content $qvacErrLog -ErrorAction SilentlyContinue
        throw "Timeout attesa avvio QVAC (360s)."
    }

    Write-Host "[BOOT] 4/4 Avvio Magma End-to-End Chat (Rust + QVAC + Anvil)..." -ForegroundColor Cyan
    Push-Location $Root
    if ($Interactive) {
        & $CargoExe run -p magma-chat --quiet
    } else {
        & $CargoExe run -p magma-chat --quiet -- --demo
    }
    Pop-Location
}
finally {
    if ($qvacProc -and -not $qvacProc.HasExited) {
        Stop-Process -Id $qvacProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($anvilProc -and -not $anvilProc.HasExited) {
        Stop-Process -Id $anvilProc.Id -Force -ErrorAction SilentlyContinue
    }
}
