<#
.SYNOPSIS
    Magma (magma.crypto) One-Command QA Regression Suite.
.DESCRIPTION
    Executes Rust workspace tests, Solidity Foundry tests, Node.js runtime syntax checks,
    and JSON/YAML configuration & locale symmetry validations with strict exit-code propagation.
.PARAMETER SkipForge
    Optional switch to skip Foundry Solidity tests (disabled by default).
#>
[CmdletBinding()]
param(
    [switch]$SkipForge
)

$ErrorActionPreference = "Stop"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ForgeExe = Join-Path $Root ".tools\foundry\forge.exe"
$NodeExe = Join-Path $Root ".tools\node\node-v22.23.5-win-x64\node.exe"

Push-Location $Root
try {
    Write-Host "============================================================" -ForegroundColor Cyan
    Write-Host " Magma QA Regression Suite" -ForegroundColor Cyan
    Write-Host " Root: $Root" -ForegroundColor DarkGray
    Write-Host "============================================================" -ForegroundColor Cyan

    # [1/4] Rust Workspace Tests
    Write-Host "`n[1/4] Rust Workspace Tests (cargo test)" -ForegroundColor Yellow
    & cargo test
    if ($LASTEXITCODE -ne 0) {
        Write-Error "[1/4] Rust workspace tests failed with exit code $LASTEXITCODE"
        exit $LASTEXITCODE
    }
    Write-Host "[1/4] PASS" -ForegroundColor Green

    # [2/4] Solidity Foundry Tests
    Write-Host "`n[2/4] Solidity Foundry Tests (forge test)" -ForegroundColor Yellow
    if ($SkipForge) {
        Write-Host "[2/4] SKIPPED (-SkipForge specified)" -ForegroundColor DarkYellow
    } else {
        if (-not (Test-Path $ForgeExe)) {
            Write-Error "Foundry binary not found at: $ForgeExe"
            exit 1
        }
        & $ForgeExe test
        if ($LASTEXITCODE -ne 0) {
            Write-Error "[2/4] Solidity Foundry tests failed with exit code $LASTEXITCODE"
            exit $LASTEXITCODE
        }
        Write-Host "[2/4] PASS" -ForegroundColor Green
    }

    # [3/4] Node.js Syntax Check
    Write-Host "`n[3/4] Node.js Syntax Check (node --check)" -ForegroundColor Yellow
    if (-not (Test-Path $NodeExe)) {
        Write-Error "Portable Node.js binary not found at: $NodeExe"
        exit 1
    }
    $NodeScripts = @(
        "qvac-runtime\config-loader.mjs",
        "qvac-runtime\freemium-engine.mjs",
        "qvac-runtime\wdk-wallet.mjs",
        "qvac-runtime\wdk-gasless.mjs",
        "qvac-runtime\p2p-mesh.mjs",
        "qvac-runtime\release-updater.mjs",
        "qvac-runtime\openai-bridge.mjs",
        "qvac-runtime\magma-mcp-server.mjs",
        "qvac-runtime\wdk-keygen.mjs",
        "qvac-runtime\sepolia-e2e-smoke.mjs",
        "qvac-runtime\arbitrum-sepolia-gasless-e2e.mjs",
        "qvac-runtime\magma-console-server.mjs",
        "qvac-runtime\magma-qvac-server.mjs",
        "qvac-runtime\magma-qvac-worker.mjs",
        "qvac-runtime\reverse-ws.mjs",
        "qvac-runtime\qvac-grid-adapter.mjs",
        "qvac-runtime\uptime-stipend-ledger.mjs",
        "qvac-runtime\test-cloud-pilot.mjs",
        "qvac-runtime\test-reverse-ws.mjs",
        "qvac-runtime\test-qvac-grid.mjs",
        "qvac-runtime\test-uptime-stipend.mjs"
    )
    foreach ($relPath in $NodeScripts) {
        $fullPath = Join-Path $Root $relPath
        if (-not (Test-Path $fullPath)) {
            Write-Error "Node script not found: $fullPath"
            exit 1
        }
        Write-Host "  Checking $relPath ..."
        & $NodeExe --check $fullPath
        if ($LASTEXITCODE -ne 0) {
            Write-Error "[3/4] Syntax check failed for $relPath (exit code $LASTEXITCODE)"
            exit $LASTEXITCODE
        }
    }
    Write-Host "  Running Cloud Pilot security & CORS unit tests (test-cloud-pilot.mjs) ..."
    & $NodeExe (Join-Path $Root "qvac-runtime\test-cloud-pilot.mjs")
    if ($LASTEXITCODE -ne 0) {
        Write-Error "[3/4] Cloud Pilot unit tests failed with exit code $LASTEXITCODE"
        exit $LASTEXITCODE
    }
    Write-Host "  Running NAT-Zero Reverse-WS & One-Time Invite E2E tests (test-reverse-ws.mjs) ..."
    & $NodeExe (Join-Path $Root "qvac-runtime\test-reverse-ws.mjs")
    if ($LASTEXITCODE -ne 0) {
        Write-Error "[3/4] Reverse-WS & Invite E2E tests failed with exit code $LASTEXITCODE"
        exit $LASTEXITCODE
    }
    Write-Host "  Running Tether QVAC Grid Backend Adapter E2E tests (test-qvac-grid.mjs) ..."
    & $NodeExe (Join-Path $Root "qvac-runtime\test-qvac-grid.mjs")
    if ($LASTEXITCODE -ne 0) {
        Write-Error "[3/4] QVAC Grid Adapter E2E tests failed with exit code $LASTEXITCODE"
        exit $LASTEXITCODE
    }
    Write-Host "  Running Verified Uptime & Founding Worker Stipend E2E tests (test-uptime-stipend.mjs) ..."
    & $NodeExe (Join-Path $Root "qvac-runtime\test-uptime-stipend.mjs")
    if ($LASTEXITCODE -ne 0) {
        Write-Error "[3/4] Verified Uptime Stipend E2E tests failed with exit code $LASTEXITCODE"
        exit $LASTEXITCODE
    }
    Write-Host "[3/4] PASS" -ForegroundColor Green

    # [4/4] Config & Locale Validation
    Write-Host "`n[4/4] Config & Locale Validation (JSON locales IT/EN + YAML CMDB)" -ForegroundColor Yellow
    $ValidateJs = @'
const fs = require("fs");
const path = require("path");

const root = process.env.MAGMA_QA_ROOT;
if (!root) {
  throw new Error("MAGMA_QA_ROOT environment variable is not set");
}
const itPath = path.join(root, "web", "locales", "it.json");
const enPath = path.join(root, "web", "locales", "en.json");
const yamlPath = path.join(root, "workspace", "CLIENT_CONFIG_MATRIX.yaml");
const yamlModPath = path.join(root, "qvac-runtime", "node_modules", "js-yaml");

const itObj = JSON.parse(fs.readFileSync(itPath, "utf8"));
const enObj = JSON.parse(fs.readFileSync(enPath, "utf8"));

if (!itObj || typeof itObj !== "object" || Array.isArray(itObj)) {
  throw new Error("web/locales/it.json must be a JSON object");
}
if (!enObj || typeof enObj !== "object" || Array.isArray(enObj)) {
  throw new Error("web/locales/en.json must be a JSON object");
}

const itKeys = Object.keys(itObj).sort();
const enKeys = Object.keys(enObj).sort();
const enSet = new Set(enKeys);
const itSet = new Set(itKeys);

const missingInEn = itKeys.filter((k) => !enSet.has(k));
const missingInIt = enKeys.filter((k) => !itSet.has(k));

if (missingInEn.length > 0 || missingInIt.length > 0) {
  console.error("Locale key asymmetry detected!");
  if (missingInEn.length > 0) console.error("  Missing in en.json:", missingInEn.join(", "));
  if (missingInIt.length > 0) console.error("  Missing in it.json:", missingInIt.join(", "));
  process.exit(1);
}
console.log(`  Locales OK: it.json & en.json valid JSON with symmetric keys (${itKeys.length} keys)`);

const jsYaml = require(yamlModPath);
const yamlContent = fs.readFileSync(yamlPath, "utf8");
const parsedYaml = jsYaml.load(yamlContent);
if (!parsedYaml || typeof parsedYaml !== "object") {
  throw new Error("workspace/CLIENT_CONFIG_MATRIX.yaml parsed to an empty or non-object value");
}
const topKeys = Object.keys(parsedYaml);
const schemaVer = parsedYaml.metadata && parsedYaml.metadata.schema_version ? parsedYaml.metadata.schema_version : "unknown";
console.log(`  YAML OK: CLIENT_CONFIG_MATRIX.yaml valid (schema_version=${schemaVer}, ${topKeys.length} top-level sections)`);
'@

    $env:MAGMA_QA_ROOT = $Root
    try {
        $ValidateJs | & $NodeExe --input-type=commonjs -
        if ($LASTEXITCODE -ne 0) {
            Write-Error "[4/4] Config & Locale validation failed with exit code $LASTEXITCODE"
            exit $LASTEXITCODE
        }
    } finally {
        Remove-Item Env:MAGMA_QA_ROOT -ErrorAction SilentlyContinue
    }
    Write-Host "[4/4] PASS" -ForegroundColor Green

    Write-Host "`n============================================================" -ForegroundColor Green
    Write-Host " ALL 4 QA REGRESSION CHECKS PASSED" -ForegroundColor Green
    Write-Host "============================================================" -ForegroundColor Green
    exit 0
}
finally {
    Pop-Location
}
