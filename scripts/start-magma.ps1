$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$AnvilExe = Join-Path $Root ".tools\foundry\anvil.exe"
$ForgeExe = Join-Path $Root ".tools\foundry\forge.exe"
$CastExe  = Join-Path $Root ".tools\foundry\cast.exe"
$NodeDir  = Join-Path $Root ".tools\node\node-v22.23.5-win-x64"
$NodeExe  = Join-Path $NodeDir "node.exe"
$AnvilLog = Join-Path $Root "anvil.log"
$AnvilErr = Join-Path $Root "anvil.err.log"
$DotEnv   = Join-Path $Root ".env"

$env:PATH = "$NodeDir;$env:PATH"
$env:NODE_OPTIONS = "--use-system-ca"

function Import-MagmaDotEnv {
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

function Read-SharedTextFile {
    param([string]$Path)
    if (-not (Test-Path $Path)) { return "" }
    $fs = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    try {
        $sr = New-Object System.IO.StreamReader($fs, [System.Text.Encoding]::UTF8)
        try { return $sr.ReadToEnd() } finally { $sr.Dispose() }
    } finally {
        $fs.Dispose()
    }
}

function Import-AnvilAccountsFromLog {
    param(
        [string]$LogPath,
        [int]$TimeoutSeconds = 10
    )
    $roleMap = @(
        @{ Index = 0; AddrVar = "MAGMA_GOV_ADDR";      PkVar = "MAGMA_GOV_PK" },
        @{ Index = 1; AddrVar = "MAGMA_OPERATOR_ADDR"; PkVar = "MAGMA_OPERATOR_PK" },
        @{ Index = 2; AddrVar = "MAGMA_STAKER_ADDR";   PkVar = "MAGMA_STAKER_PK" },
        @{ Index = 3; AddrVar = "MAGMA_WORKER_ADDR";   PkVar = "MAGMA_WORKER_PK" },
        @{ Index = 4; AddrVar = "MAGMA_CLIENT_ADDR";   PkVar = "MAGMA_CLIENT_PK" }
    )

    $needsAnvilAccounts = $false
    foreach ($r in $roleMap) {
        if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($r.AddrVar, "Process")) -or
            [string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($r.PkVar, "Process"))) {
            $needsAnvilAccounts = $true
            break
        }
    }
    if (-not $needsAnvilAccounts) { return }

    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    $addrs = @{}
    $pks   = @{}

    while ((Get-Date) -lt $deadline) {
        $raw = Read-SharedTextFile -Path $LogPath
        if (-not [string]::IsNullOrEmpty($raw)) {
            $clean = [regex]::Replace($raw, '\x1B\[[0-9;]*[mK]', '')
            foreach ($m in [regex]::Matches($clean, '(?m)^\((\d+)\)\s+(0x[0-9a-fA-F]{40})(?:\s|$)')) {
                $addrs[[int]$m.Groups[1].Value] = $m.Groups[2].Value
            }
            foreach ($m in [regex]::Matches($clean, '(?m)^\((\d+)\)\s+(0x[0-9a-fA-F]{64})(?:\s|$)')) {
                $pks[[int]$m.Groups[1].Value] = $m.Groups[2].Value
            }
            if ($addrs.Count -ge 5 -and $pks.Count -ge 5) { break }
        }
        Start-Sleep -Milliseconds 250
    }

    if ($addrs.Count -lt 5 -or $pks.Count -lt 5) {
        throw "Impossibile leggere i 5 account locali da $LogPath entro ${TimeoutSeconds}s."
    }

    foreach ($r in $roleMap) {
        if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($r.AddrVar, "Process"))) {
            [Environment]::SetEnvironmentVariable($r.AddrVar, $addrs[$r.Index], "Process")
        }
        if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($r.PkVar, "Process"))) {
            [Environment]::SetEnvironmentVariable($r.PkVar, $pks[$r.Index], "Process")
        }
    }
}

# Carica .env locale se presente (senza sovrascrivere variabili già definite nella shell)
Import-MagmaDotEnv -Path $DotEnv

$anvilProc = $null

# Pulizia eventuali istanze residue
Stop-Process -Name anvil, magma-trust-node, magma-worker -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*magma-*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Milliseconds 700
Remove-Item -Path $AnvilLog, $AnvilErr -Force -ErrorAction SilentlyContinue

try {
    Write-Host "[1/3] Avvio Anvil EVM locale (127.0.0.1:8545)..." -ForegroundColor Cyan
    $anvilProc = Start-Process -FilePath $AnvilExe -ArgumentList "--host 127.0.0.1 --port 8545" -PassThru -WindowStyle Hidden -RedirectStandardOutput $AnvilLog -RedirectStandardError $AnvilErr

    # Popola dinamicamente account/chiavi effimeri da anvil.log se non già forniti da .env o shell
    Import-AnvilAccountsFromLog -LogPath $AnvilLog -TimeoutSeconds 10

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
    if ([string]::IsNullOrWhiteSpace($env:MAGMA_CONSOLE_PORT)) { $env:MAGMA_CONSOLE_PORT = "7710" }
    if ([string]::IsNullOrWhiteSpace($env:MAGMA_CLIENT_PROFILE)) { $env:MAGMA_CLIENT_PROFILE = "internal-staging" }

    Write-Host "[3/3] Avvio Magma Console (profilo: $($env:MAGMA_CLIENT_PROFILE)) su http://127.0.0.1:$($env:MAGMA_CONSOLE_PORT)..." -ForegroundColor Cyan
    & $NodeExe (Join-Path $Root "qvac-runtime\magma-console-server.mjs")
}
finally {
    if ($anvilProc -and -not $anvilProc.HasExited) {
        Stop-Process -Id $anvilProc.Id -Force -ErrorAction SilentlyContinue
    }
}
