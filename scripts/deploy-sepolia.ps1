$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root ".env.sepolia"
$ForgeBin = Join-Path $Root ".tools\foundry\forge.exe"
$CastBin = Join-Path $Root ".tools\foundry\cast.exe"

if (-not (Test-Path $EnvFile)) {
    Write-Error "File .env.sepolia non trovato. Esegui prima qvac-runtime/wdk-keygen.mjs."
    exit 1
}

# Carica .env.sepolia in memoria senza mai stampare segreti
$envMap = @{}
foreach ($rawLine in Get-Content $EnvFile) {
    $line = $rawLine.Trim()
    if (-not $line -or $line.StartsWith("#")) { continue }
    $idx = $line.IndexOf("=")
    if ($idx -lt 1) { continue }
    $k = $line.Substring(0, $idx).Trim()
    $v = $line.Substring($idx + 1).Trim()
    if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
        $v = $v.Substring(1, $v.Length - 2)
    }
    $envMap[$k] = $v
}

$rpcUrl = $envMap["MAGMA_RPC_URL"]
$mnemonic = $envMap["MAGMA_WDK_SEED_PHRASE"]
if (-not $rpcUrl -or -not $mnemonic) {
    Write-Error "MAGMA_RPC_URL o MAGMA_WDK_SEED_PHRASE mancanti in .env.sepolia."
    exit 1
}

$deployerAddr = (& $CastBin wallet address --mnemonic $mnemonic --mnemonic-index 0).Trim()
$deployerPk = (& $CastBin wallet private-key --mnemonic $mnemonic --mnemonic-index 0).Trim()
$balEth = (& $CastBin balance $deployerAddr --ether --rpc-url $rpcUrl).Trim()

Write-Host "=================================================================="
Write-Host "  MAGMA SEPOLIA DEPLOY (DeployTestnetMagma.s.sol)"
Write-Host "=================================================================="
Write-Host "  RPC URL      : $rpcUrl"
Write-Host "  Deployer [0] : $deployerAddr"
Write-Host "  Balance      : $balEth ETH"
Write-Host "=================================================================="

$env:DEPLOYER_PK = $deployerPk
try {
    Push-Location $Root
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $deployOut = & $ForgeBin script contracts/script/DeployTestnetMagma.s.sol:DeployTestnetMagma `
        --rpc-url $rpcUrl `
        --broadcast `
        -vv 2>&1
    $forgeExit = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    $deployText = ($deployOut | Out-String)
    Write-Host $deployText
    if ($forgeExit -ne 0) {
        Write-Error "Forge broadcast fallito con exit code $forgeExit"
        exit $forgeExit
    }

    $usdtMatch = [regex]::Match($deployText, "MAGMA_USDT_ADDR=(0x[0-9a-fA-F]{40})")
    $escrowMatch = [regex]::Match($deployText, "MAGMA_ESCROW_ADDR=(0x[0-9a-fA-F]{40})")
    if (-not $usdtMatch.Success -or -not $escrowMatch.Success) {
        Write-Error "Impossibile estrarre MAGMA_USDT_ADDR / MAGMA_ESCROW_ADDR dall'output di deploy."
        exit 1
    }

    $usdtAddr = $usdtMatch.Groups[1].Value
    $escrowAddr = $escrowMatch.Groups[1].Value

    # Aggiorna .env.sepolia con gli indirizzi reali deployati
    $rawContent = Get-Content $EnvFile -Raw
    $rawContent = [regex]::Replace($rawContent, "(?m)^MAGMA_USDT_ADDR=.*$", "MAGMA_USDT_ADDR=$usdtAddr")
    $rawContent = [regex]::Replace($rawContent, "(?m)^MAGMA_ESCROW_ADDR=.*$", "MAGMA_ESCROW_ADDR=$escrowAddr")
    Set-Content -Path $EnvFile -Value $rawContent -NoNewline -Encoding UTF8

    Write-Host ""
    Write-Host "[VERIFY] Verifica sorgenti su Sepolia Blockscout..."
    $ctorArgs = (& $CastBin abi-encode "constructor(address,address)" $usdtAddr $deployerAddr).Trim()

    try {
        & $ForgeBin verify-contract $usdtAddr contracts/MockUSDT.sol:MockUSDT `
            --chain 11155111 `
            --verifier blockscout `
            --verifier-url "https://eth-sepolia.blockscout.com/api/" `
            --watch
    } catch {
        Write-Warning "Verifica Blockscout MockUSDT: $($_.Exception.Message)"
    }

    try {
        & $ForgeBin verify-contract $escrowAddr contracts/MagmaComputeEscrow.sol:MagmaComputeEscrow `
            --chain 11155111 `
            --constructor-args $ctorArgs `
            --verifier blockscout `
            --verifier-url "https://eth-sepolia.blockscout.com/api/" `
            --watch
    } catch {
        Write-Warning "Verifica Blockscout MagmaComputeEscrow: $($_.Exception.Message)"
    }

    Write-Host "=================================================================="
    Write-Host "  DEPLOY SEPOLIA COMPLETATO!"
    Write-Host "  MockUSDT           : $usdtAddr"
    Write-Host "  MagmaComputeEscrow : $escrowAddr"
    Write-Host "  Blockscout USDT    : https://eth-sepolia.blockscout.com/address/$usdtAddr"
    Write-Host "  Blockscout Escrow  : https://eth-sepolia.blockscout.com/address/$escrowAddr"
    Write-Host "  Etherscan Escrow   : https://sepolia.etherscan.io/address/$escrowAddr"
    Write-Host "=================================================================="
} finally {
    Remove-Item Env:DEPLOYER_PK -ErrorAction SilentlyContinue
    Pop-Location
}
